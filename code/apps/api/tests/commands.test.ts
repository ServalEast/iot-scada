import { randomUUID } from 'node:crypto';
import {
  commandListResponseSchema,
  commandMqttPayloadSchema,
  commandResponseSchema,
  gatewayCredentialsResponseSchema,
  tagResponseSchema,
} from '@iot-scada/shared';
import { and, eq } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { COMMAND_ACK_TOPIC_FILTER } from '../src/broker/command-service';
import { createFakeBroker, type FakeBroker } from '../src/broker/fake';
import { createDb, createPool, type Database } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import * as schema from '../src/db/schema';

const ORIGIN = 'http://localhost:3000';
const DEFAULT_PASSWORD = 'Passw0rd!';

function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomUUID()}@example.com`;
}

function getSessionCookie(response: Response): string {
  const cookies = response.headers.getSetCookie();
  const sessionCookie = cookies.find((cookie) => cookie.includes('session_token='));
  if (!sessionCookie) {
    throw new Error('Expected a session cookie in the response.');
  }
  return sessionCookie.split(';', 1)[0]!;
}

function jsonHeaders(cookie: string): Record<string, string> {
  return {
    cookie,
    origin: ORIGIN,
    'content-type': 'application/json',
  };
}

describe('Command dispatch, ack/timeout state machine & RBAC (real TimescaleDB + fake broker)', () => {
  let pool: pg.Pool;
  let db: Database;
  let broker: FakeBroker;
  let warningLogs: Array<Record<string, unknown>>;
  let abortController: AbortController;
  let currentNowMs: number;
  let app: ReturnType<typeof createApp>;
  const createdUserIds: string[] = [];

  const request = (path: string, init?: RequestInit) => app.request(`${ORIGIN}${path}`, init);

  async function signUp(name: string, prefix: string) {
    const email = uniqueEmail(prefix);
    const response = await request('/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, email, password: DEFAULT_PASSWORD }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      user: { id: string; name: string; email: string };
    };
    createdUserIds.push(body.user.id);
    const [ws] = await db
      .select({ id: schema.workspace.id, name: schema.workspace.name, slug: schema.workspace.slug })
      .from(schema.workspace)
      .where(eq(schema.workspace.slug, `default-${body.user.id}`))
      .limit(1);
    return {
      user: body.user,
      workspace: ws!,
      cookie: getSessionCookie(response),
    };
  }

  async function addMemberToWorkspace(
    workspaceId: string,
    ownerCookie: string,
    role: 'Editor' | 'Viewer',
    name: string,
    prefix: string,
  ) {
    const invitee = await signUp(name, prefix);
    const invRes = await request(`/api/workspaces/${workspaceId}/invitations`, {
      method: 'POST',
      headers: jsonHeaders(ownerCookie),
      body: JSON.stringify({ role }),
    });
    expect(invRes.status).toBe(201);
    const { invitation } = (await invRes.json()) as { invitation: { id: string } };
    const acceptRes = await request(`/api/invitations/${invitation.id}/accept`, {
      method: 'POST',
      headers: { cookie: invitee.cookie, origin: ORIGIN },
    });
    expect(acceptRes.status).toBe(200);
    return invitee;
  }

  async function createFixture(workspaceId: string, cookie: string) {
    const gwRes = await request(`/api/workspaces/${workspaceId}/gateways`, {
      method: 'POST',
      headers: jsonHeaders(cookie),
      body: JSON.stringify({ name: '城东站主采集网关' }),
    });
    expect(gwRes.status).toBe(201);
    const gateway = gatewayCredentialsResponseSchema.parse(await gwRes.json()).gateway;

    const devRes = await request(`/api/workspaces/${workspaceId}/gateways/${gateway.id}/devices`, {
      method: 'POST',
      headers: jsonHeaders(cookie),
      body: JSON.stringify({ name: '生化曝气池', key: 'aeration_basin' }),
    });
    expect(devRes.status).toBe(201);
    const device = ((await devRes.json()) as { device: { id: string; key: string } }).device;

    const createTag = async (payload: {
      key: string;
      name: string;
      dataType: 'number' | 'boolean' | 'string';
      accessMode: 'ro' | 'rw';
      unit?: string;
      min?: number;
      max?: number;
    }) => {
      const res = await request(
        `/api/workspaces/${workspaceId}/gateways/${gateway.id}/devices/${device.id}/tags`,
        {
          method: 'POST',
          headers: jsonHeaders(cookie),
          body: JSON.stringify(payload),
        },
      );
      expect(res.status).toBe(201);
      return tagResponseSchema.parse(await res.json()).tag;
    };

    const doTag = await createTag({
      key: 'do_level',
      name: '溶解氧 (DO)',
      dataType: 'number',
      accessMode: 'ro',
      unit: 'mg/L',
      min: 0,
      max: 10,
    });
    const runTag = await createTag({
      key: 'blower_run',
      name: '鼓风机运行',
      dataType: 'boolean',
      accessMode: 'rw',
    });
    const freqTag = await createTag({
      key: 'blower_freq',
      name: '鼓风机频率',
      dataType: 'number',
      accessMode: 'rw',
      unit: 'Hz',
      min: 0,
      max: 50,
    });
    const modeTag = await createTag({
      key: 'control_mode',
      name: '控制模式',
      dataType: 'string',
      accessMode: 'rw',
    });

    return { gateway, device, doTag, runTag, freqTag, modeTag };
  }

  beforeAll(async () => {
    await runMigrations();
    pool = createPool();
    db = createDb(pool);
  });

  beforeEach(async () => {
    broker = createFakeBroker();
    warningLogs = [];
    abortController = new AbortController();
    currentNowMs = Date.now();
    app = createApp({
      db,
      broker,
      signal: abortController.signal,
      commandLogger: {
        warn: (entry) => {
          warningLogs.push(entry);
        },
      },
      commandNow: () => new Date(currentNowMs),
      // Disable background interval for deterministic unit control in default tests.
      commandSweepIntervalMs: 0,
    });
    await broker.connect();
  });

  afterAll(async () => {
    abortController?.abort();
    if (db) {
      for (const userId of createdUserIds) {
        const memberships = await db
          .select({ workspaceId: schema.member.workspaceId })
          .from(schema.member)
          .where(eq(schema.member.userId, userId));
        for (const m of memberships) {
          await db.delete(schema.workspace).where(eq(schema.workspace.id, m.workspaceId));
        }
        await db.delete(schema.user).where(eq(schema.user.id, userId));
      }
    }
    await pool?.end();
  });

  it('subscribes to cmd/ack topic wildcard on connect and stops handling after abort', async () => {
    expect(broker.subscriptions.has(COMMAND_ACK_TOPIC_FILTER)).toBe(true);

    const owner = await signUp('周站长', 'cmd-abort');
    const { gateway, device, runTag } = await createFixture(owner.workspace.id, owner.cookie);

    const dispatchRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gateway.id}/devices/${device.id}/commands`,
      {
        method: 'POST',
        headers: jsonHeaders(owner.cookie),
        body: JSON.stringify({ tagId: runTag.id, value: true }),
      },
    );
    expect(dispatchRes.status).toBe(201);
    const { command } = commandResponseSchema.parse(await dispatchRes.json());
    expect(command.status).toBe('sent');

    abortController.abort();
    await broker.simulateMessage(
      gateway.topics.cmdAck,
      JSON.stringify({ commandId: command.id, ok: true }),
    );

    const listRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gateway.id}/devices/${device.id}/commands`,
      { headers: { cookie: owner.cookie } },
    );
    const list = commandListResponseSchema.parse(await listRes.json());
    expect(list.commands[0]?.status).toBe('sent');
  });

  it('enforces RBAC (Owner/Editor allowed, Viewer 403) and Workspace isolation', async () => {
    const owner = await signUp('周站长', 'cmd-rbac-owner');
    const editor = await addMemberToWorkspace(
      owner.workspace.id,
      owner.cookie,
      'Editor',
      '李工',
      'cmd-rbac-editor',
    );
    const viewer = await addMemberToWorkspace(
      owner.workspace.id,
      owner.cookie,
      'Viewer',
      '王总',
      'cmd-rbac-viewer',
    );
    const outsider = await signUp('外人', 'cmd-rbac-outsider');

    const { gateway, device, freqTag, runTag, modeTag } = await createFixture(
      owner.workspace.id,
      owner.cookie,
    );

    const endpoint = `/api/workspaces/${owner.workspace.id}/gateways/${gateway.id}/devices/${device.id}/commands`;

    // Owner dispatches boolean command
    const ownerRes = await request(endpoint, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ tagId: runTag.id, value: true }),
    });
    expect(ownerRes.status).toBe(201);
    expect(commandResponseSchema.parse(await ownerRes.json()).command.actorName).toBe('周站长');

    // Editor dispatches number and string commands
    const editorNumRes = await request(endpoint, {
      method: 'POST',
      headers: jsonHeaders(editor.cookie),
      body: JSON.stringify({ tagId: freqTag.id, value: 45 }),
    });
    expect(editorNumRes.status).toBe(201);
    expect(commandResponseSchema.parse(await editorNumRes.json()).command.actorName).toBe('李工');

    const editorStrRes = await request(endpoint, {
      method: 'POST',
      headers: jsonHeaders(editor.cookie),
      body: JSON.stringify({ tagId: modeTag.id, value: 'auto' }),
    });
    expect(editorStrRes.status).toBe(201);

    const publishedCountBeforeDenied = broker.published.length;

    // Viewer rejected with 403 on dispatch, allowed on read
    const viewerPostRes = await request(endpoint, {
      method: 'POST',
      headers: jsonHeaders(viewer.cookie),
      body: JSON.stringify({ tagId: runTag.id, value: false }),
    });
    expect(viewerPostRes.status).toBe(403);

    const viewerGetRes = await request(endpoint, {
      headers: { cookie: viewer.cookie },
    });
    expect(viewerGetRes.status).toBe(200);
    expect(commandListResponseSchema.parse(await viewerGetRes.json()).commands).toHaveLength(3);

    // Outsider rejected with 403 on both POST and GET
    const outsiderPostRes = await request(endpoint, {
      method: 'POST',
      headers: jsonHeaders(outsider.cookie),
      body: JSON.stringify({ tagId: runTag.id, value: false }),
    });
    expect(outsiderPostRes.status).toBe(403);

    const outsiderGetRes = await request(endpoint, {
      headers: { cookie: outsider.cookie },
    });
    expect(outsiderGetRes.status).toBe(403);

    expect(broker.published).toHaveLength(publishedCountBeforeDenied);
  });

  it('rejects ro tags, wrong value types, and out-of-range numeric values before publishing', async () => {
    const owner = await signUp('周站长', 'cmd-validate');
    const { gateway, device, doTag, runTag, freqTag, modeTag } = await createFixture(
      owner.workspace.id,
      owner.cookie,
    );
    const endpoint = `/api/workspaces/${owner.workspace.id}/gateways/${gateway.id}/devices/${device.id}/commands`;

    // Read-only Tag
    const roRes = await request(endpoint, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ tagId: doTag.id, value: 3 }),
    });
    expect(roRes.status).toBe(400);
    expect(((await roRes.json()) as { error: string }).error).toBe('tag_readonly');

    // Type mismatches
    const numAsStr = await request(endpoint, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ tagId: freqTag.id, value: '45' }),
    });
    expect(numAsStr.status).toBe(400);
    expect(((await numAsStr.json()) as { error: string }).error).toBe('invalid_value_type');

    const boolAsNum = await request(endpoint, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ tagId: runTag.id, value: 1 }),
    });
    expect(boolAsNum.status).toBe(400);
    expect(((await boolAsNum.json()) as { error: string }).error).toBe('invalid_value_type');

    const strAsBool = await request(endpoint, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ tagId: modeTag.id, value: true }),
    });
    expect(strAsBool.status).toBe(400);
    expect(((await strAsBool.json()) as { error: string }).error).toBe('invalid_value_type');

    // Out-of-range numeric bounds
    const tooHigh = await request(endpoint, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ tagId: freqTag.id, value: 60 }),
    });
    expect(tooHigh.status).toBe(400);
    const highBody = (await tooHigh.json()) as { error: string; message: string };
    expect(highBody.error).toBe('value_out_of_range');
    expect(highBody.message).toContain('0');
    expect(highBody.message).toContain('50');

    const tooLow = await request(endpoint, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ tagId: freqTag.id, value: -1 }),
    });
    expect(tooLow.status).toBe(400);
    expect(((await tooLow.json()) as { error: string }).error).toBe('value_out_of_range');

    expect(broker.published).toHaveLength(0);
  });

  it('transitions commands pending -> sent -> succeeded/failed and ignores spoofed cross-gateway acks', async () => {
    const owner = await signUp('周站长', 'cmd-state');
    const { gateway, device, freqTag, runTag } = await createFixture(
      owner.workspace.id,
      owner.cookie,
    );

    // Second gateway in same workspace to test cross-gateway spoofed ack isolation
    const gw2Res = await request(`/api/workspaces/${owner.workspace.id}/gateways`, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ name: '备用网关' }),
    });
    const gw2 = gatewayCredentialsResponseSchema.parse(await gw2Res.json()).gateway;

    const endpoint = `/api/workspaces/${owner.workspace.id}/gateways/${gateway.id}/devices/${device.id}/commands`;

    const res1 = await request(endpoint, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ tagId: freqTag.id, value: 45 }),
    });
    expect(res1.status).toBe(201);
    const cmd1 = commandResponseSchema.parse(await res1.json()).command;
    expect(cmd1.status).toBe('sent');
    expect(cmd1.sentAt).not.toBeNull();

    // Verify exact canonical MQTT cmd payload published
    const publishedMsg = broker.published.find((m) => m.topic === gateway.topics.cmd);
    expect(publishedMsg).toBeDefined();
    expect(commandMqttPayloadSchema.parse(JSON.parse(publishedMsg!.payload))).toEqual({
      commandId: cmd1.id,
      tagKey: 'blower_freq',
      value: 45,
    });

    // Spoofed ack from another gateway in SAME workspace MUST be ignored and logged
    await broker.simulateMessage(
      gw2.topics.cmdAck,
      JSON.stringify({ commandId: cmd1.id, ok: false, error: 'spoofed' }),
    );
    // Spoofed ack from another workspace MUST be ignored and logged
    await broker.simulateMessage(
      `iot/v1/ws-other/${gateway.id}/cmd/ack`,
      JSON.stringify({ commandId: cmd1.id, ok: false, error: 'spoofed-ws' }),
    );

    let list = commandListResponseSchema.parse(
      await (await request(endpoint, { headers: { cookie: owner.cookie } })).json(),
    );
    expect(list.commands.find((c) => c.id === cmd1.id)?.status).toBe('sent');
    expect(warningLogs.filter((l) => l.event === 'command_ack_not_found')).toHaveLength(2);

    // Legitimate ok:true ack transitions sent -> succeeded
    currentNowMs += 300;
    await broker.simulateMessage(
      gateway.topics.cmdAck,
      JSON.stringify({ commandId: cmd1.id, ok: true }),
    );

    // Late duplicate ack is ignored and logged
    await broker.simulateMessage(
      gateway.topics.cmdAck,
      JSON.stringify({ commandId: cmd1.id, ok: false, error: 'late-failure' }),
    );

    // Dispatch second command and ack with ok:false + error
    const res2 = await request(endpoint, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ tagId: runTag.id, value: false }),
    });
    const cmd2 = commandResponseSchema.parse(await res2.json()).command;
    await broker.simulateMessage(
      gateway.topics.cmdAck,
      JSON.stringify({ commandId: cmd2.id, ok: false, error: '现场急停已触发' }),
    );

    list = commandListResponseSchema.parse(
      await (await request(endpoint, { headers: { cookie: owner.cookie } })).json(),
    );
    const loaded1 = list.commands.find((c) => c.id === cmd1.id)!;
    expect(loaded1.status).toBe('succeeded');
    expect(loaded1.completedAt).not.toBeNull();
    expect(loaded1.errorReason).toBeNull();

    const loaded2 = list.commands.find((c) => c.id === cmd2.id)!;
    expect(loaded2.status).toBe('failed');
    expect(loaded2.errorReason).toBe('现场急停已触发');
    expect(loaded2.completedAt).not.toBeNull();
  });

  it('marks command as failed cleanly if broker publish throws', async () => {
    const owner = await signUp('周站长', 'cmd-pub-fail');
    const { gateway, device, runTag } = await createFixture(owner.workspace.id, owner.cookie);

    const failingBroker = createFakeBroker();
    failingBroker.publish = async () => {
      throw new Error('broker offline');
    };
    const localAbort = new AbortController();
    const localApp = createApp({
      db,
      broker: failingBroker,
      signal: localAbort.signal,
      commandSweepIntervalMs: 0,
    });
    await failingBroker.connect();

    try {
      const endpoint = `/api/workspaces/${owner.workspace.id}/gateways/${gateway.id}/devices/${device.id}/commands`;
      const res = await localApp.request(`${ORIGIN}${endpoint}`, {
        method: 'POST',
        headers: jsonHeaders(owner.cookie),
        body: JSON.stringify({ tagId: runTag.id, value: true }),
      });
      expect(res.status).toBe(502);
      const body = (await res.json()) as {
        error: string;
        command: { id: string; status: string; errorReason: string | null };
      };
      expect(body.error).toBe('broker_publish_failed');
      expect(body.command.status).toBe('failed');
      expect(body.command.errorReason).toContain('broker offline');

      const [row] = await db
        .select()
        .from(schema.command)
        .where(
          and(
            eq(schema.command.id, body.command.id),
            eq(schema.command.workspaceId, owner.workspace.id),
          ),
        )
        .limit(1);
      expect(row?.status).toBe('failed');
      expect(row?.completedAt).not.toBeNull();
    } finally {
      localAbort.abort();
    }
  });

  it('transitions overdue sent commands to timeout via query-time fallback AND periodic sweep', async () => {
    const owner = await signUp('周站长', 'cmd-timeout');
    const { gateway, device, runTag } = await createFixture(owner.workspace.id, owner.cookie);
    const endpoint = `/api/workspaces/${owner.workspace.id}/gateways/${gateway.id}/devices/${device.id}/commands`;

    // Case 1: query-time fallback (no background sweep)
    const res1 = await request(endpoint, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ tagId: runTag.id, value: true }),
    });
    const cmd1 = commandResponseSchema.parse(await res1.json()).command;
    expect(cmd1.status).toBe('sent');

    // Advance clock past 10 seconds
    currentNowMs += 10_500;

    // Late ack after deadline transitions to timeout, NOT succeeded
    await broker.simulateMessage(
      gateway.topics.cmdAck,
      JSON.stringify({ commandId: cmd1.id, ok: true }),
    );

    const listRes = await request(endpoint, { headers: { cookie: owner.cookie } });
    const list1 = commandListResponseSchema.parse(await listRes.json());
    expect(list1.commands[0]?.status).toBe('timeout');
    expect(list1.commands[0]?.errorReason).toContain('10 秒');
    expect(list1.commands[0]?.completedAt).not.toBeNull();

    // Case 2: periodic background sweep with short timeout
    const sweepAbort = new AbortController();
    const sweepBroker = createFakeBroker();
    const sweepApp = createApp({
      db,
      broker: sweepBroker,
      signal: sweepAbort.signal,
      commandTimeoutMs: 80,
      commandSweepIntervalMs: 30,
    });
    await sweepBroker.connect();

    try {
      const res2 = await sweepApp.request(`${ORIGIN}${endpoint}`, {
        method: 'POST',
        headers: jsonHeaders(owner.cookie),
        body: JSON.stringify({ tagId: runTag.id, value: false }),
      });
      const cmd2 = commandResponseSchema.parse(await res2.json()).command;
      expect(cmd2.status).toBe('sent');

      // Wait for sweep timer to expire it without querying the HTTP endpoint
      await new Promise((r) => setTimeout(r, 200));

      const [row] = await db
        .select({ status: schema.command.status, errorReason: schema.command.errorReason })
        .from(schema.command)
        .where(eq(schema.command.id, cmd2.id))
        .limit(1);
      expect(row?.status).toBe('timeout');
      expect(row?.errorReason).toContain('超时');
    } finally {
      sweepAbort.abort();
    }
  });

  it('accepts an immediate cmd/ack arriving while the command row is still pending', async () => {
    const owner = await signUp('周站长', 'cmd-fast-ack');
    const { gateway, device, runTag } = await createFixture(owner.workspace.id, owner.cookie);

    const fastBroker = createFakeBroker();
    const localAbort = new AbortController();
    const fastApp = createApp({
      db,
      broker: fastBroker,
      signal: localAbort.signal,
      commandSweepIntervalMs: 0,
    });
    await fastBroker.connect();

    const originalPublish = fastBroker.publish.bind(fastBroker);
    fastBroker.publish = async (topic, payload, options) => {
      await originalPublish(topic, payload, options);
      const parsed = commandMqttPayloadSchema.parse(
        JSON.parse(typeof payload === 'string' ? payload : payload.toString('utf8')),
      );
      // Simulate an ultra-fast gateway replying BEFORE the route updates status to 'sent'.
      await fastBroker.simulateMessage(
        gateway.topics.cmdAck,
        JSON.stringify({ commandId: parsed.commandId, ok: true }),
      );
    };

    try {
      const endpoint = `/api/workspaces/${owner.workspace.id}/gateways/${gateway.id}/devices/${device.id}/commands`;
      const res = await fastApp.request(`${ORIGIN}${endpoint}`, {
        method: 'POST',
        headers: jsonHeaders(owner.cookie),
        body: JSON.stringify({ tagId: runTag.id, value: true }),
      });
      expect(res.status).toBe(201);
      const cmd = commandResponseSchema.parse(await res.json()).command;
      expect(cmd.status).toBe('succeeded');
      expect(cmd.completedAt).not.toBeNull();
      expect(cmd.sentAt).not.toBeNull();
    } finally {
      localAbort.abort();
    }
  });
});
