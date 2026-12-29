import { describe, expect, it } from 'vitest';
import {
  deviceLatestTelemetryResponseSchema,
  gatewayStatusPayloadSchema,
  tagTelemetryHistoryResponseSchema,
  telemetryHistoryQuerySchema,
  telemetryPayloadSchema,
  telemetryRangeSchema,
  telemetryRangeToMs,
} from './telemetry';

describe('telemetry shared schemas', () => {
  it('accepts valid telemetry ranges and maps them to milliseconds', () => {
    expect(telemetryRangeSchema.parse('15m')).toBe('15m');
    expect(telemetryRangeSchema.parse('1h')).toBe('1h');
    expect(telemetryRangeSchema.parse('6h')).toBe('6h');
    expect(telemetryRangeSchema.parse('24h')).toBe('24h');
    expect(telemetryRangeSchema.safeParse('7d').success).toBe(false);

    expect(telemetryRangeToMs('15m')).toBe(15 * 60 * 1000);
    expect(telemetryRangeToMs('1h')).toBe(60 * 60 * 1000);
    expect(telemetryRangeToMs('6h')).toBe(6 * 60 * 60 * 1000);
    expect(telemetryRangeToMs('24h')).toBe(24 * 60 * 60 * 1000);

    expect(telemetryHistoryQuerySchema.parse({})).toEqual({ range: '1h' });
    expect(telemetryHistoryQuerySchema.parse({ range: '6h' })).toEqual({ range: '6h' });
  });

  it('parses telemetry envelopes with optional ts and arbitrary per-tag values for whitelist filtering', () => {
    const withTs = telemetryPayloadSchema.parse({
      ts: '2026-04-01T12:00:00.000Z',
      values: { do_level: 2.42, blower_run: true, mode: 'auto', bad: { nested: 1 } },
    });
    expect(withTs.ts).toBe('2026-04-01T12:00:00.000Z');
    expect(withTs.values.do_level).toBe(2.42);

    const withoutTs = telemetryPayloadSchema.parse({ values: { do_level: 1.9 } });
    expect(withoutTs.ts).toBeUndefined();

    expect(telemetryPayloadSchema.safeParse({ values: [] }).success).toBe(false);
    expect(telemetryPayloadSchema.safeParse({}).success).toBe(false);
  });

  it('parses LWT status payloads strictly', () => {
    expect(gatewayStatusPayloadSchema.parse({ online: true })).toEqual({ online: true });
    expect(gatewayStatusPayloadSchema.parse({ online: false })).toEqual({ online: false });
    expect(gatewayStatusPayloadSchema.safeParse({ online: 'true' }).success).toBe(false);
    expect(gatewayStatusPayloadSchema.safeParse({}).success).toBe(false);
  });

  it('validates latest telemetry and history response contracts', () => {
    const latest = deviceLatestTelemetryResponseSchema.parse({
      gatewayOnline: true,
      gatewayLastSeenAt: '2026-04-01T12:00:00.000Z',
      values: [
        {
          tagId: 'tag-1',
          key: 'do_level',
          value: 2.42,
          quality: 'good',
          ts: '2026-04-01T12:00:00.000Z',
        },
        {
          tagId: 'tag-2',
          key: 'ph_value',
          value: null,
          quality: null,
          ts: null,
        },
      ],
    });
    expect(latest.values).toHaveLength(2);

    const history = tagTelemetryHistoryResponseSchema.parse({
      tagId: 'tag-1',
      key: 'do_level',
      dataType: 'number',
      unit: 'mg/L',
      range: '1h',
      from: '2026-04-01T11:00:00.000Z',
      to: '2026-04-01T12:00:00.000Z',
      stats: { count: 2, min: 1.86, avg: 2.14, max: 2.42 },
      samples: [
        { ts: '2026-04-01T12:00:00.000Z', value: 2.42, quality: 'good' },
        { ts: '2026-04-01T11:58:00.000Z', value: 1.86, quality: 'good' },
      ],
    });
    expect(history.stats.avg).toBe(2.14);
  });
});
