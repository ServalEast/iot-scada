import { fileURLToPath } from 'node:url';
import { buildGatewayTopics, type GatewayMqttTopics } from '@iot-scada/shared';
import mqtt, { type MqttClient } from 'mqtt';
import pg from 'pg';
import { DEMO_GATEWAY } from '../demo-topology';
import { getDatabaseUrl, getDemoGatewayPassword, loadEnv } from '../env';
import {
  createInitialPlantState,
  handlePlantCommand,
  stepPlantState,
  toTelemetryValues,
  type PlantState,
} from './plant';

export interface WastewaterSimulatorConfig {
  mqttUrl: string;
  workspaceId: string;
  gatewayId: string;
  username: string;
  password: string;
  clientId: string;
  intervalMs?: number;
  connectTimeoutMs?: number;
  rng?: () => number;
  log?: (message: string) => void;
}

export interface WastewaterSimulatorHandle {
  topics: GatewayMqttTopics;
  getState: () => PlantState;
  stop: () => Promise<void>;
  /** Closes the underlying MQTT socket abruptly without publishing offline first (triggers broker LWT). */
  forceDisconnect: () => void;
}

const DEFAULT_INTERVAL_MS = 2_000;
const DEFAULT_CONNECT_TIMEOUT_MS = 5_000;

export async function resolveDemoWorkspaceId(databaseUrl: string): Promise<string> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    const result = await pool.query<{ workspace_id: string }>(
      `select workspace_id from gateway where id = $1 or (mqtt_username = $2 and is_demo = true) limit 1`,
      [DEMO_GATEWAY.id, DEMO_GATEWAY.mqttUsername],
    );
    const workspaceId = result.rows[0]?.workspace_id;
    if (!workspaceId) {
      throw new Error(
        `Demo Gateway "${DEMO_GATEWAY.id}" not found in database. Run "pnpm db:seed" first or set SIM_WORKSPACE_ID.`,
      );
    }
    return workspaceId;
  } finally {
    await pool.end();
  }
}

export async function startWastewaterSimulator(
  config: WastewaterSimulatorConfig,
): Promise<WastewaterSimulatorHandle> {
  const intervalMs = config.intervalMs ?? DEFAULT_INTERVAL_MS;
  const connectTimeoutMs = config.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
  const log = config.log ?? ((msg: string) => console.log(`[sim] ${msg}`));
  const topics = buildGatewayTopics(config.workspaceId, config.gatewayId);

  let state = createInitialPlantState();
  let timer: ReturnType<typeof setInterval> | null = null;
  let stopping = false;

  const client: MqttClient = mqtt.connect(config.mqttUrl, {
    protocolVersion: 5,
    username: config.username,
    password: config.password,
    clientId: config.clientId,
    clean: true,
    connectTimeout: connectTimeoutMs,
    reconnectPeriod: 2_000,
    will: {
      topic: topics.status,
      payload: Buffer.from(JSON.stringify({ online: false })),
      qos: 1,
      retain: true,
    },
  });

  const publishTelemetry = async () => {
    if (stopping || !client.connected) {
      return;
    }
    const payload = {
      ts: new Date().toISOString(),
      values: toTelemetryValues(state),
    };
    await client.publishAsync(topics.telemetry, JSON.stringify(payload), { qos: 1, retain: false });
  };

  const startLoop = () => {
    if (timer) {
      return;
    }
    timer = setInterval(() => {
      if (stopping || !client.connected) {
        return;
      }
      state = stepPlantState(state, { dtSeconds: intervalMs / 1000, rng: config.rng });
      void publishTelemetry().catch((error) => {
        if (!stopping) {
          log(
            `Telemetry publish failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      });
    }, intervalMs);
  };

  client.on('message', (topic, payload) => {
    if (topic !== topics.cmd || stopping) {
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload.toString('utf8'));
    } catch {
      log(`Ignored non-JSON command payload on ${topic}`);
      return;
    }
    const result = handlePlantCommand(state, parsed);
    state = result.nextState;
    if (!result.ack) {
      log(`Ignored malformed command payload on ${topic}`);
      return;
    }
    log(
      result.ack.ok
        ? `Command ${result.ack.commandId} succeeded`
        : `Command ${result.ack.commandId} rejected: ${result.ack.error ?? 'unknown error'}`,
    );
    void client
      .publishAsync(topics.cmdAck, JSON.stringify(result.ack), { qos: 1, retain: false })
      .catch((error) => {
        if (!stopping) {
          log(
            `Command ack publish failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      });
  });

  client.on('error', (error) => {
    if (!stopping) {
      log(`MQTT error: ${error.message}`);
    }
  });

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      reject(
        new Error(
          `Timed out connecting simulator to ${config.mqttUrl} after ${connectTimeoutMs}ms.`,
        ),
      );
    }, connectTimeoutMs);

    const onConnect = () => {
      cleanup();
      void (async () => {
        await client.subscribeAsync(topics.cmd, { qos: 1 });
        await client.publishAsync(topics.status, JSON.stringify({ online: true }), {
          qos: 1,
          retain: true,
        });
        await publishTelemetry();
        startLoop();
      })().then(resolve, reject);
    };

    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };

    const cleanup = () => {
      clearTimeout(timeout);
      client.off('connect', onConnect);
      client.off('error', onError);
    };

    client.once('connect', onConnect);
    client.once('error', onError);
  });

  // Republish online status & re-subscribe after any broker reconnect.
  client.on('connect', () => {
    if (stopping) {
      return;
    }
    void Promise.all([
      client.subscribeAsync(topics.cmd, { qos: 1 }),
      client.publishAsync(topics.status, JSON.stringify({ online: true }), {
        qos: 1,
        retain: true,
      }),
    ]).catch((error) => {
      log(`Reconnect setup failed: ${error instanceof Error ? error.message : String(error)}`);
    });
  });

  log(`Connected to ${config.mqttUrl} as ${config.username}`);
  log(`Telemetry topic: ${topics.telemetry} (every ${intervalMs}ms)`);
  log(`Command topic:   ${topics.cmd}`);

  return {
    topics,
    getState: () => state,
    async stop() {
      if (stopping) {
        return;
      }
      stopping = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      try {
        if (client.connected) {
          await client.publishAsync(topics.status, JSON.stringify({ online: false }), {
            qos: 1,
            retain: true,
          });
        }
      } catch {
        // Best-effort offline announcement; LWT handles abrupt disconnects.
      }
      await client.endAsync(false);
    },
    forceDisconnect() {
      stopping = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      // Destroy underlying stream abruptly without sending MQTT DISCONNECT so broker fires LWT.
      client.stream?.destroy();
      client.end(true);
    },
  };
}

function parseIntervalMs(raw: string | undefined): number {
  if (!raw) return DEFAULT_INTERVAL_MS;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 100) {
    throw new Error(`Invalid SIM_INTERVAL_MS: ${raw}. Must be an integer >= 100.`);
  }
  return parsed;
}

async function main(): Promise<void> {
  loadEnv();
  const mqttUrl = process.env.MQTT_URL || 'mqtt://localhost:1883';
  const gatewayId = process.env.SIM_GATEWAY_ID || DEMO_GATEWAY.id;
  const username = process.env.SIM_MQTT_USERNAME || DEMO_GATEWAY.mqttUsername;
  const clientId = process.env.SIM_MQTT_CLIENT_ID || DEMO_GATEWAY.mqttClientId;
  const password = process.env.SIM_MQTT_PASSWORD || getDemoGatewayPassword();
  const intervalMs = parseIntervalMs(process.env.SIM_INTERVAL_MS);

  const workspaceId =
    process.env.SIM_WORKSPACE_ID || (await resolveDemoWorkspaceId(getDatabaseUrl()));

  const handle = await startWastewaterSimulator({
    mqttUrl,
    workspaceId,
    gatewayId,
    username,
    password,
    clientId,
    intervalMs,
  });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('[sim] Stopping wastewater simulator...');
    void handle.stop().finally(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((error: unknown) => {
    console.error('[sim] Failed to start wastewater simulator.', error);
    process.exitCode = 1;
  });
}
