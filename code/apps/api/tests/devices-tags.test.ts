import { randomUUID } from 'node:crypto';
import {
  buildGatewayRoleName,
  deviceDetailResponseSchema,
  deviceListResponseSchema,
  deviceResponseSchema,
  gatewayCredentialsResponseSchema,
  gatewayDetailResponseSchema,
  gatewayListResponseSchema,
  tagListResponseSchema,
  tagResponseSchema,
} from '@iot-scada/shared';
import { eq } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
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

describe('Devices, Tags & Gateway detail REST API (real TimescaleDB + fake broker)', () => {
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

  async function createGateway(workspaceId: string, cookie: string, name: string) {
    const res = await request(`/api/workspaces/${workspaceId}/gateways`, {
      method: 'POST',
      headers: jsonHeaders(cookie),
      body: JSON.stringify({ name }),
    });
    expect(res.status).toBe(201);
    return gatewayCredentialsResponseSchema.parse(await res.json()).gateway;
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

  it('supports Device and Tag CRUD, updates real GatewayStatsProvider counts, and enriches Gateway detail', async () => {
    const owner = await signUp('周站长', 'dt-owner');
    const editor = await signUp('李工', 'dt-editor');
    await addMember(owner.workspace.id, editor.user.id, 'Editor');

    const gw = await createGateway(owner.workspace.id, owner.cookie, '城东站主采集网关');

    // Create two devices under the gateway.
    const createDev1Res = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices`,
      {
        method: 'POST',
        headers: jsonHeaders(owner.cookie),
        body: JSON.stringify({
          name: '进水提升泵房',
          key: 'inlet_pump_house',
          description: '进水流量、液位、1# 提升泵启停与状态',
        }),
      },
    );
    expect(createDev1Res.status).toBe(201);
    const dev1 = deviceResponseSchema.parse(await createDev1Res.json()).device;
    expect(dev1.tagCount).toBe(0);
    expect(dev1.writableTagCount).toBe(0);

    const createDev2Res = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices`,
      {
        method: 'POST',
        headers: jsonHeaders(editor.cookie),
        body: JSON.stringify({
          name: '生化曝气池',
          key: 'aeration_basin',
          description: '溶解氧 DO、鼓风机频率设定',
        }),
      },
    );
    expect(createDev2Res.status).toBe(201);
    const dev2 = deviceResponseSchema.parse(await createDev2Res.json()).device;

    // Duplicate device key in same gateway is rejected with 409.
    const dupDevRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices`,
      {
        method: 'POST',
        headers: jsonHeaders(owner.cookie),
        body: JSON.stringify({
          name: '重复泵房',
          key: 'inlet_pump_house',
        }),
      },
    );
    expect(dupDevRes.status).toBe(409);

    // Create Tags across both devices.
    const createTag1Res = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev1.id}/tags`,
      {
        method: 'POST',
        headers: jsonHeaders(owner.cookie),
        body: JSON.stringify({
          key: 'inlet_flow',
          name: '进水流量',
          dataType: 'number',
          accessMode: 'ro',
          unit: 'm³/h',
          min: 0,
          max: 500,
        }),
      },
    );
    expect(createTag1Res.status).toBe(201);
    const tag1 = tagResponseSchema.parse(await createTag1Res.json()).tag;
    expect(tag1.min).toBe(0);
    expect(tag1.max).toBe(500);

    const createTag2Res = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev1.id}/tags`,
      {
        method: 'POST',
        headers: jsonHeaders(editor.cookie),
        body: JSON.stringify({
          key: 'inlet_pump_on',
          name: '1# 提升泵开关',
          dataType: 'boolean',
          accessMode: 'rw',
        }),
      },
    );
    expect(createTag2Res.status).toBe(201);
    const tag2 = tagResponseSchema.parse(await createTag2Res.json()).tag;
    expect(tag2.accessMode).toBe('rw');

    const createTag3Res = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev2.id}/tags`,
      {
        method: 'POST',
        headers: jsonHeaders(editor.cookie),
        body: JSON.stringify({
          key: 'blower_freq_sp',
          name: '鼓风机频率设定',
          dataType: 'number',
          accessMode: 'rw',
          unit: 'Hz',
          min: 0,
          max: 50,
        }),
      },
    );
    expect(createTag3Res.status).toBe(201);

    // Duplicate tag key across sibling Devices within the SAME Gateway is rejected with 409!
    const dupTagAcrossDevicesRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev2.id}/tags`,
      {
        method: 'POST',
        headers: jsonHeaders(owner.cookie),
        body: JSON.stringify({
          key: 'inlet_flow',
          name: '跨设备重名点位',
          dataType: 'number',
          accessMode: 'ro',
        }),
      },
    );
    expect(dupTagAcrossDevicesRes.status).toBe(409);

    // Gateway list KPI summary reflects real Device and Tag totals.
    const listRes = await request(`/api/workspaces/${owner.workspace.id}/gateways`, {
      headers: { cookie: owner.cookie },
    });
    expect(listRes.status).toBe(200);
    const list = gatewayListResponseSchema.parse(await listRes.json());
    expect(list.summary).toEqual({
      gatewayOnline: 0,
      gatewayTotal: 1,
      deviceTotal: 2,
      tagTotal: 3,
    });
    expect(list.gateways[0]?.deviceCount).toBe(2);

    // Enriched Gateway detail returns broker info, ACL role name, sample payload, and devices with counts.
    const gwDetailRes = await request(`/api/workspaces/${owner.workspace.id}/gateways/${gw.id}`, {
      headers: { cookie: owner.cookie },
    });
    expect(gwDetailRes.status).toBe(200);
    const gwDetail = gatewayDetailResponseSchema.parse(await gwDetailRes.json());
    expect(gwDetail.aclRoleName).toBe(buildGatewayRoleName(owner.workspace.id, gw.id));
    expect(gwDetail.broker.port).toBeGreaterThan(0);
    expect(Object.keys(gwDetail.samplePayload.values).length).toBeGreaterThan(0);
    expect(gwDetail.devices).toHaveLength(2);
    expect(gwDetail.devices.find((d) => d.id === dev1.id)).toMatchObject({
      tagCount: 2,
      writableTagCount: 1,
    });
    expect(gwDetail.devices.find((d) => d.id === dev2.id)).toMatchObject({
      tagCount: 1,
      writableTagCount: 1,
    });

    // Update Device.
    const patchDevRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev1.id}`,
      {
        method: 'PATCH',
        headers: jsonHeaders(editor.cookie),
        body: JSON.stringify({
          name: '一号进水提升泵房',
          key: 'inlet_pump_house',
          description: '已更新备注',
        }),
      },
    );
    expect(patchDevRes.status).toBe(200);
    expect(deviceResponseSchema.parse(await patchDevRes.json()).device.name).toBe(
      '一号进水提升泵房',
    );

    // Device detail returns gateway + device + tags.
    const devDetailRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev1.id}`,
      { headers: { cookie: owner.cookie } },
    );
    expect(devDetailRes.status).toBe(200);
    const devDetail = deviceDetailResponseSchema.parse(await devDetailRes.json());
    expect(devDetail.gateway.id).toBe(gw.id);
    expect(devDetail.device.name).toBe('一号进水提升泵房');
    expect(devDetail.tags).toHaveLength(2);

    // Update Tag.
    const patchTagRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev1.id}/tags/${tag1.id}`,
      {
        method: 'PATCH',
        headers: jsonHeaders(editor.cookie),
        body: JSON.stringify({
          key: 'inlet_flow',
          name: '进水瞬时流量',
          dataType: 'number',
          accessMode: 'ro',
          unit: 'm³/h',
          min: 0,
          max: 800,
        }),
      },
    );
    expect(patchTagRes.status).toBe(200);
    const updatedTag = tagResponseSchema.parse(await patchTagRes.json()).tag;
    expect(updatedTag.name).toBe('进水瞬时流量');
    expect(updatedTag.max).toBe(800);

    // List devices and tags directly.
    const devListRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices`,
      { headers: { cookie: owner.cookie } },
    );
    expect(deviceListResponseSchema.parse(await devListRes.json()).devices).toHaveLength(2);

    const tagListRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev1.id}/tags`,
      { headers: { cookie: owner.cookie } },
    );
    expect(tagListResponseSchema.parse(await tagListRes.json()).tags).toHaveLength(2);

    // Delete single Tag.
    const delTagRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev1.id}/tags/${tag2.id}`,
      { method: 'DELETE', headers: jsonHeaders(editor.cookie) },
    );
    expect(delTagRes.status).toBe(200);

    // Delete Device cascades to its remaining Tags.
    const delDevRes = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev1.id}`,
      { method: 'DELETE', headers: jsonHeaders(editor.cookie) },
    );
    expect(delDevRes.status).toBe(200);
    const remainingDev1Tags = await db
      .select()
      .from(schema.tag)
      .where(eq(schema.tag.deviceId, dev1.id));
    expect(remainingDev1Tags).toHaveLength(0);

    // Delete Gateway cascades to dev2 and its Tags.
    const delGwRes = await request(`/api/workspaces/${owner.workspace.id}/gateways/${gw.id}`, {
      method: 'DELETE',
      headers: jsonHeaders(owner.cookie),
    });
    expect(delGwRes.status).toBe(200);
    const remainingGwDevices = await db
      .select()
      .from(schema.device)
      .where(eq(schema.device.gatewayId, gw.id));
    const remainingGwTags = await db
      .select()
      .from(schema.tag)
      .where(eq(schema.tag.gatewayId, gw.id));
    expect(remainingGwDevices).toHaveLength(0);
    expect(remainingGwTags).toHaveLength(0);
  });

  it('validates Tag numeric bounds at both API and database levels and allows identical keys across different Gateways', async () => {
    const owner = await signUp('校验Owner', 'dt-val');
    const gw1 = await createGateway(owner.workspace.id, owner.cookie, '网关1');
    const gw2 = await createGateway(owner.workspace.id, owner.cookie, '网关2');

    const dev1 = deviceResponseSchema.parse(
      await (
        await request(`/api/workspaces/${owner.workspace.id}/gateways/${gw1.id}/devices`, {
          method: 'POST',
          headers: jsonHeaders(owner.cookie),
          body: JSON.stringify({ name: '泵房1', key: 'pump_house' }),
        })
      ).json(),
    ).device;

    const dev2Res = await request(
      `/api/workspaces/${owner.workspace.id}/gateways/${gw2.id}/devices`,
      {
        method: 'POST',
        headers: jsonHeaders(owner.cookie),
        body: JSON.stringify({ name: '泵房2', key: 'pump_house' }),
      },
    );
    expect(dev2Res.status).toBe(201);
    const dev2 = deviceResponseSchema.parse(await dev2Res.json()).device;

    // API rejects min > max and bounds on non-numeric tags.
    expect(
      (
        await request(
          `/api/workspaces/${owner.workspace.id}/gateways/${gw1.id}/devices/${dev1.id}/tags`,
          {
            method: 'POST',
            headers: jsonHeaders(owner.cookie),
            body: JSON.stringify({
              key: 'bad_range',
              name: '错误范围',
              dataType: 'number',
              accessMode: 'ro',
              min: 100,
              max: 10,
            }),
          },
        )
      ).status,
    ).toBe(400);

    expect(
      (
        await request(
          `/api/workspaces/${owner.workspace.id}/gateways/${gw1.id}/devices/${dev1.id}/tags`,
          {
            method: 'POST',
            headers: jsonHeaders(owner.cookie),
            body: JSON.stringify({
              key: 'bad_bool',
              name: '错误布尔范围',
              dataType: 'boolean',
              accessMode: 'ro',
              min: 0,
            }),
          },
        )
      ).status,
    ).toBe(400);

    // Same tag key in different Gateways is allowed.
    expect(
      (
        await request(
          `/api/workspaces/${owner.workspace.id}/gateways/${gw1.id}/devices/${dev1.id}/tags`,
          {
            method: 'POST',
            headers: jsonHeaders(owner.cookie),
            body: JSON.stringify({
              key: 'inlet_flow',
              name: '进水流量',
              dataType: 'number',
              accessMode: 'ro',
            }),
          },
        )
      ).status,
    ).toBe(201);

    expect(
      (
        await request(
          `/api/workspaces/${owner.workspace.id}/gateways/${gw2.id}/devices/${dev2.id}/tags`,
          {
            method: 'POST',
            headers: jsonHeaders(owner.cookie),
            body: JSON.stringify({
              key: 'inlet_flow',
              name: '进水流量',
              dataType: 'number',
              accessMode: 'ro',
            }),
          },
        )
      ).status,
    ).toBe(201);

    // Database check constraint rejects min > max even if bypassing API.
    await expect(
      db.insert(schema.tag).values({
        id: `tag-${randomUUID()}`,
        workspaceId: owner.workspace.id,
        gatewayId: gw1.id,
        deviceId: dev1.id,
        key: 'db_bad_bounds',
        name: 'DB bad',
        dataType: 'number',
        accessMode: 'ro',
        min: 10,
        max: 5,
      }),
    ).rejects.toThrow();

    await expect(
      db.insert(schema.tag).values({
        id: `tag-${randomUUID()}`,
        workspaceId: owner.workspace.id,
        gatewayId: gw1.id,
        deviceId: dev1.id,
        key: 'db_bad_type_bounds',
        name: 'DB bad bool',
        dataType: 'boolean',
        accessMode: 'ro',
        min: 0,
      }),
    ).rejects.toThrow();
  });

  it('enforces Viewer read-only access and strict cross-Workspace isolation', async () => {
    const owner = await signUp('隔离Owner', 'dt-iso-owner');
    const viewer = await signUp('隔离Viewer', 'dt-iso-viewer');
    const outsider = await signUp('外部Owner', 'dt-iso-outsider');
    await addMember(owner.workspace.id, viewer.user.id, 'Viewer');

    const gw = await createGateway(owner.workspace.id, owner.cookie, 'A站网关');
    const dev = deviceResponseSchema.parse(
      await (
        await request(`/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices`, {
          method: 'POST',
          headers: jsonHeaders(owner.cookie),
          body: JSON.stringify({ name: '泵房', key: 'pump_house' }),
        })
      ).json(),
    ).device;
    const tag = tagResponseSchema.parse(
      await (
        await request(
          `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev.id}/tags`,
          {
            method: 'POST',
            headers: jsonHeaders(owner.cookie),
            body: JSON.stringify({
              key: 'inlet_flow',
              name: '进水流量',
              dataType: 'number',
              accessMode: 'ro',
            }),
          },
        )
      ).json(),
    ).tag;

    // Viewer can read everything.
    expect(
      (
        await request(`/api/workspaces/${owner.workspace.id}/gateways/${gw.id}`, {
          headers: { cookie: viewer.cookie },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(`/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices`, {
          headers: { cookie: viewer.cookie },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(`/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev.id}`, {
          headers: { cookie: viewer.cookie },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(
          `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev.id}/tags`,
          { headers: { cookie: viewer.cookie } },
        )
      ).status,
    ).toBe(200);

    // Viewer gets 403 on all Device and Tag mutations.
    expect(
      (
        await request(`/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices`, {
          method: 'POST',
          headers: jsonHeaders(viewer.cookie),
          body: JSON.stringify({ name: '非法', key: 'illegal_dev' }),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(`/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev.id}`, {
          method: 'PATCH',
          headers: jsonHeaders(viewer.cookie),
          body: JSON.stringify({ name: '非法改', key: 'pump_house' }),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(`/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev.id}`, {
          method: 'DELETE',
          headers: jsonHeaders(viewer.cookie),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(
          `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev.id}/tags`,
          {
            method: 'POST',
            headers: jsonHeaders(viewer.cookie),
            body: JSON.stringify({
              key: 'illegal_tag',
              name: '非法点位',
              dataType: 'number',
              accessMode: 'ro',
            }),
          },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await request(
          `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev.id}/tags/${tag.id}`,
          {
            method: 'PATCH',
            headers: jsonHeaders(viewer.cookie),
            body: JSON.stringify({
              key: 'inlet_flow',
              name: '非法改点位',
              dataType: 'number',
              accessMode: 'ro',
            }),
          },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await request(
          `/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices/${dev.id}/tags/${tag.id}`,
          {
            method: 'DELETE',
            headers: jsonHeaders(viewer.cookie),
          },
        )
      ).status,
    ).toBe(403);

    // Outsider gets 403 accessing Workspace A, and 404 querying A's IDs under Workspace B.
    expect(
      (
        await request(`/api/workspaces/${owner.workspace.id}/gateways/${gw.id}/devices`, {
          headers: { cookie: outsider.cookie },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(`/api/workspaces/${outsider.workspace.id}/gateways/${gw.id}/devices`, {
          headers: { cookie: outsider.cookie },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(
          `/api/workspaces/${outsider.workspace.id}/gateways/${gw.id}/devices/${dev.id}/tags`,
          { headers: { cookie: outsider.cookie } },
        )
      ).status,
    ).toBe(404);
  });
});
