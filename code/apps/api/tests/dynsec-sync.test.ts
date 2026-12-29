import { randomUUID } from 'node:crypto';
import { buildGatewayRoleName, buildGatewayTopics } from '@iot-scada/shared';
import { eq } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  buildGatewayRoleAcls,
  deleteGatewayFromBroker,
  PLATFORM_ADMIN_ROLE_NAME,
  provisionGatewayOnBroker,
  reconcileBrokerGateways,
  rotateGatewayPasswordOnBroker,
} from '../src/broker/dynsec-sync';
import { createFakeBroker, type FakeBroker } from '../src/broker/fake';
import { createDb, createPool, type Database } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import * as schema from '../src/db/schema';

describe('Dynamic Security sync & reconciliation', () => {
  let pool: pg.Pool;
  let db: Database;
  let broker: FakeBroker;
  const workspaceIds: string[] = [];

  beforeAll(async () => {
    await runMigrations();
    pool = createPool();
    db = createDb(pool);
  });

  beforeEach(() => {
    broker = createFakeBroker();
  });

  afterAll(async () => {
    for (const workspaceId of workspaceIds) {
      await db.delete(schema.workspace).where(eq(schema.workspace.id, workspaceId));
    }
    await pool.end();
  });

  async function seedWorkspace(suffix: string) {
    const id = `ws-sync-${suffix}-${randomUUID().slice(0, 8)}`;
    workspaceIds.push(id);
    await db.insert(schema.workspace).values({
      id,
      name: `Sync WS ${suffix}`,
      slug: id,
    });
    return id;
  }

  async function seedGateway(
    workspaceId: string,
    overrides: Partial<typeof schema.gateway.$inferInsert> = {},
  ) {
    const id = overrides.id ?? `gw-${randomUUID().slice(0, 8)}`;
    const username = overrides.mqttUsername ?? `gw_${randomUUID().slice(0, 12)}`;
    const [row] = await db
      .insert(schema.gateway)
      .values({
        id,
        workspaceId,
        name: overrides.name ?? `Gateway ${id}`,
        mqttUsername: username,
        mqttClientId: overrides.mqttClientId ?? username,
        credentialState: overrides.credentialState ?? 'active',
        credentialHash: overrides.credentialHash ?? 'scrypt$salt$hash',
        aclSyncStatus: overrides.aclSyncStatus ?? 'synced',
        isDemo: overrides.isDemo ?? false,
        online: overrides.online ?? false,
      })
      .returning();
    return row!;
  }

  it('builds the exact 5 ACL entries for the 4 canonical Gateway topics', () => {
    const acls = buildGatewayRoleAcls('ws-1', 'gw-1');
    const topics = buildGatewayTopics('ws-1', 'gw-1');
    expect(acls).toEqual([
      { acltype: 'publishClientSend', topic: topics.telemetry, priority: 1, allow: true },
      { acltype: 'publishClientSend', topic: topics.status, priority: 1, allow: true },
      { acltype: 'subscribeLiteral', topic: topics.cmd, priority: 1, allow: true },
      { acltype: 'publishClientReceive', topic: topics.cmd, priority: 1, allow: true },
      { acltype: 'publishClientSend', topic: topics.cmdAck, priority: 1, allow: true },
    ]);
  });

  it('provisions strict bidirectional topic isolation for a Gateway', async () => {
    await broker.connect();
    // Apply deny-by-default first via reconciliation.
    await reconcileBrokerGateways({ db, broker, demoPassword: 'DemoPassword123!' });

    await provisionGatewayOnBroker(broker, {
      workspaceId: 'ws-a',
      gatewayId: 'gw-1',
      mqttUsername: 'gw_a1',
      mqttClientId: 'gw_a1',
      password: 'secret-password-1',
    });

    const topicsA = buildGatewayTopics('ws-a', 'gw-1');
    const topicsB = buildGatewayTopics('ws-b', 'gw-2');

    // Allowed own topics & actions
    expect(broker.verifyClientAccess('gw_a1', 'publishClientSend', topicsA.telemetry)).toBe(true);
    expect(broker.verifyClientAccess('gw_a1', 'publishClientSend', topicsA.status)).toBe(true);
    expect(broker.verifyClientAccess('gw_a1', 'subscribe', topicsA.cmd)).toBe(true);
    expect(broker.verifyClientAccess('gw_a1', 'publishClientReceive', topicsA.cmd)).toBe(true);
    expect(broker.verifyClientAccess('gw_a1', 'publishClientSend', topicsA.cmdAck)).toBe(true);

    // Denied wrong actions on own topics
    expect(broker.verifyClientAccess('gw_a1', 'publishClientSend', topicsA.cmd)).toBe(false);
    expect(broker.verifyClientAccess('gw_a1', 'subscribe', topicsA.telemetry)).toBe(false);
    expect(broker.verifyClientAccess('gw_a1', 'publishClientReceive', topicsA.telemetry)).toBe(
      false,
    );

    // Denied cross-workspace topics
    expect(broker.verifyClientAccess('gw_a1', 'publishClientSend', topicsB.telemetry)).toBe(false);
    expect(broker.verifyClientAccess('gw_a1', 'subscribe', topicsB.cmd)).toBe(false);
    expect(broker.verifyClientAccess('gw_a1', 'publishClientReceive', topicsB.cmd)).toBe(false);
  });

  it('rotates password with disconnect and recovers missing client/role on wiped broker', async () => {
    await broker.connect();
    await provisionGatewayOnBroker(broker, {
      workspaceId: 'ws-a',
      gatewayId: 'gw-1',
      mqttUsername: 'gw_rot_1',
      mqttClientId: 'gw_rot_1',
      password: 'old-password',
    });

    await rotateGatewayPasswordOnBroker(broker, {
      workspaceId: 'ws-a',
      gatewayId: 'gw-1',
      mqttUsername: 'gw_rot_1',
      mqttClientId: 'gw_rot_1',
      newPassword: 'new-password-1',
    });
    expect(broker.disconnectedClients).toContain('gw_rot_1');

    // Simulate wiped broker volume: rotation recreates role + client.
    broker.resetDynSecState();
    await rotateGatewayPasswordOnBroker(broker, {
      workspaceId: 'ws-a',
      gatewayId: 'gw-1',
      mqttUsername: 'gw_rot_1',
      mqttClientId: 'gw_rot_1',
      newPassword: 'recovered-password',
    });

    const topics = buildGatewayTopics('ws-a', 'gw-1');
    expect(broker.verifyClientAccess('gw_rot_1', 'publishClientSend', topics.telemetry)).toBe(true);
  });

  it('deletes client and role cleanly and tolerates wiped broker state', async () => {
    await broker.connect();
    await provisionGatewayOnBroker(broker, {
      workspaceId: 'ws-a',
      gatewayId: 'gw-del',
      mqttUsername: 'gw_del_1',
      mqttClientId: 'gw_del_1',
      password: 'secret',
    });

    await deleteGatewayFromBroker(broker, {
      workspaceId: 'ws-a',
      gatewayId: 'gw-del',
      mqttUsername: 'gw_del_1',
    });
    expect(broker.disconnectedClients).toContain('gw_del_1');

    // Calling delete again on missing client/role must not throw.
    await expect(
      deleteGatewayFromBroker(broker, {
        workspaceId: 'ws-a',
        gatewayId: 'gw-del',
        mqttUsername: 'gw_del_1',
      }),
    ).resolves.toBeUndefined();
  });

  it('reconciles broker in batches: sets deny-by-default, adds admin role idempotently, restores demo gateways, flags missing non-demo gateways', async () => {
    const wsId = await seedWorkspace('batch');
    const demoGw = await seedGateway(wsId, {
      name: '演示网关',
      isDemo: true,
      aclSyncStatus: 'pending',
    });
    const customGw = await seedGateway(wsId, {
      name: '自建网关',
      isDemo: false,
      credentialState: 'active',
      aclSyncStatus: 'synced',
    });

    await broker.connect();
    // Simulate Mosquitto 2.1.4 initial state: admin client exists without iot/v1/# role.
    await broker.sendDynSecCommands([
      { command: 'createRole', rolename: 'admin' },
      {
        command: 'createClient',
        username: 'admin',
        password: 'admin-password',
        roles: [{ rolename: 'admin' }],
      },
    ]);
    broker.commandLog.length = 0;
    broker.disconnectedClients.length = 0;

    const firstResult = await reconcileBrokerGateways({
      db,
      broker,
      demoPassword: 'DemoGatewayPass123!',
      adminUsername: 'admin',
    });

    expect(firstResult.defaultAclUpdated).toBe(true);
    expect(firstResult.demoRestored).toContain(demoGw.id);
    expect(firstResult.needsRotation).toContain(customGw.id);

    // Demo gateway is restored with full ACLs; admin role allows publishing iot/v1/#.
    const demoTopics = buildGatewayTopics(wsId, demoGw.id);
    expect(
      broker.verifyClientAccess(demoGw.mqttUsername, 'publishClientSend', demoTopics.telemetry),
    ).toBe(true);
    expect(broker.verifyClientAccess('admin', 'publishClientSend', demoTopics.cmd)).toBe(true);

    // Verify DB state updated.
    const [refreshedDemo] = await db
      .select()
      .from(schema.gateway)
      .where(eq(schema.gateway.id, demoGw.id));
    const [refreshedCustom] = await db
      .select()
      .from(schema.gateway)
      .where(eq(schema.gateway.id, customGw.id));
    expect(refreshedDemo?.aclSyncStatus).toBe('synced');
    expect(refreshedDemo?.credentialState).toBe('active');
    expect(refreshedCustom?.credentialState).toBe('needs_rotation');
    expect(refreshedCustom?.aclSyncStatus).toBe('needs_rotation');

    // Missing non-demo client must NOT be created in broker.
    const clientsAfterFirst = await broker.sendDynSecCommands([
      { command: 'listClients', verbose: false, count: -1 },
    ]);
    const clientNames = (clientsAfterFirst[0]?.data?.clients ?? []) as string[];
    expect(clientNames).not.toContain(customGw.mqttUsername);
    expect(clientNames).toContain(demoGw.mqttUsername);

    // Second reconciliation run must be completely idempotent (no mutation commands, no admin disconnect).
    broker.commandLog.length = 0;
    broker.disconnectedClients.length = 0;

    const secondResult = await reconcileBrokerGateways({
      db,
      broker,
      demoPassword: 'DemoGatewayPass123!',
      adminUsername: 'admin',
    });

    expect(secondResult.commandsSent).toBe(0);
    expect(broker.disconnectedClients).not.toContain('admin');
    expect(broker.commandLog.map((c) => c.command)).toEqual([
      'getDefaultACLAccess',
      'listRoles',
      'listClients',
    ]);
  });

  it('repairs drifted role ACLs and missing client-role link', async () => {
    const wsId = await seedWorkspace('drift');
    const gw = await seedGateway(wsId, {
      name: '漂移网关',
      isDemo: false,
      aclSyncStatus: 'pending',
    });

    await broker.connect();
    const rolename = buildGatewayRoleName(wsId, gw.id);
    // Create role with only 1 of 5 ACLs and client with no roles attached.
    await broker.sendDynSecCommands([
      {
        command: 'createRole',
        rolename,
        acls: [
          {
            acltype: 'publishClientSend',
            topic: buildGatewayTopics(wsId, gw.id).telemetry,
            priority: 1,
            allow: true,
          },
        ],
      },
      {
        command: 'createClient',
        username: gw.mqttUsername,
        password: 'existing-password',
        clientid: gw.mqttClientId,
        roles: [],
      },
    ]);

    await reconcileBrokerGateways({ db, broker, demoPassword: 'DemoGatewayPass123!' });

    const topics = buildGatewayTopics(wsId, gw.id);
    expect(broker.verifyClientAccess(gw.mqttUsername, 'publishClientSend', topics.telemetry)).toBe(
      true,
    );
    expect(broker.verifyClientAccess(gw.mqttUsername, 'subscribe', topics.cmd)).toBe(true);
    expect(broker.verifyClientAccess(gw.mqttUsername, 'publishClientReceive', topics.cmd)).toBe(
      true,
    );
    expect(broker.verifyClientAccess(gw.mqttUsername, 'publishClientSend', topics.cmdAck)).toBe(
      true,
    );

    const [updated] = await db.select().from(schema.gateway).where(eq(schema.gateway.id, gw.id));
    expect(updated?.aclSyncStatus).toBe('synced');
    expect(PLATFORM_ADMIN_ROLE_NAME).toBe('role-platform-admin');
  });
});
