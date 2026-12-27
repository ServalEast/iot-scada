import type { AppType } from '@iot-scada/api';
import { healthResponseSchema, type HealthResponse } from '@iot-scada/shared';
import { hc } from 'hono/client';

const apiBaseUrl = import.meta.env.VITE_API_URL ?? '';

export const apiClient = hc<AppType>(apiBaseUrl);

export async function fetchHealth(): Promise<HealthResponse> {
  const response = await apiClient.api.health.$get();
  const data: HealthResponse = await response.json();
  return healthResponseSchema.parse(data);
}
