import type { AppType } from '@iot-scada/api';
import {
  changePasswordResponseSchema,
  healthResponseSchema,
  meResponseSchema,
  type ChangePasswordInput,
  type HealthResponse,
  type MeResponse,
  type UpdateProfileInput,
} from '@iot-scada/shared';
import { hc } from 'hono/client';

const apiBaseUrl = import.meta.env.VITE_API_URL ?? '';

export const apiClient = hc<AppType>(apiBaseUrl, {
  init: {
    credentials: 'include',
  },
});

export const meQueryKey = ['me'] as const;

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
  return new ApiRequestError(response.status, body?.error, body?.message);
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
