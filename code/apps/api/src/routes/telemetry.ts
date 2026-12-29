import {
  tagDataTypeSchema,
  telemetryQualitySchema,
  telemetryRangeSchema,
  telemetryRangeToMs,
  type DeviceLatestTelemetryResponse,
  type LatestTagValue,
  type TagTelemetryHistoryResponse,
  type TelemetrySample,
  type TelemetryValue,
} from '@iot-scada/shared';
import { and, asc, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import type { Auth } from '../auth';
import type { Database } from '../db/client';
import * as schema from '../db/schema';

export interface TelemetryRouteDependencies {
  db: Database;
  auth: Auth;
}

type AppSession = NonNullable<Awaited<ReturnType<Auth['api']['getSession']>>>;

type TelemetryEnv = {
  Variables: {
    session: AppSession;
  };
};

const MAX_HISTORY_SAMPLES = 200;

function extractValue(row: {
  valueNum: number | null;
  valueBool: boolean | null;
  valueText: string | null;
}): TelemetryValue | null {
  if (row.valueNum !== null) return row.valueNum;
  if (row.valueBool !== null) return row.valueBool;
  if (row.valueText !== null) return row.valueText;
  return null;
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

export function createTelemetryRoutes({ db, auth }: TelemetryRouteDependencies) {
  const requireSession = createMiddleware<TelemetryEnv>(async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) {
      return c.json({ error: 'unauthorized', message: '登录状态已失效，请重新登录' }, 401);
    }
    c.set('session', session);
    await next();
  });

  return new Hono<TelemetryEnv>()
    .use('*', requireSession)
    .get(
      '/workspaces/:workspaceId/gateways/:gatewayId/devices/:deviceId/telemetry/latest',
      async (c) => {
        const session = c.get('session');
        const workspaceId = c.req.param('workspaceId');
        const gatewayId = c.req.param('gatewayId');
        const deviceId = c.req.param('deviceId');

        const resolved = await resolveMembership(db, workspaceId, session.user.id);
        if (resolved.kind !== 'ok') {
          return membershipError(c, resolved.kind);
        }

        const [gw] = await db
          .select({
            id: schema.gateway.id,
            online: schema.gateway.online,
            lastSeenAt: schema.gateway.lastSeenAt,
          })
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

        const tags = await db
          .select({ id: schema.tag.id, key: schema.tag.key })
          .from(schema.tag)
          .where(
            and(
              eq(schema.tag.workspaceId, workspaceId),
              eq(schema.tag.gatewayId, gatewayId),
              eq(schema.tag.deviceId, deviceId),
            ),
          )
          .orderBy(asc(schema.tag.createdAt), asc(schema.tag.id));

        const latestRows =
          tags.length === 0
            ? []
            : await db
                .selectDistinctOn([schema.telemetry.tagId], {
                  tagId: schema.telemetry.tagId,
                  ts: schema.telemetry.ts,
                  valueNum: schema.telemetry.valueNum,
                  valueBool: schema.telemetry.valueBool,
                  valueText: schema.telemetry.valueText,
                  quality: schema.telemetry.quality,
                })
                .from(schema.telemetry)
                .where(
                  and(
                    eq(schema.telemetry.workspaceId, workspaceId),
                    eq(schema.telemetry.gatewayId, gatewayId),
                    eq(schema.telemetry.deviceId, deviceId),
                  ),
                )
                .orderBy(schema.telemetry.tagId, desc(schema.telemetry.ts));

        const latestMap = new Map(latestRows.map((row) => [row.tagId, row]));
        const values: LatestTagValue[] = tags.map((tag) => {
          const row = latestMap.get(tag.id);
          if (!row) {
            return { tagId: tag.id, key: tag.key, value: null, quality: null, ts: null };
          }
          return {
            tagId: tag.id,
            key: tag.key,
            value: extractValue(row),
            quality: telemetryQualitySchema.parse(row.quality),
            ts: row.ts.toISOString(),
          };
        });

        const body: DeviceLatestTelemetryResponse = {
          gatewayOnline: gw.online,
          gatewayLastSeenAt: gw.lastSeenAt ? gw.lastSeenAt.toISOString() : null,
          values,
        };
        return c.json(body, 200);
      },
    )
    .get(
      '/workspaces/:workspaceId/gateways/:gatewayId/devices/:deviceId/tags/:tagId/telemetry',
      async (c) => {
        const session = c.get('session');
        const workspaceId = c.req.param('workspaceId');
        const gatewayId = c.req.param('gatewayId');
        const deviceId = c.req.param('deviceId');
        const tagId = c.req.param('tagId');

        const rawRange = c.req.query('range') ?? '1h';
        const parsedRange = telemetryRangeSchema.safeParse(rawRange);
        if (!parsedRange.success) {
          return c.json(
            {
              error: 'validation_error',
              message: '时间范围参数无效，仅支持 15m / 1h / 6h / 24h',
            },
            400,
          );
        }
        const range = parsedRange.data;

        const resolved = await resolveMembership(db, workspaceId, session.user.id);
        if (resolved.kind !== 'ok') {
          return membershipError(c, resolved.kind);
        }

        const [tag] = await db
          .select({
            id: schema.tag.id,
            key: schema.tag.key,
            dataType: schema.tag.dataType,
            unit: schema.tag.unit,
          })
          .from(schema.tag)
          .where(
            and(
              eq(schema.tag.id, tagId),
              eq(schema.tag.deviceId, deviceId),
              eq(schema.tag.gatewayId, gatewayId),
              eq(schema.tag.workspaceId, workspaceId),
            ),
          )
          .limit(1);
        if (!tag) {
          return c.json({ error: 'tag_not_found', message: 'Tag 不存在或已被删除' }, 404);
        }

        const to = new Date();
        const from = new Date(to.getTime() - telemetryRangeToMs(range));
        const whereClause = and(
          eq(schema.telemetry.workspaceId, workspaceId),
          eq(schema.telemetry.tagId, tagId),
          gte(schema.telemetry.ts, from),
          lte(schema.telemetry.ts, to),
        );

        const [statsRow, sampleRows] = await Promise.all([
          db
            .select({
              count: sql<number>`count(*)::int`,
              min: sql<number | null>`min(${schema.telemetry.valueNum})`,
              avg: sql<number | null>`avg(${schema.telemetry.valueNum})`,
              max: sql<number | null>`max(${schema.telemetry.valueNum})`,
            })
            .from(schema.telemetry)
            .where(whereClause),
          db
            .select({
              ts: schema.telemetry.ts,
              valueNum: schema.telemetry.valueNum,
              valueBool: schema.telemetry.valueBool,
              valueText: schema.telemetry.valueText,
              quality: schema.telemetry.quality,
            })
            .from(schema.telemetry)
            .where(whereClause)
            .orderBy(desc(schema.telemetry.ts))
            .limit(MAX_HISTORY_SAMPLES),
        ]);

        const dataType = tagDataTypeSchema.parse(tag.dataType);
        const stat = statsRow[0];
        const samples: TelemetrySample[] = [];
        for (const row of sampleRows) {
          const val = extractValue(row);
          if (val === null) continue;
          samples.push({
            ts: row.ts.toISOString(),
            value: val,
            quality: telemetryQualitySchema.parse(row.quality),
          });
        }

        const body: TagTelemetryHistoryResponse = {
          tagId: tag.id,
          key: tag.key,
          dataType,
          unit: tag.unit,
          range,
          from: from.toISOString(),
          to: to.toISOString(),
          stats: {
            count: Number(stat?.count ?? 0),
            min:
              dataType === 'number' && stat?.min !== null && stat?.min !== undefined
                ? Number(stat.min)
                : null,
            avg:
              dataType === 'number' && stat?.avg !== null && stat?.avg !== undefined
                ? Number(stat.avg)
                : null,
            max:
              dataType === 'number' && stat?.max !== null && stat?.max !== undefined
                ? Number(stat.max)
                : null,
          },
          samples,
        };
        return c.json(body, 200);
      },
    );
}
