import { describe, expect, it } from 'vitest';
import { healthResponseSchema, themeSchema } from './index';

describe('healthResponseSchema', () => {
  it('accepts healthy and unhealthy database states', () => {
    expect(healthResponseSchema.parse({ status: 'ok', database: 'up' })).toEqual({
      status: 'ok',
      database: 'up',
    });
    expect(healthResponseSchema.parse({ status: 'error', database: 'down' })).toEqual({
      status: 'error',
      database: 'down',
    });
  });

  it('rejects unknown states', () => {
    expect(healthResponseSchema.safeParse({ status: 'ok', database: 'maybe' }).success).toBe(false);
    expect(healthResponseSchema.safeParse({ status: 'degraded', database: 'up' }).success).toBe(
      false,
    );
  });
});

describe('themeSchema', () => {
  it('accepts System, Light and Dark preferences', () => {
    expect(themeSchema.options).toEqual(['system', 'light', 'dark']);
    expect(themeSchema.parse('system')).toBe('system');
    expect(themeSchema.parse('light')).toBe('light');
    expect(themeSchema.parse('dark')).toBe('dark');
  });

  it('rejects unsupported theme values', () => {
    expect(themeSchema.safeParse('solarized').success).toBe(false);
  });
});
