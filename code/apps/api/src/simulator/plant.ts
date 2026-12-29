import {
  commandMqttPayloadSchema,
  type CommandAckPayload,
  type TelemetryValue,
} from '@iot-scada/shared';
import { DEMO_TAG_MAP, type DemoTagKey } from '../demo-topology';

export interface PlantState {
  inletPumpRun: boolean;
  inletFlow: number;
  sumpLevel: number;
  inletPumpStatus: string;
  doLevel: number;
  waterTemp: number;
  phValue: number;
  blowerRun: boolean;
  blowerFreq: number;
  codMgL: number;
  nh3NMgL: number;
  effluentTotalFlow: number;
}

export interface StepPlantOptions {
  dtSeconds?: number;
  rng?: () => number;
}

export interface HandlePlantCommandResult {
  nextState: PlantState;
  ack: CommandAckPayload | null;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function jitter(rng: () => number, amplitude: number): number {
  return (rng() * 2 - 1) * amplitude;
}

export function createInitialPlantState(): PlantState {
  return {
    inletPumpRun: true,
    inletFlow: 125.0,
    sumpLevel: 2.8,
    inletPumpStatus: 'running',
    doLevel: 2.4,
    waterTemp: 21.5,
    phValue: 7.15,
    blowerRun: true,
    blowerFreq: 35.0,
    codMgL: 28.0,
    nh3NMgL: 3.2,
    effluentTotalFlow: 14820.0,
  };
}

export function stepPlantState(state: PlantState, options: StepPlantOptions = {}): PlantState {
  const dtSeconds = options.dtSeconds ?? 2;
  const rng = options.rng ?? Math.random;

  // Inlet pump -> flow & sump level coupling
  const targetFlow = state.inletPumpRun ? 125.0 + jitter(rng, 3.5) : 0;
  const flowAlpha = state.inletPumpRun ? 0.35 : 0.45;
  let nextInletFlow = state.inletFlow + (targetFlow - state.inletFlow) * flowAlpha;
  if (!state.inletPumpRun && nextInletFlow < 0.5) {
    nextInletFlow = 0;
  }
  nextInletFlow = round(clamp(nextInletFlow, 0, 300), 2);

  const targetLevel = state.inletPumpRun ? 2.8 + jitter(rng, 0.08) : 4.8 + jitter(rng, 0.05);
  const nextSumpLevel = round(
    clamp(state.sumpLevel + (targetLevel - state.sumpLevel) * 0.08, 0.2, 5.8),
    2,
  );

  // Blower switch & frequency -> dissolved oxygen coupling
  const effectiveFreq = state.blowerRun ? state.blowerFreq : 0;
  const targetDo = 0.6 + effectiveFreq * 0.065 + jitter(rng, 0.05);
  const nextDoLevel = round(clamp(state.doLevel + (targetDo - state.doLevel) * 0.25, 0.1, 9.5), 2);

  // Slow ambient fluctuations for temperature and pH
  const nextWaterTemp = round(
    clamp(state.waterTemp + (21.5 - state.waterTemp) * 0.05 + jitter(rng, 0.08), 10, 35),
    2,
  );
  const nextPhValue = round(
    clamp(state.phValue + (7.15 - state.phValue) * 0.08 + jitter(rng, 0.03), 6.0, 8.8),
    2,
  );

  // Effluent water quality loosely couples inversely to aeration DO
  const targetCod = clamp(42 - nextDoLevel * 5.2, 12, 85) + jitter(rng, 0.6);
  const nextCodMgL = round(clamp(state.codMgL + (targetCod - state.codMgL) * 0.15, 0, 200), 2);

  const targetNh3 = clamp(6.8 - nextDoLevel * 1.15, 0.5, 20) + jitter(rng, 0.08);
  const nextNh3NMgL = round(clamp(state.nh3NMgL + (targetNh3 - state.nh3NMgL) * 0.15, 0, 50), 2);

  // Cumulative effluent flow is strictly non-decreasing
  const deltaFlow = (nextInletFlow * Math.max(dtSeconds, 0)) / 3600;
  const nextTotalFlow = round(
    Math.max(state.effluentTotalFlow, state.effluentTotalFlow + deltaFlow),
    3,
  );

  return {
    inletPumpRun: state.inletPumpRun,
    inletFlow: nextInletFlow,
    sumpLevel: nextSumpLevel,
    inletPumpStatus: state.inletPumpRun ? 'running' : 'stopped',
    doLevel: nextDoLevel,
    waterTemp: nextWaterTemp,
    phValue: nextPhValue,
    blowerRun: state.blowerRun,
    blowerFreq: round(clamp(state.blowerFreq, 0, 50), 2),
    codMgL: nextCodMgL,
    nh3NMgL: nextNh3NMgL,
    effluentTotalFlow: nextTotalFlow,
  };
}

export function toTelemetryValues(state: PlantState): Record<DemoTagKey, TelemetryValue> {
  return {
    inlet_pump_run: state.inletPumpRun,
    inlet_flow: state.inletFlow,
    sump_level: state.sumpLevel,
    inlet_pump_status: state.inletPumpStatus,
    do_level: state.doLevel,
    water_temp: state.waterTemp,
    ph_value: state.phValue,
    blower_run: state.blowerRun,
    blower_freq: state.blowerFreq,
    cod_mg_l: state.codMgL,
    nh3_n_mg_l: state.nh3NMgL,
    effluent_total_flow: state.effluentTotalFlow,
  };
}

export function handlePlantCommand(
  state: PlantState,
  rawPayload: unknown,
): HandlePlantCommandResult {
  const parsed = commandMqttPayloadSchema.safeParse(rawPayload);
  if (!parsed.success) {
    const candidateId =
      rawPayload &&
      typeof rawPayload === 'object' &&
      'commandId' in rawPayload &&
      typeof (rawPayload as { commandId?: unknown }).commandId === 'string' &&
      (rawPayload as { commandId: string }).commandId.length > 0
        ? (rawPayload as { commandId: string }).commandId
        : null;
    if (!candidateId) {
      return { nextState: state, ack: null };
    }
    return {
      nextState: state,
      ack: { commandId: candidateId, ok: false, error: '无效的指令载荷格式' },
    };
  }

  const { commandId, tagKey, value } = parsed.data;
  const tag = DEMO_TAG_MAP.get(tagKey);
  if (!tag) {
    return {
      nextState: state,
      ack: { commandId, ok: false, error: `未知的 Tag Key: ${tagKey}` },
    };
  }

  if (tag.accessMode !== 'rw') {
    return {
      nextState: state,
      ack: { commandId, ok: false, error: `只读点位不允许写入: ${tagKey}` },
    };
  }

  if (tag.dataType === 'boolean') {
    if (typeof value !== 'boolean') {
      return {
        nextState: state,
        ack: { commandId, ok: false, error: `设定值类型不匹配，期望 boolean` },
      };
    }
  } else if (tag.dataType === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return {
        nextState: state,
        ack: { commandId, ok: false, error: `设定值类型不匹配，期望 number` },
      };
    }
    const belowMin = tag.min !== null && value < tag.min;
    const aboveMax = tag.max !== null && value > tag.max;
    if (belowMin || aboveMax) {
      const unitSuffix = tag.unit ? ` ${tag.unit}` : '';
      return {
        nextState: state,
        ack: {
          commandId,
          ok: false,
          error: `设定值超出允许范围（${tag.min ?? '-∞'} ~ ${tag.max ?? '+∞'}${unitSuffix}）`,
        },
      };
    }
  } else if (typeof value !== 'string') {
    return {
      nextState: state,
      ack: { commandId, ok: false, error: `设定值类型不匹配，期望 string` },
    };
  }

  let nextState: PlantState;
  switch (tagKey) {
    case 'inlet_pump_run':
      nextState = {
        ...state,
        inletPumpRun: value as boolean,
        inletPumpStatus: value ? 'running' : 'stopped',
      };
      break;
    case 'blower_run':
      nextState = {
        ...state,
        blowerRun: value as boolean,
      };
      break;
    case 'blower_freq':
      nextState = {
        ...state,
        blowerFreq: round(value as number, 2),
      };
      break;
    default:
      return {
        nextState: state,
        ack: { commandId, ok: false, error: `点位暂不支持写入: ${tagKey}` },
      };
  }

  return {
    nextState,
    ack: { commandId, ok: true },
  };
}
