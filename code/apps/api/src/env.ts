import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';

const rootEnvPath = fileURLToPath(new URL('../../../.env', import.meta.url));

let envLoaded = false;

export function loadEnv(): void {
  if (envLoaded) {
    return;
  }
  envLoaded = true;
  config({ path: rootEnvPath, quiet: true });
}

export function getDatabaseUrl(): string {
  loadEnv();
  return process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/iot_scada';
}

export function getPort(): number {
  loadEnv();
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`Invalid PORT value: ${process.env.PORT}`);
  }
  return port;
}
