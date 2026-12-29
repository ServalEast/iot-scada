import {
  deleteGatewayResponseSchema,
  gatewayCredentialsResponseSchema,
  gatewayListResponseSchema,
  gatewayResponseSchema,
  type CreateGatewayInput,
  type DeleteGatewayResponse,
  type GatewayCredentialsResponse,
  type GatewayListResponse,
  type GatewayResponse,
  type GatewayStatusFilter,
  type UpdateGatewayInput,
} from '@iot-scada/shared';
import { apiClient, ApiRequestError } from './api';

export const gatewaysQueryKey = (workspaceId: string) =>
  ['workspaces', workspaceId, 'gateways'] as const;

export const gatewayListQueryKey = (
  workspaceId: string,
  params: { q: string; status: GatewayStatusFilter },
) => ['workspaces', workspaceId, 'gateways', params] as const;

const GATEWAY_ERROR_MESSAGES: Record<string, string> = {
  unauthorized: '登录状态已失效，请重新登录',
  forbidden: '无权执行此操作（仅 Owner 或 Editor 可管理 Gateway）',
  workspace_not_found: 'Workspace 不存在或已被删除',
  gateway_not_found: 'Gateway 不存在或已被删除',
  validation_error: '输入内容无效，请检查后重试',
  broker_unavailable: 'MQTT Broker 当前未连接，请稍后重试',
  broker_sync_failed: '同步 Mosquitto 动态权限失败，请重试',
  internal_server_error: '服务器错误，请稍后重试',
};

async function toGatewayApiError(response: Response): Promise<ApiRequestError> {
  let body: { error?: string; message?: string } | null;
  try {
    body = (await response.json()) as { error?: string; message?: string };
  } catch {
    body = null;
  }
  const code = body?.error;
  const fallback = code ? GATEWAY_ERROR_MESSAGES[code] : undefined;
  return new ApiRequestError(
    response.status,
    code,
    body?.message ?? fallback ?? `请求失败（${response.status}）`,
  );
}

export interface FetchGatewaysParams {
  q?: string;
  status?: GatewayStatusFilter;
}

export async function fetchGateways(
  workspaceId: string,
  params: FetchGatewaysParams = {},
): Promise<GatewayListResponse> {
  const query: { q?: string; status?: GatewayStatusFilter } = {};
  if (params.q && params.q.trim().length > 0) {
    query.q = params.q.trim();
  }
  if (params.status && params.status !== 'all') {
    query.status = params.status;
  }
  const response = await apiClient.api.workspaces[':workspaceId'].gateways.$get({
    param: { workspaceId },
    query,
  });
  if (!response.ok) {
    throw await toGatewayApiError(response);
  }
  const data: unknown = await response.json();
  return gatewayListResponseSchema.parse(data);
}

export async function createGateway(
  workspaceId: string,
  input: CreateGatewayInput,
): Promise<GatewayCredentialsResponse> {
  const response = await apiClient.api.workspaces[':workspaceId'].gateways.$post({
    param: { workspaceId },
    json: input,
  });
  if (!response.ok) {
    throw await toGatewayApiError(response);
  }
  const data: unknown = await response.json();
  return gatewayCredentialsResponseSchema.parse(data);
}

export async function updateGateway(
  workspaceId: string,
  gatewayId: string,
  input: UpdateGatewayInput,
): Promise<GatewayResponse> {
  const response = await apiClient.api.workspaces[':workspaceId'].gateways[':gatewayId'].$patch({
    param: { workspaceId, gatewayId },
    json: input,
  });
  if (!response.ok) {
    throw await toGatewayApiError(response);
  }
  const data: unknown = await response.json();
  return gatewayResponseSchema.parse(data);
}

export async function rotateGatewayPassword(
  workspaceId: string,
  gatewayId: string,
): Promise<GatewayCredentialsResponse> {
  const response = await apiClient.api.workspaces[':workspaceId'].gateways[
    ':gatewayId'
  ].rotate.$post({
    param: { workspaceId, gatewayId },
  });
  if (!response.ok) {
    throw await toGatewayApiError(response);
  }
  const data: unknown = await response.json();
  return gatewayCredentialsResponseSchema.parse(data);
}

export async function deleteGateway(
  workspaceId: string,
  gatewayId: string,
): Promise<DeleteGatewayResponse> {
  const response = await apiClient.api.workspaces[':workspaceId'].gateways[':gatewayId'].$delete({
    param: { workspaceId, gatewayId },
  });
  if (!response.ok) {
    throw await toGatewayApiError(response);
  }
  const data: unknown = await response.json();
  return deleteGatewayResponseSchema.parse(data);
}
