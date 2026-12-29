import { z } from 'zod';
import { gatewayResponseSchema, gatewaySummarySchema } from './gateways';

export const DEVICE_NAME_MAX_LENGTH = 60;
export const DEVICE_KEY_MAX_LENGTH = 60;
export const DEVICE_DESCRIPTION_MAX_LENGTH = 200;

export const TAG_KEY_MAX_LENGTH = 60;
export const TAG_NAME_MAX_LENGTH = 60;
export const TAG_UNIT_MAX_LENGTH = 24;

export const IDENTIFIER_KEY_PATTERN = /^[a-z][a-z0-9_]*$/;

export const tagDataTypes = ['number', 'boolean', 'string'] as const;
export const tagDataTypeSchema = z.enum(tagDataTypes);
export type TagDataType = z.infer<typeof tagDataTypeSchema>;

export const tagAccessModes = ['ro', 'rw'] as const;
export const tagAccessModeSchema = z.enum(tagAccessModes);
export type TagAccessMode = z.infer<typeof tagAccessModeSchema>;

export const deviceNameSchema = z
  .string({ error: '请输入 Device 名称' })
  .trim()
  .min(1, '请输入 Device 名称')
  .max(DEVICE_NAME_MAX_LENGTH, `Device 名称不能超过 ${DEVICE_NAME_MAX_LENGTH} 个字符`);

export const deviceKeySchema = z
  .string({ error: '请输入 Device Key' })
  .trim()
  .min(1, '请输入 Device Key')
  .max(DEVICE_KEY_MAX_LENGTH, `Device Key 不能超过 ${DEVICE_KEY_MAX_LENGTH} 个字符`)
  .regex(IDENTIFIER_KEY_PATTERN, 'Device Key 需以小写字母开头，仅包含小写字母、数字与下划线');

export const deviceDescriptionSchema = z
  .string()
  .trim()
  .max(DEVICE_DESCRIPTION_MAX_LENGTH, `工艺说明不能超过 ${DEVICE_DESCRIPTION_MAX_LENGTH} 个字符`)
  .transform((value) => (value.length === 0 ? null : value))
  .nullable()
  .optional();

export const createDeviceSchema = z.object({
  name: deviceNameSchema,
  key: deviceKeySchema,
  description: deviceDescriptionSchema,
});

export type CreateDeviceInput = z.infer<typeof createDeviceSchema>;

export const updateDeviceSchema = z.object({
  name: deviceNameSchema,
  key: deviceKeySchema,
  description: deviceDescriptionSchema,
});

export type UpdateDeviceInput = z.infer<typeof updateDeviceSchema>;

export const deviceSummarySchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  gatewayId: z.string().min(1),
  name: z.string().min(1),
  key: z.string().min(1),
  description: z.string().nullable(),
  tagCount: z.number().int().nonnegative(),
  writableTagCount: z.number().int().nonnegative(),
  lastReportedAt: z.string().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export type DeviceSummary = z.infer<typeof deviceSummarySchema>;

export const tagKeySchema = z
  .string({ error: '请输入 Tag Key' })
  .trim()
  .min(1, '请输入 Tag Key')
  .max(TAG_KEY_MAX_LENGTH, `Tag Key 不能超过 ${TAG_KEY_MAX_LENGTH} 个字符`)
  .regex(IDENTIFIER_KEY_PATTERN, 'Tag Key 需以小写字母开头，仅包含小写字母、数字与下划线');

export const tagNameSchema = z
  .string({ error: '请输入 Tag 显示名' })
  .trim()
  .min(1, '请输入 Tag 显示名')
  .max(TAG_NAME_MAX_LENGTH, `Tag 显示名不能超过 ${TAG_NAME_MAX_LENGTH} 个字符`);

export const tagUnitSchema = z
  .string()
  .trim()
  .max(TAG_UNIT_MAX_LENGTH, `单位不能超过 ${TAG_UNIT_MAX_LENGTH} 个字符`)
  .transform((value) => (value.length === 0 ? null : value))
  .nullable()
  .optional();

const tagBoundSchema = z.number({ error: '范围值必须为有效数字' }).finite('范围值必须为有效数字');

const tagBaseSchema = z.object({
  key: tagKeySchema,
  name: tagNameSchema,
  dataType: tagDataTypeSchema,
  accessMode: tagAccessModeSchema,
  unit: tagUnitSchema,
  min: tagBoundSchema.nullable().optional(),
  max: tagBoundSchema.nullable().optional(),
});

function validateTagBounds(
  data: { dataType: TagDataType; min?: number | null; max?: number | null },
  ctx: z.RefinementCtx,
): void {
  const hasMin = data.min !== undefined && data.min !== null;
  const hasMax = data.max !== undefined && data.max !== null;

  if (data.dataType !== 'number') {
    if (hasMin) {
      ctx.addIssue({
        code: 'custom',
        path: ['min'],
        message: '仅 number 类型 Tag 支持设置 min/max 范围',
      });
    }
    if (hasMax) {
      ctx.addIssue({
        code: 'custom',
        path: ['max'],
        message: '仅 number 类型 Tag 支持设置 min/max 范围',
      });
    }
    return;
  }

  if (hasMin && hasMax && (data.min as number) > (data.max as number)) {
    ctx.addIssue({
      code: 'custom',
      path: ['min'],
      message: '最小值不能大于最大值',
    });
  }
}

export const createTagSchema = tagBaseSchema.superRefine(validateTagBounds);
export type CreateTagInput = z.infer<typeof createTagSchema>;

export const updateTagSchema = tagBaseSchema.superRefine(validateTagBounds);
export type UpdateTagInput = z.infer<typeof updateTagSchema>;

export const tagSummarySchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  gatewayId: z.string().min(1),
  deviceId: z.string().min(1),
  key: z.string().min(1),
  name: z.string().min(1),
  dataType: tagDataTypeSchema,
  accessMode: tagAccessModeSchema,
  unit: z.string().nullable(),
  min: z.number().nullable(),
  max: z.number().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export type TagSummary = z.infer<typeof tagSummarySchema>;

export const mqttBrokerEndpointSchema = z.object({
  host: z.string().min(1),
  port: z.number().int().positive(),
});

export type MqttBrokerEndpoint = z.infer<typeof mqttBrokerEndpointSchema>;

export const sampleTelemetryValueSchema = z.union([z.number(), z.boolean(), z.string()]);

export const sampleTelemetryPayloadSchema = z.object({
  ts: z.string().min(1),
  values: z.record(z.string(), sampleTelemetryValueSchema),
});

export type SampleTelemetryPayload = z.infer<typeof sampleTelemetryPayloadSchema>;

export interface SampleTagInput {
  key: string;
  dataType: TagDataType;
  min?: number | null;
  max?: number | null;
}

export function buildSampleTelemetryPayload(
  tags: readonly SampleTagInput[],
  now: Date = new Date(),
): SampleTelemetryPayload {
  const ts = now.toISOString();
  if (tags.length === 0) {
    return {
      ts,
      values: {
        inlet_flow: 124.6,
        do_level: 2.42,
      },
    };
  }

  const values: Record<string, number | boolean | string> = {};
  for (const tag of tags.slice(0, 3)) {
    if (tag.dataType === 'boolean') {
      values[tag.key] = true;
    } else if (tag.dataType === 'string') {
      values[tag.key] = 'auto';
    } else if (
      tag.min !== null &&
      tag.min !== undefined &&
      tag.max !== null &&
      tag.max !== undefined
    ) {
      const midpoint = (tag.min + tag.max) / 2;
      values[tag.key] = Number(midpoint.toFixed(2));
    } else if (tag.min !== null && tag.min !== undefined) {
      values[tag.key] = Number((tag.min + 1).toFixed(2));
    } else if (tag.max !== null && tag.max !== undefined) {
      values[tag.key] = Number((tag.max - 1).toFixed(2));
    } else {
      values[tag.key] = 25.4;
    }
  }

  return { ts, values };
}

export const gatewayDetailResponseSchema = gatewayResponseSchema.extend({
  broker: mqttBrokerEndpointSchema,
  aclRoleName: z.string().min(1),
  samplePayload: sampleTelemetryPayloadSchema,
  devices: z.array(deviceSummarySchema),
});

export type GatewayDetailResponse = z.infer<typeof gatewayDetailResponseSchema>;

export const deviceListResponseSchema = z.object({
  devices: z.array(deviceSummarySchema),
});

export type DeviceListResponse = z.infer<typeof deviceListResponseSchema>;

export const deviceResponseSchema = z.object({
  device: deviceSummarySchema,
});

export type DeviceResponse = z.infer<typeof deviceResponseSchema>;

export const deviceDetailResponseSchema = z.object({
  gateway: gatewaySummarySchema,
  device: deviceSummarySchema,
  tags: z.array(tagSummarySchema),
});

export type DeviceDetailResponse = z.infer<typeof deviceDetailResponseSchema>;

export const deleteDeviceResponseSchema = z.object({
  success: z.literal(true),
});

export type DeleteDeviceResponse = z.infer<typeof deleteDeviceResponseSchema>;

export const tagListResponseSchema = z.object({
  tags: z.array(tagSummarySchema),
});

export type TagListResponse = z.infer<typeof tagListResponseSchema>;

export const tagResponseSchema = z.object({
  tag: tagSummarySchema,
});

export type TagResponse = z.infer<typeof tagResponseSchema>;

export const deleteTagResponseSchema = z.object({
  success: z.literal(true),
});

export type DeleteTagResponse = z.infer<typeof deleteTagResponseSchema>;
