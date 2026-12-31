import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PLANT_SCENARIOS,
  createSimulationTelemetryDataSource,
  type TelemetryReadings,
} from './telemetry-data-source';

const NOW = new Date('2026-12-30T08:00:00.000Z');

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Simulation TelemetryDataSource', () => {
  it('exposes the 12 demo wastewater-station Tags with their units and writability', () => {
    const source = createSimulationTelemetryDataSource();
    const tags = source.listTags();

    expect(tags).toHaveLength(12);
    expect(tags.map((tag) => tag.id)).toEqual([
      'tag_cd_inlet_pump_run',
      'tag_cd_inlet_flow',
      'tag_cd_sump_level',
      'tag_cd_inlet_pump_status',
      'tag_cd_do_level',
      'tag_cd_water_temp',
      'tag_cd_ph_value',
      'tag_cd_blower_run',
      'tag_cd_blower_freq',
      'tag_cd_cod_mg_l',
      'tag_cd_nh3_n_mg_l',
      'tag_cd_effluent_total_flow',
    ]);
    expect(tags.find((tag) => tag.id === 'tag_cd_inlet_flow')).toMatchObject({
      unit: 'm³/h',
      accessMode: 'ro',
      dataType: 'number',
    });
    expect(tags.filter((tag) => tag.accessMode === 'rw').map((tag) => tag.id)).toEqual([
      'tag_cd_inlet_pump_run',
      'tag_cd_blower_run',
      'tag_cd_blower_freq',
    ]);
  });

  it('starts in the normal scenario with good-quality readings for every Tag', () => {
    const source = createSimulationTelemetryDataSource();

    expect(source.getScenario()).toBe('normal');
    expect(source.isJitterEnabled()).toBe(false);

    const readings = source.getReadings();
    expect(Object.keys(readings)).toHaveLength(12);
    for (const reading of Object.values(readings)) {
      expect(reading.quality).toBe('good');
      expect(reading.ts).toBe(NOW.toISOString());
      expect(reading.value).not.toBeNull();
    }
    expect(readings.tag_cd_inlet_pump_run?.value).toBe(true);
    expect(readings.tag_cd_inlet_flow?.value).toBeTypeOf('number');
    expect(readings.tag_cd_inlet_pump_status?.value).toBe('运行');
  });

  it('switches between the four preset scenarios and notifies subscribers', () => {
    const source = createSimulationTelemetryDataSource();
    const listener = vi.fn();
    source.subscribe(listener);

    expect(PLANT_SCENARIOS.map((scenario) => scenario.id)).toEqual([
      'normal',
      'peak_load',
      'effluent_alarm',
      'pump_fault',
    ]);

    source.setScenario('pump_fault');
    expect(source.getScenario()).toBe('pump_fault');
    expect(listener).toHaveBeenCalledTimes(1);
    const pumpFault = listener.mock.calls[0]?.[0] as TelemetryReadings;
    expect(pumpFault.tag_cd_inlet_pump_run?.value).toBe(false);
    expect(pumpFault.tag_cd_inlet_flow?.value).toBe(0);
    expect(pumpFault.tag_cd_inlet_pump_status?.value).toBe('故障');

    source.setScenario('effluent_alarm');
    const alarm = source.getReadings();
    expect(alarm.tag_cd_cod_mg_l?.value as number).toBeGreaterThanOrEqual(50);

    source.setScenario('peak_load');
    const peak = source.getReadings();
    expect(peak.tag_cd_inlet_flow?.value as number).toBeGreaterThan(200);

    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('generates deterministic ascending history for each range window', () => {
    const source = createSimulationTelemetryDataSource();
    const expectedSpans: Array<[Parameters<typeof source.getHistory>[1], number]> = [
      ['15m', 15 * 60 * 1000],
      ['1h', 60 * 60 * 1000],
      ['6h', 6 * 60 * 60 * 1000],
      ['24h', 24 * 60 * 60 * 1000],
    ];

    for (const [range, spanMs] of expectedSpans) {
      const samples = source.getHistory('tag_cd_inlet_flow', range);
      expect(samples.length).toBeGreaterThan(1);

      const first = new Date(samples[0]!.ts).getTime();
      const last = new Date(samples.at(-1)!.ts).getTime();
      expect(last).toBe(NOW.getTime());
      expect(last - first).toBe(spanMs);

      for (let i = 1; i < samples.length; i += 1) {
        expect(new Date(samples[i]!.ts).getTime()).toBeGreaterThan(
          new Date(samples[i - 1]!.ts).getTime(),
        );
      }
      for (const sample of samples) {
        expect(sample.value).toBeTypeOf('number');
        expect(sample.quality).toBe('good');
      }

      expect(source.getHistory('tag_cd_inlet_flow', range)).toEqual(samples);
    }
  });

  it('keeps boolean and string Tag history constant within the active scenario', () => {
    const source = createSimulationTelemetryDataSource();
    const history = source.getHistory('tag_cd_inlet_pump_status', '1h');

    expect(history.map((sample) => sample.value)).toEqual(history.map(() => '运行'));
  });

  it('perturbs numeric readings every 2 seconds only while jitter is enabled', () => {
    const source = createSimulationTelemetryDataSource();
    const listener = vi.fn();
    source.subscribe(listener);

    const baseline = source.getReadings().tag_cd_inlet_flow?.value as number;

    vi.advanceTimersByTime(4000);
    expect(listener).not.toHaveBeenCalled();

    source.setJitterEnabled(true);
    expect(source.isJitterEnabled()).toBe(true);

    vi.advanceTimersByTime(2000);
    expect(listener).toHaveBeenCalledTimes(1);
    const jittered = source.getReadings().tag_cd_inlet_flow?.value as number;
    expect(jittered).not.toBe(baseline);
    expect(jittered).toBeGreaterThan(baseline * 0.95);
    expect(jittered).toBeLessThan(baseline * 1.05);
    // Boolean and string readings stay untouched by numeric jitter.
    expect(source.getReadings().tag_cd_inlet_pump_status?.value).toBe('运行');

    source.setJitterEnabled(false);
    listener.mockClear();
    vi.advanceTimersByTime(6000);
    expect(listener).not.toHaveBeenCalled();
  });

  it('writes writable Tags synchronously and notifies every subscriber', () => {
    const source = createSimulationTelemetryDataSource();
    const first = vi.fn();
    const second = vi.fn();
    source.subscribe(first);
    source.subscribe(second);

    source.writeTag('tag_cd_inlet_pump_run', false);

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(source.getReading('tag_cd_inlet_pump_run')?.value).toBe(false);
    expect(source.getReadings().tag_cd_inlet_pump_run?.value).toBe(false);

    source.writeTag('tag_cd_blower_freq', 42);
    expect(source.getReading('tag_cd_blower_freq')?.value).toBe(42);
    expect(first).toHaveBeenCalledTimes(2);
  });

  it('rejects writes to read-only or unknown Tags and stops notifying after unsubscribe', () => {
    const source = createSimulationTelemetryDataSource();
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);

    expect(() => source.writeTag('tag_cd_cod_mg_l', 10)).toThrow();
    expect(() => source.writeTag('tag_missing', 1)).toThrow();
    expect(listener).not.toHaveBeenCalled();

    source.writeTag('tag_cd_inlet_pump_run', false);
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    source.writeTag('tag_cd_inlet_pump_run', true);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('rejects non-finite numeric writes and anchors history on the current reading', () => {
    const source = createSimulationTelemetryDataSource();

    expect(() => source.writeTag('tag_cd_blower_freq', Number.NaN)).toThrow();
    expect(() => source.writeTag('tag_cd_blower_freq', Number.POSITIVE_INFINITY)).toThrow();

    source.writeTag('tag_cd_blower_freq', 42);
    const lastValue = source.getHistory('tag_cd_blower_freq', '15m').at(-1)?.value as number;
    expect(lastValue).toBeGreaterThan(39);
    expect(lastValue).toBeLessThan(46);
  });

  it('couples pump and blower writes to flow, status, and dissolved oxygen in a single notification', () => {
    const source = createSimulationTelemetryDataSource();
    const listener = vi.fn();
    source.subscribe(listener);

    source.writeTag('tag_cd_inlet_pump_run', false);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(source.getReading('tag_cd_inlet_flow')?.value).toBe(0);
    expect(source.getReading('tag_cd_inlet_pump_status')?.value).toBe('停机');

    source.writeTag('tag_cd_inlet_pump_run', true);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(source.getReading('tag_cd_inlet_flow')?.value as number).toBeGreaterThan(0);
    expect(source.getReading('tag_cd_inlet_pump_status')?.value).toBe('运行');

    source.writeTag('tag_cd_blower_freq', 0);
    expect(source.getReading('tag_cd_blower_run')?.value).toBe(false);
    expect(source.getReading('tag_cd_do_level')?.value).toBe(1.2);

    source.writeTag('tag_cd_blower_freq', 50);
    expect(source.getReading('tag_cd_blower_run')?.value).toBe(true);
    expect(source.getReading('tag_cd_do_level')?.value).toBe(6);
  });
});
