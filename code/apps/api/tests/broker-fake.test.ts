import { describe, expect, it, vi } from 'vitest';
import { createFakeBroker } from '../src/broker/fake';
import { DENY_BY_DEFAULT_ACL_ACCESS, mqttTopicMatches } from '../src/broker/types';

describe('mqttTopicMatches', () => {
  it('matches exact topics and MQTT wildcards', () => {
    expect(mqttTopicMatches('iot/v1/ws1/gw1/telemetry', 'iot/v1/ws1/gw1/telemetry')).toBe(true);
    expect(mqttTopicMatches('iot/v1/ws1/+/telemetry', 'iot/v1/ws1/gw1/telemetry')).toBe(true);
    expect(mqttTopicMatches('iot/v1/+/+/telemetry', 'iot/v1/ws1/gw1/telemetry')).toBe(true);
    expect(mqttTopicMatches('iot/v1/#', 'iot/v1/ws1/gw1/cmd/ack')).toBe(true);
    expect(mqttTopicMatches('iot/v1/ws1/gw1/cmd', 'iot/v1/ws1/gw2/cmd')).toBe(false);
    expect(mqttTopicMatches('iot/v1/ws1/+/telemetry', 'iot/v1/ws1/gw1/status')).toBe(false);
    // Leading $ topics must not match leading wildcards per MQTT spec.
    expect(mqttTopicMatches('#', '$CONTROL/dynamic-security/v1/response')).toBe(false);
    expect(
      mqttTopicMatches(
        '$CONTROL/dynamic-security/v1/response',
        '$CONTROL/dynamic-security/v1/response',
      ),
    ).toBe(true);
  });
});

describe('createFakeBroker', () => {
  it('starts with Mosquitto default ACL access (publishClientReceive true) and switches to deny-by-default', async () => {
    const broker = createFakeBroker();
    await broker.connect();

    const [before] = await broker.sendDynSecCommands([{ command: 'getDefaultACLAccess' }]);
    expect(before?.data).toEqual({
      acls: [
        { acltype: 'publishClientSend', allow: false },
        { acltype: 'publishClientReceive', allow: true },
        { acltype: 'subscribe', allow: false },
        { acltype: 'unsubscribe', allow: true },
      ],
    });

    await broker.sendDynSecCommands([
      { command: 'setDefaultACLAccess', acls: DENY_BY_DEFAULT_ACL_ACCESS },
    ]);

    const [after] = await broker.sendDynSecCommands([{ command: 'getDefaultACLAccess' }]);
    expect(after?.data).toEqual({
      acls: [
        { acltype: 'publishClientSend', allow: false },
        { acltype: 'publishClientReceive', allow: false },
        { acltype: 'subscribe', allow: false },
        { acltype: 'unsubscribe', allow: true },
      ],
    });
  });

  it('matches Mosquitto 2.1.4 Dynamic Security responses, duplicate errors, partial updates, and disconnects', async () => {
    const broker = createFakeBroker();
    await broker.connect();

    const createRes = await broker.sendDynSecCommands([
      { command: 'setDefaultACLAccess', acls: DENY_BY_DEFAULT_ACL_ACCESS },
      {
        command: 'createRole',
        rolename: 'role-gw-1',
        acls: [
          {
            acltype: 'publishClientSend',
            topic: 'iot/v1/ws1/gw1/telemetry',
            priority: 1,
            allow: true,
          },
          {
            acltype: 'subscribeLiteral',
            topic: 'iot/v1/ws1/gw1/cmd',
            priority: 1,
            allow: true,
          },
          {
            acltype: 'publishClientReceive',
            topic: 'iot/v1/ws1/gw1/cmd',
            priority: 1,
            allow: true,
          },
        ],
      },
      {
        command: 'createClient',
        username: 'gw1',
        password: 'pw1',
        clientid: 'gw1',
        roles: [{ rolename: 'role-gw-1', priority: 1 }],
      },
    ]);
    expect(createRes).toHaveLength(3);
    expect(createRes.every((r) => !r.error)).toBe(true);

    // Duplicate create matches Mosquitto 2.1.4 error strings.
    const dupRes = await broker.sendDynSecCommands([
      { command: 'createRole', rolename: 'role-gw-1' },
      { command: 'createClient', username: 'gw1', password: 'pw2' },
    ]);
    expect(dupRes[0]?.error).toBe('Role already exists');
    expect(dupRes[1]?.error).toBe('Client already exists');

    // listClients supports both non-verbose (string[]) and verbose (object[]).
    const [brief] = await broker.sendDynSecCommands([{ command: 'listClients', count: -1 }]);
    expect(brief?.data).toEqual({ totalCount: 1, clients: ['gw1'] });

    // Partial modifyClient preserves existing clientid and roles.
    await broker.sendDynSecCommands([
      { command: 'modifyClient', username: 'gw1', textname: 'Plant Gateway' },
    ]);
    const [verbose] = await broker.sendDynSecCommands([
      { command: 'listClients', verbose: true, count: -1 },
    ]);
    expect(verbose?.data).toEqual({
      totalCount: 1,
      clients: [
        {
          username: 'gw1',
          clientid: 'gw1',
          textname: 'Plant Gateway',
          roles: [{ rolename: 'role-gw-1', priority: 1 }],
          groups: [],
          connections: [],
        },
      ],
    });

    // Bidirectional isolation checks.
    expect(broker.verifyClientAccess('gw1', 'publishClientSend', 'iot/v1/ws1/gw1/telemetry')).toBe(
      true,
    );
    expect(broker.verifyClientAccess('gw1', 'publishClientSend', 'iot/v1/ws1/gw2/telemetry')).toBe(
      false,
    );
    expect(broker.verifyClientAccess('gw1', 'subscribe', 'iot/v1/ws1/gw1/cmd')).toBe(true);
    expect(broker.verifyClientAccess('gw1', 'subscribe', 'iot/v1/ws1/gw2/cmd')).toBe(false);
    expect(broker.verifyClientAccess('gw1', 'publishClientReceive', 'iot/v1/ws1/gw2/cmd')).toBe(
      false,
    );

    // Even if subscribeLiteral is allowed, publishClientReceive remains denied by default.
    await broker.sendDynSecCommands([
      {
        command: 'addRoleACL',
        rolename: 'role-gw-1',
        acltype: 'subscribeLiteral',
        topic: 'iot/v1/ws1/gw2/cmd',
        priority: 1,
        allow: true,
      },
    ]);
    expect(broker.verifyClientAccess('gw1', 'subscribe', 'iot/v1/ws1/gw2/cmd')).toBe(true);
    expect(broker.verifyClientAccess('gw1', 'publishClientReceive', 'iot/v1/ws1/gw2/cmd')).toBe(
      false,
    );

    // ACL mutation, password rotation, disable, and delete record disconnect events (matching Reason Code 152).
    await broker.sendDynSecCommands([
      { command: 'setClientPassword', username: 'gw1', password: 'pw2' },
    ]);
    await broker.sendDynSecCommands([{ command: 'disableClient', username: 'gw1' }]);
    await broker.sendDynSecCommands([{ command: 'enableClient', username: 'gw1' }]);
    await broker.sendDynSecCommands([{ command: 'deleteClient', username: 'gw1' }]);
    expect(broker.disconnectedClients).toEqual(['gw1', 'gw1', 'gw1', 'gw1']);

    const [afterDelete] = await broker.sendDynSecCommands([{ command: 'listClients', count: -1 }]);
    expect(afterDelete?.data).toEqual({ totalCount: 0, clients: [] });
  });

  it('supports pub/sub wildcard delivery, retained messages, and connect/disconnect hooks', async () => {
    const broker = createFakeBroker();
    const onConnect = vi.fn();
    const onMessage = vi.fn();

    broker.onConnect(onConnect);
    broker.onMessage(onMessage);

    await broker.connect();
    expect(broker.isConnected()).toBe(true);
    expect(onConnect).toHaveBeenCalledTimes(1);

    await broker.publish('iot/v1/ws1/gw1/status', JSON.stringify({ online: true }), {
      retain: true,
      qos: 1,
    });
    expect(broker.retainedMessages.get('iot/v1/ws1/gw1/status')).toBe('{"online":true}');

    await broker.subscribe('iot/v1/+/+/status');
    expect(onMessage).toHaveBeenCalledWith(
      'iot/v1/ws1/gw1/status',
      Buffer.from('{"online":true}'),
      { retain: true },
    );

    await broker.subscribe('iot/v1/+/+/telemetry');
    await broker.simulateMessage('iot/v1/ws1/gw1/telemetry', JSON.stringify({ values: { ph: 7 } }));
    expect(onMessage).toHaveBeenCalledWith(
      'iot/v1/ws1/gw1/telemetry',
      Buffer.from('{"values":{"ph":7}}'),
      { retain: false },
    );

    await broker.disconnect();
    expect(broker.isConnected()).toBe(false);
  });
});
