import { randomUUID } from 'node:crypto';
import {
  COMMAND_TIMEOUT_MS,
  buildGatewayTopics,
  commandStatusSchema,
  dispatchCommandSchema,
  tagDataTypeSchema,
  type CommandListResponse,
  type CommandMqttPayload,
  type CommandResponse,
  type CommandSummary,
  type CommandValue,
  type TagDataType,
} from '@iot-scada/shared';
import { and, desc, eq } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import type { Auth } from '../auth';
import { expireOverdueCommands } from '../broker/command-service';
import type { MqttBroker } from '../broker/types';
import type { Database } from '../db/client';
import * as schema from '../db/schema';

export interface CommandRouteDependencies {
  db: Database;
  auth: Auth;
  broker?: MqttBroker;
  now?: () => Date;
  timeoutMs?: number;
}

type AppSession = NonNullable<Awaited<ReturnType<Auth['api']['getSession']>>>;

type CommandEnv = {
  Variables: {
    session: AppSession;
  };
};

const DEFAULT_COMMAND_LIST_LIMIT = 20;
const MAX_COMMAND_LIST_LIMIT = 100;
const DELETED_ACTOR_NAME = '已删除用户';

function extractCommandValue(row: {
  valueNum: number | null;
  valueBool: boolean | null;
  valueText: string | null;
}): CommandValue {
  if (row.valueNum !== null) return row.valueNum;
  if (row.valueBool !== null) return row.valueBool;
  if (row.valueText !== null) return row.valueText;
  return '';
}

function toTypedCommandColumns(
  dataType: TagDataType,
  value: CommandValue,
): { valueNum: number | null; valueBool: boolean | null; valueText: string | null } | null {
  if (dataType === 'number') {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return { valueNum: value, valueBool: null, valueText: null };
    }
    return null;
  }
  if (dataType === 'boolean') {
    if (typeof value === 'boolean') {
      return { valueNum: null, valueBool: value, valueText: null };
    }
    return null;
  }
  if (typeof value === 'string') {
    return { valueNum: null, valueBool: null, valueText: value };
  }
  return null;
}

function formatRangeLabel(min: number | null, max: number | null, unit: string | null): string {
  const unitSuffix = unit ? ` ${unit}` : '';
  if (min !== null && max !== null) {
    return `${min} ~ ${max}${unitSuffix}`;
  }
  if (min !== null) {
    return `≥ ${min}${unitSuffix}`;
  }
  if (max !== null) {
    return `≤ ${max}${unitSuffix}`;
  }
  return '';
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

export function createCommandRoutes({
  db,
  auth,
  broker,
  now = () => new Date(),
  timeoutMs = COMMAND_TIMEOUT_MS,
}: CommandRouteDependencies) {
  const requireSession = createMiddleware<CommandEnv>(async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) {
      return c.json({ error: 'unauthorized', message: '登录状态已失效，请重新登录' }, 401);
    }
    c.set('session', session);
    await next();
  });

  return new Hono<CommandEnv>()
    .use('*', requireSession)
    .get('/workspaces/:workspaceId/gateways/:gatewayId/devices/:deviceId/commands', async (c) => {
      const session = c.get('session');
      const workspaceId = c.req.param('workspaceId');
      const gatewayId = c.req.param('gatewayId');
      const deviceId = c.req.param('deviceId');

      const rawLimit = c.req.query('limit');
      let limit = DEFAULT_COMMAND_LIST_LIMIT;
      if (rawLimit !== undefined) {
        const parsedLimit = Number(rawLimit);
        if (
          !Number.isInteger(parsedLimit) ||
          parsedLimit < 1 ||
          parsedLimit > MAX_COMMAND_LIST_LIMIT
        ) {
          return c.json(
            {
              error: 'validation_error',
              message: `limit 须为 1 ~ ${MAX_COMMAND_LIST_LIMIT} 的整数`,
            },
            400,
          );
        }
        limit = parsedLimit;
      }

      const resolved = await resolveMembership(db, workspaceId, session.user.id);
      if (resolved.kind !== 'ok') {
        return membershipError(c, resolved.kind);
      }

      const [gw] = await db
        .select({ id: schema.gateway.id })
        .from(schema.gateway)
        .where(and(eq(schema.gateway.id, gatewayId), eq(schema.gateway.workspaceId, workspaceId)))
        .limit(1);
      if (!gw) {
        return c.json({ error: 'gateway_not_found', message: 'Gateway 不存在或已被删除' }, 404);
      }

      const [dev] = await db
        .select({ id: schema.device.id })
        .from(schema.device)
        .where(
          and(
            eq(schema.device.id, deviceId),
            eq(schema.device.gatewayId, gatewayId),
            eq(schema.device.workspaceId, workspaceId),
          ),
        )
        .limit(1);
      if (!dev) {
        return c.json({ error: 'device_not_found', message: 'Device 不存在或已被删除' }, 404);
      }

      // Query-time fallback so restarts never leave overdue commands stuck in 'sent'.
      await expireOverdueCommands(db, {
        now: now(),
        timeoutMs,
        workspaceId,
        deviceId,
      });

      const rows = await db
        .select({
          id: schema.command.id,
          workspaceId: schema.command.workspaceId,
          gatewayId: schema.command.gatewayId,
          deviceId: schema.command.deviceId,
          tagId: schema.command.tagId,
          tagKey: schema.tag.key,
          tagName: schema.tag.name,
          tagDataType: schema.tag.dataType,
          tagUnit: schema.tag.unit,
          issuedByUserId: schema.command.issuedByUserId,
          actorName: schema.user.name,
          valueNum: schema.command.valueNum,
          valueBool: schema.command.valueBool,
          valueText: schema.command.valueText,
          status: schema.command.status,
          errorReason: schema.command.errorReason,
          issuedAt: schema.command.issuedAt,
          sentAt: schema.command.sentAt,
          completedAt: schema.command.completedAt,
        })
        .from(schema.command)
        .innerJoin(schema.tag, eq(schema.command.tagId, schema.tag.id))
        .leftJoin(schema.user, eq(schema.command.issuedByUserId, schema.user.id))
        .where(
          and(
            eq(schema.command.workspaceId, workspaceId),
            eq(schema.command.gatewayId, gatewayId),
            eq(schema.command.deviceId, deviceId),
          ),
        )
        .orderBy(desc(schema.command.issuedAt), desc(schema.command.id))
        .limit(limit);

      const commands: CommandSummary[] = rows.map((row) => ({
        id: row.id,
        workspaceId: row.workspaceId,
        gatewayId: row.gatewayId,
        deviceId: row.deviceId,
        tagId: row.tagId,
        tagKey: row.tagKey,
        tagName: row.tagName,
        tagDataType: tagDataTypeSchema.parse(row.tagDataType),
        tagUnit: row.tagUnit,
        issuedByUserId: row.issuedByUserId,
        actorName: row.actorName ?? DELETED_ACTOR_NAME,
        value: extractCommandValue(row),
        status: commandStatusSchema.parse(row.status),
        errorReason: row.errorReason,
        issuedAt: row.issuedAt.toISOString(),
        sentAt: row.sentAt ? row.sentAt.toISOString() : null,
        completedAt: row.completedAt ? row.completedAt.toISOString() : null,
      }));

      const body: CommandListResponse = { commands };
      return c.json(body, 200);
    })
    .post('/workspaces/:workspaceId/gateways/:gatewayId/devices/:deviceId/commands', async (c) => {
      const session = c.get('session');
      const workspaceId = c.req.param('workspaceId');
      const gatewayId = c.req.param('gatewayId');
      const deviceId = c.req.param('deviceId');

      const resolved = await resolveMembership(db, workspaceId, session.user.id);
      if (resolved.kind !== 'ok') {
        return membershipError(c, resolved.kind);
      }

      if (resolved.role === 'Viewer') {
        return c.json({ error: 'forbidden', message: 'Viewer 为只读角色，无权下发控制指令' }, 403);
      }

      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: 'validation_error', message: '请求体 JSON 格式无效' }, 400);
      }

      const parsed = dispatchCommandSchema.safeParse(rawBody);
      if (!parsed.success) {
        const message = parsed.error.issues[0]?.message ?? '指令参数无效';
        return c.json({ error: 'validation_error', message }, 400);
      }

      const [gw] = await db
        .select({ id: schema.gateway.id })
        .from(schema.gateway)
        .where(and(eq(schema.gateway.id, gatewayId), eq(schema.gateway.workspaceId, workspaceId)))
        .limit(1);
      if (!gw) {
        return c.json({ error: 'gateway_not_found', message: 'Gateway 不存在或已被删除' }, 404);
      }

      const [dev] = await db
        .select({ id: schema.device.id })
        .from(schema.device)
        .where(
          and(
            eq(schema.device.id, deviceId),
            eq(schema.device.gatewayId, gatewayId),
            eq(schema.device.workspaceId, workspaceId),
          ),
        )
        .limit(1);
      if (!dev) {
        return c.json({ error: 'device_not_found', message: 'Device 不存在或已被删除' }, 404);
      }

      const [tag] = await db
        .select({
          id: schema.tag.id,
          key: schema.tag.key,
          name: schema.tag.name,
          dataType: schema.tag.dataType,
          accessMode: schema.tag.accessMode,
          unit: schema.tag.unit,
          min: schema.tag.min,
          max: schema.tag.max,
        })
        .from(schema.tag)
        .where(
          and(
            eq(schema.tag.id, parsed.data.tagId),
            eq(schema.tag.deviceId, deviceId),
            eq(schema.tag.gatewayId, gatewayId),
            eq(schema.tag.workspaceId, workspaceId),
          ),
        )
        .limit(1);
      if (!tag) {
        return c.json({ error: 'tag_not_found', message: 'Tag 不存在或已被删除' }, 404);
      }

      if (tag.accessMode !== 'rw') {
        return c.json({ error: 'tag_readonly', message: '只读点位不允许下发控制指令' }, 400);
      }

      const dataType = tagDataTypeSchema.parse(tag.dataType);
      const typedColumns = toTypedCommandColumns(dataType, parsed.data.value);
      if (!typedColumns) {
        return c.json(
          { error: 'invalid_value_type', message: `设定值类型不匹配，期望 ${dataType}` },
          400,
        );
      }

      if (dataType === 'number' && typeof parsed.data.value === 'number') {
        const belowMin = tag.min !== null && parsed.data.value < tag.min;
        const aboveMax = tag.max !== null && parsed.data.value > tag.max;
        if (belowMin || aboveMax) {
          const rangeLabel = formatRangeLabel(tag.min, tag.max, tag.unit);
          return c.json(
            {
              error: 'value_out_of_range',
              message: `超出允许范围（${rangeLabel}）`,
            },
            400,
          );
        }
      }

      const commandId = `cmd_${randomUUID()}`;
      const issuedAt = now();

      await db.insert(schema.command).values({
        id: commandId,
        workspaceId,
        gatewayId,
        deviceId,
        tagId: tag.id,
        issuedByUserId: session.user.id,
        valueNum: typedColumns.valueNum,
        valueBool: typedColumns.valueBool,
        valueText: typedColumns.valueText,
        status: 'pending',
        issuedAt,
      });

      const baseSummary = {
        id: commandId,
        workspaceId,
        gatewayId,
        deviceId,
        tagId: tag.id,
        tagKey: tag.key,
        tagName: tag.name,
        tagDataType: dataType,
        tagUnit: tag.unit,
        issuedByUserId: session.user.id,
        actorName: session.user.name,
        value: parsed.data.value,
        issuedAt: issuedAt.toISOString(),
      };

      if (!broker) {
        const failedAt = now();
        const reason = 'MQTT Broker 未配置';
        await db
          .update(schema.command)
          .set({ status: 'failed', errorReason: reason, completedAt: failedAt })
          .where(eq(schema.command.id, commandId));
        return c.json(
          {
            error: 'broker_publish_failed',
            message: reason,
            command: {
              ...baseSummary,
              status: 'failed' as const,
              errorReason: reason,
              sentAt: null,
              completedAt: failedAt.toISOString(),
            },
          },
          502,
        );
      }

      const topics = buildGatewayTopics(workspaceId, gatewayId);
      const mqttPayload: CommandMqttPayload = {
        commandId,
        tagKey: tag.key,
        value: parsed.data.value,
      };

      try {
        await broker.publish(topics.cmd, JSON.stringify(mqttPayload), { qos: 1, retain: false });
      } catch (error) {
        const failedAt = now();
        const reason = `MQTT 下发失败：${error instanceof Error ? error.message : String(error)}`;
        await db
          .update(schema.command)
          .set({ status: 'failed', errorReason: reason, completedAt: failedAt })
          .where(eq(schema.command.id, commandId));
        return c.json(
          {
            error: 'broker_publish_failed',
            message: reason,
            command: {
              ...baseSummary,
              status: 'failed' as const,
              errorReason: reason,
              sentAt: null,
              completedAt: failedAt.toISOString(),
            },
          },
          502,
        );
      }

      const sentAt = now();
      const [persisted] = await db
        .update(schema.command)
        .set({ status: 'sent', sentAt })
        .where(and(eq(schema.command.id, commandId), eq(schema.command.status, 'pending')))
        .returning({
          status: schema.command.status,
          errorReason: schema.command.errorReason,
          sentAt: schema.command.sentAt,
          completedAt: schema.command.completedAt,
        });

      const finalRow =
        persisted ??
        (
          await db
            .select({
              status: schema.command.status,
              errorReason: schema.command.errorReason,
              sentAt: schema.command.sentAt,
              completedAt: schema.command.completedAt,
            })
            .from(schema.command)
            .where(eq(schema.command.id, commandId))
            .limit(1)
        )[0];

      const body: CommandResponse = {
        command: {
          ...baseSummary,
          status: commandStatusSchema.parse(finalRow?.status ?? 'sent'),
          errorReason: finalRow?.errorReason ?? null,
          sentAt: (finalRow?.sentAt ?? sentAt).toISOString(),
          completedAt: finalRow?.completedAt ? finalRow.completedAt.toISOString() : null,
        },
      };
      return c.json(body, 201);
    });
}
