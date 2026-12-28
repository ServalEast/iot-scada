import { describe, expect, it } from 'vitest';
import {
  createWorkspaceSchema,
  healthResponseSchema,
  themeSchema,
  transferWorkspaceOwnershipSchema,
  updateWorkspaceSchema,
} from './index';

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

describe('workspace schemas', () => {
  it('trims Workspace names and enforces nonempty and maximum length', () => {
    expect(createWorkspaceSchema.parse({ name: '  城东污水处理站  ' })).toEqual({
      name: '城东污水处理站',
    });
    expect(updateWorkspaceSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(updateWorkspaceSchema.safeParse({ name: '空'.repeat(50) }).success).toBe(true);
    expect(updateWorkspaceSchema.safeParse({ name: '空'.repeat(51) }).success).toBe(false);
  });

  it('requires a target Member and confirmation name for ownership transfer', () => {
    expect(
      transferWorkspaceOwnershipSchema.parse({
        newOwnerMemberId: 'member-1',
        confirmationName: '城东污水处理站',
      }),
    ).toEqual({
      newOwnerMemberId: 'member-1',
      confirmationName: '城东污水处理站',
    });
    expect(
      transferWorkspaceOwnershipSchema.safeParse({
        newOwnerMemberId: '',
        confirmationName: '城东污水处理站',
      }).success,
    ).toBe(false);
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
