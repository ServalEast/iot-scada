import {
  telemetryRangeToMs,
  type TelemetryQuality,
  type TelemetryRange,
  type TelemetrySample,
  type TelemetryValue,
} from '@iot-scada/shared';
import { DEMO_TAGS, DEMO_TAG_MAP, type DemoTag } from './demo-tags';

export const plantScenarioIds = ['normal', 'peak_load', 'effluent_alarm', 'pump_fault'] as const;
export type PlantScenarioId = (typeof plantScenarioIds)[number];

export const PLANT_SCENARIOS: readonly { readonly id: PlantScenarioId; readonly label: string }[] =
  [
    { id: 'normal', label: '正常运转' },
    { id: 'peak_load', label: '高峰负荷' },
    { id: 'effluent_alarm', label: '出水超标告警' },
    { id: 'pump_fault', label: '水泵故障停机' },
  ];

export interface TagReading {
  value: TelemetryValue | null;
  quality: TelemetryQuality;
  ts: string;
}

export type TelemetryReadings = Readonly<Record<string, TagReading>>;

export interface TelemetryDataSource {
  listTags(): readonly DemoTag[];
  getScenario(): PlantScenarioId;
  setScenario(scenario: PlantScenarioId): void;
  isJitterEnabled(): boolean;
  setJitterEnabled(enabled: boolean): void;
  getReadings(): TelemetryReadings;
  getReading(tagId: string): TagReading | null;
  getHistory(tagId: string, range: TelemetryRange): TelemetrySample[];
  writeTag(tagId: string, value: TelemetryValue): void;
  subscribe(listener: (readings: TelemetryReadings) => void): () => void;
  dispose(): void;
}

export const JITTER_INTERVAL_MS = 2000;

/** Base Tag values for the normal scenario, keyed by demo Tag id. */
const NORMAL_VALUES: Record<string, TelemetryValue> = {
  tag_cd_inlet_pump_run: true,
  tag_cd_inlet_flow: 126.4,
  tag_cd_sump_level: 3.1,
  tag_cd_inlet_pump_status: '运行',
  tag_cd_do_level: 4.6,
  tag_cd_water_temp: 22.4,
  tag_cd_ph_value: 7.2,
  tag_cd_blower_run: true,
  tag_cd_blower_freq: 35,
  tag_cd_cod_mg_l: 32.5,
  tag_cd_nh3_n_mg_l: 3.2,
  tag_cd_effluent_total_flow: 1_284_560,
};

/** Only the Tag values that differ from the normal scenario. */
const SCENARIO_OVERRIDES: Record<PlantScenarioId, Record<string, TelemetryValue>> = {
  normal: {},
  peak_load: {
    tag_cd_inlet_flow: 218.6,
    tag_cd_sump_level: 4.3,
    tag_cd_do_level: 3.4,
    tag_cd_water_temp: 24.8,
    tag_cd_ph_value: 7.1,
    tag_cd_blower_freq: 44,
    tag_cd_cod_mg_l: 46.2,
    tag_cd_nh3_n_mg_l: 4.6,
    tag_cd_effluent_total_flow: 1_321_580,
  },
  effluent_alarm: {
    tag_cd_inlet_flow: 132.5,
    tag_cd_sump_level: 3.4,
    tag_cd_do_level: 3.9,
    tag_cd_water_temp: 23.6,
    tag_cd_ph_value: 6.8,
    tag_cd_blower_freq: 38,
    tag_cd_cod_mg_l: 78.4,
    tag_cd_nh3_n_mg_l: 11.5,
    tag_cd_effluent_total_flow: 1_290_140,
  },
  pump_fault: {
    tag_cd_inlet_pump_run: false,
    tag_cd_inlet_flow: 0,
    tag_cd_sump_level: 5.4,
    tag_cd_inlet_pump_status: '故障',
    tag_cd_do_level: 1.6,
    tag_cd_water_temp: 21.8,
    tag_cd_ph_value: 7.0,
    tag_cd_blower_freq: 30,
    tag_cd_cod_mg_l: 41.3,
    tag_cd_nh3_n_mg_l: 5.1,
    tag_cd_effluent_total_flow: 1_289_870,
  },
};

/** Base Tag values per preset plant scenario, keyed by demo Tag id. */
const SCENARIO_VALUES: Record<PlantScenarioId, Record<string, TelemetryValue>> = {
  normal: NORMAL_VALUES,
  peak_load: { ...NORMAL_VALUES, ...SCENARIO_OVERRIDES.peak_load },
  effluent_alarm: { ...NORMAL_VALUES, ...SCENARIO_OVERRIDES.effluent_alarm },
  pump_fault: { ...NORMAL_VALUES, ...SCENARIO_OVERRIDES.pump_fault },
};

const HISTORY_SAMPLES: Record<TelemetryRange, number> = {
  '15m': 16,
  '1h': 13,
  '6h': 25,
  '24h': 49,
};

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value: number, min: number | null, max: number | null): number {
  let result = value;
  if (min !== null && result < min) result = min;
  if (max !== null && result > max) result = max;
  return result;
}

function roundTo(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function buildReadings(scenario: PlantScenarioId, ts: string): TelemetryReadings {
  const values = SCENARIO_VALUES[scenario];
  const readings: Record<string, TagReading> = {};
  for (const tag of DEMO_TAGS) {
    readings[tag.id] = {
      value: values[tag.id] ?? null,
      quality: 'good',
      ts,
    };
  }
  return readings;
}

function buildHistory(
  tag: DemoTag,
  scenario: PlantScenarioId,
  currentValue: TelemetryValue | null,
  range: TelemetryRange,
  endMs: number,
): TelemetrySample[] {
  const base = currentValue ?? SCENARIO_VALUES[scenario][tag.id] ?? null;
  const count = HISTORY_SAMPLES[range];
  const spanMs = telemetryRangeToMs(range);
  const startMs = endMs - spanMs;
  const stepMs = spanMs / (count - 1);
  const random = mulberry32(hashSeed(`${tag.id}|${scenario}|${range}`));

  const samples: TelemetrySample[] = [];
  for (let i = 0; i < count; i += 1) {
    const ts = new Date(startMs + Math.round(stepMs * i)).toISOString();
    let value: TelemetryValue;
    if (typeof base === 'number') {
      const noise = (random() - 0.5) * 0.1;
      const drift = tag.accumulating ? -0.004 + 0.004 * (i / (count - 1)) : 0;
      value = roundTo(clamp(base * (1 + noise + drift), tag.min, tag.max));
    } else {
      value = base ?? '';
    }
    samples.push({ ts, value, quality: 'good' });
  }
  return samples;
}

export interface CreateSimulationDataSourceOptions {
  /** Injectable clock, mainly for deterministic tests. */
  now?: () => number;
}

export function createSimulationTelemetryDataSource(
  options: CreateSimulationDataSourceOptions = {},
): TelemetryDataSource {
  const now = options.now ?? (() => Date.now());
  const listeners = new Set<(readings: TelemetryReadings) => void>();
  let scenario: PlantScenarioId = 'normal';
  let readings: TelemetryReadings = buildReadings(scenario, new Date(now()).toISOString());
  let jitterTimer: ReturnType<typeof setInterval> | null = null;
  let jitterEnabled = false;

  function notify(): void {
    for (const listener of [...listeners]) {
      listener(readings);
    }
  }

  function applyJitterTick(): void {
    const ts = new Date(now()).toISOString();
    const next: Record<string, TagReading> = { ...readings };
    for (const tag of DEMO_TAGS) {
      const reading = next[tag.id];
      if (!reading || typeof reading.value !== 'number') {
        continue;
      }
      const factor = 1 + (Math.random() - 0.5) * 0.03;
      let value = roundTo(clamp(reading.value * factor, tag.min, tag.max));
      if (value === reading.value) {
        value = roundTo(clamp(reading.value + 0.01, tag.min, tag.max));
      }
      next[tag.id] = { value, quality: 'good', ts };
    }
    readings = next;
    notify();
  }

  function stopJitterTimer(): void {
    if (jitterTimer !== null) {
      clearInterval(jitterTimer);
      jitterTimer = null;
    }
  }

  return {
    listTags: () => DEMO_TAGS,

    getScenario: () => scenario,

    setScenario(nextScenario) {
      if (nextScenario === scenario) {
        return;
      }
      scenario = nextScenario;
      readings = buildReadings(scenario, new Date(now()).toISOString());
      notify();
    },

    isJitterEnabled: () => jitterEnabled,

    setJitterEnabled(enabled) {
      if (enabled === jitterEnabled) {
        return;
      }
      jitterEnabled = enabled;
      if (enabled) {
        jitterTimer = setInterval(applyJitterTick, JITTER_INTERVAL_MS);
      } else {
        stopJitterTimer();
      }
    },

    getReadings: () => readings,

    getReading: (tagId) => readings[tagId] ?? null,

    getHistory(tagId, range) {
      const tag = DEMO_TAG_MAP.get(tagId);
      if (!tag) {
        throw new Error(`未知的 Tag：${tagId}`);
      }
      return buildHistory(tag, scenario, readings[tagId]?.value ?? null, range, now());
    },

    writeTag(tagId, value) {
      const tag = DEMO_TAG_MAP.get(tagId);
      if (!tag) {
        throw new Error(`未知的 Tag：${tagId}`);
      }
      if (tag.accessMode !== 'rw') {
        throw new Error(`Tag ${tag.name} 为只读点位，不能写入`);
      }
      if (typeof value !== tag.dataType) {
        throw new Error(`Tag ${tag.name} 需要 ${tag.dataType} 类型的值`);
      }
      if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
          throw new Error(`Tag ${tag.name} 需要有限数值`);
        }
        if (tag.min !== null && value < tag.min) {
          throw new Error(`Tag ${tag.name} 不能小于 ${tag.min}`);
        }
        if (tag.max !== null && value > tag.max) {
          throw new Error(`Tag ${tag.name} 不能大于 ${tag.max}`);
        }
      }
      const ts = new Date(now()).toISOString();
      const next: Record<string, TagReading> = {
        ...readings,
        [tagId]: { value, quality: 'good', ts },
      };

      // Lightweight process coupling so simulated write-backs propagate across
      // pump, pipe flow, blower frequency, and dissolved oxygen in one batch.
      if (tagId === 'tag_cd_inlet_pump_run') {
        if (value === false) {
          next.tag_cd_inlet_flow = { value: 0, quality: 'good', ts };
          next.tag_cd_inlet_pump_status = { value: '停机', quality: 'good', ts };
        } else if (value === true) {
          const baseFlow =
            SCENARIO_VALUES[scenario].tag_cd_inlet_flow ?? NORMAL_VALUES.tag_cd_inlet_flow ?? 126.4;
          const restoredFlow = typeof baseFlow === 'number' && baseFlow > 0 ? baseFlow : 126.4;
          next.tag_cd_inlet_flow = { value: restoredFlow, quality: 'good', ts };
          next.tag_cd_inlet_pump_status = { value: '运行', quality: 'good', ts };
        }
      } else if (tagId === 'tag_cd_blower_run') {
        if (value === false) {
          next.tag_cd_blower_freq = { value: 0, quality: 'good', ts };
          next.tag_cd_do_level = { value: 1.2, quality: 'good', ts };
        } else if (value === true) {
          const currentFreq = next.tag_cd_blower_freq?.value;
          const restoredFreq =
            typeof currentFreq === 'number' && currentFreq > 0 ? currentFreq : 35;
          next.tag_cd_blower_freq = { value: restoredFreq, quality: 'good', ts };
          next.tag_cd_do_level = {
            value: roundTo(clamp(1.2 + (restoredFreq / 50) * 4.8, 0, 10)),
            quality: 'good',
            ts,
          };
        }
      } else if (tagId === 'tag_cd_blower_freq' && typeof value === 'number') {
        next.tag_cd_blower_run = { value: value > 0, quality: 'good', ts };
        next.tag_cd_do_level = {
          value: roundTo(clamp(1.2 + (value / 50) * 4.8, 0, 10)),
          quality: 'good',
          ts,
        };
      }

      readings = next;
      notify();
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    dispose() {
      stopJitterTimer();
      listeners.clear();
    },
  };
}

let sharedSimulationSource: TelemetryDataSource | null = null;

/**
 * Returns the single shared in-memory simulation source used by every Canvas
 * and Dashboard view in M3a, so write-backs fan out across all subscribers.
 */
export function getSharedTelemetryDataSource(): TelemetryDataSource {
  if (!sharedSimulationSource) {
    sharedSimulationSource = createSimulationTelemetryDataSource();
  }
  return sharedSimulationSource;
}
