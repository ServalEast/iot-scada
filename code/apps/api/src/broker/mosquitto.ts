import { randomUUID } from 'node:crypto';
import mqtt, { type MqttClient } from 'mqtt';
import {
  DYNSEC_REQUEST_TOPIC,
  DYNSEC_RESPONSE_TOPIC,
  type DynSecCommand,
  type DynSecCommandResponse,
  type MqttBroker,
  type MqttMessageHandler,
  type MqttPublishOptions,
} from './types';

export interface MosquittoBrokerOptions {
  url: string;
  username: string;
  password: string;
  clientId?: string;
  connectTimeoutMs?: number;
  commandTimeoutMs?: number;
  reconnectPeriodMs?: number;
}

interface PendingDynSecBatch {
  correlationIds: string[];
  resolve: (responses: DynSecCommandResponse[]) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const DEFAULT_CONNECT_TIMEOUT_MS = 5_000;
const DEFAULT_COMMAND_TIMEOUT_MS = 10_000;
const DEFAULT_RECONNECT_PERIOD_MS = 2_000;

export function createMosquittoBroker(options: MosquittoBrokerOptions): MqttBroker {
  const connectTimeoutMs = options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
  const commandTimeoutMs = options.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;
  const reconnectPeriodMs = options.reconnectPeriodMs ?? DEFAULT_RECONNECT_PERIOD_MS;

  let client: MqttClient | null = null;
  let connected = false;
  let closing = false;

  const connectHandlers = new Set<() => void | Promise<void>>();
  const messageHandlers = new Set<MqttMessageHandler>();
  const pendingBatches = new Map<string, PendingDynSecBatch>();

  const rejectAllPending = (reason: string) => {
    for (const [batchId, batch] of pendingBatches.entries()) {
      clearTimeout(batch.timer);
      pendingBatches.delete(batchId);
      batch.reject(new Error(reason));
    }
  };

  const handleDynSecResponse = (payload: Buffer) => {
    let parsed: { responses?: DynSecCommandResponse[] };
    try {
      parsed = JSON.parse(payload.toString('utf8')) as { responses?: DynSecCommandResponse[] };
    } catch {
      return;
    }

    const responses = parsed.responses;
    if (!Array.isArray(responses) || responses.length === 0) {
      return;
    }

    const byCorrelation = new Map<string, DynSecCommandResponse>();
    for (const response of responses) {
      if (typeof response.correlationData === 'string') {
        byCorrelation.set(response.correlationData, response);
      }
    }

    for (const [batchId, batch] of pendingBatches.entries()) {
      if (!batch.correlationIds.every((id) => byCorrelation.has(id))) {
        continue;
      }
      clearTimeout(batch.timer);
      pendingBatches.delete(batchId);
      const ordered = batch.correlationIds.map((id) => byCorrelation.get(id)!);
      batch.resolve(ordered);
    }
  };

  const ensureClient = (): MqttClient => {
    if (client) {
      return client;
    }

    closing = false;
    const instance = mqtt.connect(options.url, {
      protocolVersion: 5,
      username: options.username,
      password: options.password,
      clientId: options.clientId ?? `iot-scada-api-${randomUUID().slice(0, 8)}`,
      connectTimeout: connectTimeoutMs,
      reconnectPeriod: reconnectPeriodMs,
      clean: true,
    });

    instance.on('connect', () => {
      connected = true;
      void instance
        .subscribeAsync(DYNSEC_RESPONSE_TOPIC)
        .then(async () => {
          for (const handler of connectHandlers) {
            if (!connected || closing) {
              break;
            }
            await handler();
          }
        })
        .catch((error) => {
          console.error('Failed to initialize Mosquitto Dynamic Security subscription.', error);
        });
    });

    instance.on('close', () => {
      connected = false;
      rejectAllPending('MQTT broker connection closed while awaiting Dynamic Security response.');
    });

    instance.on('offline', () => {
      connected = false;
    });

    instance.on('error', (error) => {
      if (!closing) {
        console.error('Mosquitto broker client error.', error);
      }
    });

    instance.on('message', (topic, payload, packet) => {
      if (topic === DYNSEC_RESPONSE_TOPIC) {
        handleDynSecResponse(payload);
        return;
      }
      for (const handler of messageHandlers) {
        void Promise.resolve(handler(topic, payload, { retain: Boolean(packet.retain) })).catch(
          (error) => {
            console.error('Unhandled error in MQTT message handler.', error);
          },
        );
      }
    });

    client = instance;
    return instance;
  };

  return {
    async connect() {
      const instance = ensureClient();
      if (connected) {
        return;
      }

      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          cleanup();
          reject(new Error(`Timed out connecting to MQTT broker after ${connectTimeoutMs}ms.`));
        }, connectTimeoutMs);

        const onConnectOnce = () => {
          cleanup();
          // Wait briefly for Dynamic Security response subscription to settle on initial connect.
          void instance.subscribeAsync(DYNSEC_RESPONSE_TOPIC).then(
            () => resolve(),
            (error) => reject(error instanceof Error ? error : new Error(String(error))),
          );
        };

        const onErrorOnce = (error: Error) => {
          cleanup();
          reject(error);
        };

        const cleanup = () => {
          clearTimeout(timer);
          instance.off('connect', onConnectOnce);
          instance.off('error', onErrorOnce);
        };

        instance.once('connect', onConnectOnce);
        instance.once('error', onErrorOnce);
      });
    },

    async disconnect() {
      closing = true;
      rejectAllPending('MQTT broker disconnected while awaiting Dynamic Security response.');
      const instance = client;
      client = null;
      connected = false;
      if (!instance) {
        return;
      }
      await instance.endAsync(true);
    },

    isConnected() {
      return connected;
    },

    onConnect(handler) {
      connectHandlers.add(handler);
      return () => {
        connectHandlers.delete(handler);
      };
    },

    onMessage(handler) {
      messageHandlers.add(handler);
      return () => {
        messageHandlers.delete(handler);
      };
    },

    async subscribe(topic, qos = 0) {
      if (!client || !connected) {
        throw new Error('MQTT broker is not connected.');
      }
      await client.subscribeAsync(topic, { qos });
    },

    async unsubscribe(topic) {
      if (!client || !connected) {
        throw new Error('MQTT broker is not connected.');
      }
      await client.unsubscribeAsync(topic);
    },

    async publish(topic, payload, publishOptions: MqttPublishOptions = {}) {
      if (!client || !connected) {
        throw new Error('MQTT broker is not connected.');
      }
      await client.publishAsync(topic, payload, {
        qos: publishOptions.qos ?? 0,
        retain: publishOptions.retain ?? false,
      });
    },

    async sendDynSecCommands(commands: readonly DynSecCommand[]) {
      if (!client || !connected) {
        throw new Error('MQTT broker is not connected.');
      }
      if (commands.length === 0) {
        return [];
      }

      const batchId = randomUUID();
      const correlationIds: string[] = [];
      const taggedCommands = commands.map((cmd, index) => {
        const correlationData = cmd.correlationData ?? `${batchId}-${index}`;
        correlationIds.push(correlationData);
        return { ...cmd, correlationData };
      });

      const responsePromise = new Promise<DynSecCommandResponse[]>((resolve, reject) => {
        const timer = setTimeout(() => {
          pendingBatches.delete(batchId);
          reject(
            new Error(
              `Timed out waiting for Mosquitto Dynamic Security response after ${commandTimeoutMs}ms.`,
            ),
          );
        }, commandTimeoutMs);

        pendingBatches.set(batchId, {
          correlationIds,
          resolve,
          reject,
          timer,
        });
      });

      try {
        // Prevent Node unhandledRejection if the socket closes while awaiting publishAsync PUBACK.
        responsePromise.catch(() => undefined);
        await client.publishAsync(
          DYNSEC_REQUEST_TOPIC,
          JSON.stringify({ commands: taggedCommands }),
          { qos: 1 },
        );
      } catch (error) {
        const pending = pendingBatches.get(batchId);
        if (pending) {
          clearTimeout(pending.timer);
          pendingBatches.delete(batchId);
        }
        throw error;
      }

      return responsePromise;
    },
  };
}
