import { describe, expect, it } from 'vitest';
import {
  buildSampleTelemetryPayload,
  createDeviceSchema,
  createTagSchema,
  gatewayDetailResponseSchema,
  updateDeviceSchema,
  updateTagSchema,
} from './devices';
import { buildGatewayTopics } from './gateways';

describe('device validation schemas', () => {
  it('trims valid create payloads and enforces key format', () => {
    expect(
      createDeviceSchema.parse({
        name: '  进水提升泵房  ',
        key: '  inlet_pump_house  ',
        description: '  进水流量、液位、1# 提升泵启停与状态  ',
      }),
    ).toEqual({
      name: '进水提升泵房',
      key: 'inlet_pump_house',
      description: '进水流量、液位、1# 提升泵启停与状态',
    });

    expect(createDeviceSchema.safeParse({ name: '  ', key: 'pump_1' }).success).toBe(false);
    expect(createDeviceSchema.safeParse({ name: '泵房', key: '1_bad' }).success).toBe(false);
    expect(createDeviceSchema.safeParse({ name: '泵房', key: 'BadKey' }).success).toBe(false);
    expect(createDeviceSchema.safeParse({ name: '泵房', key: 'bad-key' }).success).toBe(false);
    expect(createDeviceSchema.safeParse({ name: 'x'.repeat(61), key: 'pump_1' }).success).toBe(
      false,
    );
    expect(
      createDeviceSchema.safeParse({
        name: '泵房',
        key: 'pump_1',
        description: 'y'.repeat(201),
      }).success,
    ).toBe(false);
  });

  it('normalizes blank description to null on update', () => {
    expect(
      updateDeviceSchema.parse({ name: '进水提升泵房', key: 'inlet_pump_house', description: ' ' }),
    ).toEqual({
      name: '进水提升泵房',
      key: 'inlet_pump_house',
      description: null,
    });
  });
});

describe('tag validation schemas', () => {
  it('accepts valid number tags with optional min/max bounds where min <= max', () => {
    expect(
      createTagSchema.parse({
        key: 'inlet_flow',
        name: '进水流量',
        dataType: 'number',
        accessMode: 'ro',
        unit: 'm³/h',
        min: 0,
        max: 500,
      }),
    ).toEqual({
      key: 'inlet_flow',
      name: '进水流量',
      dataType: 'number',
      accessMode: 'ro',
      unit: 'm³/h',
      min: 0,
      max: 500,
    });

    expect(
      createTagSchema.parse({
        key: 'do_level',
        name: '溶解氧',
        dataType: 'number',
        accessMode: 'ro',
        min: 2,
        max: 2,
      }),
    ).toMatchObject({ min: 2, max: 2 });

    expect(
      createTagSchema.parse({
        key: 'water_temp',
        name: '水温',
        dataType: 'number',
        accessMode: 'ro',
        unit: '  ',
        min: null,
        max: null,
      }),
    ).toMatchObject({ unit: null, min: null, max: null });
  });

  it('rejects number tags where min > max', () => {
    const result = createTagSchema.safeParse({
      key: 'blower_freq',
      name: '鼓风机频率设定',
      dataType: 'number',
      accessMode: 'rw',
      unit: 'Hz',
      min: 50,
      max: 20,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain('最小值');
  });

  it('rejects min/max bounds on boolean and string tags', () => {
    expect(
      createTagSchema.safeParse({
        key: 'inlet_pump_on',
        name: '1# 提升泵',
        dataType: 'boolean',
        accessMode: 'rw',
        min: 0,
      }).success,
    ).toBe(false);

    expect(
      updateTagSchema.safeParse({
        key: 'device_mode',
        name: '运行模式',
        dataType: 'string',
        accessMode: 'ro',
        max: 10,
      }).success,
    ).toBe(false);

    expect(
      createTagSchema.parse({
        key: 'inlet_pump_on',
        name: '1# 提升泵',
        dataType: 'boolean',
        accessMode: 'rw',
      }),
    ).toEqual({
      key: 'inlet_pump_on',
      name: '1# 提升泵',
      dataType: 'boolean',
      accessMode: 'rw',
    });
  });

  it('rejects invalid tag keys', () => {
    expect(
      createTagSchema.safeParse({
        key: 'InletFlow',
        name: '进水流量',
        dataType: 'number',
        accessMode: 'ro',
      }).success,
    ).toBe(false);
    expect(
      createTagSchema.safeParse({
        key: 'inlet-flow',
        name: '进水流量',
        dataType: 'number',
        accessMode: 'ro',
      }).success,
    ).toBe(false);
  });
});

describe('buildSampleTelemetryPayload', () => {
  it('generates a default example payload when no tags are registered', () => {
    const payload = buildSampleTelemetryPayload([], new Date('2026-12-29T06:28:12.000Z'));
    expect(payload).toEqual({
      ts: '2026-12-29T06:28:12.000Z',
      values: {
        inlet_flow: 124.6,
        do_level: 2.42,
      },
    });
  });

  it('builds a sample payload from registered tags respecting type and bounds', () => {
    const payload = buildSampleTelemetryPayload(
      [
        { key: 'inlet_flow', dataType: 'number', min: 10, max: 110 },
        { key: 'inlet_pump_on', dataType: 'boolean', min: null, max: null },
        { key: 'run_mode', dataType: 'string', min: null, max: null },
        { key: 'water_temp', dataType: 'number', min: null, max: null },
      ],
      new Date('2026-12-29T06:28:12.000Z'),
    );
    expect(payload).toEqual({
      ts: '2026-12-29T06:28:12.000Z',
      values: {
        inlet_flow: 60,
        inlet_pump_on: true,
        run_mode: 'auto',
      },
    });
  });
});

describe('gatewayDetailResponseSchema', () => {
  it('parses enriched gateway detail payloads', () => {
    const topics = buildGatewayTopics('ws-1', 'gw-1');
    const parsed = gatewayDetailResponseSchema.parse({
      gateway: {
        id: 'gw-1',
        workspaceId: 'ws-1',
        name: '城东站主采集网关',
        description: '主工艺段直连 MQTT 采集网关',
        mqttUsername: 'gw_cd_main_01',
        mqttClientId: 'gw_cd_main_01',
        credentialState: 'active',
        aclSyncStatus: 'synced',
        isDemo: true,
        online: true,
        lastSeenAt: '2026-12-29T06:28:12.000Z',
        deviceCount: 1,
        createdAt: '2026-12-29T06:00:00.000Z',
        updatedAt: '2026-12-29T06:28:12.000Z',
        topics,
      },
      broker: { host: 'localhost', port: 1883 },
      aclRoleName: 'role-gw-ws-1-gw-1',
      samplePayload: {
        ts: '2026-12-29T06:28:12.000Z',
        values: { inlet_flow: 124.6 },
      },
      devices: [
        {
          id: 'dev-1',
          workspaceId: 'ws-1',
          gatewayId: 'gw-1',
          name: '进水提升泵房',
          key: 'inlet_pump_house',
          description: '进水流量、液位、1# 提升泵启停与状态',
          tagCount: 4,
          writableTagCount: 1,
          lastReportedAt: null,
          createdAt: '2026-12-29T06:00:00.000Z',
          updatedAt: '2026-12-29T06:00:00.000Z',
        },
      ],
    });
    expect(parsed.devices[0]?.writableTagCount).toBe(1);
    expect(parsed.broker.port).toBe(1883);
  });
});
