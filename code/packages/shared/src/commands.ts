import { z } from 'zod';
import { tagDataTypeSchema } from './devices';

export const COMMAND_TIMEOUT_MS = 10_000;

export const commandStatuses = ['pending', 'sent', 'succeeded', 'failed', 'timeout'] as const;
export const commandStatusSchema = z.enum(commandStatuses);
export type CommandStatus = z.infer<typeof commandStatusSchema>;

export const commandValueSchema = z.union([z.number().finite(), z.boolean(), z.string()]);
export type CommandValue = z.infer<typeof commandValueSchema>;

export const dispatchCommandSchema = z.object({
  tagId: z.string({ error: '请选择目标 Tag' }).trim().min(1, '请选择目标 Tag'),
  value: commandValueSchema,
});
export type DispatchCommandInput = z.infer<typeof dispatchCommandSchema>;

export const commandMqttPayloadSchema = z.object({
  commandId: z.string().min(1),
  tagKey: z.string().min(1),
  value: commandValueSchema,
});
export type CommandMqttPayload = z.infer<typeof commandMqttPayloadSchema>;

export const commandAckPayloadSchema = z.object({
  commandId: z.string().min(1),
  ok: z.boolean(),
  error: z.string().optional(),
});
export type CommandAckPayload = z.infer<typeof commandAckPayloadSchema>;

export const commandSummarySchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  gatewayId: z.string().min(1),
  deviceId: z.string().min(1),
  tagId: z.string().min(1),
  tagKey: z.string().min(1),
  tagName: z.string().min(1),
  tagDataType: tagDataTypeSchema,
  tagUnit: z.string().nullable(),
  issuedByUserId: z.string().nullable(),
  actorName: z.string().min(1),
  value: commandValueSchema,
  status: commandStatusSchema,
  errorReason: z.string().nullable(),
  issuedAt: z.string().min(1),
  sentAt: z.string().nullable(),
  completedAt: z.string().nullable(),
});
export type CommandSummary = z.infer<typeof commandSummarySchema>;

export const commandResponseSchema = z.object({
  command: commandSummarySchema,
});
export type CommandResponse = z.infer<typeof commandResponseSchema>;

export const commandListResponseSchema = z.object({
  commands: z.array(commandSummarySchema),
});
export type CommandListResponse = z.infer<typeof commandListResponseSchema>;
