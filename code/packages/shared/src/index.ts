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

export const workspaceMemberSummarySchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  name: z.string().min(1),
  email: z.email(),
  role: roleSchema,
});

export type WorkspaceMemberSummary = z.infer<typeof workspaceMemberSummarySchema>;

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
