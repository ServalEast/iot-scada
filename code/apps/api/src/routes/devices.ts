import { randomUUID } from 'node:crypto';
import {
  buildGatewayTopics,
  createDeviceSchema,
  createTagSchema,
  gatewayAclSyncStatusSchema,
  gatewayCredentialStateSchema,
  tagAccessModeSchema,
  tagDataTypeSchema,
  updateDeviceSchema,
  updateTagSchema,
  type DeleteDeviceResponse,
  type DeleteTagResponse,
  type DeviceDetailResponse,
  type DeviceListResponse,
  type DeviceResponse,
  type DeviceSummary,
  type GatewaySummary,
  type TagListResponse,
  type TagResponse,
  type TagSummary,
} from '@iot-scada/shared';
import { and, asc, count, eq, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { validator } from 'hono/validator';
import { z } from 'zod';
import type { Auth } from '../auth';
import type { Database } from '../db/client';
import * as schema from '../db/schema';
import type { GatewayWorkspaceStats } from './gateways';

export interface DeviceRouteDependencies {
  db: Database;
  auth: Auth;
}

type AppSession = NonNullable<Awaited<ReturnType<Auth['api']['getSession']>>>;

type DeviceEnv = {
  Variables: {
    session: AppSession;
  };
};

interface DeviceRow {
  id: string;
  workspaceId: string;
  gatewayId: string;
  name: string;
  key: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface TagRow {
  id: string;
  workspaceId: string;
  gatewayId: string;
  deviceId: string;
  key: string;
  name: string;
  dataType: string;
  accessMode: string;
  unit: string | null;
  min: number | null;
  max: number | null;
  createdAt: Date;
  updatedAt: Date;
}

const devicePublicColumns = {
  id: schema.device.id,
  workspaceId: schema.device.workspaceId,
  gatewayId: schema.device.gatewayId,
  name: schema.device.name,
  key: schema.device.key,
  description: schema.device.description,
  createdAt: schema.device.createdAt,
  updatedAt: schema.device.updatedAt,
};

const tagPublicColumns = {
  id: schema.tag.id,
  workspaceId: schema.tag.workspaceId,
  gatewayId: schema.tag.gatewayId,
  deviceId: schema.tag.deviceId,
  key: schema.tag.key,
  name: schema.tag.name,
  dataType: schema.tag.dataType,
  accessMode: schema.tag.accessMode,
  unit: schema.tag.unit,
  min: schema.tag.min,
  max: schema.tag.max,
  createdAt: schema.tag.createdAt,
  updatedAt: schema.tag.updatedAt,
};

export function toDeviceSummary(
  row: DeviceRow,
  tagCount: number,
  writableTagCount: number,
  lastReportedAt: Date | null = null,
): DeviceSummary {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    gatewayId: row.gatewayId,
    name: row.name,
    key: row.key,
    description: row.description,
    tagCount,
    writableTagCount,
    lastReportedAt: lastReportedAt ? lastReportedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toTagSummary(row: TagRow): TagSummary {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    gatewayId: row.gatewayId,
    deviceId: row.deviceId,
    key: row.key,
    name: row.name,
    dataType: tagDataTypeSchema.parse(row.dataType),
    accessMode: tagAccessModeSchema.parse(row.accessMode),
    unit: row.unit,
    min: row.min,
    max: row.max,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function defaultGatewayStatsProvider(
  db: Database,
  workspaceId: string,
): Promise<GatewayWorkspaceStats> {
  const [deviceCountRows, tagTotalRows] = await Promise.all([
    db
      .select({
        gatewayId: schema.device.gatewayId,
        deviceCount: count(schema.device.id),
      })
      .from(schema.device)
      .where(eq(schema.device.workspaceId, workspaceId))
      .groupBy(schema.device.gatewayId),
    db
      .select({ tagTotal: count(schema.tag.id) })
      .from(schema.tag)
      .where(eq(schema.tag.workspaceId, workspaceId)),
  ]);

  const deviceCountsByGateway = new Map<string, number>();
  let deviceTotal = 0;
  for (const row of deviceCountRows) {
    const n = Number(row.deviceCount);
    deviceCountsByGateway.set(row.gatewayId, n);
    deviceTotal += n;
  }

  return {
    deviceTotal,
    tagTotal: Number(tagTotalRows[0]?.tagTotal ?? 0),
    deviceCountsByGateway,
  };
}

export async function loadGatewayDevicesWithStats(
  db: Database,
  workspaceId: string,
  gatewayId: string,
): Promise<DeviceSummary[]> {
  const [devices, tagCounts] = await Promise.all([
    db
      .select(devicePublicColumns)
      .from(schema.device)
      .where(
        and(eq(schema.device.workspaceId, workspaceId), eq(schema.device.gatewayId, gatewayId)),
      )
      .orderBy(asc(schema.device.createdAt), asc(schema.device.id)),
    db
      .select({
        deviceId: schema.tag.deviceId,
        tagCount: count(schema.tag.id),
        writableTagCount: sql<number>`count(*) filter (where ${schema.tag.accessMode} = 'rw')::int`,
      })
      .from(schema.tag)
      .where(and(eq(schema.tag.workspaceId, workspaceId), eq(schema.tag.gatewayId, gatewayId)))
      .groupBy(schema.tag.deviceId),
  ]);

  const statsMap = new Map<string, { tagCount: number; writableTagCount: number }>();
  for (const row of tagCounts) {
    statsMap.set(row.deviceId, {
      tagCount: Number(row.tagCount),
      writableTagCount: Number(row.writableTagCount),
    });
  }

  return devices.map((row) => {
    const stats = statsMap.get(row.id) ?? { tagCount: 0, writableTagCount: 0 };
    return toDeviceSummary(row, stats.tagCount, stats.writableTagCount);
  });
}

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const directCode = (error as { code?: unknown }).code;
  if (directCode === '23505') {
    return true;
  }
  const cause = (error as { cause?: unknown }).cause;
  return (
    typeof cause === 'object' && cause !== null && (cause as { code?: unknown }).code === '23505'
  );
}

function jsonBody<T extends z.ZodType>(zodSchema: T) {
  return validator('json', (value, c) => {
    const parsed = zodSchema.safeParse(value);
    if (!parsed.success) {
      return c.json(
        {
          error: 'validation_error',
          message: parsed.error.issues[0]?.message ?? '输入内容无效，请检查后重试',
        },
        400,
      );
    }
    return parsed.data as z.infer<T>;
  });
}

async function resolveMembership(
  db: Database,
  workspaceId: string,
  userId: string,
): Promise<{ kind: 'ok'; role: string } | { kind: 'workspace_not_found' } | { kind: 'forbidden' }> {
  const [ws] = await db
    .select({ id: schema.workspace.id })
    .from(schema.workspace)
    .where(eq(schema.workspace.id, workspaceId))
    .limit(1);
  if (!ws) {
    return { kind: 'workspace_not_found' };
  }

  const [membership] = await db
    .select({ role: schema.member.role })
    .from(schema.member)
    .where(and(eq(schema.member.workspaceId, workspaceId), eq(schema.member.userId, userId)))
    .limit(1);
  if (!membership) {
    return { kind: 'forbidden' };
  }

  return { kind: 'ok', role: membership.role };
}

function membershipError(c: Context, kind: 'workspace_not_found' | 'forbidden') {
  return kind === 'workspace_not_found'
    ? c.json({ error: 'workspace_not_found', message: 'Workspace 不存在或已被删除' }, 404)
    : c.json({ error: 'forbidden', message: '无权访问此 Workspace' }, 403);
}

function canManageResources(role: string): boolean {
  return role === 'Owner' || role === 'Editor';
}

function toGatewaySummaryFromRow(
  row: {
    id: string;
    workspaceId: string;
    name: string;
    description: string | null;
    mqttUsername: string;
    mqttClientId: string;
    credentialState: string;
    aclSyncStatus: string;
    isDemo: boolean;
    online: boolean;
    lastSeenAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  },
  deviceCount: number,
): GatewaySummary {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    description: row.description,
    mqttUsername: row.mqttUsername,
    mqttClientId: row.mqttClientId,
    credentialState: gatewayCredentialStateSchema.parse(row.credentialState),
    aclSyncStatus: gatewayAclSyncStatusSchema.parse(row.aclSyncStatus),
    isDemo: row.isDemo,
    online: row.online,
    lastSeenAt: row.lastSeenAt ? row.lastSeenAt.toISOString() : null,
    deviceCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    topics: buildGatewayTopics(row.workspaceId, row.id),
  };
}

export function createDeviceRoutes({ db, auth }: DeviceRouteDependencies) {
  const requireSession = createMiddleware<DeviceEnv>(async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) {
      return c.json({ error: 'unauthorized', message: '登录状态已失效，请重新登录' }, 401);
    }
    c.set('session', session);
    await next();
  });

  async function findGateway(workspaceId: string, gatewayId: string) {
    const [gw] = await db
      .select({
        id: schema.gateway.id,
        workspaceId: schema.gateway.workspaceId,
        name: schema.gateway.name,
        description: schema.gateway.description,
        mqttUsername: schema.gateway.mqttUsername,
        mqttClientId: schema.gateway.mqttClientId,
        credentialState: schema.gateway.credentialState,
        aclSyncStatus: schema.gateway.aclSyncStatus,
        isDemo: schema.gateway.isDemo,
        online: schema.gateway.online,
        lastSeenAt: schema.gateway.lastSeenAt,
        createdAt: schema.gateway.createdAt,
        updatedAt: schema.gateway.updatedAt,
      })
      .from(schema.gateway)
      .where(and(eq(schema.gateway.id, gatewayId), eq(schema.gateway.workspaceId, workspaceId)))
      .limit(1);
    return gw ?? null;
  }

  async function findDevice(workspaceId: string, gatewayId: string, deviceId: string) {
    const [dev] = await db
      .select(devicePublicColumns)
      .from(schema.device)
      .where(
        and(
          eq(schema.device.id, deviceId),
          eq(schema.device.gatewayId, gatewayId),
          eq(schema.device.workspaceId, workspaceId),
        ),
      )
      .limit(1);
    return dev ?? null;
  }

  return new Hono<DeviceEnv>()
    .use('*', requireSession)
    .get('/workspaces/:workspaceId/gateways/:gatewayId/devices', async (c) => {
      const session = c.get('session');
      const workspaceId = c.req.param('workspaceId');
      const gatewayId = c.req.param('gatewayId');
      const resolved = await resolveMembership(db, workspaceId, session.user.id);
      if (resolved.kind !== 'ok') {
        return membershipError(c, resolved.kind);
      }
      const gw = await findGateway(workspaceId, gatewayId);
      if (!gw) {
        return c.json({ error: 'gateway_not_found', message: 'Gateway 不存在或已被删除' }, 404);
      }

      const devices = await loadGatewayDevicesWithStats(db, workspaceId, gatewayId);
      const body: DeviceListResponse = { devices };
      return c.json(body, 200);
    })
    .post(
      '/workspaces/:workspaceId/gateways/:gatewayId/devices',
      jsonBody(createDeviceSchema),
      async (c) => {
        const session = c.get('session');
        const workspaceId = c.req.param('workspaceId');
        const gatewayId = c.req.param('gatewayId');
        const resolved = await resolveMembership(db, workspaceId, session.user.id);
        if (resolved.kind !== 'ok') {
          return membershipError(c, resolved.kind);
        }
        if (!canManageResources(resolved.role)) {
          return c.json({ error: 'forbidden', message: 'Viewer 仅支持只读查看' }, 403);
        }
        const gw = await findGateway(workspaceId, gatewayId);
        if (!gw) {
          return c.json({ error: 'gateway_not_found', message: 'Gateway 不存在或已被删除' }, 404);
        }

        const input = c.req.valid('json');
        let inserted: DeviceRow | undefined;
        try {
          [inserted] = await db
            .insert(schema.device)
            .values({
              id: `dev-${randomUUID()}`,
              workspaceId,
              gatewayId,
              name: input.name,
              key: input.key,
              description: input.description ?? null,
            })
            .returning(devicePublicColumns);
        } catch (error) {
          if (isUniqueViolation(error)) {
            return c.json(
              {
                error: 'duplicate_key',
                message: `当前 Gateway 下已存在 Key 为「${input.key}」的 Device`,
              },
              409,
            );
          }
          console.error('Failed to create Device.', error);
          return c.json({ error: 'internal_server_error', message: '服务器错误，请稍后重试' }, 500);
        }

        if (!inserted) {
          return c.json({ error: 'internal_server_error', message: '服务器错误，请稍后重试' }, 500);
        }
        const body: DeviceResponse = { device: toDeviceSummary(inserted, 0, 0) };
        return c.json(body, 201);
      },
    )
    .get('/workspaces/:workspaceId/gateways/:gatewayId/devices/:deviceId', async (c) => {
      const session = c.get('session');
      const workspaceId = c.req.param('workspaceId');
      const gatewayId = c.req.param('gatewayId');
      const deviceId = c.req.param('deviceId');
      const resolved = await resolveMembership(db, workspaceId, session.user.id);
      if (resolved.kind !== 'ok') {
        return membershipError(c, resolved.kind);
      }

      const gw = await findGateway(workspaceId, gatewayId);
      if (!gw) {
        return c.json({ error: 'gateway_not_found', message: 'Gateway 不存在或已被删除' }, 404);
      }
      const dev = await findDevice(workspaceId, gatewayId, deviceId);
      if (!dev) {
        return c.json({ error: 'device_not_found', message: 'Device 不存在或已被删除' }, 404);
      }

      const [tags, deviceCountRows] = await Promise.all([
        db
          .select(tagPublicColumns)
          .from(schema.tag)
          .where(
            and(
              eq(schema.tag.workspaceId, workspaceId),
              eq(schema.tag.gatewayId, gatewayId),
              eq(schema.tag.deviceId, deviceId),
            ),
          )
          .orderBy(asc(schema.tag.createdAt), asc(schema.tag.id)),
        db
          .select({ deviceCount: count(schema.device.id) })
          .from(schema.device)
          .where(
            and(eq(schema.device.workspaceId, workspaceId), eq(schema.device.gatewayId, gatewayId)),
          ),
      ]);

      const tagSummaries = tags.map(toTagSummary);
      const writableTagCount = tagSummaries.filter((t) => t.accessMode === 'rw').length;
      const body: DeviceDetailResponse = {
        gateway: toGatewaySummaryFromRow(gw, Number(deviceCountRows[0]?.deviceCount ?? 0)),
        device: toDeviceSummary(dev, tagSummaries.length, writableTagCount),
        tags: tagSummaries,
      };
      return c.json(body, 200);
    })
    .patch(
      '/workspaces/:workspaceId/gateways/:gatewayId/devices/:deviceId',
      jsonBody(updateDeviceSchema),
      async (c) => {
        const session = c.get('session');
        const workspaceId = c.req.param('workspaceId');
        const gatewayId = c.req.param('gatewayId');
        const deviceId = c.req.param('deviceId');
        const resolved = await resolveMembership(db, workspaceId, session.user.id);
        if (resolved.kind !== 'ok') {
          return membershipError(c, resolved.kind);
        }
        if (!canManageResources(resolved.role)) {
          return c.json({ error: 'forbidden', message: 'Viewer 仅支持只读查看' }, 403);
        }

        const input = c.req.valid('json');
        const updateSet: {
          name: string;
          key: string;
          description?: string | null;
          updatedAt: Date;
        } = {
          name: input.name,
          key: input.key,
          updatedAt: new Date(),
        };
        if (input.description !== undefined) {
          updateSet.description = input.description;
        }

        let updated: DeviceRow | undefined;
        try {
          [updated] = await db
            .update(schema.device)
            .set(updateSet)
            .where(
              and(
                eq(schema.device.id, deviceId),
                eq(schema.device.gatewayId, gatewayId),
                eq(schema.device.workspaceId, workspaceId),
              ),
            )
            .returning(devicePublicColumns);
        } catch (error) {
          if (isUniqueViolation(error)) {
            return c.json(
              {
                error: 'duplicate_key',
                message: `当前 Gateway 下已存在 Key 为「${input.key}」的 Device`,
              },
              409,
            );
          }
          console.error('Failed to update Device.', error);
          return c.json({ error: 'internal_server_error', message: '服务器错误，请稍后重试' }, 500);
        }

        if (!updated) {
          return c.json({ error: 'device_not_found', message: 'Device 不存在或已被删除' }, 404);
        }

        const [tagStat] = await db
          .select({
            tagCount: count(schema.tag.id),
            writableTagCount: sql<number>`count(*) filter (where ${schema.tag.accessMode} = 'rw')::int`,
          })
          .from(schema.tag)
          .where(and(eq(schema.tag.workspaceId, workspaceId), eq(schema.tag.deviceId, deviceId)));

        const body: DeviceResponse = {
          device: toDeviceSummary(
            updated,
            Number(tagStat?.tagCount ?? 0),
            Number(tagStat?.writableTagCount ?? 0),
          ),
        };
        return c.json(body, 200);
      },
    )
    .delete('/workspaces/:workspaceId/gateways/:gatewayId/devices/:deviceId', async (c) => {
      const session = c.get('session');
      const workspaceId = c.req.param('workspaceId');
      const gatewayId = c.req.param('gatewayId');
      const deviceId = c.req.param('deviceId');
      const resolved = await resolveMembership(db, workspaceId, session.user.id);
      if (resolved.kind !== 'ok') {
        return membershipError(c, resolved.kind);
      }
      if (!canManageResources(resolved.role)) {
        return c.json({ error: 'forbidden', message: 'Viewer 仅支持只读查看' }, 403);
      }

      const [deleted] = await db
        .delete(schema.device)
        .where(
          and(
            eq(schema.device.id, deviceId),
            eq(schema.device.gatewayId, gatewayId),
            eq(schema.device.workspaceId, workspaceId),
          ),
        )
        .returning({ id: schema.device.id });
      if (!deleted) {
        return c.json({ error: 'device_not_found', message: 'Device 不存在或已被删除' }, 404);
      }

      const body: DeleteDeviceResponse = { success: true };
      return c.json(body, 200);
    })
    .get('/workspaces/:workspaceId/gateways/:gatewayId/devices/:deviceId/tags', async (c) => {
      const session = c.get('session');
      const workspaceId = c.req.param('workspaceId');
      const gatewayId = c.req.param('gatewayId');
      const deviceId = c.req.param('deviceId');
      const resolved = await resolveMembership(db, workspaceId, session.user.id);
      if (resolved.kind !== 'ok') {
        return membershipError(c, resolved.kind);
      }

      const dev = await findDevice(workspaceId, gatewayId, deviceId);
      if (!dev) {
        return c.json({ error: 'device_not_found', message: 'Device 不存在或已被删除' }, 404);
      }

      const rows = await db
        .select(tagPublicColumns)
        .from(schema.tag)
        .where(
          and(
            eq(schema.tag.workspaceId, workspaceId),
            eq(schema.tag.gatewayId, gatewayId),
            eq(schema.tag.deviceId, deviceId),
          ),
        )
        .orderBy(asc(schema.tag.createdAt), asc(schema.tag.id));

      const body: TagListResponse = { tags: rows.map(toTagSummary) };
      return c.json(body, 200);
    })
    .post(
      '/workspaces/:workspaceId/gateways/:gatewayId/devices/:deviceId/tags',
      jsonBody(createTagSchema),
      async (c) => {
        const session = c.get('session');
        const workspaceId = c.req.param('workspaceId');
        const gatewayId = c.req.param('gatewayId');
        const deviceId = c.req.param('deviceId');
        const resolved = await resolveMembership(db, workspaceId, session.user.id);
        if (resolved.kind !== 'ok') {
          return membershipError(c, resolved.kind);
        }
        if (!canManageResources(resolved.role)) {
          return c.json({ error: 'forbidden', message: 'Viewer 仅支持只读查看' }, 403);
        }

        const dev = await findDevice(workspaceId, gatewayId, deviceId);
        if (!dev) {
          return c.json({ error: 'device_not_found', message: 'Device 不存在或已被删除' }, 404);
        }

        const input = c.req.valid('json');
        let inserted: TagRow | undefined;
        try {
          [inserted] = await db
            .insert(schema.tag)
            .values({
              id: `tag-${randomUUID()}`,
              workspaceId,
              gatewayId,
              deviceId,
              key: input.key,
              name: input.name,
              dataType: input.dataType,
              accessMode: input.accessMode,
              unit: input.unit ?? null,
              min: input.dataType === 'number' ? (input.min ?? null) : null,
              max: input.dataType === 'number' ? (input.max ?? null) : null,
            })
            .returning(tagPublicColumns);
        } catch (error) {
          if (isUniqueViolation(error)) {
            return c.json(
              {
                error: 'duplicate_key',
                message: `当前 Gateway 遥测命名空间下已存在 Key 为「${input.key}」的 Tag`,
              },
              409,
            );
          }
          console.error('Failed to create Tag.', error);
          return c.json({ error: 'internal_server_error', message: '服务器错误，请稍后重试' }, 500);
        }

        if (!inserted) {
          return c.json({ error: 'internal_server_error', message: '服务器错误，请稍后重试' }, 500);
        }
        const body: TagResponse = { tag: toTagSummary(inserted) };
        return c.json(body, 201);
      },
    )
    .patch(
      '/workspaces/:workspaceId/gateways/:gatewayId/devices/:deviceId/tags/:tagId',
      jsonBody(updateTagSchema),
      async (c) => {
        const session = c.get('session');
        const workspaceId = c.req.param('workspaceId');
        const gatewayId = c.req.param('gatewayId');
        const deviceId = c.req.param('deviceId');
        const tagId = c.req.param('tagId');
        const resolved = await resolveMembership(db, workspaceId, session.user.id);
        if (resolved.kind !== 'ok') {
          return membershipError(c, resolved.kind);
        }
        if (!canManageResources(resolved.role)) {
          return c.json({ error: 'forbidden', message: 'Viewer 仅支持只读查看' }, 403);
        }

        const input = c.req.valid('json');
        const updateSet: {
          key: string;
          name: string;
          dataType: string;
          accessMode: string;
          unit?: string | null;
          min: number | null;
          max: number | null;
          updatedAt: Date;
        } = {
          key: input.key,
          name: input.name,
          dataType: input.dataType,
          accessMode: input.accessMode,
          min: input.dataType === 'number' ? (input.min ?? null) : null,
          max: input.dataType === 'number' ? (input.max ?? null) : null,
          updatedAt: new Date(),
        };
        if (input.unit !== undefined) {
          updateSet.unit = input.unit;
        }

        let updated: TagRow | undefined;
        try {
          [updated] = await db
            .update(schema.tag)
            .set(updateSet)
            .where(
              and(
                eq(schema.tag.id, tagId),
                eq(schema.tag.deviceId, deviceId),
                eq(schema.tag.gatewayId, gatewayId),
                eq(schema.tag.workspaceId, workspaceId),
              ),
            )
            .returning(tagPublicColumns);
        } catch (error) {
          if (isUniqueViolation(error)) {
            return c.json(
              {
                error: 'duplicate_key',
                message: `当前 Gateway 遥测命名空间下已存在 Key 为「${input.key}」的 Tag`,
              },
              409,
            );
          }
          console.error('Failed to update Tag.', error);
          return c.json({ error: 'internal_server_error', message: '服务器错误，请稍后重试' }, 500);
        }

        if (!updated) {
          return c.json({ error: 'tag_not_found', message: 'Tag 不存在或已被删除' }, 404);
        }

        const body: TagResponse = { tag: toTagSummary(updated) };
        return c.json(body, 200);
      },
    )
    .delete(
      '/workspaces/:workspaceId/gateways/:gatewayId/devices/:deviceId/tags/:tagId',
      async (c) => {
        const session = c.get('session');
        const workspaceId = c.req.param('workspaceId');
        const gatewayId = c.req.param('gatewayId');
        const deviceId = c.req.param('deviceId');
        const tagId = c.req.param('tagId');
        const resolved = await resolveMembership(db, workspaceId, session.user.id);
        if (resolved.kind !== 'ok') {
          return membershipError(c, resolved.kind);
        }
        if (!canManageResources(resolved.role)) {
          return c.json({ error: 'forbidden', message: 'Viewer 仅支持只读查看' }, 403);
        }

        const [deleted] = await db
          .delete(schema.tag)
          .where(
            and(
              eq(schema.tag.id, tagId),
              eq(schema.tag.deviceId, deviceId),
              eq(schema.tag.gatewayId, gatewayId),
              eq(schema.tag.workspaceId, workspaceId),
            ),
          )
          .returning({ id: schema.tag.id });
        if (!deleted) {
          return c.json({ error: 'tag_not_found', message: 'Tag 不存在或已被删除' }, 404);
        }

        const body: DeleteTagResponse = { success: true };
        return c.json(body, 200);
      },
    );
}
