import { buildGatewayRoleName, buildGatewayTopics } from '@iot-scada/shared';
import { inArray } from 'drizzle-orm';
import type { Database } from '../db/client';
import * as schema from '../db/schema';
import {
  DENY_BY_DEFAULT_ACL_ACCESS,
  type DynSecAclType,
  type DynSecCommand,
  type DynSecCommandResponse,
  type DynSecRoleAcl,
  type MqttBroker,
} from './types';

export const PLATFORM_ADMIN_ROLE_NAME = 'role-platform-admin';
export const PLATFORM_ADMIN_TOPIC_FILTER = 'iot/v1/#';

const PLATFORM_ADMIN_ACLS: readonly DynSecRoleAcl[] = [
  { acltype: 'publishClientSend', topic: PLATFORM_ADMIN_TOPIC_FILTER, priority: 1, allow: true },
  { acltype: 'publishClientReceive', topic: PLATFORM_ADMIN_TOPIC_FILTER, priority: 1, allow: true },
  { acltype: 'subscribePattern', topic: PLATFORM_ADMIN_TOPIC_FILTER, priority: 1, allow: true },
];

export function buildGatewayRoleAcls(workspaceId: string, gatewayId: string): DynSecRoleAcl[] {
  const topics = buildGatewayTopics(workspaceId, gatewayId);
  return [
    { acltype: 'publishClientSend', topic: topics.telemetry, priority: 1, allow: true },
    { acltype: 'publishClientSend', topic: topics.status, priority: 1, allow: true },
    { acltype: 'subscribeLiteral', topic: topics.cmd, priority: 1, allow: true },
    { acltype: 'publishClientReceive', topic: topics.cmd, priority: 1, allow: true },
    { acltype: 'publishClientSend', topic: topics.cmdAck, priority: 1, allow: true },
  ];
}

function assertNoErrors(
  responses: readonly DynSecCommandResponse[],
  ignoredErrors: ReadonlySet<string> = new Set(),
): void {
  const failure = responses.find((r) => r.error && !ignoredErrors.has(r.error));
  if (failure) {
    throw new Error(`Dynamic Security command "${failure.command}" failed: ${failure.error}`);
  }
}

export interface ProvisionGatewayParams {
  workspaceId: string;
  gatewayId: string;
  mqttUsername: string;
  mqttClientId: string;
  password: string;
}

export async function provisionGatewayOnBroker(
  broker: MqttBroker,
  params: ProvisionGatewayParams,
): Promise<void> {
  const rolename = buildGatewayRoleName(params.workspaceId, params.gatewayId);
  const acls = buildGatewayRoleAcls(params.workspaceId, params.gatewayId);

  const responses = await broker.sendDynSecCommands([
    {
      command: 'createRole',
      rolename,
      textname: `Gateway ${params.gatewayId}`,
      acls,
    },
    {
      command: 'createClient',
      username: params.mqttUsername,
      clientid: params.mqttClientId,
      password: params.password,
      roles: [{ rolename, priority: 1 }],
    },
  ]);

  assertNoErrors(responses);
}

export interface RotateGatewayPasswordParams {
  workspaceId: string;
  gatewayId: string;
  mqttUsername: string;
  mqttClientId: string;
  newPassword: string;
}

export async function rotateGatewayPasswordOnBroker(
  broker: MqttBroker,
  params: RotateGatewayPasswordParams,
): Promise<void> {
  const responses = await broker.sendDynSecCommands([
    {
      command: 'setClientPassword',
      username: params.mqttUsername,
      password: params.newPassword,
    },
  ]);

  const error = responses[0]?.error;
  if (!error) {
    return;
  }

  if (error !== 'Client not found') {
    throw new Error(`Dynamic Security command "setClientPassword" failed: ${error}`);
  }

  // Recover a gateway whose client/role is missing (e.g. wiped broker volume).
  const rolename = buildGatewayRoleName(params.workspaceId, params.gatewayId);
  const acls = buildGatewayRoleAcls(params.workspaceId, params.gatewayId);
  const recoveryResponses = await broker.sendDynSecCommands([
    {
      command: 'createRole',
      rolename,
      textname: `Gateway ${params.gatewayId}`,
      acls,
    },
    {
      command: 'createClient',
      username: params.mqttUsername,
      clientid: params.mqttClientId,
      password: params.newPassword,
      roles: [{ rolename, priority: 1 }],
    },
  ]);

  assertNoErrors(recoveryResponses, new Set(['Role already exists']));
}

export interface DeleteGatewayFromBrokerParams {
  workspaceId: string;
  gatewayId: string;
  mqttUsername: string;
}

export async function deleteGatewayFromBroker(
  broker: MqttBroker,
  params: DeleteGatewayFromBrokerParams,
): Promise<void> {
  const rolename = buildGatewayRoleName(params.workspaceId, params.gatewayId);
  const responses = await broker.sendDynSecCommands([
    { command: 'deleteClient', username: params.mqttUsername },
    { command: 'deleteRole', rolename },
  ]);

  assertNoErrors(responses, new Set(['Client not found', 'Role not found']));
}

interface ParsedAcl {
  acltype: DynSecAclType;
  topic: string;
  allow: boolean;
}

interface ParsedRole {
  rolename: string;
  acls?: ParsedAcl[];
}

interface ParsedClient {
  username: string;
  roles?: string[];
}

function parseRoles(data?: Record<string, unknown>): Map<string, ParsedRole> {
  const map = new Map<string, ParsedRole>();
  const rawRoles = data?.roles;
  if (!Array.isArray(rawRoles)) {
    return map;
  }
  for (const entry of rawRoles) {
    if (typeof entry === 'string') {
      map.set(entry, { rolename: entry });
    } else if (entry && typeof entry === 'object' && 'rolename' in entry) {
      const record = entry as { rolename?: unknown; acls?: unknown };
      if (typeof record.rolename !== 'string') continue;
      const acls = Array.isArray(record.acls)
        ? (record.acls as Array<Record<string, unknown>>)
            .filter(
              (a) =>
                typeof a.acltype === 'string' &&
                typeof a.topic === 'string' &&
                typeof a.allow === 'boolean',
            )
            .map((a) => ({
              acltype: a.acltype as DynSecAclType,
              topic: a.topic as string,
              allow: a.allow as boolean,
            }))
        : undefined;
      map.set(record.rolename, { rolename: record.rolename, acls });
    }
  }
  return map;
}

function parseClients(data?: Record<string, unknown>): Map<string, ParsedClient> {
  const map = new Map<string, ParsedClient>();
  const rawClients = data?.clients;
  if (!Array.isArray(rawClients)) {
    return map;
  }
  for (const entry of rawClients) {
    if (typeof entry === 'string') {
      map.set(entry, { username: entry });
    } else if (entry && typeof entry === 'object' && 'username' in entry) {
      const record = entry as { username?: unknown; roles?: unknown };
      if (typeof record.username !== 'string') continue;
      const roles = Array.isArray(record.roles)
        ? (record.roles as Array<unknown>)
            .map((r) => {
              if (typeof r === 'string') return r;
              if (r && typeof r === 'object' && 'rolename' in r) {
                const name = (r as { rolename?: unknown }).rolename;
                return typeof name === 'string' ? name : null;
              }
              return null;
            })
            .filter((name): name is string => name !== null)
        : undefined;
      map.set(record.username, { username: record.username, roles });
    }
  }
  return map;
}

function hasDefaultDenyAcl(data?: Record<string, unknown>): boolean {
  const rawAcls = data?.acls;
  if (!Array.isArray(rawAcls)) {
    return false;
  }
  const map = new Map<string, boolean>();
  for (const entry of rawAcls) {
    if (entry && typeof entry === 'object' && 'acltype' in entry && 'allow' in entry) {
      const record = entry as { acltype?: unknown; allow?: unknown };
      if (typeof record.acltype === 'string' && typeof record.allow === 'boolean') {
        map.set(record.acltype, record.allow);
      }
    }
  }
  return (
    map.get('publishClientSend') === false &&
    map.get('publishClientReceive') === false &&
    map.get('subscribe') === false
  );
}

function missingRoleAcls(existing: ParsedRole, desired: readonly DynSecRoleAcl[]): DynSecRoleAcl[] {
  if (!existing.acls) {
    return [];
  }
  return desired.filter(
    (target) =>
      !existing.acls!.some(
        (acl) =>
          acl.acltype === target.acltype &&
          acl.topic === target.topic &&
          acl.allow === target.allow,
      ),
  );
}

export interface ReconcileBrokerGatewaysOptions {
  db: Database;
  broker: MqttBroker;
  demoPassword?: string;
  adminUsername?: string;
}

export interface ReconcileBrokerGatewaysResult {
  defaultAclUpdated: boolean;
  adminRoleUpdated: boolean;
  demoRestored: string[];
  needsRotation: string[];
  repaired: string[];
  commandsSent: number;
}

export async function reconcileBrokerGateways(
  options: ReconcileBrokerGatewaysOptions,
): Promise<ReconcileBrokerGatewaysResult> {
  const { db, broker, demoPassword, adminUsername } = options;

  const [defaultAclRes, rolesRes, clientsRes] = await broker.sendDynSecCommands([
    { command: 'getDefaultACLAccess' },
    { command: 'listRoles', verbose: true, count: -1 },
    { command: 'listClients', verbose: true, count: -1 },
  ]);

  const roles = parseRoles(rolesRes?.data);
  const clients = parseClients(clientsRes?.data);

  const commands: DynSecCommand[] = [];
  let defaultAclUpdated = false;
  let adminRoleUpdated = false;

  if (!hasDefaultDenyAcl(defaultAclRes?.data)) {
    commands.push({
      command: 'setDefaultACLAccess',
      acls: DENY_BY_DEFAULT_ACL_ACCESS,
    });
    defaultAclUpdated = true;
  }

  // Ensure the API admin account can publish/subscribe under iot/v1/# without
  // mutating the admin role repeatedly (avoids Mosquitto 2.1.4 Reason Code 152).
  if (adminUsername) {
    const adminClient = clients.get(adminUsername);
    const existingAdminRole = roles.get(PLATFORM_ADMIN_ROLE_NAME);
    if (!existingAdminRole) {
      commands.push({
        command: 'createRole',
        rolename: PLATFORM_ADMIN_ROLE_NAME,
        textname: 'Platform API Admin',
        acls: PLATFORM_ADMIN_ACLS,
      });
      adminRoleUpdated = true;
    } else {
      for (const missing of missingRoleAcls(existingAdminRole, PLATFORM_ADMIN_ACLS)) {
        commands.push({
          command: 'addRoleACL',
          rolename: PLATFORM_ADMIN_ROLE_NAME,
          acltype: missing.acltype,
          topic: missing.topic,
          priority: missing.priority,
          allow: missing.allow,
        });
        adminRoleUpdated = true;
      }
    }
    if (
      adminClient &&
      (!adminClient.roles || !adminClient.roles.includes(PLATFORM_ADMIN_ROLE_NAME))
    ) {
      commands.push({
        command: 'addClientRole',
        username: adminUsername,
        rolename: PLATFORM_ADMIN_ROLE_NAME,
        priority: 1,
      });
      adminRoleUpdated = true;
    }
  }

  const gateways = await db
    .select({
      id: schema.gateway.id,
      workspaceId: schema.gateway.workspaceId,
      mqttUsername: schema.gateway.mqttUsername,
      mqttClientId: schema.gateway.mqttClientId,
      isDemo: schema.gateway.isDemo,
      credentialState: schema.gateway.credentialState,
      aclSyncStatus: schema.gateway.aclSyncStatus,
    })
    .from(schema.gateway);

  const demoRestored: string[] = [];
  const needsRotation: string[] = [];
  const repaired: string[] = [];
  const markSyncedIds: string[] = [];
  const markNeedsRotationIds: string[] = [];

  for (const gw of gateways) {
    const rolename = buildGatewayRoleName(gw.workspaceId, gw.id);
    const desiredAcls = buildGatewayRoleAcls(gw.workspaceId, gw.id);
    const existingRole = roles.get(rolename);
    const existingClient = clients.get(gw.mqttUsername);

    let roleMutated = false;
    if (!existingRole) {
      commands.push({
        command: 'createRole',
        rolename,
        textname: `Gateway ${gw.id}`,
        acls: desiredAcls,
      });
      roleMutated = true;
    } else {
      const missing = missingRoleAcls(existingRole, desiredAcls);
      for (const acl of missing) {
        commands.push({
          command: 'addRoleACL',
          rolename,
          acltype: acl.acltype,
          topic: acl.topic,
          priority: acl.priority,
          allow: acl.allow,
        });
        roleMutated = true;
      }
    }

    if (!existingClient) {
      if (gw.isDemo && demoPassword) {
        commands.push({
          command: 'createClient',
          username: gw.mqttUsername,
          clientid: gw.mqttClientId,
          password: demoPassword,
          roles: [{ rolename, priority: 1 }],
        });
        demoRestored.push(gw.id);
        markSyncedIds.push(gw.id);
      } else {
        needsRotation.push(gw.id);
        if (gw.credentialState !== 'needs_rotation' || gw.aclSyncStatus !== 'needs_rotation') {
          markNeedsRotationIds.push(gw.id);
        }
      }
      continue;
    }

    let clientMutated = false;
    if (!existingClient.roles || !existingClient.roles.includes(rolename)) {
      commands.push({
        command: 'addClientRole',
        username: gw.mqttUsername,
        rolename,
        priority: 1,
      });
      clientMutated = true;
    }

    if (roleMutated || clientMutated) {
      repaired.push(gw.id);
    }

    if (gw.aclSyncStatus !== 'synced' || gw.credentialState !== 'active') {
      markSyncedIds.push(gw.id);
    }
  }

  if (commands.length > 0) {
    const responses = await broker.sendDynSecCommands(commands);
    assertNoErrors(responses, new Set(['Role already exists', 'Client already exists']));
  }

  if (markSyncedIds.length > 0) {
    await db
      .update(schema.gateway)
      .set({
        aclSyncStatus: 'synced',
        credentialState: 'active',
        updatedAt: new Date(),
      })
      .where(inArray(schema.gateway.id, markSyncedIds));
  }

  if (markNeedsRotationIds.length > 0) {
    await db
      .update(schema.gateway)
      .set({
        aclSyncStatus: 'needs_rotation',
        credentialState: 'needs_rotation',
        updatedAt: new Date(),
      })
      .where(inArray(schema.gateway.id, markNeedsRotationIds));
  }

  return {
    defaultAclUpdated,
    adminRoleUpdated,
    demoRestored,
    needsRotation,
    repaired,
    commandsSent: commands.length,
  };
}
