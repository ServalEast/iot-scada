import { randomUUID } from 'node:crypto';
import {
  buildGatewayTopics,
  gatewayCredentialsResponseSchema,
  gatewayListResponseSchema,
  gatewayResponseSchema,
} from '@iot-scada/shared';
import { eq } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { verifyMqttPassword } from '../src/broker/credentials';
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

describe('Gateways REST API (real PostgreSQL + fake broker)', () => {
  let pool: pg.Pool;
  let db: Database;
  let broker: FakeBroker;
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

  async function addMember(workspaceId: string, userId: string, role: 'Editor' | 'Viewer') {
    await db.insert(schema.member).values({
      id: `member-${randomUUID()}`,
      workspaceId,
      userId,
      role,
    });
  }

  beforeAll(async () => {
    await runMigrations();
    pool = createPool();
    db = createDb(pool);
  });

  beforeEach(async () => {
    broker = createFakeBroker();
    app = createApp({ db, broker });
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

  it('allows Owner and Editor to create, list, inspect, update, rotate, and delete Gateways without leaking plaintext passwords', async () => {
    const owner = await signUp('周站长', 'gw-owner');
    const editor = await signUp('李工', 'gw-editor');
    await addMember(owner.workspace.id, editor.user.id, 'Editor');

    // Owner creates a gateway -> returns one-time plaintext password.
    const createRes = await request(`/api/workspaces/${owner.workspace.id}/gateways`, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({
        name: '三期加药间网关',
        description: '加药间 1 号电控柜 4G DTU',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = gatewayCredentialsResponseSchema.parse(await createRes.json());
    const gwId = created.gateway.id;
    const initialPassword = created.credentials.password;

    expect(created.gateway.name).toBe('三期加药间网关');
    expect(created.gateway.description).toBe('加药间 1 号电控柜 4G DTU');
    expect(created.gateway.aclSyncStatus).toBe('synced');
    expect(created.gateway.credentialState).toBe('active');
    expect(created.credentials.username).toBe(created.gateway.mqttUsername);
    expect(created.credentials.clientId).toBe(created.gateway.mqttClientId);
    expect(created.credentials.topics).toEqual(buildGatewayTopics(owner.workspace.id, gwId));
    expect(initialPassword.length).toBeGreaterThanOrEqual(20);

    // Broker ACL strictly isolates this gateway to its 4 topics.
    expect(
      broker.verifyClientAccess(
        created.gateway.mqttUsername,
        'publishClientSend',
        created.credentials.topics.telemetry,
      ),
    ).toBe(true);
    expect(
      broker.verifyClientAccess(
        created.gateway.mqttUsername,
        'publishClientSend',
        buildGatewayTopics('other-ws', gwId).telemetry,
      ),
    ).toBe(false);

    // Database must NEVER store recoverable plaintext password.
    const [dbRow] = await db.select().from(schema.gateway).where(eq(schema.gateway.id, gwId));
    expect(dbRow?.credentialHash).toBeTruthy();
    expect(dbRow?.credentialHash).not.toContain(initialPassword);
    expect(verifyMqttPassword(initialPassword, dbRow!.credentialHash!)).toBe(true);

    // List and detail responses never contain plaintext password or credentialHash.
    const listRes = await request(`/api/workspaces/${owner.workspace.id}/gateways`, {
      headers: { cookie: editor.cookie },
    });
    expect(listRes.status).toBe(200);
    const listRaw = await listRes.text();
    expect(listRaw).not.toContain(initialPassword);
    expect(listRaw).not.toContain('credentialHash');
    const list = gatewayListResponseSchema.parse(JSON.parse(listRaw));
    expect(list.gateways).toHaveLength(1);
    expect(list.summary).toEqual({
      gatewayOnline: 0,
      gatewayTotal: 1,
      deviceTotal: 0,
      tagTotal: 0,
    });

    const detailRes = await request(`/api/workspaces/${owner.workspace.id}/gateways/${gwId}`, {
      headers: { cookie: editor.cookie },
    });
    expect(detailRes.status).toBe(200);
    const detailRaw = await detailRes.text();
    expect(detailRaw).not.toContain(initialPassword);
    expect(detailRaw).not.toContain('credentialHash');

    // Editor edits name & description without disconnecting broker session.
    broker.disconnectedClients.length = 0;
    const updateRes = await request(`/api/workspaces/${owner.workspace.id}/gateways/${gwId}`, {
      method: 'PATCH',
      headers: jsonHeaders(editor.cookie),
      body: JSON.stringify({ name: '三期加药间主网关', description: '已迁移至 2 号柜' }),
    });
    expect(updateRes.status).toBe(200);
    const updated = gatewayResponseSchema.parse(await updateRes.json());
    expect(updated.gateway.name).toBe('三期加药间主网关');
    expect(updated.gateway.description).toBe('已迁移至 2 号柜');
    expect(broker.disconnectedClients).toHaveLength(0);

    // Editor rotates password -> immediately disconnects and returns new password once.
    const rotateRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gwId}/rotate`,
      {
        method: 'POST',
        headers: jsonHeaders(editor.cookie),
      },
    );
    expect(rotateRes.status).toBe(200);
    const rotated = gatewayCredentialsResponseSchema.parse(await rotateRes.json());
    expect(rotated.credentials.password).not.toBe(initialPassword);
    expect(broker.disconnectedClients).toContain(created.gateway.mqttUsername);

    const [rotatedDbRow] = await db
      .select()
      .from(schema.gateway)
      .where(eq(schema.gateway.id, gwId));
    expect(verifyMqttPassword(rotated.credentials.password, rotatedDbRow!.credentialHash!)).toBe(
      true,
    );
    expect(verifyMqttPassword(initialPassword, rotatedDbRow!.credentialHash!)).toBe(false);

    // Editor deletes gateway -> disconnects, removes broker client/role, removes DB row.
    broker.disconnectedClients.length = 0;
    const deleteRes = await request(`/api/workspaces/${owner.workspace.id}/gateways/${gwId}`, {
      method: 'DELETE',
      headers: jsonHeaders(editor.cookie),
    });
    expect(deleteRes.status).toBe(200);
    expect(await deleteRes.json()).toEqual({ success: true });
    expect(broker.disconnectedClients).toContain(created.gateway.mqttUsername);
    const [deletedDbRow] = await db
      .select()
      .from(schema.gateway)
      .where(eq(schema.gateway.id, gwId));
    expect(deletedDbRow).toBeUndefined();
  });

  it('enforces Viewer read-only access and strict cross-Workspace isolation', async () => {
    const owner = await signUp('空间A Owner', 'gw-iso-owner');
    const viewer = await signUp('空间A Viewer', 'gw-iso-viewer');
    const outsider = await signUp('空间B Owner', 'gw-iso-outsider');
    await addMember(owner.workspace.id, viewer.user.id, 'Viewer');

    const createRes = await request(`/api/workspaces/${owner.workspace.id}/gateways`, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ name: 'A站网关' }),
    });
    expect(createRes.status).toBe(201);
    const gwId = gatewayCredentialsResponseSchema.parse(await createRes.json()).gateway.id;

    // Viewer can read list & detail.
    expect(
      (
        await request(`/api/workspaces/${owner.workspace.id}/gateways`, {
          headers: { cookie: viewer.cookie },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(`/api/workspaces/${owner.workspace.id}/gateways/${gwId}`, {
          headers: { cookie: viewer.cookie },
        })
      ).status,
    ).toBe(200);

    // Viewer receives 403 on all mutations.
    expect(
      (
        await request(`/api/workspaces/${owner.workspace.id}/gateways`, {
          method: 'POST',
          headers: jsonHeaders(viewer.cookie),
          body: JSON.stringify({ name: '非法新建' }),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(`/api/workspaces/${owner.workspace.id}/gateways/${gwId}`, {
          method: 'PATCH',
          headers: jsonHeaders(viewer.cookie),
          body: JSON.stringify({ name: '非法编辑' }),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(`/api/workspaces/${owner.workspace.id}/gateways/${gwId}/rotate`, {
          method: 'POST',
          headers: jsonHeaders(viewer.cookie),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(`/api/workspaces/${owner.workspace.id}/gateways/${gwId}`, {
          method: 'DELETE',
          headers: jsonHeaders(viewer.cookie),
        })
      ).status,
    ).toBe(403);

    // Outsider cannot access Workspace A gateways.
    expect(
      (
        await request(`/api/workspaces/${owner.workspace.id}/gateways`, {
          headers: { cookie: outsider.cookie },
        })
      ).status,
    ).toBe(403);
    // Cross-workspace lookup via Workspace B ID returns 404.
    expect(
      (
        await request(`/api/workspaces/${outsider.workspace.id}/gateways/${gwId}`, {
          headers: { cookie: outsider.cookie },
        })
      ).status,
    ).toBe(404);
  });

  it('supports search by name/username and status filter while keeping KPI summary global to the Workspace', async () => {
    const owner = await signUp('筛选Owner', 'gw-filter');
    const c1 = await request(`/api/workspaces/${owner.workspace.id}/gateways`, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ name: '城东站主采集网关' }),
    });
    const gw1 = gatewayCredentialsResponseSchema.parse(await c1.json()).gateway;

    const c2 = await request(`/api/workspaces/${owner.workspace.id}/gateways`, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ name: '备用排放口网关' }),
    });
    const gw2 = gatewayCredentialsResponseSchema.parse(await c2.json()).gateway;

    await db.update(schema.gateway).set({ online: true }).where(eq(schema.gateway.id, gw1.id));

    // Filter online only -> returns 1 row, summary stays 1 / 2.
    const onlineRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways?status=online`,
      { headers: { cookie: owner.cookie } },
    );
    const onlineBody = gatewayListResponseSchema.parse(await onlineRes.json());
    expect(onlineBody.gateways.map((g) => g.id)).toEqual([gw1.id]);
    expect(onlineBody.summary.gatewayOnline).toBe(1);
    expect(onlineBody.summary.gatewayTotal).toBe(2);

    // Search by MQTT username fragment.
    const searchRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways?q=${encodeURIComponent(gw2.mqttUsername)}`,
      { headers: { cookie: owner.cookie } },
    );
    const searchBody = gatewayListResponseSchema.parse(await searchRes.json());
    expect(searchBody.gateways.map((g) => g.id)).toEqual([gw2.id]);
    expect(searchBody.summary.gatewayTotal).toBe(2);
  });

  it('recovers a needs_rotation Gateway when rotated after a wiped broker volume and rejects create/rotate when broker is disconnected', async () => {
    const owner = await signUp('恢复Owner', 'gw-recover');
    const createRes = await request(`/api/workspaces/${owner.workspace.id}/gateways`, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ name: '待恢复网关' }),
    });
    const gw = gatewayCredentialsResponseSchema.parse(await createRes.json()).gateway;

    // Simulate broker restart with wiped volume -> triggers automatic reconciliation onConnect.
    broker.resetDynSecState();
    broker.simulateDisconnect();

    // While broker is disconnected, create/rotate return 503 instead of issuing broken credentials.
    expect(
      (
        await request(`/api/workspaces/${owner.workspace.id}/gateways`, {
          method: 'POST',
          headers: jsonHeaders(owner.cookie),
          body: JSON.stringify({ name: '断连新建' }),
        })
      ).status,
    ).toBe(503);
    expect(
      (
        await request(`/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/rotate`, {
          method: 'POST',
          headers: jsonHeaders(owner.cookie),
        })
      ).status,
    ).toBe(503);
    expect(
      (
        await request(`/api/workspaces/${owner.workspace.id}/gateways/${gw.id}`, {
          method: 'DELETE',
          headers: jsonHeaders(owner.cookie),
        })
      ).status,
    ).toBe(503);
    const [stillExists] = await db
      .select({ id: schema.gateway.id })
      .from(schema.gateway)
      .where(eq(schema.gateway.id, gw.id));
    expect(stillExists?.id).toBe(gw.id);

    // Broker reconnects -> reconciliation marks non-demo gateway as needs_rotation.
    await broker.simulateConnect();
    const afterReconnectRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}`,
      { headers: { cookie: owner.cookie } },
    );
    const afterReconnect = gatewayResponseSchema.parse(await afterReconnectRes.json());
    expect(afterReconnect.gateway.credentialState).toBe('needs_rotation');
    expect(afterReconnect.gateway.aclSyncStatus).toBe('needs_rotation');

    // Rotate recovers the broker client/role and restores active/synced state.
    const rotateRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/rotate`,
      {
        method: 'POST',
        headers: jsonHeaders(owner.cookie),
      },
    );
    expect(rotateRes.status).toBe(200);
    const recovered = gatewayCredentialsResponseSchema.parse(await rotateRes.json());
    expect(recovered.gateway.credentialState).toBe('active');
    expect(recovered.gateway.aclSyncStatus).toBe('synced');
    expect(
      broker.verifyClientAccess(
        gw.mqttUsername,
        'publishClientSend',
        recovered.credentials.topics.telemetry,
      ),
    ).toBe(true);
  });
});
