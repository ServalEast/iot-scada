import { describe, expect, it } from 'vitest';
import { DEMO_TAGS } from '../src/demo-topology';
import {
  createInitialPlantState,
  handlePlantCommand,
  stepPlantState,
  toTelemetryValues,
} from '../src/simulator/plant';

describe('wastewater plant simulator (pure functions)', () => {
  it('emits all 12 canonical demo Tag keys with valid types and bounds', () => {
    const state = createInitialPlantState();
    const values = toTelemetryValues(state);

    expect(Object.keys(values).sort()).toEqual(DEMO_TAGS.map((t) => t.key).sort());

    for (const tag of DEMO_TAGS) {
      const value = values[tag.key];
      if (tag.dataType === 'number') {
        expect(typeof value, tag.key).toBe('number');
        expect(Number.isFinite(value as number), tag.key).toBe(true);
        if (tag.min !== null) expect(value as number, tag.key).toBeGreaterThanOrEqual(tag.min);
        if (tag.max !== null) expect(value as number, tag.key).toBeLessThanOrEqual(tag.max);
      } else if (tag.dataType === 'boolean') {
        expect(typeof value, tag.key).toBe('boolean');
      } else {
        expect(typeof value, tag.key).toBe('string');
      }
    }
  });

  it('keeps jitter within realistic physical bounds and cumulative flow non-decreasing', () => {
    let stateLow = createInitialPlantState();
    let stateHigh = createInitialPlantState();
    let prevTotalFlow = stateHigh.effluentTotalFlow;

    for (let i = 0; i < 40; i += 1) {
      stateLow = stepPlantState(stateLow, { dtSeconds: 2, rng: () => 0 });
      stateHigh = stepPlantState(stateHigh, { dtSeconds: 2, rng: () => 1 });

      expect(stateHigh.effluentTotalFlow).toBeGreaterThanOrEqual(prevTotalFlow);
      prevTotalFlow = stateHigh.effluentTotalFlow;

      for (const s of [stateLow, stateHigh]) {
        expect(s.inletFlow).toBeGreaterThanOrEqual(0);
        expect(s.inletFlow).toBeLessThanOrEqual(300);
        expect(s.sumpLevel).toBeGreaterThanOrEqual(0);
        expect(s.sumpLevel).toBeLessThanOrEqual(6);
        expect(s.doLevel).toBeGreaterThanOrEqual(0);
        expect(s.doLevel).toBeLessThanOrEqual(10);
        expect(s.waterTemp).toBeGreaterThanOrEqual(10);
        expect(s.waterTemp).toBeLessThanOrEqual(35);
        expect(s.phValue).toBeGreaterThanOrEqual(6);
        expect(s.phValue).toBeLessThanOrEqual(8.8);
        expect(s.codMgL).toBeGreaterThanOrEqual(0);
        expect(s.codMgL).toBeLessThanOrEqual(200);
        expect(s.nh3NMgL).toBeGreaterThanOrEqual(0);
        expect(s.nh3NMgL).toBeLessThanOrEqual(50);
      }
    }
  });

  it('drops inlet flow toward zero when inlet pump stops and restores it when restarted', () => {
    let state = createInitialPlantState();
    const initialFlow = state.inletFlow;
    expect(initialFlow).toBeGreaterThan(80);

    const stopResult = handlePlantCommand(state, {
      commandId: 'cmd-stop-pump',
      tagKey: 'inlet_pump_run',
      value: false,
    });
    expect(stopResult.ack).toEqual({ commandId: 'cmd-stop-pump', ok: true });
    state = stopResult.nextState;
    expect(state.inletPumpStatus).toBe('stopped');

    for (let i = 0; i < 20; i += 1) {
      state = stepPlantState(state, { dtSeconds: 2, rng: () => 0.5 });
    }
    expect(state.inletFlow).toBe(0);
    expect(state.inletPumpStatus).toBe('stopped');

    const startResult = handlePlantCommand(state, {
      commandId: 'cmd-start-pump',
      tagKey: 'inlet_pump_run',
      value: true,
    });
    expect(startResult.ack).toEqual({ commandId: 'cmd-start-pump', ok: true });
    state = startResult.nextState;

    for (let i = 0; i < 15; i += 1) {
      state = stepPlantState(state, { dtSeconds: 2, rng: () => 0.5 });
    }
    expect(state.inletFlow).toBeGreaterThan(100);
    expect(state.inletPumpStatus).toBe('running');
  });

  it('raises dissolved oxygen when blower frequency increases and lowers it when blower stops', () => {
    let state = createInitialPlantState();
    // Settle at low frequency first.
    state = handlePlantCommand(state, {
      commandId: 'cmd-low-freq',
      tagKey: 'blower_freq',
      value: 15,
    }).nextState;
    for (let i = 0; i < 25; i += 1) {
      state = stepPlantState(state, { dtSeconds: 2, rng: () => 0.5 });
    }
    const lowDo = state.doLevel;

    // Raise frequency to 48 Hz.
    const raiseRes = handlePlantCommand(state, {
      commandId: 'cmd-high-freq',
      tagKey: 'blower_freq',
      value: 48,
    });
    expect(raiseRes.ack).toEqual({ commandId: 'cmd-high-freq', ok: true });
    state = raiseRes.nextState;
    for (let i = 0; i < 25; i += 1) {
      state = stepPlantState(state, { dtSeconds: 2, rng: () => 0.5 });
    }
    const highDo = state.doLevel;
    expect(highDo).toBeGreaterThan(lowDo + 1.2);

    // Stop the blower.
    const stopRes = handlePlantCommand(state, {
      commandId: 'cmd-stop-blower',
      tagKey: 'blower_run',
      value: false,
    });
    expect(stopRes.ack).toEqual({ commandId: 'cmd-stop-blower', ok: true });
    state = stopRes.nextState;
    for (let i = 0; i < 25; i += 1) {
      state = stepPlantState(state, { dtSeconds: 2, rng: () => 0.5 });
    }
    expect(state.doLevel).toBeLessThan(lowDo);
  });

  it('rejects unknown, read-only, wrong-type, out-of-range, and malformed commands without mutating state', () => {
    const state = createInitialPlantState();

    const unknown = handlePlantCommand(state, {
      commandId: 'cmd-unknown',
      tagKey: 'nonexistent_tag',
      value: 1,
    });
    expect(unknown.ack?.ok).toBe(false);
    expect(unknown.ack?.commandId).toBe('cmd-unknown');
    expect(unknown.ack?.error).toBeTruthy();
    expect(unknown.nextState).toBe(state);

    const readOnly = handlePlantCommand(state, {
      commandId: 'cmd-ro',
      tagKey: 'do_level',
      value: 5,
    });
    expect(readOnly.ack?.ok).toBe(false);
    expect(readOnly.ack?.error).toContain('只读');
    expect(readOnly.nextState).toBe(state);

    const wrongTypeBool = handlePlantCommand(state, {
      commandId: 'cmd-type-bool',
      tagKey: 'inlet_pump_run',
      value: 'yes',
    });
    expect(wrongTypeBool.ack?.ok).toBe(false);
    expect(wrongTypeBool.nextState).toBe(state);

    const wrongTypeNum = handlePlantCommand(state, {
      commandId: 'cmd-type-num',
      tagKey: 'blower_freq',
      value: true,
    });
    expect(wrongTypeNum.ack?.ok).toBe(false);
    expect(wrongTypeNum.nextState).toBe(state);

    const belowMin = handlePlantCommand(state, {
      commandId: 'cmd-low',
      tagKey: 'blower_freq',
      value: -5,
    });
    expect(belowMin.ack?.ok).toBe(false);
    expect(belowMin.ack?.error).toContain('范围');
    expect(belowMin.nextState).toBe(state);

    const aboveMax = handlePlantCommand(state, {
      commandId: 'cmd-high',
      tagKey: 'blower_freq',
      value: 60,
    });
    expect(aboveMax.ack?.ok).toBe(false);
    expect(aboveMax.ack?.error).toContain('范围');
    expect(aboveMax.nextState).toBe(state);

    const malformedWithId = handlePlantCommand(state, {
      commandId: 'cmd-bad-shape',
      value: 10,
    });
    expect(malformedWithId.ack?.ok).toBe(false);
    expect(malformedWithId.ack?.commandId).toBe('cmd-bad-shape');
    expect(malformedWithId.nextState).toBe(state);

    const malformedNoId = handlePlantCommand(state, 'not-an-object');
    expect(malformedNoId.ack).toBeNull();
    expect(malformedNoId.nextState).toBe(state);
  });
});
