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

export const WORKSPACE_NAME_MAX_LENGTH = 50;

export const workspaceNameSchema = z
  .string()
  .trim()
  .min(1, '请输入 Workspace 名称')
  .max(WORKSPACE_NAME_MAX_LENGTH, `Workspace 名称不能超过 ${WORKSPACE_NAME_MAX_LENGTH} 个字符`);

export const createWorkspaceSchema = z.object({
  name: workspaceNameSchema,
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;

export const updateWorkspaceSchema = z.object({
  name: workspaceNameSchema,
});

export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;

export const workspaceListResponseSchema = z.object({
  workspaces: z.array(workspaceSummarySchema),
});

export type WorkspaceListResponse = z.infer<typeof workspaceListResponseSchema>;

export const workspaceResponseSchema = z.object({
  workspace: workspaceSummarySchema,
});

export type WorkspaceResponse = z.infer<typeof workspaceResponseSchema>;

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

export const workspaceMemberSummarySchema = memberSummarySchema;

export type WorkspaceMemberSummary = MemberSummary;

export const workspaceMembersResponseSchema = z.object({
  members: z.array(workspaceMemberSummarySchema),
});

export type WorkspaceMembersResponse = z.infer<typeof workspaceMembersResponseSchema>;

export const transferWorkspaceOwnershipSchema = z.object({
  newOwnerMemberId: z.string().min(1),
  confirmationName: z.string().min(1),
});

export type TransferWorkspaceOwnershipInput = z.infer<typeof transferWorkspaceOwnershipSchema>;

export const deleteWorkspaceResponseSchema = z.object({
  success: z.literal(true),
});

export type DeleteWorkspaceResponse = z.infer<typeof deleteWorkspaceResponseSchema>;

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

export const displayNameSchema = z
  .string({ error: '请输入昵称' })
  .trim()
  .min(1, '请输入昵称')
  .max(50, '昵称不能超过 50 个字符');

export const updateProfileSchema = z.object({
  name: displayNameSchema,
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const MIN_PASSWORD_LENGTH = 8;

export const changePasswordSchema = z.object({
  currentPassword: z.string({ error: '请输入当前密码' }).min(1, '请输入当前密码'),
  newPassword: z
    .string({ error: '请输入新密码' })
    .min(MIN_PASSWORD_LENGTH, '新密码至少需要 8 位')
    .max(128, '新密码不能超过 128 个字符'),
});

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const changePasswordResponseSchema = z.object({
  status: z.literal(true),
});

export type ChangePasswordResponse = z.infer<typeof changePasswordResponseSchema>;

export * from './commands';
export * from './devices';
export * from './gateways';
export * from './telemetry';
export * from './visualization';
