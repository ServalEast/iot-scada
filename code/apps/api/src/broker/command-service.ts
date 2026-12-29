import { COMMAND_TIMEOUT_MS, commandAckPayloadSchema } from '@iot-scada/shared';
import { and, eq, inArray, isNotNull, lte } from 'drizzle-orm';
import type { Database } from '../db/client';
import * as schema from '../db/schema';
import type { MqttBroker } from './types';

export const COMMAND_ACK_TOPIC_FILTER = 'iot/v1/+/+/cmd/ack';
export const DEFAULT_COMMAND_SWEEP_INTERVAL_MS = 1_000;

export interface CommandLogger {
  warn(entry: Record<string, unknown>): void;
}

const defaultLogger: CommandLogger = {
  warn(entry) {
    console.warn(JSON.stringify({ level: 'warn', ...entry }));
  },
};

const COMMAND_ACK_TOPIC_RE = /^iot\/v1\/([^/]+)\/([^/]+)\/cmd\/ack$/;

export interface ParsedCommandAckTopic {
  workspaceId: string;
  gatewayId: string;
}

export function parseCommandAckTopic(topic: string): ParsedCommandAckTopic | null {
  const match = COMMAND_ACK_TOPIC_RE.exec(topic);
  if (!match) {
    return null;
  }
  const workspaceId = match[1];
  const gatewayId = match[2];
  if (!workspaceId || !gatewayId) {
    return null;
  }
  return { workspaceId, gatewayId };
}

export function formatCommandTimeoutReason(timeoutMs: number): string {
  if (timeoutMs >= 1_000 && timeoutMs % 1_000 === 0) {
    return `超过 ${timeoutMs / 1_000} 秒未收到回执`;
  }
  return `超过 ${timeoutMs}ms 未收到回执（超时）`;
}

function parseJsonBuffer(payload: Buffer): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(payload.toString('utf8')) };
  } catch {
    return { ok: false };
  }
}

export interface ExpireOverdueCommandsOptions {
  now?: Date;
  timeoutMs?: number;
  workspaceId?: string;
  deviceId?: string;
}

export async function expireOverdueCommands(
  db: Database,
  options: ExpireOverdueCommandsOptions = {},
): Promise<number> {
  const now = options.now ?? new Date();
  const timeoutMs = options.timeoutMs ?? COMMAND_TIMEOUT_MS;
  const cutoff = new Date(now.getTime() - timeoutMs);
  const reason = formatCommandTimeoutReason(timeoutMs);

  const conditions = [
    eq(schema.command.status, 'sent'),
    isNotNull(schema.command.sentAt),
    lte(schema.command.sentAt, cutoff),
  ];
  if (options.workspaceId) {
    conditions.push(eq(schema.command.workspaceId, options.workspaceId));
  }
  if (options.deviceId) {
    conditions.push(eq(schema.command.deviceId, options.deviceId));
  }

  const expired = await db
    .update(schema.command)
    .set({
      status: 'timeout',
      errorReason: reason,
      completedAt: now,
    })
    .where(and(...conditions))
    .returning({ id: schema.command.id });

  return expired.length;
}

export interface RegisterCommandAckListenerOptions {
  db: Database;
  broker: MqttBroker;
  logger?: CommandLogger;
  now?: () => Date;
  timeoutMs?: number;
  sweepIntervalMs?: number;
}

export function registerCommandAckListener({
  db,
  broker,
  logger = defaultLogger,
  now = () => new Date(),
  timeoutMs = COMMAND_TIMEOUT_MS,
  sweepIntervalMs = DEFAULT_COMMAND_SWEEP_INTERVAL_MS,
}: RegisterCommandAckListenerOptions): () => void {
  let disposed = false;

  const handleAckMessage = async (
    topic: string,
    workspaceId: string,
    gatewayId: string,
    payload: Buffer,
  ) => {
    const jsonResult = parseJsonBuffer(payload);
    if (!jsonResult.ok) {
      logger.warn({
        event: 'command_ack_invalid_payload',
        reason: 'invalid_json',
        topic,
        workspaceId,
        gatewayId,
      });
      return;
    }

    const parsed = commandAckPayloadSchema.safeParse(jsonResult.value);
    if (!parsed.success) {
      logger.warn({
        event: 'command_ack_invalid_payload',
        reason: 'schema_mismatch',
        topic,
        workspaceId,
        gatewayId,
      });
      return;
    }

    const { commandId, ok, error } = parsed.data;
    const [existing] = await db
      .select({
        id: schema.command.id,
        status: schema.command.status,
        sentAt: schema.command.sentAt,
      })
      .from(schema.command)
      .where(
        and(
          eq(schema.command.id, commandId),
          eq(schema.command.workspaceId, workspaceId),
          eq(schema.command.gatewayId, gatewayId),
        ),
      )
      .limit(1);

    if (!existing) {
      logger.warn({
        event: 'command_ack_not_found',
        topic,
        workspaceId,
        gatewayId,
        commandId,
      });
      return;
    }

    if (existing.status !== 'sent' && existing.status !== 'pending') {
      logger.warn({
        event: 'command_ack_ignored',
        topic,
        workspaceId,
        gatewayId,
        commandId,
        status: existing.status,
      });
      return;
    }

    const currentNow = now();
    if (existing.sentAt && currentNow.getTime() - existing.sentAt.getTime() >= timeoutMs) {
      await db
        .update(schema.command)
        .set({
          status: 'timeout',
          errorReason: formatCommandTimeoutReason(timeoutMs),
          completedAt: currentNow,
        })
        .where(
          and(
            eq(schema.command.id, commandId),
            eq(schema.command.workspaceId, workspaceId),
            eq(schema.command.gatewayId, gatewayId),
            inArray(schema.command.status, ['pending', 'sent']),
          ),
        );
      logger.warn({
        event: 'command_ack_after_timeout',
        topic,
        workspaceId,
        gatewayId,
        commandId,
      });
      return;
    }

    const trimmedError = error?.trim();
    const updated = await db
      .update(schema.command)
      .set(
        ok
          ? {
              status: 'succeeded',
              errorReason: null,
              sentAt: existing.sentAt ?? currentNow,
              completedAt: currentNow,
            }
          : {
              status: 'failed',
              errorReason:
                trimmedError && trimmedError.length > 0 ? trimmedError : '设备拒绝执行或执行失败',
              sentAt: existing.sentAt ?? currentNow,
              completedAt: currentNow,
            },
      )
      .where(
        and(
          eq(schema.command.id, commandId),
          eq(schema.command.workspaceId, workspaceId),
          eq(schema.command.gatewayId, gatewayId),
          inArray(schema.command.status, ['pending', 'sent']),
        ),
      )
      .returning({ id: schema.command.id });

    if (updated.length === 0) {
      logger.warn({
        event: 'command_ack_ignored',
        topic,
        workspaceId,
        gatewayId,
        commandId,
        reason: 'concurrent_state_change',
      });
    }
  };

  const removeMessageListener = broker.onMessage(async (topic, payload) => {
    if (disposed) {
      return;
    }
    const parsedTopic = parseCommandAckTopic(topic);
    if (!parsedTopic) {
      return;
    }
    try {
      await handleAckMessage(topic, parsedTopic.workspaceId, parsedTopic.gatewayId, payload);
    } catch (error) {
      logger.warn({
        event: 'command_ack_handler_error',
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
    await broker.subscribe(COMMAND_ACK_TOPIC_FILTER, 1);
  });

  let sweepInFlight = false;
  const sweepTimer =
    sweepIntervalMs > 0
      ? setInterval(() => {
          if (disposed || sweepInFlight) {
            return;
          }
          sweepInFlight = true;
          void expireOverdueCommands(db, { now: now(), timeoutMs })
            .catch((error) => {
              logger.warn({
                event: 'command_timeout_sweep_error',
                error: error instanceof Error ? error.message : String(error),
              });
            })
            .finally(() => {
              sweepInFlight = false;
            });
        }, sweepIntervalMs)
      : null;
  sweepTimer?.unref?.();

  return () => {
    if (disposed) {
      return;
    }
    disposed = true;
    if (sweepTimer) {
      clearInterval(sweepTimer);
    }
    removeConnectListener();
    removeMessageListener();
  };
}
