import mqtt from 'mqtt';
import { describe, expect, it } from 'vitest';
import { createMosquittoBroker } from '../src/broker/mosquitto';
import { DENY_BY_DEFAULT_ACL_ACCESS } from '../src/broker/types';

describe('createMosquittoBroker', () => {
  it('starts disconnected, rejects DynSec commands while disconnected, and disconnects cleanly', async () => {
    const broker = createMosquittoBroker({
      url: 'mqtt://127.0.0.1:1',
      username: 'admin',
      password: 'not-used-in-unit-test',
      commandTimeoutMs: 500,
    });

    expect(broker.isConnected()).toBe(false);
    await expect(
      broker.sendDynSecCommands([{ command: 'listClients', count: -1 }]),
    ).rejects.toThrow();
    await expect(broker.disconnect()).resolves.toBeUndefined();
  });

  it('fails promptly when connecting to an unreachable broker', async () => {
    const broker = createMosquittoBroker({
      url: 'mqtt://127.0.0.1:1',
      username: 'admin',
      password: 'not-used-in-unit-test',
      connectTimeoutMs: 500,
      reconnectPeriodMs: 0,
    });

    await expect(broker.connect()).rejects.toThrow();
    await broker.disconnect();
    expect(broker.isConnected()).toBe(false);
  });

  const testUrl = process.env.MQTT_TEST_URL;
  describe.skipIf(!testUrl)('against live Mosquitto 2.1.4 container', () => {
    it('runs DynSec batch commands, enforces deny-by-default ACLs, and handles pub/sub', async () => {
      const suffix = `${Date.now()}`;
      const roleName = `role-smoke-${suffix}`;
      const clientUser = `gw-smoke-${suffix}`;
      const topic = `iot/v1/smoke/${clientUser}/telemetry`;

      const broker = createMosquittoBroker({
        url: testUrl ?? 'mqtt://127.0.0.1:18883',
        username: process.env.MQTT_TEST_USER ?? 'admin',
        password: process.env.MQTT_TEST_PASSWORD ?? 'smoke-test-admin-pw',
        clientId: `api-adapter-test-${suffix}`,
        commandTimeoutMs: 5000,
      });

      const received: Array<{ topic: string; text: string }> = [];
      broker.onMessage((t, payload) => {
        received.push({ topic: t, text: payload.toString('utf8') });
      });

      await broker.connect();
      try {
        expect(broker.isConnected()).toBe(true);

        const setup = await broker.sendDynSecCommands([
          { command: 'setDefaultACLAccess', acls: DENY_BY_DEFAULT_ACL_ACCESS },
          {
            command: 'createRole',
            rolename: roleName,
            acls: [
              { acltype: 'publishClientSend', topic, priority: 1, allow: true },
              { acltype: 'subscribeLiteral', topic, priority: 1, allow: true },
              { acltype: 'publishClientReceive', topic, priority: 1, allow: true },
            ],
          },
          {
            command: 'createClient',
            username: clientUser,
            password: 'temp-smoke-password',
            clientid: clientUser,
            roles: [{ rolename: roleName, priority: 1 }],
          },
        ]);
        expect(setup).toHaveLength(3);
        expect(setup.every((r) => !r.error)).toBe(true);

        const [aclRes] = await broker.sendDynSecCommands([{ command: 'getDefaultACLAccess' }]);
        expect(aclRes?.data).toEqual({
          acls: [
            { acltype: 'publishClientSend', allow: false },
            { acltype: 'publishClientReceive', allow: false },
            { acltype: 'subscribe', allow: false },
            { acltype: 'unsubscribe', allow: true },
          ],
        });

        await broker.subscribe(topic);

        // Publish using the newly provisioned gateway client so admin keeps its
        // minimal default DynSec role on a fresh broker volume.
        const gwClient = await mqtt.connectAsync(testUrl ?? 'mqtt://127.0.0.1:18883', {
          protocolVersion: 5,
          username: clientUser,
          password: 'temp-smoke-password',
          clientId: clientUser,
          reconnectPeriod: 0,
        });
        try {
          await gwClient.publishAsync(topic, JSON.stringify({ values: { temp: 21.5 } }), {
            qos: 1,
          });
        } finally {
          await gwClient.endAsync();
        }

        const deadline = Date.now() + 2000;
        while (received.length === 0 && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 25));
        }
        expect(received).toEqual([{ topic, text: '{"values":{"temp":21.5}}' }]);

        const cleanup = await broker.sendDynSecCommands([
          { command: 'deleteClient', username: clientUser },
          { command: 'deleteRole', rolename: roleName },
        ]);
        expect(cleanup.every((r) => !r.error)).toBe(true);
      } finally {
        await broker.disconnect();
      }

      expect(broker.isConnected()).toBe(false);
    });
  });
});
