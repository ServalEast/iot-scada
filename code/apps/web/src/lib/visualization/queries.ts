/** React Query keys for the Workspace-scoped visualization repositories. */
export const visualizationQueryKeys = {
  all: (workspaceId: string) => ['visualizations', workspaceId] as const,
  canvases: (workspaceId: string) => ['visualizations', workspaceId, 'canvases'] as const,
  dashboards: (workspaceId: string) => ['visualizations', workspaceId, 'dashboards'] as const,
};
