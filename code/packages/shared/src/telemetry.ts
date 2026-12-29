import { z } from 'zod';
import { tagDataTypeSchema } from './devices';

export const telemetryRanges = ['15m', '1h', '6h', '24h'] as const;
export const telemetryRangeSchema = z.enum(telemetryRanges);
export type TelemetryRange = z.infer<typeof telemetryRangeSchema>;

const RANGE_MS: Record<TelemetryRange, number> = {
  '15m': 15 * 60 * 1000,
  '1h': 60 * 60 * 1000,
  '6h': 6 * 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
};

export function telemetryRangeToMs(range: TelemetryRange): number {
  return RANGE_MS[range];
}

export const telemetryHistoryQuerySchema = z.object({
  range: telemetryRangeSchema.default('1h'),
});

export type TelemetryHistoryQuery = z.infer<typeof telemetryHistoryQuerySchema>;

export const telemetryQualities = ['good', 'bad', 'uncertain'] as const;
export const telemetryQualitySchema = z.enum(telemetryQualities);
export type TelemetryQuality = z.infer<typeof telemetryQualitySchema>;

export const telemetryValueSchema = z.union([z.number().finite(), z.boolean(), z.string()]);
export type TelemetryValue = z.infer<typeof telemetryValueSchema>;

export const telemetryPayloadSchema = z.object({
  ts: z.string().min(1).optional(),
  values: z.record(z.string(), z.unknown()),
});

export type TelemetryPayload = z.infer<typeof telemetryPayloadSchema>;

export const gatewayStatusPayloadSchema = z.object({
  online: z.boolean(),
});

export type GatewayStatusPayload = z.infer<typeof gatewayStatusPayloadSchema>;

export const latestTagValueSchema = z.object({
  tagId: z.string().min(1),
  key: z.string().min(1),
  value: telemetryValueSchema.nullable(),
  quality: telemetryQualitySchema.nullable(),
  ts: z.string().nullable(),
});

export type LatestTagValue = z.infer<typeof latestTagValueSchema>;

export const deviceLatestTelemetryResponseSchema = z.object({
  gatewayOnline: z.boolean(),
  gatewayLastSeenAt: z.string().nullable(),
  values: z.array(latestTagValueSchema),
});

export type DeviceLatestTelemetryResponse = z.infer<typeof deviceLatestTelemetryResponseSchema>;

export const telemetrySampleSchema = z.object({
  ts: z.string().min(1),
  value: telemetryValueSchema,
  quality: telemetryQualitySchema,
});

export type TelemetrySample = z.infer<typeof telemetrySampleSchema>;

export const telemetryStatsSchema = z.object({
  count: z.number().int().nonnegative(),
  min: z.number().nullable(),
  avg: z.number().nullable(),
  max: z.number().nullable(),
});

export type TelemetryStats = z.infer<typeof telemetryStatsSchema>;

export const tagTelemetryHistoryResponseSchema = z.object({
  tagId: z.string().min(1),
  key: z.string().min(1),
  dataType: tagDataTypeSchema,
  unit: z.string().nullable(),
  range: telemetryRangeSchema,
  from: z.string().min(1),
  to: z.string().min(1),
  stats: telemetryStatsSchema,
  samples: z.array(telemetrySampleSchema),
});

export type TagTelemetryHistoryResponse = z.infer<typeof tagTelemetryHistoryResponseSchema>;
