import type { AppType } from '@iot-scada/api';
import {
  healthResponseSchema,
  meResponseSchema,
  type HealthResponse,
  type MeResponse,
} from '@iot-scada/shared';
import { hc } from 'hono/client';

const apiBaseUrl = import.meta.env.VITE_API_URL ?? '';

export const apiClient = hc<AppType>(apiBaseUrl, {
  init: {
    credentials: 'include',
  },
});

export const meQueryKey = ['me'] as const;

export async function fetchHealth(): Promise<HealthResponse> {
  const response = await apiClient.api.health.$get();
  const data: HealthResponse = await response.json();
  return healthResponseSchema.parse(data);
}

export async function fetchMe(): Promise<MeResponse> {
  const response = await apiClient.api.me.$get();
  if (!response.ok) {
    throw new Error(`Failed to load current user (${response.status})`);
  }
  const data: MeResponse = await response.json();
  return meResponseSchema.parse(data);
}
