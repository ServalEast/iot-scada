import { fileURLToPath } from 'node:url';
import { buildGatewayTopics } from '@iot-scada/shared';
import { and, desc, eq, sql } from 'drizzle-orm';
import { createApp } from '../app';
import { createAuth } from '../auth';
import { reconcileBrokerGateways } from '../broker/dynsec-sync';
import { createMosquittoBroker } from '../broker/mosquitto';
import { createDb, createPool } from '../db/client';
import { runMigrations } from '../db/migrate';
import * as schema from '../db/schema';
import { DEMO_GATEWAY } from '../demo-topology';
import { getDemoGatewayPassword, getMosquittoConfig, loadEnv } from '../env';
import { DEMO_PASSWORD, seedDemoData } from '../seed';
import { startWastewaterSimulator } from '../simulator/index';

const ORIGIN = 'http://localhost:3000';

async function waitFor<T>(
  label: string,
  fn: () => Promise<T | null | false>,
  timeoutMs = 10_000,
  intervalMs = 100,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await fn();
    if (result !== null && result !== false) {
      return result;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

function getSessionCookie(response: Response): string {
  const cookie = response.headers.getSetCookie().find((entry) => entry.includes('session_token='));
  if (!cookie) {
    throw new Error('Expected session cookie from sign-in response.');
  }
  const pair = cookie.split(';', 1)[0];
  if (!pair) {
    throw new Error('Malformed session cookie.');
  }
  return pair;
}

async function runSmoke(): Promise<void> {
  loadEnv();
  const pool = createPool();
  const db = createDb(pool);
  const auth = createAuth(db);
  const mosquittoConfig = getMosquittoConfig();
  const demoGatewayPassword = getDemoGatewayPassword();
  const broker = createMosquittoBroker({
    ...mosquittoConfig,
    clientId: `iot-scada-smoke-api-${Date.now()}`,
  });
  const abortController = new AbortController();
  let simulator: Awaited<ReturnType<typeof startWastewaterSimulator>> | null = null;

  try {
    console.log('[smoke] 1/6 Running migrations and verifying idempotent demo seed...');
    await runMigrations();
    const firstSeed = await seedDemoData({ db, auth, demoGatewayPassword });
    const secondSeed = await seedDemoData({ db, auth, demoGatewayPassword });
    if (firstSeed.workspace.id !== secondSeed.workspace.id) {
      throw new Error('Demo seed was not idempotent (workspace ID changed).');
    }

    const counts = await db.execute<{ gateways: number; devices: number; tags: number }>(sql`
      select
        (select count(*)::int from gateway where id = ${DEMO_GATEWAY.id}) as gateways,
        (select count(*)::int from device where gateway_id = ${DEMO_GATEWAY.id}) as devices,
        (select count(*)::int from tag where gateway_id = ${DEMO_GATEWAY.id}) as tags
    `);
    const countRow = counts.rows[0];
    if (!countRow || countRow.gateways !== 1 || countRow.devices !== 3 || countRow.tags !== 12) {
      throw new Error(`Unexpected demo counts: ${JSON.stringify(countRow)}`);
    }

    const hypertableCheck = await db.execute<{ hypertable_name: string }>(sql`
      select hypertable_name
      from timescaledb_information.hypertables
      where hypertable_name = 'telemetry'
    `);
    if (hypertableCheck.rows.length !== 1) {
      throw new Error('Expected TimescaleDB hypertable "telemetry" to exist.');
    }

    const workspaceId = firstSeed.workspace.id;
    const topics = buildGatewayTopics(workspaceId, DEMO_GATEWAY.id);

    console.log('[smoke] 2/6 Connecting API broker adapter and verifying DynSec reconciliation...');
    const app = createApp({
      db,
      auth,
      broker,
      demoGatewayPassword,
      commandSweepIntervalMs: 500,
      signal: abortController.signal,
    });

    await broker.connect();

    // Wait for onConnect reconciliation to mark the demo gateway synced.
    await waitFor('demo gateway DynSec sync', async () => {
      const [gw] = await db
        .select({ aclSyncStatus: schema.gateway.aclSyncStatus })
        .from(schema.gateway)
        .where(eq(schema.gateway.id, DEMO_GATEWAY.id))
        .limit(1);
      return gw?.aclSyncStatus === 'synced' ? true : false;
    });

    // On a fresh Mosquitto 2.1.4 volume, assigning role-platform-admin to admin
    // triggers a one-time administrative disconnect (reason 152) before auto-reconnect.
    const reconcileCheck = await waitFor(
      'idempotent DynSec reconciliation',
      async () => {
        if (!broker.isConnected()) {
          return false;
        }
        try {
          const result = await reconcileBrokerGateways({
            db,
            broker,
            demoPassword: demoGatewayPassword,
            adminUsername: mosquittoConfig.username,
          });
          return result.commandsSent === 0 ? result : false;
        } catch {
          return false;
        }
      },
      15_000,
      250,
    );
    if (reconcileCheck.commandsSent !== 0) {
      throw new Error(
        `Expected idempotent DynSec reconciliation (0 commands), got ${reconcileCheck.commandsSent}.`,
      );
    }

    console.log('[smoke] 3/6 Starting direct MQTT wastewater simulator...');
    const smokeStartedAt = new Date();
    simulator = await startWastewaterSimulator({
      mqttUrl: mosquittoConfig.url,
      workspaceId,
      gatewayId: DEMO_GATEWAY.id,
      username: DEMO_GATEWAY.mqttUsername,
      password: demoGatewayPassword,
      clientId: DEMO_GATEWAY.mqttClientId,
      intervalMs: 300,
      log: () => {},
    });

    let lastStatusCheck = '';
    await waitFor('gateway online & initial telemetry ingested', async () => {
      const [gw] = await db
        .select({ online: schema.gateway.online })
        .from(schema.gateway)
        .where(eq(schema.gateway.id, DEMO_GATEWAY.id))
        .limit(1);
      const countRes = await db.execute<{ count: number }>(
        sql`select count(*)::int as count from telemetry where gateway_id = ${DEMO_GATEWAY.id} and ts >= ${smokeStartedAt.toISOString()}`,
      );
      const rowCount = countRes.rows[0]?.count ?? 0;
      lastStatusCheck = `online=${String(gw?.online)}, rows=${rowCount}`;
      return gw?.online === true && rowCount >= 12 ? rowCount : false;
    }).catch((err: unknown) => {
      throw new Error(`${err instanceof Error ? err.message : String(err)} (${lastStatusCheck})`);
    });

    const readLatestNum = async (tagKey: string): Promise<number | null> => {
      const [row] = await db
        .select({ valueNum: schema.telemetry.valueNum })
        .from(schema.telemetry)
        .innerJoin(schema.tag, eq(schema.telemetry.tagId, schema.tag.id))
        .where(
          and(
            eq(schema.tag.gatewayId, DEMO_GATEWAY.id),
            eq(schema.tag.key, tagKey),
            sql`${schema.telemetry.ts} >= ${smokeStartedAt.toISOString()}`,
          ),
        )
        .orderBy(desc(schema.telemetry.ts))
        .limit(1);
      return row?.valueNum ?? null;
    };

    const baselineFlow = (await readLatestNum('inlet_flow')) ?? 125;
    const baselineDo = (await readLatestNum('do_level')) ?? 2.4;
    console.log(
      `[smoke]     Baseline telemetry: inlet_flow=${baselineFlow} m³/h, do_level=${baselineDo} mg/L`,
    );

    console.log(
      '[smoke] 4/6 Dispatching Commands via HTTP API and checking ack/physics coupling...',
    );
    const signInRes = await app.request(`${ORIGIN}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com', password: DEMO_PASSWORD }),
    });
    if (signInRes.status !== 200) {
      throw new Error(`Demo owner sign-in failed with status ${signInRes.status}.`);
    }
    const cookie = getSessionCookie(signInRes);

    const devicesAndTags = await db
      .select({
        tagId: schema.tag.id,
        tagKey: schema.tag.key,
        deviceId: schema.device.id,
      })
      .from(schema.tag)
      .innerJoin(schema.device, eq(schema.tag.deviceId, schema.device.id))
      .where(eq(schema.tag.gatewayId, DEMO_GATEWAY.id));
    const tagInfo = new Map(devicesAndTags.map((row) => [row.tagKey, row]));

    const pumpTag = tagInfo.get('inlet_pump_run')!;
    const blowerFreqTag = tagInfo.get('blower_freq')!;

    const dispatch = async (deviceId: string, tagId: string, value: unknown): Promise<string> => {
      const res = await app.request(
        `${ORIGIN}/api/workspaces/${workspaceId}/gateways/${DEMO_GATEWAY.id}/devices/${deviceId}/commands`,
        {
          method: 'POST',
          headers: { cookie, origin: ORIGIN, 'content-type': 'application/json' },
          body: JSON.stringify({ tagId, value }),
        },
      );
      if (res.status !== 201) {
        throw new Error(`Command dispatch failed (${res.status}): ${await res.text()}`);
      }
      const data = (await res.json()) as { command: { id: string } };
      return data.command.id;
    };

    const stopPumpCmdId = await dispatch(pumpTag.deviceId, pumpTag.tagId, false);
    const raiseFreqCmdId = await dispatch(blowerFreqTag.deviceId, blowerFreqTag.tagId, 48);

    await waitFor('commands succeeded via cmd/ack', async () => {
      const [pumpCmd] = await db
        .select({ status: schema.command.status, errorReason: schema.command.errorReason })
        .from(schema.command)
        .where(eq(schema.command.id, stopPumpCmdId))
        .limit(1);
      const [freqCmd] = await db
        .select({ status: schema.command.status, errorReason: schema.command.errorReason })
        .from(schema.command)
        .where(eq(schema.command.id, raiseFreqCmdId))
        .limit(1);
      return pumpCmd?.status === 'succeeded' && freqCmd?.status === 'succeeded' ? true : false;
    });

    console.log('[smoke] 5/6 Verifying simulator rejects invalid direct MQTT command...');
    const invalidCmdId = `cmd_smoke_invalid_${Date.now()}`;
    const ackPromise = new Promise<{ ok: boolean; error?: string }>((resolve, reject) => {
      const timer = setTimeout(() => {
        removeListener();
        reject(new Error('Timed out waiting for invalid command ack.'));
      }, 5_000);
      const removeListener = broker.onMessage((topic, payload) => {
        if (topic !== topics.cmdAck) return;
        const parsed = JSON.parse(payload.toString('utf8')) as {
          commandId?: string;
          ok: boolean;
          error?: string;
        };
        if (parsed.commandId === invalidCmdId) {
          clearTimeout(timer);
          removeListener();
          resolve({ ok: parsed.ok, error: parsed.error });
        }
      });
    });
    await broker.publish(
      topics.cmd,
      JSON.stringify({ commandId: invalidCmdId, tagKey: 'blower_freq', value: 99 }),
      { qos: 1 },
    );
    const invalidAck = await ackPromise;
    if (invalidAck.ok !== false) {
      throw new Error(`Expected invalid command rejection, got ${JSON.stringify(invalidAck)}`);
    }

    const coupled = await waitFor(
      'physics coupling (inlet_flow drops, do_level rises)',
      async () => {
        const currentFlow = await readLatestNum('inlet_flow');
        const currentDo = await readLatestNum('do_level');
        if (
          currentFlow !== null &&
          currentDo !== null &&
          currentFlow < baselineFlow * 0.5 &&
          currentDo > baselineDo + 0.3
        ) {
          return { currentFlow, currentDo };
        }
        return false;
      },
      10_000,
      250,
    );
    console.log(
      `[smoke]     Coupled telemetry:  inlet_flow=${coupled.currentFlow} m³/h, do_level=${coupled.currentDo} mg/L`,
    );

    console.log('[smoke] 6/6 Force-disconnecting simulator to verify real broker LWT offline...');
    simulator.forceDisconnect();
    simulator = null;

    await waitFor('gateway LWT offline transition', async () => {
      const [gw] = await db
        .select({ online: schema.gateway.online })
        .from(schema.gateway)
        .where(eq(schema.gateway.id, DEMO_GATEWAY.id))
        .limit(1);
      return gw?.online === false ? true : false;
    });

    console.log('[smoke] PASS: Full M2 end-to-end smoke check succeeded.');
  } finally {
    abortController.abort();
    if (simulator) {
      await simulator.stop();
    }
    await broker.disconnect();
    await pool.end();
  }
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
  runSmoke().catch((error: unknown) => {
    console.error('[smoke] FAILED:', error);
    process.exitCode = 1;
  });
}
