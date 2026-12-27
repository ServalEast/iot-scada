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
