import { z } from 'zod';

export const themeSchema = z.enum(['system', 'light', 'dark']);

export type ThemePreference = z.infer<typeof themeSchema>;

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'error']),
  database: z.enum(['up', 'down']),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const roles = ['Owner', 'Editor', 'Viewer'] as const;

export const roleSchema = z.enum(roles);

export type Role = z.infer<typeof roleSchema>;

export const DEFAULT_WORKSPACE_NAME = '默认 Workspace';

export const workspaceSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  role: roleSchema,
});

export type WorkspaceSummary = z.infer<typeof workspaceSummarySchema>;

export const userSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  email: z.email(),
});

export type UserSummary = z.infer<typeof userSummarySchema>;

export const meResponseSchema = z.object({
  user: userSummarySchema,
  workspace: workspaceSummarySchema,
});

export type MeResponse = z.infer<typeof meResponseSchema>;

export const invitableRoles = ['Editor', 'Viewer'] as const;

export const invitableRoleSchema = z.enum(invitableRoles);

export type InvitableRole = z.infer<typeof invitableRoleSchema>;

export const INVITATION_TTL_DAYS = 7;

export const apiErrorSchema = z.object({
  error: z.string().min(1),
  message: z.string().min(1),
});

export type ApiErrorBody = z.infer<typeof apiErrorSchema>;

export const successResponseSchema = z.object({
  success: z.literal(true),
});

export type SuccessResponse = z.infer<typeof successResponseSchema>;

export const memberSummarySchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  name: z.string().min(1),
  email: z.email(),
  role: roleSchema,
});

export type MemberSummary = z.infer<typeof memberSummarySchema>;

export const membersResponseSchema = z.object({
  members: z.array(memberSummarySchema),
});

export type MembersResponse = z.infer<typeof membersResponseSchema>;

export const updateMemberRoleSchema = z.object({
  role: invitableRoleSchema,
});

export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;

export const memberResponseSchema = z.object({
  member: memberSummarySchema,
});

export type MemberResponse = z.infer<typeof memberResponseSchema>;

export const createInvitationSchema = z.object({
  role: invitableRoleSchema,
});

export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;

export const invitationSummarySchema = z.object({
  id: z.string().min(1),
  role: invitableRoleSchema,
  expiresAt: z.string().min(1),
  createdAt: z.string().min(1),
  inviterName: z.string().min(1),
});

export type InvitationSummary = z.infer<typeof invitationSummarySchema>;

export const invitationsResponseSchema = z.object({
  invitations: z.array(invitationSummarySchema),
});

export type InvitationsResponse = z.infer<typeof invitationsResponseSchema>;

export const invitationResponseSchema = z.object({
  invitation: invitationSummarySchema,
});

export type InvitationResponse = z.infer<typeof invitationResponseSchema>;

export const invitationDetailSchema = z.object({
  id: z.string().min(1),
  workspace: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
  }),
  role: invitableRoleSchema,
  inviter: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    email: z.email(),
  }),
  expiresAt: z.string().min(1),
  createdAt: z.string().min(1),
  alreadyMember: z.boolean(),
});

export type InvitationDetail = z.infer<typeof invitationDetailSchema>;

export const invitationDetailResponseSchema = z.object({
  invitation: invitationDetailSchema,
});

export type InvitationDetailResponse = z.infer<typeof invitationDetailResponseSchema>;

export const acceptInvitationResponseSchema = z.object({
  workspace: workspaceSummarySchema,
  alreadyMember: z.boolean(),
});

export type AcceptInvitationResponse = z.infer<typeof acceptInvitationResponseSchema>;
