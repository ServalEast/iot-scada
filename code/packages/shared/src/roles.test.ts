import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WORKSPACE_NAME,
  meResponseSchema,
  roleSchema,
  roles,
  workspaceSummarySchema,
} from './index';

describe('roleSchema', () => {
  it('exposes exactly the canonical three roles', () => {
    expect(roles).toEqual(['Owner', 'Editor', 'Viewer']);
    expect(roleSchema.options).toEqual(['Owner', 'Editor', 'Viewer']);
    expect(roleSchema.parse('Owner')).toBe('Owner');
    expect(roleSchema.parse('Editor')).toBe('Editor');
    expect(roleSchema.parse('Viewer')).toBe('Viewer');
  });

  it('rejects Better Auth default roles and arbitrary values', () => {
    expect(roleSchema.safeParse('admin').success).toBe(false);
    expect(roleSchema.safeParse('member').success).toBe(false);
    expect(roleSchema.safeParse('owner').success).toBe(false);
  });
});

describe('workspaceSummarySchema', () => {
  it('accepts a canonical Workspace summary with its Role', () => {
    expect(
      workspaceSummarySchema.parse({
        id: 'ws-1',
        name: '默认 Workspace',
        slug: 'default-user-1',
        role: 'Owner',
      }),
    ).toEqual({
      id: 'ws-1',
      name: '默认 Workspace',
      slug: 'default-user-1',
      role: 'Owner',
    });
  });

  it('rejects unknown roles', () => {
    expect(
      workspaceSummarySchema.safeParse({
        id: 'ws-1',
        name: '默认 Workspace',
        slug: 'default-user-1',
        role: 'admin',
      }).success,
    ).toBe(false);
  });
});

describe('meResponseSchema', () => {
  it('validates the current User and active Workspace payload', () => {
    expect(
      meResponseSchema.parse({
        user: { id: 'user-1', name: '林工', email: 'lin@example.com' },
        workspace: {
          id: 'ws-1',
          name: DEFAULT_WORKSPACE_NAME,
          slug: 'default-user-1',
          role: 'Owner',
        },
      }),
    ).toMatchObject({
      user: { id: 'user-1', name: '林工', email: 'lin@example.com' },
      workspace: { role: 'Owner' },
    });
  });

  it('rejects malformed user payloads', () => {
    expect(
      meResponseSchema.safeParse({
        user: { id: 'user-1', name: '林工', email: 'not-an-email' },
        workspace: {
          id: 'ws-1',
          name: DEFAULT_WORKSPACE_NAME,
          slug: 'default-user-1',
          role: 'Owner',
        },
      }).success,
    ).toBe(false);
  });
});
