import {
  mqttTopicMatches,
  type DynSecCommand,
  type DynSecCommandResponse,
  type DynSecDefaultAclType,
  type DynSecRoleAcl,
  type DynSecRoleRef,
  type MqttBroker,
  type MqttMessageHandler,
  type MqttPublishOptions,
} from './types';

interface FakeRole {
  rolename: string;
  textname?: string;
  textdescription?: string;
  allowwildcardsubs: boolean;
  acls: DynSecRoleAcl[];
}

interface FakeClient {
  username: string;
  password: string;
  clientid?: string;
  textname?: string;
  textdescription?: string;
  disabled: boolean;
  roles: DynSecRoleRef[];
  groups: { groupname: string; priority?: number }[];
  connections: { address: string }[];
}

export interface FakePublishedMessage {
  topic: string;
  payload: string;
  qos: 0 | 1 | 2;
  retain: boolean;
}

export interface FakeBroker extends MqttBroker {
  readonly commandLog: DynSecCommand[];
  readonly published: FakePublishedMessage[];
  readonly subscriptions: ReadonlySet<string>;
  readonly retainedMessages: ReadonlyMap<string, string>;
  readonly disconnectedClients: string[];
  simulateMessage(
    topic: string,
    payload: string | Buffer,
    options?: { retain?: boolean },
  ): Promise<void>;
  simulateConnect(): Promise<void>;
  simulateDisconnect(): void;
  resetDynSecState(): void;
  verifyClientAccess(
    username: string,
    action: 'publishClientSend' | 'publishClientReceive' | 'subscribe',
    topic: string,
  ): boolean;
}

function initialDefaultAcl(): Record<DynSecDefaultAclType, boolean> {
  // Matches Eclipse Mosquitto 2.x default: publishClientReceive starts as true.
  return {
    publishClientSend: false,
    publishClientReceive: true,
    subscribe: false,
    unsubscribe: true,
  };
}

function serializeDefaultAcl(map: Record<DynSecDefaultAclType, boolean>) {
  return {
    acls: [
      { acltype: 'publishClientSend', allow: map.publishClientSend },
      { acltype: 'publishClientReceive', allow: map.publishClientReceive },
      { acltype: 'subscribe', allow: map.subscribe },
      { acltype: 'unsubscribe', allow: map.unsubscribe },
    ],
  };
}

function aclMatches(
  acl: DynSecRoleAcl,
  action: 'publishClientSend' | 'publishClientReceive' | 'subscribe',
  topic: string,
): boolean {
  if (action === 'subscribe') {
    if (acl.acltype === 'subscribeLiteral') {
      return acl.topic === topic;
    }
    if (acl.acltype === 'subscribePattern') {
      return mqttTopicMatches(acl.topic, topic);
    }
    return false;
  }
  if (acl.acltype !== action) {
    return false;
  }
  return mqttTopicMatches(acl.topic, topic);
}

export function createFakeBroker(): FakeBroker {
  let connected = false;
  let defaultAcl = initialDefaultAcl();
  const roles = new Map<string, FakeRole>();
  const clients = new Map<string, FakeClient>();
  const subscriptions = new Set<string>();
  const retainedMessages = new Map<string, string>();
  const connectHandlers = new Set<() => void | Promise<void>>();
  const messageHandlers = new Set<MqttMessageHandler>();

  const commandLog: DynSecCommand[] = [];
  const published: FakePublishedMessage[] = [];
  const disconnectedClients: string[] = [];

  const emitConnect = async () => {
    for (const handler of connectHandlers) {
      await handler();
    }
  };

  const deliverMessage = async (topic: string, payload: Buffer, retain: boolean) => {
    for (const filter of subscriptions) {
      if (!mqttTopicMatches(filter, topic)) {
        continue;
      }
      for (const handler of messageHandlers) {
        await handler(topic, payload, { retain });
      }
      break;
    }
  };

  const disconnectClientsWithRole = (rolename: string) => {
    for (const client of clients.values()) {
      if (client.roles.some((r) => r.rolename === rolename)) {
        disconnectedClients.push(client.username);
      }
    }
  };

  const executeDynSecCommand = (cmd: DynSecCommand): DynSecCommandResponse => {
    const base: DynSecCommandResponse = {
      command: cmd.command,
      ...(cmd.correlationData !== undefined ? { correlationData: cmd.correlationData } : {}),
    };

    switch (cmd.command) {
      case 'getDefaultACLAccess':
        return { ...base, data: serializeDefaultAcl(defaultAcl) };

      case 'setDefaultACLAccess':
        for (const entry of cmd.acls) {
          defaultAcl[entry.acltype] = entry.allow;
        }
        return base;

      case 'createRole':
        if (roles.has(cmd.rolename)) {
          return { ...base, error: 'Role already exists' };
        }
        roles.set(cmd.rolename, {
          rolename: cmd.rolename,
          ...(cmd.textname !== undefined ? { textname: cmd.textname } : {}),
          ...(cmd.textdescription !== undefined ? { textdescription: cmd.textdescription } : {}),
          allowwildcardsubs: true,
          acls: cmd.acls ? cmd.acls.map((acl) => ({ priority: -1, ...acl })) : [],
        });
        return base;

      case 'addRoleACL': {
        const role = roles.get(cmd.rolename);
        if (!role) {
          return { ...base, error: 'Role not found' };
        }
        role.acls.push({
          acltype: cmd.acltype,
          topic: cmd.topic,
          priority: cmd.priority ?? -1,
          allow: cmd.allow,
        });
        disconnectClientsWithRole(cmd.rolename);
        return base;
      }

      case 'deleteRole':
        if (!roles.has(cmd.rolename)) {
          return { ...base, error: 'Role not found' };
        }
        disconnectClientsWithRole(cmd.rolename);
        roles.delete(cmd.rolename);
        for (const client of clients.values()) {
          client.roles = client.roles.filter((r) => r.rolename !== cmd.rolename);
        }
        return base;

      case 'listRoles': {
        const all = Array.from(roles.values());
        const offset = cmd.offset ?? 0;
        const count = cmd.count ?? -1;
        const slice = count < 0 ? all.slice(offset) : all.slice(offset, offset + count);
        return {
          ...base,
          data: {
            totalCount: all.length,
            roles: cmd.verbose
              ? slice.map((r) => ({
                  rolename: r.rolename,
                  ...(r.textname !== undefined ? { textname: r.textname } : {}),
                  ...(r.textdescription !== undefined
                    ? { textdescription: r.textdescription }
                    : {}),
                  allowwildcardsubs: r.allowwildcardsubs,
                  acls: r.acls.map((a) => ({ ...a })),
                }))
              : slice.map((r) => r.rolename),
          },
        };
      }

      case 'createClient':
        if (clients.has(cmd.username)) {
          return { ...base, error: 'Client already exists' };
        }
        clients.set(cmd.username, {
          username: cmd.username,
          password: cmd.password,
          ...(cmd.clientid !== undefined ? { clientid: cmd.clientid } : {}),
          ...(cmd.textname !== undefined ? { textname: cmd.textname } : {}),
          ...(cmd.textdescription !== undefined ? { textdescription: cmd.textdescription } : {}),
          disabled: false,
          roles: cmd.roles ? cmd.roles.map((r) => ({ ...r })) : [],
          groups: cmd.groups ? cmd.groups.map((g) => ({ ...g })) : [],
          connections: [],
        });
        return base;

      case 'modifyClient': {
        const client = clients.get(cmd.username);
        if (!client) {
          return { ...base, error: 'Client not found' };
        }
        if (cmd.clientid !== undefined) client.clientid = cmd.clientid;
        if (cmd.password !== undefined) client.password = cmd.password;
        if (cmd.textname !== undefined) client.textname = cmd.textname;
        if (cmd.textdescription !== undefined) client.textdescription = cmd.textdescription;
        if (cmd.groups !== undefined) client.groups = cmd.groups.map((g) => ({ ...g }));
        if (cmd.roles !== undefined) client.roles = cmd.roles.map((r) => ({ ...r }));
        return base;
      }

      case 'setClientPassword': {
        const client = clients.get(cmd.username);
        if (!client) {
          return { ...base, error: 'Client not found' };
        }
        client.password = cmd.password;
        disconnectedClients.push(client.username);
        return base;
      }

      case 'deleteClient':
        if (!clients.has(cmd.username)) {
          return { ...base, error: 'Client not found' };
        }
        disconnectedClients.push(cmd.username);
        clients.delete(cmd.username);
        return base;

      case 'disableClient': {
        const client = clients.get(cmd.username);
        if (!client) {
          return { ...base, error: 'Client not found' };
        }
        client.disabled = true;
        disconnectedClients.push(client.username);
        return base;
      }

      case 'enableClient': {
        const client = clients.get(cmd.username);
        if (!client) {
          return { ...base, error: 'Client not found' };
        }
        client.disabled = false;
        return base;
      }

      case 'addClientRole': {
        const client = clients.get(cmd.username);
        if (!client) {
          return { ...base, error: 'Client not found' };
        }
        if (!roles.has(cmd.rolename)) {
          return { ...base, error: 'Role not found' };
        }
        const exists = client.roles.some((r) => r.rolename === cmd.rolename);
        if (!exists) {
          client.roles.push({
            rolename: cmd.rolename,
            ...(cmd.priority !== undefined ? { priority: cmd.priority } : {}),
          });
        }
        disconnectedClients.push(client.username);
        return base;
      }

      case 'listClients': {
        const all = Array.from(clients.values());
        const offset = cmd.offset ?? 0;
        const count = cmd.count ?? -1;
        const slice = count < 0 ? all.slice(offset) : all.slice(offset, offset + count);
        return {
          ...base,
          data: {
            totalCount: all.length,
            clients: cmd.verbose
              ? slice.map((c) => ({
                  username: c.username,
                  ...(c.clientid !== undefined ? { clientid: c.clientid } : {}),
                  ...(c.textname !== undefined ? { textname: c.textname } : {}),
                  ...(c.textdescription !== undefined
                    ? { textdescription: c.textdescription }
                    : {}),
                  ...(c.disabled ? { disabled: true } : {}),
                  roles: c.roles.map((r) => ({ ...r })),
                  groups: c.groups.map((g) => ({ ...g })),
                  connections: c.connections.map((conn) => ({ ...conn })),
                }))
              : slice.map((c) => c.username),
          },
        };
      }
    }
  };

  return {
    commandLog,
    published,
    subscriptions,
    retainedMessages,
    disconnectedClients,

    async connect() {
      connected = true;
      await emitConnect();
    },

    async disconnect() {
      connected = false;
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

    async subscribe(topic) {
      subscriptions.add(topic);
      for (const [retainedTopic, payload] of retainedMessages.entries()) {
        if (mqttTopicMatches(topic, retainedTopic)) {
          const buf = Buffer.from(payload);
          for (const handler of messageHandlers) {
            await handler(retainedTopic, buf, { retain: true });
          }
        }
      }
    },

    async unsubscribe(topic) {
      subscriptions.delete(topic);
    },

    async publish(topic, payload, options: MqttPublishOptions = {}) {
      const text = typeof payload === 'string' ? payload : payload.toString('utf8');
      const retain = options.retain ?? false;
      const qos = options.qos ?? 0;

      published.push({ topic, payload: text, qos, retain });

      if (retain) {
        if (text.length === 0) {
          retainedMessages.delete(topic);
        } else {
          retainedMessages.set(topic, text);
        }
      }

      await deliverMessage(topic, Buffer.from(text), retain);
    },

    async sendDynSecCommands(commands) {
      commandLog.push(...commands);
      return commands.map((cmd) => executeDynSecCommand(cmd));
    },

    async simulateMessage(topic, payload, options = {}) {
      const buf = typeof payload === 'string' ? Buffer.from(payload) : payload;
      const retain = options.retain ?? false;
      if (retain) {
        if (buf.length === 0) {
          retainedMessages.delete(topic);
        } else {
          retainedMessages.set(topic, buf.toString('utf8'));
        }
      }
      await deliverMessage(topic, buf, retain);
    },

    async simulateConnect() {
      connected = true;
      await emitConnect();
    },

    simulateDisconnect() {
      connected = false;
    },

    resetDynSecState() {
      defaultAcl = initialDefaultAcl();
      roles.clear();
      clients.clear();
    },

    verifyClientAccess(username, action, topic) {
      const client = clients.get(username);
      if (!client || client.disabled) {
        return false;
      }

      const candidates: Array<{ rolePriority: number; aclPriority: number; allow: boolean }> = [];
      for (const roleRef of client.roles) {
        const role = roles.get(roleRef.rolename);
        if (!role) continue;
        for (const acl of role.acls) {
          if (aclMatches(acl, action, topic)) {
            candidates.push({
              rolePriority: roleRef.priority ?? -1,
              aclPriority: acl.priority ?? -1,
              allow: acl.allow,
            });
          }
        }
      }

      if (candidates.length === 0) {
        return defaultAcl[action];
      }

      candidates.sort((a, b) => {
        if (b.aclPriority !== a.aclPriority) {
          return b.aclPriority - a.aclPriority;
        }
        return b.rolePriority - a.rolePriority;
      });
      return candidates[0]?.allow ?? defaultAcl[action];
    },
  };
}
