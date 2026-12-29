import {
  gatewayStatusPayloadSchema,
  telemetryPayloadSchema,
  type TagDataType,
} from '@iot-scada/shared';
import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import * as schema from '../db/schema';
import type { MqttBroker } from './types';

export const TELEMETRY_TOPIC_FILTER = 'iot/v1/+/+/telemetry';
export const STATUS_TOPIC_FILTER = 'iot/v1/+/+/status';

export interface TelemetryIngestionLogger {
  warn(entry: Record<string, unknown>): void;
}

const defaultLogger: TelemetryIngestionLogger = {
  warn(entry) {
    console.warn(JSON.stringify({ level: 'warn', ...entry }));
  },
};

const GATEWAY_TOPIC_RE = /^iot\/v1\/([^/]+)\/([^/]+)\/(telemetry|status)$/;

export interface ParsedGatewayTopic {
  workspaceId: string;
  gatewayId: string;
  kind: 'telemetry' | 'status';
}

export function parseGatewayTopic(topic: string): ParsedGatewayTopic | null {
  const match = GATEWAY_TOPIC_RE.exec(topic);
  if (!match) {
    return null;
  }
  const workspaceId = match[1];
  const gatewayId = match[2];
  const kind = match[3];
  if (!workspaceId || !gatewayId || (kind !== 'telemetry' && kind !== 'status')) {
    return null;
  }
  return { workspaceId, gatewayId, kind };
}

function parseJsonBuffer(payload: Buffer): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(payload.toString('utf8')) };
  } catch {
    return { ok: false };
  }
}

function toTypedValueColumns(
  dataType: TagDataType,
  rawValue: unknown,
): { valueNum: number | null; valueBool: boolean | null; valueText: string | null } | null {
  if (dataType === 'number') {
    if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
      return { valueNum: rawValue, valueBool: null, valueText: null };
    }
    return null;
  }
  if (dataType === 'boolean') {
    if (typeof rawValue === 'boolean') {
      return { valueNum: null, valueBool: rawValue, valueText: null };
    }
    return null;
  }
  if (typeof rawValue === 'string') {
    return { valueNum: null, valueBool: null, valueText: rawValue };
  }
  return null;
}

export interface RegisterTelemetryIngestionOptions {
  db: Database;
  broker: MqttBroker;
  logger?: TelemetryIngestionLogger;
  now?: () => Date;
}

export function registerTelemetryIngestion({
  db,
  broker,
  logger = defaultLogger,
  now = () => new Date(),
}: RegisterTelemetryIngestionOptions): () => void {
  let disposed = false;
  const statusChains = new Map<string, Promise<void>>();

  const enqueueStatusTask = (key: string, task: () => Promise<void>): Promise<void> => {
    const previous = statusChains.get(key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    statusChains.set(key, next);
    void next.finally(() => {
      if (statusChains.get(key) === next) {
        statusChains.delete(key);
      }
    });
    return next;
  };

  const findScopedGateway = async (workspaceId: string, gatewayId: string) => {
    const [gw] = await db
      .select({ id: schema.gateway.id })
      .from(schema.gateway)
      .where(and(eq(schema.gateway.id, gatewayId), eq(schema.gateway.workspaceId, workspaceId)))
      .limit(1);
    return gw ?? null;
  };

  const handleStatusMessage = async (
    topic: string,
    workspaceId: string,
    gatewayId: string,
    payload: Buffer,
  ) => {
    const jsonResult = parseJsonBuffer(payload);
    if (!jsonResult.ok) {
      logger.warn({
        event: 'status_invalid_payload',
        reason: 'invalid_json',
        topic,
        workspaceId,
        gatewayId,
      });
      return;
    }

    const parsed = gatewayStatusPayloadSchema.safeParse(jsonResult.value);
    if (!parsed.success) {
      logger.warn({
        event: 'status_invalid_payload',
        reason: 'schema_mismatch',
        topic,
        workspaceId,
        gatewayId,
      });
      return;
    }

    const gw = await findScopedGateway(workspaceId, gatewayId);
    if (!gw) {
      logger.warn({
        event: 'telemetry_unknown_gateway',
        topic,
        workspaceId,
        gatewayId,
      });
      return;
    }

    const ts = now();
    await db
      .update(schema.gateway)
      .set(
        parsed.data.online
          ? { online: true, lastSeenAt: ts, updatedAt: ts }
          : { online: false, updatedAt: ts },
      )
      .where(and(eq(schema.gateway.id, gatewayId), eq(schema.gateway.workspaceId, workspaceId)));
  };

  const handleTelemetryMessage = async (
    topic: string,
    workspaceId: string,
    gatewayId: string,
    payload: Buffer,
  ) => {
    const jsonResult = parseJsonBuffer(payload);
    if (!jsonResult.ok) {
      logger.warn({
        event: 'telemetry_invalid_payload',
        reason: 'invalid_json',
        topic,
        workspaceId,
        gatewayId,
      });
      return;
    }

    const parsed = telemetryPayloadSchema.safeParse(jsonResult.value);
    if (!parsed.success) {
      logger.warn({
        event: 'telemetry_invalid_payload',
        reason: 'schema_mismatch',
        topic,
        workspaceId,
        gatewayId,
      });
      return;
    }

    const serverNow = now();
    let sampleTs = serverNow;
    if (parsed.data.ts !== undefined) {
      const candidate = new Date(parsed.data.ts);
      if (Number.isNaN(candidate.getTime())) {
        logger.warn({
          event: 'telemetry_invalid_timestamp',
          topic,
          workspaceId,
          gatewayId,
          rawTs: parsed.data.ts,
        });
        return;
      }
      sampleTs = candidate;
    }

    const gw = await findScopedGateway(workspaceId, gatewayId);
    if (!gw) {
      logger.warn({
        event: 'telemetry_unknown_gateway',
        topic,
        workspaceId,
        gatewayId,
      });
      return;
    }

    const registeredTags = await db
      .select({
        id: schema.tag.id,
        deviceId: schema.tag.deviceId,
        key: schema.tag.key,
        dataType: schema.tag.dataType,
      })
      .from(schema.tag)
      .where(and(eq(schema.tag.workspaceId, workspaceId), eq(schema.tag.gatewayId, gatewayId)));

    const tagMap = new Map(registeredTags.map((t) => [t.key, t]));
    const rows: Array<{
      workspaceId: string;
      gatewayId: string;
      deviceId: string;
      tagId: string;
      ts: Date;
      valueNum: number | null;
      valueBool: boolean | null;
      valueText: string | null;
      quality: string;
    }> = [];

    for (const [tagKey, rawValue] of Object.entries(parsed.data.values)) {
      const registered = tagMap.get(tagKey);
      if (!registered) {
        logger.warn({
          event: 'telemetry_unknown_tag',
          topic,
          workspaceId,
          gatewayId,
          tagKey,
        });
        continue;
      }

      const expectedType = registered.dataType as TagDataType;
      const valueColumns = toTypedValueColumns(expectedType, rawValue);
      if (!valueColumns) {
        logger.warn({
          event: 'telemetry_type_mismatch',
          topic,
          workspaceId,
          gatewayId,
          tagKey,
          expectedType,
          actualType:
            rawValue === null ? 'null' : Array.isArray(rawValue) ? 'array' : typeof rawValue,
        });
        continue;
      }

      rows.push({
        workspaceId,
        gatewayId,
        deviceId: registered.deviceId,
        tagId: registered.id,
        ts: sampleTs,
        valueNum: valueColumns.valueNum,
        valueBool: valueColumns.valueBool,
        valueText: valueColumns.valueText,
        quality: 'good',
      });
    }

    if (rows.length === 0) {
      return;
    }

    await db
      .insert(schema.telemetry)
      .values(rows)
      .onConflictDoNothing({ target: [schema.telemetry.tagId, schema.telemetry.ts] });

    await db
      .update(schema.gateway)
      .set({ lastSeenAt: serverNow, updatedAt: serverNow })
      .where(and(eq(schema.gateway.id, gatewayId), eq(schema.gateway.workspaceId, workspaceId)));
  };

  // Register message handler before connect handler so retained status messages
  // replayed immediately on subscribe are never missed.
  const removeMessageListener = broker.onMessage(async (topic, payload) => {
    if (disposed) {
      return;
    }
    const parsedTopic = parseGatewayTopic(topic);
    if (!parsedTopic) {
      return;
    }
    try {
      if (parsedTopic.kind === 'status') {
        const key = `${parsedTopic.workspaceId}/${parsedTopic.gatewayId}`;
        await enqueueStatusTask(key, () =>
          handleStatusMessage(topic, parsedTopic.workspaceId, parsedTopic.gatewayId, payload),
        );
      } else {
        await handleTelemetryMessage(
          topic,
          parsedTopic.workspaceId,
          parsedTopic.gatewayId,
          payload,
        );
      }
    } catch (error) {
      logger.warn({
        event: 'telemetry_ingestion_error',
        topic,
        workspaceId: parsedTopic.workspaceId,
        gatewayId: parsedTopic.gatewayId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  const removeConnectListener = broker.onConnect(async () => {
    if (disposed) {
      return;
    }
    await Promise.all([
      broker.subscribe(TELEMETRY_TOPIC_FILTER, 1),
      broker.subscribe(STATUS_TOPIC_FILTER, 1),
    ]);
  });

  return () => {
    if (disposed) {
      return;
    }
    disposed = true;
    removeConnectListener();
    removeMessageListener();
  };
}
