import type { TagAccessMode, TagDataType } from '@iot-scada/shared';

/**
 * Frontend mirror of the 12 wastewater-station demo `Tags` seeded by the M2
 * API (`apps/api/src/demo-topology.ts`). Used by the M3a in-memory simulation
 * data source so the frontend-first milestone can run without a backend.
 */
export interface DemoTag {
  readonly id: string;
  readonly deviceId: string;
  readonly deviceName: string;
  readonly key: string;
  readonly name: string;
  readonly dataType: TagDataType;
  readonly accessMode: TagAccessMode;
  readonly unit: string | null;
  readonly min: number | null;
  readonly max: number | null;
  /** Monotonic counter Tag whose history trend climbs steadily over the window. */
  readonly accumulating?: boolean;
}

const INLET_PUMP_HOUSE = {
  deviceId: 'dev_cd_inlet_pump_house',
  deviceName: '进水提升泵房',
} as const;
const AERATION_BASIN = { deviceId: 'dev_cd_aeration_basin', deviceName: '生化曝气池' } as const;
const EFFLUENT_MONITOR = { deviceId: 'dev_cd_effluent_monitor', deviceName: '出水监测口' } as const;

export const DEMO_TAGS: readonly DemoTag[] = [
  {
    ...INLET_PUMP_HOUSE,
    id: 'tag_cd_inlet_pump_run',
    key: 'inlet_pump_run',
    name: '进水泵启停',
    dataType: 'boolean',
    accessMode: 'rw',
    unit: null,
    min: null,
    max: null,
  },
  {
    ...INLET_PUMP_HOUSE,
    id: 'tag_cd_inlet_flow',
    key: 'inlet_flow',
    name: '进水流量',
    dataType: 'number',
    accessMode: 'ro',
    unit: 'm³/h',
    min: 0,
    max: 300,
  },
  {
    ...INLET_PUMP_HOUSE,
    id: 'tag_cd_sump_level',
    key: 'sump_level',
    name: '集水井液位',
    dataType: 'number',
    accessMode: 'ro',
    unit: 'm',
    min: 0,
    max: 6,
  },
  {
    ...INLET_PUMP_HOUSE,
    id: 'tag_cd_inlet_pump_status',
    key: 'inlet_pump_status',
    name: '泵房运行状态',
    dataType: 'string',
    accessMode: 'ro',
    unit: null,
    min: null,
    max: null,
  },
  {
    ...AERATION_BASIN,
    id: 'tag_cd_do_level',
    key: 'do_level',
    name: '溶解氧',
    dataType: 'number',
    accessMode: 'ro',
    unit: 'mg/L',
    min: 0,
    max: 10,
  },
  {
    ...AERATION_BASIN,
    id: 'tag_cd_water_temp',
    key: 'water_temp',
    name: '水温',
    dataType: 'number',
    accessMode: 'ro',
    unit: '°C',
    min: 0,
    max: 45,
  },
  {
    ...AERATION_BASIN,
    id: 'tag_cd_ph_value',
    key: 'ph_value',
    name: 'pH 值',
    dataType: 'number',
    accessMode: 'ro',
    unit: 'pH',
    min: 0,
    max: 14,
  },
  {
    ...AERATION_BASIN,
    id: 'tag_cd_blower_run',
    key: 'blower_run',
    name: '鼓风机启停',
    dataType: 'boolean',
    accessMode: 'rw',
    unit: null,
    min: null,
    max: null,
  },
  {
    ...AERATION_BASIN,
    id: 'tag_cd_blower_freq',
    key: 'blower_freq',
    name: '鼓风机频率',
    dataType: 'number',
    accessMode: 'rw',
    unit: 'Hz',
    min: 0,
    max: 50,
  },
  {
    ...EFFLUENT_MONITOR,
    id: 'tag_cd_cod_mg_l',
    key: 'cod_mg_l',
    name: '出水 COD',
    dataType: 'number',
    accessMode: 'ro',
    unit: 'mg/L',
    min: 0,
    max: 200,
  },
  {
    ...EFFLUENT_MONITOR,
    id: 'tag_cd_nh3_n_mg_l',
    key: 'nh3_n_mg_l',
    name: '出水氨氮',
    dataType: 'number',
    accessMode: 'ro',
    unit: 'mg/L',
    min: 0,
    max: 50,
  },
  {
    ...EFFLUENT_MONITOR,
    id: 'tag_cd_effluent_total_flow',
    key: 'effluent_total_flow',
    name: '累计排放流量',
    dataType: 'number',
    accessMode: 'ro',
    unit: 'm³',
    min: 0,
    max: null,
    accumulating: true,
  },
];

export const DEMO_TAG_MAP: ReadonlyMap<string, DemoTag> = new Map(
  DEMO_TAGS.map((tag) => [tag.id, tag]),
);
