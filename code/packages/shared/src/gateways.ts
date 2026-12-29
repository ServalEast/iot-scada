import { z } from 'zod';

export const GATEWAY_NAME_MAX_LENGTH = 60;
export const GATEWAY_DESCRIPTION_MAX_LENGTH = 200;

export const gatewayCredentialStates = ['active', 'needs_rotation'] as const;
export const gatewayCredentialStateSchema = z.enum(gatewayCredentialStates);
export type GatewayCredentialState = z.infer<typeof gatewayCredentialStateSchema>;

export const gatewayAclSyncStatuses = ['synced', 'pending', 'needs_rotation', 'error'] as const;
export const gatewayAclSyncStatusSchema = z.enum(gatewayAclSyncStatuses);
export type GatewayAclSyncStatus = z.infer<typeof gatewayAclSyncStatusSchema>;

export const gatewayStatusFilters = ['all', 'online', 'offline'] as const;
export const gatewayStatusFilterSchema = z.enum(gatewayStatusFilters);
export type GatewayStatusFilter = z.infer<typeof gatewayStatusFilterSchema>;

export const gatewayTopicsSchema = z.object({
  telemetry: z.string().min(1),
  status: z.string().min(1),
  cmd: z.string().min(1),
  cmdAck: z.string().min(1),
});

export type GatewayMqttTopics = z.infer<typeof gatewayTopicsSchema>;

export function buildGatewayTopics(workspaceId: string, gatewayId: string): GatewayMqttTopics {
  const base = `iot/v1/${workspaceId}/${gatewayId}`;
  return {
    telemetry: `${base}/telemetry`,
    status: `${base}/status`,
    cmd: `${base}/cmd`,
    cmdAck: `${base}/cmd/ack`,
  };
}

export function buildGatewayRoleName(workspaceId: string, gatewayId: string): string {
  return `role-gw-${workspaceId}-${gatewayId}`;
}

export const gatewayNameSchema = z
  .string({ error: '请输入 Gateway 名称' })
  .trim()
  .min(1, '请输入 Gateway 名称')
  .max(GATEWAY_NAME_MAX_LENGTH, `Gateway 名称不能超过 ${GATEWAY_NAME_MAX_LENGTH} 个字符`);

export const gatewayDescriptionSchema = z
  .string()
  .trim()
  .max(GATEWAY_DESCRIPTION_MAX_LENGTH, `备注不能超过 ${GATEWAY_DESCRIPTION_MAX_LENGTH} 个字符`)
  .transform((value) => (value.length === 0 ? null : value))
  .nullable()
  .optional();

export const createGatewaySchema = z.object({
  name: gatewayNameSchema,
  description: gatewayDescriptionSchema,
});

export type CreateGatewayInput = z.infer<typeof createGatewaySchema>;

export const updateGatewaySchema = z.object({
  name: gatewayNameSchema,
  description: gatewayDescriptionSchema,
});

export type UpdateGatewayInput = z.infer<typeof updateGatewaySchema>;

export const gatewaySummarySchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  name: z.string().min(1),
  description: z.string().nullable(),
  mqttUsername: z.string().min(1),
  mqttClientId: z.string().min(1),
  credentialState: gatewayCredentialStateSchema,
  aclSyncStatus: gatewayAclSyncStatusSchema,
  isDemo: z.boolean(),
  online: z.boolean(),
  statusChangedAt: z.string().nullable(),
  lastSeenAt: z.string().nullable(),
  deviceCount: z.number().int().nonnegative(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  topics: gatewayTopicsSchema,
});

export type GatewaySummary = z.infer<typeof gatewaySummarySchema>;

export const gatewayConnectionCredentialsSchema = z.object({
  host: z.string().min(1),
  port: z.number().int().positive(),
  clientId: z.string().min(1),
  username: z.string().min(1),
  password: z.string().min(1),
  topics: gatewayTopicsSchema,
});

export type GatewayConnectionCredentials = z.infer<typeof gatewayConnectionCredentialsSchema>;

export const gatewayListSummarySchema = z.object({
  gatewayOnline: z.number().int().nonnegative(),
  gatewayTotal: z.number().int().nonnegative(),
  deviceTotal: z.number().int().nonnegative(),
  tagTotal: z.number().int().nonnegative(),
});

export type GatewayListSummary = z.infer<typeof gatewayListSummarySchema>;

export const gatewayListResponseSchema = z.object({
  gateways: z.array(gatewaySummarySchema),
  summary: gatewayListSummarySchema,
});

export type GatewayListResponse = z.infer<typeof gatewayListResponseSchema>;

export const gatewayResponseSchema = z.object({
  gateway: gatewaySummarySchema,
});

export type GatewayResponse = z.infer<typeof gatewayResponseSchema>;

export const gatewayCredentialsResponseSchema = z.object({
  gateway: gatewaySummarySchema,
  credentials: gatewayConnectionCredentialsSchema,
});

export type GatewayCredentialsResponse = z.infer<typeof gatewayCredentialsResponseSchema>;

export const deleteGatewayResponseSchema = z.object({
  success: z.literal(true),
});

export type DeleteGatewayResponse = z.infer<typeof deleteGatewayResponseSchema>;
