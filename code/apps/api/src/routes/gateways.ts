import { randomUUID } from 'node:crypto';
import {
  buildGatewayRoleName,
  buildGatewayTopics,
  buildSampleTelemetryPayload,
  createGatewaySchema,
  gatewayAclSyncStatusSchema,
  gatewayCredentialStateSchema,
  gatewayStatusFilterSchema,
  tagDataTypeSchema,
  updateGatewaySchema,
  type DeleteGatewayResponse,
  type GatewayCredentialsResponse,
  type GatewayDetailResponse,
  type GatewayListResponse,
  type GatewayResponse,
  type GatewaySummary,
} from '@iot-scada/shared';
import { and, asc, desc, eq } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { validator } from 'hono/validator';
import { z } from 'zod';
import type { Auth } from '../auth';
import {
  generateGatewayMqttPassword,
  generateGatewayMqttUsername,
  hashMqttPassword,
} from '../broker/credentials';
import {
  deleteGatewayFromBroker,
  provisionGatewayOnBroker,
  rotateGatewayPasswordOnBroker,
} from '../broker/dynsec-sync';
import type { MqttBroker } from '../broker/types';
import type { Database } from '../db/client';
import * as schema from '../db/schema';
import { getMqttPublicEndpoint, type MqttPublicEndpoint } from '../env';
import { defaultGatewayStatsProvider, loadGatewayDevicesWithStats } from './devices';

export interface GatewayWorkspaceStats {
  deviceTotal: number;
  tagTotal: number;
  deviceCountsByGateway: ReadonlyMap<string, number>;
}

/**
 * Extension seam for M2-4 (#23): defaults to querying real Device/Tag counts,
 * while remaining injectable for tests.
 */
export type GatewayStatsProvider = (
  db: Database,
  workspaceId: string,
) => Promise<GatewayWorkspaceStats>;

export interface GatewayRouteDependencies {
  db: Database;
  auth: Auth;
  broker?: MqttBroker;
  mqttEndpoint?: MqttPublicEndpoint;
  statsProvider?: GatewayStatsProvider;
}

type AppSession = NonNullable<Awaited<ReturnType<Auth['api']['getSession']>>>;

type GatewayEnv = {
  Variables: {
    session: AppSession;
  };
};

interface GatewayRow {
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
}

const gatewayPublicColumns = {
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
};

const gatewayListQuerySchema = z.object({
  q: z.string().optional(),
  status: gatewayStatusFilterSchema.optional(),
});

function toGatewaySummary(row: GatewayRow, deviceCount: number): GatewaySummary {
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

function canManageGateways(role: string): boolean {
  return role === 'Owner' || role === 'Editor';
}

export function createGatewayRoutes({
  db,
  auth,
  broker,
  mqttEndpoint,
  statsProvider = defaultGatewayStatsProvider,
}: GatewayRouteDependencies) {
  const endpoint = () => mqttEndpoint ?? getMqttPublicEndpoint();

  const requireSession = createMiddleware<GatewayEnv>(async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) {
      return c.json({ error: 'unauthorized', message: '登录状态已失效，请重新登录' }, 401);
    }
    c.set('session', session);
    await next();
  });

  return new Hono<GatewayEnv>()
    .use('*', requireSession)
    .get(
      '/workspaces/:workspaceId/gateways',
      validator('query', (value) => {
        const parsed = gatewayListQuerySchema.safeParse(value);
        return parsed.success ? parsed.data : {};
      }),
      async (c) => {
        const session = c.get('session');
        const workspaceId = c.req.param('workspaceId');
        const resolved = await resolveMembership(db, workspaceId, session.user.id);
        if (resolved.kind !== 'ok') {
          return membershipError(c, resolved.kind);
        }

        const queryParams = c.req.valid('query');
        const query = (queryParams.q ?? '').trim().toLowerCase();
        const statusFilter = queryParams.status ?? 'all';

        const [allRows, stats] = await Promise.all([
          db
            .select(gatewayPublicColumns)
            .from(schema.gateway)
            .where(eq(schema.gateway.workspaceId, workspaceId))
            .orderBy(
              desc(schema.gateway.online),
              asc(schema.gateway.createdAt),
              asc(schema.gateway.id),
            ),
          statsProvider(db, workspaceId),
        ]);

        const gatewayTotal = allRows.length;
        const gatewayOnline = allRows.filter((row) => row.online).length;

        const filteredRows = allRows.filter((row) => {
          if (statusFilter === 'online' && !row.online) {
            return false;
          }
          if (statusFilter === 'offline' && row.online) {
            return false;
          }
          if (query.length > 0) {
            const matchesName = row.name.toLowerCase().includes(query);
            const matchesUsername = row.mqttUsername.toLowerCase().includes(query);
            if (!matchesName && !matchesUsername) {
              return false;
            }
          }
          return true;
        });

        const body: GatewayListResponse = {
          gateways: filteredRows.map((row) =>
            toGatewaySummary(row, stats.deviceCountsByGateway.get(row.id) ?? 0),
          ),
          summary: {
            gatewayOnline,
            gatewayTotal,
            deviceTotal: stats.deviceTotal,
            tagTotal: stats.tagTotal,
          },
        };
        return c.json(body, 200);
      },
    )
    .get('/workspaces/:workspaceId/gateways/:gatewayId', async (c) => {
      const session = c.get('session');
      const workspaceId = c.req.param('workspaceId');
      const gatewayId = c.req.param('gatewayId');
      const resolved = await resolveMembership(db, workspaceId, session.user.id);
      if (resolved.kind !== 'ok') {
        return membershipError(c, resolved.kind);
      }

      const [row] = await db
        .select(gatewayPublicColumns)
        .from(schema.gateway)
        .where(and(eq(schema.gateway.id, gatewayId), eq(schema.gateway.workspaceId, workspaceId)))
        .limit(1);
      if (!row) {
        return c.json({ error: 'gateway_not_found', message: 'Gateway 不存在或已被删除' }, 404);
      }

      const [devices, sampleTagRows] = await Promise.all([
        loadGatewayDevicesWithStats(db, workspaceId, gatewayId),
        db
          .select({
            key: schema.tag.key,
            dataType: schema.tag.dataType,
            min: schema.tag.min,
            max: schema.tag.max,
          })
          .from(schema.tag)
          .where(and(eq(schema.tag.workspaceId, workspaceId), eq(schema.tag.gatewayId, gatewayId)))
          .orderBy(asc(schema.tag.createdAt), asc(schema.tag.id))
          .limit(3),
      ]);

      const samplePayload = buildSampleTelemetryPayload(
        sampleTagRows.map((t) => ({
          key: t.key,
          dataType: tagDataTypeSchema.parse(t.dataType),
          min: t.min,
          max: t.max,
        })),
      );
      const body: GatewayDetailResponse = {
        gateway: toGatewaySummary(row, devices.length),
        broker: endpoint(),
        aclRoleName: buildGatewayRoleName(row.workspaceId, row.id),
        samplePayload,
        devices,
      };
      return c.json(body, 200);
    })
    .post('/workspaces/:workspaceId/gateways', jsonBody(createGatewaySchema), async (c) => {
      const session = c.get('session');
      const workspaceId = c.req.param('workspaceId');
      const resolved = await resolveMembership(db, workspaceId, session.user.id);
      if (resolved.kind !== 'ok') {
        return membershipError(c, resolved.kind);
      }
      if (!canManageGateways(resolved.role)) {
        return c.json({ error: 'forbidden', message: 'Viewer 仅支持只读查看' }, 403);
      }
      if (!broker || !broker.isConnected()) {
        return c.json(
          { error: 'broker_unavailable', message: 'MQTT Broker 当前未连接，请稍后重试' },
          503,
        );
      }

      const input = c.req.valid('json');
      const gatewayId = `gw-${randomUUID()}`;
      const mqttUsername = generateGatewayMqttUsername();
      const mqttClientId = mqttUsername;
      const plaintextPassword = generateGatewayMqttPassword();
      const credentialHash = hashMqttPassword(plaintextPassword);

      try {
        await provisionGatewayOnBroker(broker, {
          workspaceId,
          gatewayId,
          mqttUsername,
          mqttClientId,
          password: plaintextPassword,
        });
      } catch (error) {
        console.error('Failed to provision Gateway in Mosquitto Dynamic Security.', error);
        return c.json(
          { error: 'broker_sync_failed', message: '写入 Mosquitto 动态权限失败，请重试' },
          502,
        );
      }

      let inserted: GatewayRow | undefined;
      try {
        [inserted] = await db
          .insert(schema.gateway)
          .values({
            id: gatewayId,
            workspaceId,
            name: input.name,
            description: input.description ?? null,
            mqttUsername,
            mqttClientId,
            credentialState: 'active',
            credentialHash,
            aclSyncStatus: 'synced',
            isDemo: false,
            online: false,
          })
          .returning(gatewayPublicColumns);
      } catch (error) {
        console.error('Failed to persist Gateway; rolling back broker client/role.', error);
        await deleteGatewayFromBroker(broker, {
          workspaceId,
          gatewayId,
          mqttUsername,
        }).catch(() => undefined);
        return c.json({ error: 'internal_server_error', message: '服务器错误，请稍后重试' }, 500);
      }

      if (!inserted) {
        return c.json({ error: 'internal_server_error', message: '服务器错误，请稍后重试' }, 500);
      }

      const publicEndpoint = endpoint();
      const topics = buildGatewayTopics(workspaceId, gatewayId);
      const body: GatewayCredentialsResponse = {
        gateway: toGatewaySummary(inserted, 0),
        credentials: {
          host: publicEndpoint.host,
          port: publicEndpoint.port,
          clientId: mqttClientId,
          username: mqttUsername,
          password: plaintextPassword,
          topics,
        },
      };
      return c.json(body, 201);
    })
    .patch(
      '/workspaces/:workspaceId/gateways/:gatewayId',
      jsonBody(updateGatewaySchema),
      async (c) => {
        const session = c.get('session');
        const workspaceId = c.req.param('workspaceId');
        const gatewayId = c.req.param('gatewayId');
        const resolved = await resolveMembership(db, workspaceId, session.user.id);
        if (resolved.kind !== 'ok') {
          return membershipError(c, resolved.kind);
        }
        if (!canManageGateways(resolved.role)) {
          return c.json({ error: 'forbidden', message: 'Viewer 仅支持只读查看' }, 403);
        }

        const input = c.req.valid('json');
        const updateSet: {
          name: string;
          description?: string | null;
          updatedAt: Date;
        } = {
          name: input.name,
          updatedAt: new Date(),
        };
        if (input.description !== undefined) {
          updateSet.description = input.description;
        }

        const [updated] = await db
          .update(schema.gateway)
          .set(updateSet)
          .where(and(eq(schema.gateway.id, gatewayId), eq(schema.gateway.workspaceId, workspaceId)))
          .returning(gatewayPublicColumns);
        if (!updated) {
          return c.json({ error: 'gateway_not_found', message: 'Gateway 不存在或已被删除' }, 404);
        }

        const stats = await statsProvider(db, workspaceId);
        const body: GatewayResponse = {
          gateway: toGatewaySummary(updated, stats.deviceCountsByGateway.get(updated.id) ?? 0),
        };
        return c.json(body, 200);
      },
    )
    .post('/workspaces/:workspaceId/gateways/:gatewayId/rotate', async (c) => {
      const session = c.get('session');
      const workspaceId = c.req.param('workspaceId');
      const gatewayId = c.req.param('gatewayId');
      const resolved = await resolveMembership(db, workspaceId, session.user.id);
      if (resolved.kind !== 'ok') {
        return membershipError(c, resolved.kind);
      }
      if (!canManageGateways(resolved.role)) {
        return c.json({ error: 'forbidden', message: 'Viewer 仅支持只读查看' }, 403);
      }
      if (!broker || !broker.isConnected()) {
        return c.json(
          { error: 'broker_unavailable', message: 'MQTT Broker 当前未连接，请稍后重试' },
          503,
        );
      }

      const [existing] = await db
        .select(gatewayPublicColumns)
        .from(schema.gateway)
        .where(and(eq(schema.gateway.id, gatewayId), eq(schema.gateway.workspaceId, workspaceId)))
        .limit(1);
      if (!existing) {
        return c.json({ error: 'gateway_not_found', message: 'Gateway 不存在或已被删除' }, 404);
      }

      const newPassword = generateGatewayMqttPassword();
      const newHash = hashMqttPassword(newPassword);

      try {
        await rotateGatewayPasswordOnBroker(broker, {
          workspaceId,
          gatewayId,
          mqttUsername: existing.mqttUsername,
          mqttClientId: existing.mqttClientId,
          newPassword,
        });
      } catch (error) {
        console.error('Failed to rotate Gateway password in Mosquitto.', error);
        return c.json(
          { error: 'broker_sync_failed', message: '更新 Mosquitto 密码失败，请重试' },
          502,
        );
      }

      const [updated] = await db
        .update(schema.gateway)
        .set({
          credentialHash: newHash,
          credentialState: 'active',
          aclSyncStatus: 'synced',
          updatedAt: new Date(),
        })
        .where(and(eq(schema.gateway.id, gatewayId), eq(schema.gateway.workspaceId, workspaceId)))
        .returning(gatewayPublicColumns);

      if (!updated) {
        return c.json({ error: 'gateway_not_found', message: 'Gateway 不存在或已被删除' }, 404);
      }

      const stats = await statsProvider(db, workspaceId);
      const publicEndpoint = endpoint();
      const body: GatewayCredentialsResponse = {
        gateway: toGatewaySummary(updated, stats.deviceCountsByGateway.get(updated.id) ?? 0),
        credentials: {
          host: publicEndpoint.host,
          port: publicEndpoint.port,
          clientId: updated.mqttClientId,
          username: updated.mqttUsername,
          password: newPassword,
          topics: buildGatewayTopics(workspaceId, gatewayId),
        },
      };
      return c.json(body, 200);
    })
    .delete('/workspaces/:workspaceId/gateways/:gatewayId', async (c) => {
      const session = c.get('session');
      const workspaceId = c.req.param('workspaceId');
      const gatewayId = c.req.param('gatewayId');
      const resolved = await resolveMembership(db, workspaceId, session.user.id);
      if (resolved.kind !== 'ok') {
        return membershipError(c, resolved.kind);
      }
      if (!canManageGateways(resolved.role)) {
        return c.json({ error: 'forbidden', message: 'Viewer 仅支持只读查看' }, 403);
      }

      const [existing] = await db
        .select({
          id: schema.gateway.id,
          mqttUsername: schema.gateway.mqttUsername,
        })
        .from(schema.gateway)
        .where(and(eq(schema.gateway.id, gatewayId), eq(schema.gateway.workspaceId, workspaceId)))
        .limit(1);
      if (!existing) {
        return c.json({ error: 'gateway_not_found', message: 'Gateway 不存在或已被删除' }, 404);
      }

      if (broker && broker.isConnected()) {
        try {
          await deleteGatewayFromBroker(broker, {
            workspaceId,
            gatewayId,
            mqttUsername: existing.mqttUsername,
          });
        } catch (error) {
          console.error('Failed to delete Gateway from Mosquitto Dynamic Security.', error);
          return c.json(
            { error: 'broker_sync_failed', message: '清理 Mosquitto 动态权限失败，请重试' },
            502,
          );
        }
      }

      await db
        .delete(schema.gateway)
        .where(and(eq(schema.gateway.id, gatewayId), eq(schema.gateway.workspaceId, workspaceId)));

      const body: DeleteGatewayResponse = { success: true };
      return c.json(body, 200);
    });
}
