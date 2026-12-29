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

const LOCAL_AUTH_SECRET = 'iot-scada-local-development-secret-change-me';
const LOCAL_AUTH_URL = 'http://localhost:3000';

export function getAuthUrl(): string {
  loadEnv();
  return process.env.BETTER_AUTH_URL ?? LOCAL_AUTH_URL;
}

export function getAuthSecret(): string {
  loadEnv();
  const secret = process.env.BETTER_AUTH_SECRET;
  if (secret && secret.length > 0) {
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('BETTER_AUTH_SECRET must be set in production.');
  }
  return LOCAL_AUTH_SECRET;
}

const LOCAL_MQTT_URL = 'mqtt://localhost:1883';
const LOCAL_MOSQUITTO_DYNSEC_ADMIN_USER = 'admin';
const LOCAL_MOSQUITTO_DYNSEC_PASSWORD = 'iot-scada-local-dynsec-change-me';

export interface MosquittoConfig {
  url: string;
  username: string;
  password: string;
}

export function getMosquittoConfig(): MosquittoConfig {
  loadEnv();
  const url = process.env.MQTT_URL || LOCAL_MQTT_URL;
  const username = process.env.MOSQUITTO_DYNSEC_ADMIN_USER || LOCAL_MOSQUITTO_DYNSEC_ADMIN_USER;
  const password = process.env.MOSQUITTO_DYNSEC_PASSWORD;
  if (password && password.length > 0) {
    return { url, username, password };
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('MOSQUITTO_DYNSEC_PASSWORD must be set in production.');
  }
  return { url, username, password: LOCAL_MOSQUITTO_DYNSEC_PASSWORD };
}

export interface MqttPublicEndpoint {
  host: string;
  port: number;
}

export function getMqttPublicEndpoint(): MqttPublicEndpoint {
  loadEnv();
  const rawUrl = process.env.MQTT_URL || LOCAL_MQTT_URL;
  let parsedHost = 'localhost';
  let parsedPort = 1883;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname) {
      parsedHost = parsed.hostname;
    }
    if (parsed.port) {
      const candidate = Number(parsed.port);
      if (Number.isInteger(candidate) && candidate > 0) {
        parsedPort = candidate;
      }
    }
  } catch {
    // Keep default endpoint when MQTT_URL is unparseable.
  }

  const host = process.env.MQTT_PUBLIC_HOST || parsedHost;
  const rawPort = process.env.MQTT_PUBLIC_PORT;
  if (rawPort) {
    const candidate = Number(rawPort);
    if (Number.isInteger(candidate) && candidate > 0) {
      return { host, port: candidate };
    }
  }
  return { host, port: parsedPort };
}

const LOCAL_DEMO_GATEWAY_PASSWORD = 'DemoGatewayPass123!';

export function getDemoGatewayPassword(): string {
  loadEnv();
  return process.env.DEMO_GATEWAY_PASSWORD || LOCAL_DEMO_GATEWAY_PASSWORD;
}
