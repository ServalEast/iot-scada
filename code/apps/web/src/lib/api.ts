import type { AppType } from '@iot-scada/api';
import {
  changePasswordResponseSchema,
  deleteWorkspaceResponseSchema,
  healthResponseSchema,
  meResponseSchema,
  workspaceListResponseSchema,
  workspaceMembersResponseSchema,
  workspaceResponseSchema,
  type ChangePasswordInput,
  type CreateWorkspaceInput,
  type DeleteWorkspaceResponse,
  type HealthResponse,
  type MeResponse,
  type TransferWorkspaceOwnershipInput,
  type UpdateProfileInput,
  type UpdateWorkspaceInput,
  type WorkspaceListResponse,
  type WorkspaceMembersResponse,
  type WorkspaceResponse,
} from '@iot-scada/shared';
import { hc } from 'hono/client';

const apiBaseUrl = import.meta.env.VITE_API_URL ?? '';

export const apiClient = hc<AppType>(apiBaseUrl, {
  init: {
    credentials: 'include',
  },
});

export const meQueryKey = ['me'] as const;
export const workspacesQueryKey = ['workspaces'] as const;
export const workspaceMembersQueryKey = (workspaceId: string) =>
  ['workspaces', workspaceId, 'members'] as const;

/** React Query keys for Workspace-scoped visualization caches (Canvases & Dashboards). */
export const visualizationQueryKeys = {
  all: (workspaceId: string) => ['visualizations', workspaceId] as const,
  canvases: (workspaceId: string) => ['visualizations', workspaceId, 'canvases'] as const,
  dashboards: (workspaceId: string) => ['visualizations', workspaceId, 'dashboards'] as const,
};

const API_ERROR_MESSAGES: Record<string, string> = {
  unauthorized: '登录状态已失效，请重新登录',
  forbidden: '无权执行此操作（仅 Owner 可管理 Workspace）',
  workspace_not_found: 'Workspace 不存在或已被删除',
  invalid_request: '输入内容无效，请检查后重试',
  name_confirmation_mismatch: '空间名称不匹配，请输入完整且准确的 Workspace 名称',
  cannot_transfer_to_self: '不能将所有权转让给自己',
  member_not_found: '目标 Member 不存在或不属于当前 Workspace',
  already_owner: '该 Member 已经是 Owner',
  internal_server_error: '服务器错误，请稍后重试',
};

interface ApiErrorBody {
  error?: string;
  message?: string;
}

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, code?: string, message?: string) {
    super(message ?? code ?? `Request failed (${status})`);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
  }
}

async function toApiRequestError(response: Response): Promise<ApiRequestError> {
  let body: ApiErrorBody | null;
  try {
    body = (await response.json()) as ApiErrorBody;
  } catch {
    body = null;
  }
  const code = body?.error;
  const fallback = code ? API_ERROR_MESSAGES[code] : undefined;
  return new ApiRequestError(
    response.status,
    code,
    body?.message ?? fallback ?? `请求失败（${response.status}）`,
  );
}

export async function fetchHealth(): Promise<HealthResponse> {
  const response = await apiClient.api.health.$get();
  const data: HealthResponse = await response.json();
  return healthResponseSchema.parse(data);
}

export async function fetchMe(): Promise<MeResponse> {
  const response = await apiClient.api.me.$get();
  if (!response.ok) {
    throw await toApiRequestError(response);
  }
  const data: MeResponse = await response.json();
  return meResponseSchema.parse(data);
}

export async function fetchWorkspaces(): Promise<WorkspaceListResponse> {
  const response = await apiClient.api.workspaces.$get();
  if (!response.ok) {
    throw await toApiRequestError(response);
  }
  const data: WorkspaceListResponse = await response.json();
  return workspaceListResponseSchema.parse(data);
}

export async function createWorkspace(input: CreateWorkspaceInput): Promise<WorkspaceResponse> {
  const response = await apiClient.api.workspaces.$post({ json: input });
  if (!response.ok) {
    throw await toApiRequestError(response);
  }
  const data: WorkspaceResponse = await response.json();
  return workspaceResponseSchema.parse(data);
}

export async function activateWorkspace(workspaceId: string): Promise<WorkspaceResponse> {
  const response = await apiClient.api.workspaces[':id'].activate.$post({
    param: { id: workspaceId },
  });
  if (!response.ok) {
    throw await toApiRequestError(response);
  }
  const data: WorkspaceResponse = await response.json();
  return workspaceResponseSchema.parse(data);
}

export async function fetchWorkspaceMembers(
  workspaceId: string,
): Promise<WorkspaceMembersResponse> {
  const response = await apiClient.api.workspaces[':id'].members.$get({
    param: { id: workspaceId },
  });
  if (!response.ok) {
    throw await toApiRequestError(response);
  }
  const data: WorkspaceMembersResponse = await response.json();
  return workspaceMembersResponseSchema.parse(data);
}

export async function updateWorkspace(
  workspaceId: string,
  input: UpdateWorkspaceInput,
): Promise<WorkspaceResponse> {
  const response = await apiClient.api.workspaces[':id'].$patch({
    param: { id: workspaceId },
    json: input,
  });
  if (!response.ok) {
    throw await toApiRequestError(response);
  }
  const data: WorkspaceResponse = await response.json();
  return workspaceResponseSchema.parse(data);
}

export async function transferWorkspaceOwnership(
  workspaceId: string,
  input: TransferWorkspaceOwnershipInput,
): Promise<WorkspaceResponse> {
  const response = await apiClient.api.workspaces[':id'].transfer.$post({
    param: { id: workspaceId },
    json: input,
  });
  if (!response.ok) {
    throw await toApiRequestError(response);
  }
  const data: WorkspaceResponse = await response.json();
  return workspaceResponseSchema.parse(data);
}

export async function deleteWorkspace(workspaceId: string): Promise<DeleteWorkspaceResponse> {
  const response = await apiClient.api.workspaces[':id'].$delete({
    param: { id: workspaceId },
  });
  if (!response.ok) {
    throw await toApiRequestError(response);
  }
  const data: DeleteWorkspaceResponse = await response.json();
  return deleteWorkspaceResponseSchema.parse(data);
}

export async function updateProfile(input: UpdateProfileInput): Promise<MeResponse> {
  const response = await apiClient.api.me.$patch({ json: input });
  if (!response.ok) {
    throw await toApiRequestError(response);
  }
  const data: unknown = await response.json();
  return meResponseSchema.parse(data);
}

export async function changePassword(input: ChangePasswordInput): Promise<void> {
  const response = await apiClient.api.me.password.$post({ json: input });
  if (!response.ok) {
    throw await toApiRequestError(response);
  }
  const data: unknown = await response.json();
  changePasswordResponseSchema.parse(data);
}
