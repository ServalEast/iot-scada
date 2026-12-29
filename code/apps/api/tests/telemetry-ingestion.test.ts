import { randomUUID } from 'node:crypto';
import {
  deviceDetailResponseSchema,
  deviceLatestTelemetryResponseSchema,
  deviceListResponseSchema,
  gatewayCredentialsResponseSchema,
  gatewayListResponseSchema,
  tagResponseSchema,
  tagTelemetryHistoryResponseSchema,
} from '@iot-scada/shared';
import { eq } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { createFakeBroker, type FakeBroker } from '../src/broker/fake';
import { STATUS_TOPIC_FILTER, TELEMETRY_TOPIC_FILTER } from '../src/broker/telemetry-ingestion';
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

describe('Telemetry ingestion, LWT status & history API (real TimescaleDB + fake broker)', () => {
  let pool: pg.Pool;
  let db: Database;
  let broker: FakeBroker;
  let warningLogs: Array<Record<string, unknown>>;
  let abortController: AbortController;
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
    });
    const runTag = await createTag({
      key: 'blower_run',
      name: '鼓风机运行',
      dataType: 'boolean',
      accessMode: 'rw',
    });
    const modeTag = await createTag({
      key: 'run_mode',
      name: '运行模式',
      dataType: 'string',
      accessMode: 'ro',
    });

    return { gateway, device, doTag, runTag, modeTag };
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
    app = createApp({
      db,
      broker,
      signal: abortController.signal,
      telemetryLogger: {
        warn: (entry) => {
          warningLogs.push(entry);
        },
      },
    });
    await broker.connect();
  });

  afterAll(async () => {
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
    await pool.end();
  });

  it('subscribes to telemetry and status topic wildcards on connect and stops handling after abort', async () => {
    expect(broker.subscriptions.has(TELEMETRY_TOPIC_FILTER)).toBe(true);
    expect(broker.subscriptions.has(STATUS_TOPIC_FILTER)).toBe(true);

    const owner = await signUp('周站长', 'abort-owner');
    const { gateway } = await createFixture(owner.workspace.id, owner.cookie);

    abortController.abort();
    await broker.simulateMessage(gateway.topics.status, JSON.stringify({ online: true }), {
      retain: true,
    });

    const listRes = await request(`/api/workspaces/${owner.workspace.id}/gateways`, {
      headers: { cookie: owner.cookie },
    });
    const list = gatewayListResponseSchema.parse(await listRes.json());
    expect(list.gateways[0]?.online).toBe(false);
  });

  it('persists valid telemetry idempotently, defaults missing ts to UTC, updates lastSeenAt, and drops unknown/mismatched entries with structured warnings', async () => {
    const owner = await signUp('周站长', 'ingest-owner');
    const { gateway, device, doTag, runTag, modeTag } = await createFixture(
      owner.workspace.id,
      owner.cookie,
    );

    const ts1 = new Date(Date.now() - 60_000).toISOString();
    await broker.simulateMessage(
      gateway.topics.telemetry,
      JSON.stringify({
        ts: ts1,
        values: {
          do_level: 2.42,
          blower_run: true,
          run_mode: 'auto',
          unregistered_tag: 999,
          // Type mismatch: string sent for numeric tag
        },
      }),
    );

    // Duplicate message with same ts should be idempotent (no error, no duplicate rows)
    await broker.simulateMessage(
      gateway.topics.telemetry,
      JSON.stringify({
        ts: ts1,
        values: { do_level: 9.99 },
      }),
    );

    // Type mismatches + omitted ts (server fills UTC time)
    await broker.simulateMessage(
      gateway.topics.telemetry,
      JSON.stringify({
        values: {
          do_level: 'not-a-number',
          blower_run: 1,
          run_mode: false,
        },
      }),
    );

    // Second valid point without ts
    await broker.simulateMessage(
      gateway.topics.telemetry,
      JSON.stringify({
        values: {
          do_level: 3.1,
        },
      }),
    );

    // Cross-gateway / unknown topic should be ignored and never create data or Tags
    await broker.simulateMessage(
      `iot/v1/${owner.workspace.id}/gw-nonexistent/telemetry`,
      JSON.stringify({ values: { do_level: 500 } }),
    );
    await broker.simulateMessage(
      `iot/v1/ws-other/${gateway.id}/telemetry`,
      JSON.stringify({ values: { do_level: 500 } }),
    );

    // Verify Gateway lastSeenAt updated
    const gwRes = await request(`/api/workspaces/${owner.workspace.id}/gateways`, {
      headers: { cookie: owner.cookie },
    });
    const gwList = gatewayListResponseSchema.parse(await gwRes.json());
    expect(gwList.gateways[0]?.lastSeenAt).not.toBeNull();

    // Verify Device.lastReportedAt is populated in both list and detail endpoints
    const devicesRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gateway.id}/devices`,
      { headers: { cookie: owner.cookie } },
    );
    expect(devicesRes.status).toBe(200);
    const devicesBody = deviceListResponseSchema.parse(await devicesRes.json());
    expect(devicesBody.devices[0]?.lastReportedAt).not.toBeNull();

    const deviceDetailRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gateway.id}/devices/${device.id}`,
      { headers: { cookie: owner.cookie } },
    );
    expect(deviceDetailRes.status).toBe(200);
    const deviceDetailBody = deviceDetailResponseSchema.parse(await deviceDetailRes.json());
    expect(deviceDetailBody.device.lastReportedAt).toBe(devicesBody.devices[0]?.lastReportedAt);

    // Verify unknown Tag was NOT auto-created
    const tags = await db
      .select({ key: schema.tag.key })
      .from(schema.tag)
      .where(eq(schema.tag.deviceId, device.id));
    expect(tags.map((t) => t.key).sort()).toEqual(['blower_run', 'do_level', 'run_mode']);

    // Verify structured warning logs emitted
    const events = warningLogs.map((l) => l.event);
    expect(events).toContain('telemetry_unknown_tag');
    expect(events).toContain('telemetry_type_mismatch');
    expect(events).toContain('telemetry_unknown_gateway');

    // Verify latest values endpoint
    const latestRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gateway.id}/devices/${device.id}/telemetry/latest`,
      { headers: { cookie: owner.cookie } },
    );
    expect(latestRes.status).toBe(200);
    const latest = deviceLatestTelemetryResponseSchema.parse(await latestRes.json());
    const byKey = new Map(latest.values.map((v) => [v.key, v]));
    expect(byKey.get(doTag.key)?.value).toBe(3.1);
    expect(byKey.get(doTag.key)?.quality).toBe('good');
    expect(byKey.get(doTag.key)?.ts).not.toBeNull();
    expect(byKey.get(runTag.key)?.value).toBe(true);
    expect(byKey.get(modeTag.key)?.value).toBe('auto');

    // Verify idempotency: only 2 rows exist for do_level (ts1 with 2.42, and server-ts with 3.1)
    const historyRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gateway.id}/devices/${device.id}/tags/${doTag.id}/telemetry?range=15m`,
      { headers: { cookie: owner.cookie } },
    );
    expect(historyRes.status).toBe(200);
    const history = tagTelemetryHistoryResponseSchema.parse(await historyRes.json());
    expect(history.stats.count).toBe(2);
    expect(history.stats.min).toBe(2.42);
    expect(history.stats.max).toBe(3.1);
    expect(history.stats.avg).toBeCloseTo(2.76, 4);
    expect(history.samples[0]?.value).toBe(3.1);
    expect(history.samples[1]?.value).toBe(2.42);
  });

  it('flips Gateway online/offline status from retained LWT status messages without overwriting lastSeenAt', async () => {
    const owner = await signUp('周站长', 'lwt-owner');
    const { gateway } = await createFixture(owner.workspace.id, owner.cookie);

    await broker.simulateMessage(gateway.topics.status, JSON.stringify({ online: true }), {
      retain: true,
    });

    const onlineRes = await request(`/api/workspaces/${owner.workspace.id}/gateways`, {
      headers: { cookie: owner.cookie },
    });
    const onlineGw = gatewayListResponseSchema.parse(await onlineRes.json()).gateways[0]!;
    expect(onlineGw.online).toBe(true);
    expect(onlineGw.statusChangedAt).not.toBeNull();
    expect(onlineGw.lastSeenAt).toBeNull();

    const beforeOfflineStatus = onlineGw.statusChangedAt!;
    await new Promise((r) => setTimeout(r, 20));

    await broker.simulateMessage(gateway.topics.status, JSON.stringify({ online: false }), {
      retain: true,
    });

    const offlineRes = await request(`/api/workspaces/${owner.workspace.id}/gateways`, {
      headers: { cookie: owner.cookie },
    });
    const offlineGw = gatewayListResponseSchema.parse(await offlineRes.json()).gateways[0]!;
    expect(offlineGw.online).toBe(false);
    expect(offlineGw.statusChangedAt).not.toBeNull();
    expect(new Date(offlineGw.statusChangedAt!).getTime()).toBeGreaterThan(
      new Date(beforeOfflineStatus).getTime(),
    );
    expect(offlineGw.lastSeenAt).toBeNull();

    // Invalid status payload should be ignored with warning
    await broker.simulateMessage(gateway.topics.status, JSON.stringify({ online: 'yes' }), {
      retain: true,
    });
    expect(warningLogs.some((l) => l.event === 'status_invalid_payload')).toBe(true);
  });

  it('scopes history queries by 15m/1h/6h/24h ranges and enforces Workspace isolation', async () => {
    const ownerA = await signUp('周站长', 'hist-a');
    const ownerB = await signUp('李站长', 'hist-b');
    const { gateway, device, doTag, runTag } = await createFixture(
      ownerA.workspace.id,
      ownerA.cookie,
    );

    const now = Date.now();
    const points = [
      { ts: new Date(now - 5 * 60_000).toISOString(), value: 2.0 }, // within 15m
      { ts: new Date(now - 30 * 60_000).toISOString(), value: 4.0 }, // within 1h
      { ts: new Date(now - 3 * 3600_000).toISOString(), value: 6.0 }, // within 6h
      { ts: new Date(now - 12 * 3600_000).toISOString(), value: 8.0 }, // within 24h
      { ts: new Date(now - 30 * 3600_000).toISOString(), value: 100.0 }, // outside 24h
    ];

    for (const p of points) {
      await broker.simulateMessage(
        gateway.topics.telemetry,
        JSON.stringify({ ts: p.ts, values: { do_level: p.value, blower_run: true } }),
      );
    }

    const fetchRange = async (range: '15m' | '1h' | '6h' | '24h') => {
      const res = await request(
        `/api/workspaces/${ownerA.workspace.id}/gateways/${gateway.id}/devices/${device.id}/tags/${doTag.id}/telemetry?range=${range}`,
        { headers: { cookie: ownerA.cookie } },
      );
      expect(res.status).toBe(200);
      return tagTelemetryHistoryResponseSchema.parse(await res.json());
    };

    const r15 = await fetchRange('15m');
    expect(r15.stats).toEqual({ count: 1, min: 2, avg: 2, max: 2 });

    const r1h = await fetchRange('1h');
    expect(r1h.stats).toEqual({ count: 2, min: 2, avg: 3, max: 4 });

    const r6h = await fetchRange('6h');
    expect(r6h.stats).toEqual({ count: 3, min: 2, avg: 4, max: 6 });

    const r24h = await fetchRange('24h');
    expect(r24h.stats).toEqual({ count: 4, min: 2, avg: 5, max: 8 });

    // Non-numeric Tag returns null min/avg/max
    const boolRes = await request(
      `/api/workspaces/${ownerA.workspace.id}/gateways/${gateway.id}/devices/${device.id}/tags/${runTag.id}/telemetry?range=1h`,
      { headers: { cookie: ownerA.cookie } },
    );
    expect(boolRes.status).toBe(200);
    const boolHist = tagTelemetryHistoryResponseSchema.parse(await boolRes.json());
    expect(boolHist.stats).toEqual({ count: 2, min: null, avg: null, max: null });

    // Invalid range returns 400
    const badRangeRes = await request(
      `/api/workspaces/${ownerA.workspace.id}/gateways/${gateway.id}/devices/${device.id}/tags/${doTag.id}/telemetry?range=7d`,
      { headers: { cookie: ownerA.cookie } },
    );
    expect(badRangeRes.status).toBe(400);

    // Cross-workspace access rejected with 403
    const crossLatestRes = await request(
      `/api/workspaces/${ownerA.workspace.id}/gateways/${gateway.id}/devices/${device.id}/telemetry/latest`,
      { headers: { cookie: ownerB.cookie } },
    );
    expect(crossLatestRes.status).toBe(403);

    const crossHistRes = await request(
      `/api/workspaces/${ownerA.workspace.id}/gateways/${gateway.id}/devices/${device.id}/tags/${doTag.id}/telemetry?range=1h`,
      { headers: { cookie: ownerB.cookie } },
    );
    expect(crossHistRes.status).toBe(403);
  });
});
