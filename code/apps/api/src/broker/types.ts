export const DYNSEC_REQUEST_TOPIC = '$CONTROL/dynamic-security/v1';
export const DYNSEC_RESPONSE_TOPIC = '$CONTROL/dynamic-security/v1/response';

export type DynSecAclType =
  | 'publishClientSend'
  | 'publishClientReceive'
  | 'subscribeLiteral'
  | 'subscribePattern'
  | 'unsubscribeLiteral'
  | 'unsubscribePattern';

export type DynSecDefaultAclType =
  'publishClientSend' | 'publishClientReceive' | 'subscribe' | 'unsubscribe';

export interface DynSecRoleAcl {
  acltype: DynSecAclType;
  topic: string;
  priority?: number;
  allow: boolean;
}

export interface DynSecDefaultAclEntry {
  acltype: DynSecDefaultAclType;
  allow: boolean;
}

export interface DynSecRoleRef {
  rolename: string;
  priority?: number;
}

export const DENY_BY_DEFAULT_ACL_ACCESS: readonly DynSecDefaultAclEntry[] = [
  { acltype: 'publishClientSend', allow: false },
  { acltype: 'publishClientReceive', allow: false },
  { acltype: 'subscribe', allow: false },
  { acltype: 'unsubscribe', allow: true },
];

export type DynSecCommand =
  | { command: 'getDefaultACLAccess'; correlationData?: string }
  | {
      command: 'setDefaultACLAccess';
      acls: readonly DynSecDefaultAclEntry[];
      correlationData?: string;
    }
  | {
      command: 'createRole';
      rolename: string;
      textname?: string;
      textdescription?: string;
      acls?: readonly DynSecRoleAcl[];
      correlationData?: string;
    }
  | {
      command: 'addRoleACL';
      rolename: string;
      acltype: DynSecAclType;
      topic: string;
      priority?: number;
      allow: boolean;
      correlationData?: string;
    }
  | { command: 'deleteRole'; rolename: string; correlationData?: string }
  | {
      command: 'listRoles';
      verbose?: boolean;
      count?: number;
      offset?: number;
      correlationData?: string;
    }
  | {
      command: 'createClient';
      username: string;
      password: string;
      clientid?: string;
      textname?: string;
      textdescription?: string;
      groups?: readonly { groupname: string; priority?: number }[];
      roles?: readonly DynSecRoleRef[];
      correlationData?: string;
    }
  | {
      command: 'modifyClient';
      username: string;
      clientid?: string;
      password?: string;
      textname?: string;
      textdescription?: string;
      groups?: readonly { groupname: string; priority?: number }[];
      roles?: readonly DynSecRoleRef[];
      correlationData?: string;
    }
  | {
      command: 'setClientPassword';
      username: string;
      password: string;
      correlationData?: string;
    }
  | { command: 'deleteClient'; username: string; correlationData?: string }
  | { command: 'disableClient'; username: string; correlationData?: string }
  | { command: 'enableClient'; username: string; correlationData?: string }
  | {
      command: 'addClientRole';
      username: string;
      rolename: string;
      priority?: number;
      correlationData?: string;
    }
  | {
      command: 'listClients';
      verbose?: boolean;
      count?: number;
      offset?: number;
      correlationData?: string;
    };

export interface DynSecCommandResponse {
  command: string;
  data?: Record<string, unknown>;
  error?: string;
  correlationData?: string;
}

export interface MqttPublishOptions {
  qos?: 0 | 1 | 2;
  retain?: boolean;
}

export type MqttMessageHandler = (
  topic: string,
  payload: Buffer,
  packet: { retain: boolean },
) => void | Promise<void>;

export interface MqttBroker {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  isConnected(): boolean;
  onConnect(handler: () => void | Promise<void>): () => void;
  onMessage(handler: MqttMessageHandler): () => void;
  subscribe(topic: string, qos?: 0 | 1 | 2): Promise<void>;
  unsubscribe(topic: string): Promise<void>;
  publish(topic: string, payload: string | Buffer, options?: MqttPublishOptions): Promise<void>;
  sendDynSecCommands(commands: readonly DynSecCommand[]): Promise<DynSecCommandResponse[]>;
}

export function mqttTopicMatches(filter: string, topic: string): boolean {
  if (filter === topic) {
    return true;
  }

  // Per MQTT 3.1.1 / 5.0 spec, filters starting with '+' or '#' must not match topics starting with '$'.
  if (topic.startsWith('$') && (filter.startsWith('+') || filter.startsWith('#'))) {
    return false;
  }

  const filterLevels = filter.split('/');
  const topicLevels = topic.split('/');

  for (let i = 0; i < filterLevels.length; i++) {
    const f = filterLevels[i];
    if (f === '#') {
      return true;
    }
    if (i >= topicLevels.length) {
      return false;
    }
    if (f !== '+' && f !== topicLevels[i]) {
      return false;
    }
  }

  return filterLevels.length === topicLevels.length;
}
