import { describe, expect, it } from 'vitest';
import {
  buildGatewayRoleName,
  buildGatewayTopics,
  createGatewaySchema,
  gatewayCredentialsResponseSchema,
  gatewayListResponseSchema,
  gatewayStatusFilterSchema,
  updateGatewaySchema,
} from './gateways';

describe('gateway MQTT contract helpers', () => {
  it('builds the 4 canonical MQTT topics scoped to workspace and gateway', () => {
    expect(buildGatewayTopics('ws_cd_01', 'gw_cd_dosing_03')).toEqual({
      telemetry: 'iot/v1/ws_cd_01/gw_cd_dosing_03/telemetry',
      status: 'iot/v1/ws_cd_01/gw_cd_dosing_03/status',
      cmd: 'iot/v1/ws_cd_01/gw_cd_dosing_03/cmd',
      cmdAck: 'iot/v1/ws_cd_01/gw_cd_dosing_03/cmd/ack',
    });
  });

  it('builds a deterministic Dynamic Security role name', () => {
    expect(buildGatewayRoleName('ws-1', 'gw-2')).toBe('role-gw-ws-1-gw-2');
  });
});

describe('gateway validation schemas', () => {
  it('trims valid create payloads and rejects empty or oversized names', () => {
    expect(
      createGatewaySchema.parse({
        name: '  三期加药间网关  ',
        description: '  加药间 1 号电控柜 4G DTU  ',
      }),
    ).toEqual({
      name: '三期加药间网关',
      description: '加药间 1 号电控柜 4G DTU',
    });

    expect(createGatewaySchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(createGatewaySchema.safeParse({ name: 'x'.repeat(61) }).success).toBe(false);
    expect(
      createGatewaySchema.safeParse({ name: '合法网关', description: 'y'.repeat(201) }).success,
    ).toBe(false);
  });

  it('normalizes blank description to null on update', () => {
    expect(updateGatewaySchema.parse({ name: '主网关', description: '   ' })).toEqual({
      name: '主网关',
      description: null,
    });
    expect(updateGatewaySchema.parse({ name: '主网关' })).toEqual({
      name: '主网关',
    });
  });

  it('validates status filter values', () => {
    expect(gatewayStatusFilterSchema.parse('all')).toBe('all');
    expect(gatewayStatusFilterSchema.parse('online')).toBe('online');
    expect(gatewayStatusFilterSchema.parse('offline')).toBe('offline');
    expect(gatewayStatusFilterSchema.safeParse('unknown').success).toBe(false);
  });

  it('parses gateway list and one-time credentials response contracts', () => {
    const topics = buildGatewayTopics('ws-1', 'gw-1');
    const gateway = {
      id: 'gw-1',
      workspaceId: 'ws-1',
      name: '城东站主采集网关',
      description: null,
      mqttUsername: 'gw_cd_main_01',
      mqttClientId: 'gw_cd_main_01',
      credentialState: 'active' as const,
      aclSyncStatus: 'synced' as const,
      isDemo: true,
      online: true,
      statusChangedAt: '2026-12-29T11:55:00.000Z',
      lastSeenAt: '2026-12-29T12:00:00.000Z',
      deviceCount: 3,
      createdAt: '2026-12-29T11:00:00.000Z',
      updatedAt: '2026-12-29T12:00:00.000Z',
      topics,
    };

    const list = gatewayListResponseSchema.parse({
      gateways: [gateway],
      summary: {
        gatewayOnline: 1,
        gatewayTotal: 1,
        deviceTotal: 3,
        tagTotal: 12,
      },
    });
    expect(list.summary.gatewayOnline).toBe(1);

    const creds = gatewayCredentialsResponseSchema.parse({
      gateway,
      credentials: {
        host: 'localhost',
        port: 1883,
        clientId: 'gw_cd_main_01',
        username: 'gw_cd_main_01',
        password: 'iot_sec_example_password',
        topics,
      },
    });
    expect(creds.credentials.password).toBe('iot_sec_example_password');
  });
});
