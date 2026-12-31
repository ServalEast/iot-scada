import { useSyncExternalStore } from 'react';
import {
  getSharedTelemetryDataSource,
  type TelemetryDataSource,
  type TelemetryReadings,
} from './telemetry-data-source';

/** Subscribes a component to the shared in-memory simulation data source. */
export function useTelemetryReadings(
  source: TelemetryDataSource = getSharedTelemetryDataSource(),
): TelemetryReadings {
  return useSyncExternalStore(
    (onStoreChange) => source.subscribe(() => onStoreChange()),
    () => source.getReadings(),
    () => source.getReadings(),
  );
}
