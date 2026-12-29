import {
  commandListResponseSchema,
  commandResponseSchema,
  deleteDeviceResponseSchema,
  deleteTagResponseSchema,
  deviceDetailResponseSchema,
  deviceLatestTelemetryResponseSchema,
  deviceListResponseSchema,
  deviceResponseSchema,
  gatewayDetailResponseSchema,
  tagListResponseSchema,
  tagResponseSchema,
  tagTelemetryHistoryResponseSchema,
  type CommandListResponse,
  type CommandResponse,
  type CreateDeviceInput,
  type CreateTagInput,
  type DeleteDeviceResponse,
  type DeleteTagResponse,
  type DeviceDetailResponse,
  type DeviceLatestTelemetryResponse,
  type DeviceListResponse,
  type DeviceResponse,
  type DispatchCommandInput,
  type GatewayDetailResponse,
  type TagListResponse,
  type TagResponse,
  type TagTelemetryHistoryResponse,
  type TelemetryRange,
  type UpdateDeviceInput,
  type UpdateTagInput,
} from '@iot-scada/shared';
import { ApiRequestError } from './api';

export const gatewayDetailQueryKey = (workspaceId: string, gatewayId: string) =>
  ['workspaces', workspaceId, 'gateways', gatewayId, 'detail'] as const;

export const deviceDetailQueryKey = (workspaceId: string, gatewayId: string, deviceId: string) =>
  ['workspaces', workspaceId, 'gateways', gatewayId, 'devices', deviceId] as const;

export const latestTelemetryQueryKey = (workspaceId: string, gatewayId: string, deviceId: string) =>
  ['workspaces', workspaceId, 'gateways', gatewayId, 'devices', deviceId, 'latest'] as const;

export const deviceCommandsQueryKey = (workspaceId: string, gatewayId: string, deviceId: string) =>
  ['workspaces', workspaceId, 'gateways', gatewayId, 'devices', deviceId, 'commands'] as const;

export const tagTelemetryHistoryQueryKey = (
  workspaceId: string,
  gatewayId: string,
  deviceId: string,
  tagId: string,
  range: TelemetryRange,
) =>
  [
    'workspaces',
    workspaceId,
    'gateways',
    gatewayId,
    'devices',
    deviceId,
    'tags',
    tagId,
    'telemetry',
    range,
  ] as const;

const DEVICE_TAG_ERROR_MESSAGES: Record<string, string> = {
  unauthorized: '登录状态已失效，请重新登录',
  forbidden: '无权执行此操作（仅 Owner 或 Editor 可管理 Device / Tag）',
  workspace_not_found: 'Workspace 不存在或已被删除',
  gateway_not_found: 'Gateway 不存在或已被删除',
  device_not_found: 'Device 不存在或已被删除',
  tag_not_found: 'Tag 不存在或已被删除',
  duplicate_key: 'Key 已存在，请更换后重试',
  tag_readonly: '只读点位不允许下发控制指令',
  invalid_value_type: '设定值类型与点位不匹配',
  value_out_of_range: '设定值超出允许范围',
  broker_publish_failed: 'MQTT 指令下发失败，请检查 Broker 连接',
  validation_error: '输入内容无效，请检查后重试',
  internal_server_error: '服务器错误，请稍后重试',
};

async function toDeviceApiError(response: Response): Promise<ApiRequestError> {
  let body: { error?: string; message?: string } | null;
  try {
    body = (await response.json()) as { error?: string; message?: string };
  } catch {
    body = null;
  }
  const code = body?.error;
  const fallback = code ? DEVICE_TAG_ERROR_MESSAGES[code] : undefined;
  return new ApiRequestError(
    response.status,
    code,
    body?.message ?? fallback ?? `请求失败（${response.status}）`,
  );
}

async function requestJson(url: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) {
    throw await toDeviceApiError(response);
  }
  return response.json();
}

export async function fetchGatewayDetail(
  workspaceId: string,
  gatewayId: string,
): Promise<GatewayDetailResponse> {
  const data = await requestJson(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/gateways/${encodeURIComponent(gatewayId)}`,
  );
  return gatewayDetailResponseSchema.parse(data);
}

export async function fetchDevices(
  workspaceId: string,
  gatewayId: string,
): Promise<DeviceListResponse> {
  const data = await requestJson(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/gateways/${encodeURIComponent(gatewayId)}/devices`,
  );
  return deviceListResponseSchema.parse(data);
}

export async function fetchDeviceDetail(
  workspaceId: string,
  gatewayId: string,
  deviceId: string,
): Promise<DeviceDetailResponse> {
  const data = await requestJson(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/gateways/${encodeURIComponent(gatewayId)}/devices/${encodeURIComponent(deviceId)}`,
  );
  return deviceDetailResponseSchema.parse(data);
}

export async function createDevice(
  workspaceId: string,
  gatewayId: string,
  input: CreateDeviceInput,
): Promise<DeviceResponse> {
  const data = await requestJson(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/gateways/${encodeURIComponent(gatewayId)}/devices`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
  return deviceResponseSchema.parse(data);
}

export async function updateDevice(
  workspaceId: string,
  gatewayId: string,
  deviceId: string,
  input: UpdateDeviceInput,
): Promise<DeviceResponse> {
  const data = await requestJson(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/gateways/${encodeURIComponent(gatewayId)}/devices/${encodeURIComponent(deviceId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
  return deviceResponseSchema.parse(data);
}

export async function deleteDevice(
  workspaceId: string,
  gatewayId: string,
  deviceId: string,
): Promise<DeleteDeviceResponse> {
  const data = await requestJson(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/gateways/${encodeURIComponent(gatewayId)}/devices/${encodeURIComponent(deviceId)}`,
    { method: 'DELETE' },
  );
  return deleteDeviceResponseSchema.parse(data);
}

export async function fetchTags(
  workspaceId: string,
  gatewayId: string,
  deviceId: string,
): Promise<TagListResponse> {
  const data = await requestJson(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/gateways/${encodeURIComponent(gatewayId)}/devices/${encodeURIComponent(deviceId)}/tags`,
  );
  return tagListResponseSchema.parse(data);
}

export async function createTag(
  workspaceId: string,
  gatewayId: string,
  deviceId: string,
  input: CreateTagInput,
): Promise<TagResponse> {
  const data = await requestJson(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/gateways/${encodeURIComponent(gatewayId)}/devices/${encodeURIComponent(deviceId)}/tags`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
  return tagResponseSchema.parse(data);
}

export async function updateTag(
  workspaceId: string,
  gatewayId: string,
  deviceId: string,
  tagId: string,
  input: UpdateTagInput,
): Promise<TagResponse> {
  const data = await requestJson(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/gateways/${encodeURIComponent(gatewayId)}/devices/${encodeURIComponent(deviceId)}/tags/${encodeURIComponent(tagId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
  return tagResponseSchema.parse(data);
}

export async function deleteTag(
  workspaceId: string,
  gatewayId: string,
  deviceId: string,
  tagId: string,
): Promise<DeleteTagResponse> {
  const data = await requestJson(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/gateways/${encodeURIComponent(gatewayId)}/devices/${encodeURIComponent(deviceId)}/tags/${encodeURIComponent(tagId)}`,
    { method: 'DELETE' },
  );
  return deleteTagResponseSchema.parse(data);
}

export async function fetchDeviceLatestTelemetry(
  workspaceId: string,
  gatewayId: string,
  deviceId: string,
): Promise<DeviceLatestTelemetryResponse> {
  const data = await requestJson(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/gateways/${encodeURIComponent(gatewayId)}/devices/${encodeURIComponent(deviceId)}/telemetry/latest`,
  );
  return deviceLatestTelemetryResponseSchema.parse(data);
}

export async function fetchTagTelemetryHistory(
  workspaceId: string,
  gatewayId: string,
  deviceId: string,
  tagId: string,
  range: TelemetryRange,
): Promise<TagTelemetryHistoryResponse> {
  const data = await requestJson(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/gateways/${encodeURIComponent(gatewayId)}/devices/${encodeURIComponent(deviceId)}/tags/${encodeURIComponent(tagId)}/telemetry?range=${encodeURIComponent(range)}`,
  );
  return tagTelemetryHistoryResponseSchema.parse(data);
}

export async function fetchDeviceCommands(
  workspaceId: string,
  gatewayId: string,
  deviceId: string,
): Promise<CommandListResponse> {
  const data = await requestJson(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/gateways/${encodeURIComponent(gatewayId)}/devices/${encodeURIComponent(deviceId)}/commands`,
  );
  return commandListResponseSchema.parse(data);
}

export async function dispatchDeviceCommand(
  workspaceId: string,
  gatewayId: string,
  deviceId: string,
  input: DispatchCommandInput,
): Promise<CommandResponse> {
  const data = await requestJson(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/gateways/${encodeURIComponent(gatewayId)}/devices/${encodeURIComponent(deviceId)}/commands`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
  return commandResponseSchema.parse(data);
}
