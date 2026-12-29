import type { TagAccessMode, TagDataType } from '@iot-scada/shared';

export interface DemoGatewayDefinition {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly mqttUsername: string;
  readonly mqttClientId: string;
}

export interface DemoDeviceDefinition {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly description: string;
}

export interface DemoTagDefinition {
  readonly id: string;
  readonly deviceKey: string;
  readonly key: string;
  readonly name: string;
  readonly dataType: TagDataType;
  readonly accessMode: TagAccessMode;
  readonly unit: string | null;
  readonly min: number | null;
  readonly max: number | null;
}

export const DEMO_GATEWAY = {
  id: 'gw_cd_main_01',
  name: '城东站主采集网关',
  description: '主工艺段直连 MQTT 采集网关 · 覆盖进水泵房、生化曝气池与出水监测口',
  mqttUsername: 'gw_cd_main_01',
  mqttClientId: 'gw_cd_main_01',
} as const satisfies DemoGatewayDefinition;

export const DEMO_DEVICES = [
  {
    id: 'dev_cd_inlet_pump_house',
    key: 'inlet_pump_house',
    name: '进水提升泵房',
    description: '粗格栅后进水提升泵组、流量计与集水井液位监测',
  },
  {
    id: 'dev_cd_aeration_basin',
    key: 'aeration_basin',
    name: '生化曝气池',
    description: '好氧曝气池溶解氧、水温、pH 监测与鼓风机变频控制',
  },
  {
    id: 'dev_cd_effluent_monitor',
    key: 'effluent_monitor',
    name: '出水监测口',
    description: '总排口水质在线分析（COD、氨氮）与累计排放流量计量',
  },
] as const satisfies readonly DemoDeviceDefinition[];

export const DEMO_TAGS = [
  // 进水提升泵房 (4)
  {
    id: 'tag_cd_inlet_pump_run',
    deviceKey: 'inlet_pump_house',
    key: 'inlet_pump_run',
    name: '进水泵启停',
    dataType: 'boolean',
    accessMode: 'rw',
    unit: null,
    min: null,
    max: null,
  },
  {
    id: 'tag_cd_inlet_flow',
    deviceKey: 'inlet_pump_house',
    key: 'inlet_flow',
    name: '进水流量',
    dataType: 'number',
    accessMode: 'ro',
    unit: 'm³/h',
    min: 0,
    max: 300,
  },
  {
    id: 'tag_cd_sump_level',
    deviceKey: 'inlet_pump_house',
    key: 'sump_level',
    name: '集水井液位',
    dataType: 'number',
    accessMode: 'ro',
    unit: 'm',
    min: 0,
    max: 6,
  },
  {
    id: 'tag_cd_inlet_pump_status',
    deviceKey: 'inlet_pump_house',
    key: 'inlet_pump_status',
    name: '泵房运行状态',
    dataType: 'string',
    accessMode: 'ro',
    unit: null,
    min: null,
    max: null,
  },
  // 生化曝气池 (5)
  {
    id: 'tag_cd_do_level',
    deviceKey: 'aeration_basin',
    key: 'do_level',
    name: '溶解氧',
    dataType: 'number',
    accessMode: 'ro',
    unit: 'mg/L',
    min: 0,
    max: 10,
  },
  {
    id: 'tag_cd_water_temp',
    deviceKey: 'aeration_basin',
    key: 'water_temp',
    name: '水温',
    dataType: 'number',
    accessMode: 'ro',
    unit: '°C',
    min: 0,
    max: 45,
  },
  {
    id: 'tag_cd_ph_value',
    deviceKey: 'aeration_basin',
    key: 'ph_value',
    name: 'pH 值',
    dataType: 'number',
    accessMode: 'ro',
    unit: 'pH',
    min: 0,
    max: 14,
  },
  {
    id: 'tag_cd_blower_run',
    deviceKey: 'aeration_basin',
    key: 'blower_run',
    name: '鼓风机启停',
    dataType: 'boolean',
    accessMode: 'rw',
    unit: null,
    min: null,
    max: null,
  },
  {
    id: 'tag_cd_blower_freq',
    deviceKey: 'aeration_basin',
    key: 'blower_freq',
    name: '鼓风机频率',
    dataType: 'number',
    accessMode: 'rw',
    unit: 'Hz',
    min: 0,
    max: 50,
  },
  // 出水监测口 (3, all read-only)
  {
    id: 'tag_cd_cod_mg_l',
    deviceKey: 'effluent_monitor',
    key: 'cod_mg_l',
    name: '出水 COD',
    dataType: 'number',
    accessMode: 'ro',
    unit: 'mg/L',
    min: 0,
    max: 200,
  },
  {
    id: 'tag_cd_nh3_n_mg_l',
    deviceKey: 'effluent_monitor',
    key: 'nh3_n_mg_l',
    name: '出水氨氮',
    dataType: 'number',
    accessMode: 'ro',
    unit: 'mg/L',
    min: 0,
    max: 50,
  },
  {
    id: 'tag_cd_effluent_total_flow',
    deviceKey: 'effluent_monitor',
    key: 'effluent_total_flow',
    name: '累计排放流量',
    dataType: 'number',
    accessMode: 'ro',
    unit: 'm³',
    min: 0,
    max: null,
  },
] as const satisfies readonly DemoTagDefinition[];

export type DemoTagKey = (typeof DEMO_TAGS)[number]['key'];

export const DEMO_TAG_MAP = new Map<string, DemoTagDefinition>(
  DEMO_TAGS.map((tag) => [tag.key, tag]),
);
