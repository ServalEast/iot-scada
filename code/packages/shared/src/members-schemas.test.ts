import { describe, expect, it } from 'vitest';
import {
  createInvitationSchema,
  INVITATION_TTL_DAYS,
  invitableRoleSchema,
  invitableRoles,
  updateMemberRoleSchema,
} from './index';

describe('Invitation Role schemas', () => {
  it('allows only Editor and Viewer for Invitations and Role updates', () => {
    expect(INVITATION_TTL_DAYS).toBe(7);
    expect(invitableRoles).toEqual(['Editor', 'Viewer']);
    expect(invitableRoleSchema.safeParse('Owner').success).toBe(false);
    expect(updateMemberRoleSchema.safeParse({ role: 'Owner' }).success).toBe(false);
    expect(createInvitationSchema.safeParse({ role: 'Owner' }).success).toBe(false);
    expect(createInvitationSchema.parse({ role: 'Editor' })).toEqual({ role: 'Editor' });
    expect(updateMemberRoleSchema.parse({ role: 'Viewer' })).toEqual({ role: 'Viewer' });
  });
});
