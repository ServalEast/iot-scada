import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APPEARANCE,
  evaluateWidget,
  industrialWidgetSchema,
  isAnimationActive,
  resolveSemanticValues,
  widgetSchema,
} from './index';

const values = {
  tag_cd_inlet_pump_run: true,
  tag_cd_inlet_flow: 120,
  tag_cd_cod_mg_l: 78,
  tag_cd_blower_freq: 35,
  tag_cd_inlet_pump_status: '运行',
};

const condition = (
  predicates: Array<{ tagId: string; operator: string; value: string | number | boolean }>,
  match: 'all' | 'any' = 'all',
) => ({ match, predicates }) as never;

function rectWidget(overrides: Record<string, unknown> = {}) {
  return widgetSchema.parse({
    id: 'widget-rect',
    category: 'primitive',
    kind: 'rect',
    name: '矩形',
    frame: { x: 0, y: 0, width: 100, height: 60 },
    ...overrides,
  });
}

function pumpWidget(overrides: Record<string, unknown> = {}) {
  return industrialWidgetSchema.parse({
    id: 'widget-pump',
    category: 'industrial',
    kind: 'pump',
    name: '进水泵',
    frame: { x: 0, y: 0, width: 96, height: 96 },
    semantic: { run: 'tag_cd_inlet_pump_run', freq: 'tag_cd_blower_freq' },
    ...overrides,
  });
}

describe('Widget rule evaluation precedence', () => {
  it('falls back to the static default appearance when nothing matches', () => {
    const result = evaluateWidget(rectWidget({ appearance: { fill: '#22c55e' } }), values);

    expect(result.appearance).toEqual({ ...DEFAULT_APPEARANCE, fill: '#22c55e' });
    expect(result.alarm).toBe(false);
    expect(result.visible).toBe(true);
  });

  it('applies matching style rules in order, with later rules winning over earlier ones', () => {
    const widget = rectWidget({
      appearance: { fill: '#22c55e' },
      styleRules: [
        {
          id: 'rule-low',
          condition: condition([{ tagId: 'tag_cd_inlet_flow', operator: 'gt', value: 50 }]),
          style: { fill: '#f59e0b', text: '正常' },
        },
        {
          id: 'rule-high',
          condition: condition([{ tagId: 'tag_cd_inlet_flow', operator: 'gt', value: 100 }]),
          style: { fill: '#ef4444' },
        },
        {
          id: 'rule-never',
          condition: condition([{ tagId: 'tag_cd_inlet_flow', operator: 'gt', value: 999 }]),
          style: { fill: '#000000' },
        },
      ],
    });

    const result = evaluateWidget(widget, values);

    expect(result.appearance.fill).toBe('#ef4444');
    expect(result.appearance.text).toBe('正常');
  });

  it('lets the L0 alarm rule override appearance rules that already matched', () => {
    const widget = rectWidget({
      appearance: { fill: '#22c55e', stroke: '#16a34a' },
      styleRules: [
        {
          id: 'rule-normal',
          condition: condition([{ tagId: 'tag_cd_inlet_flow', operator: 'gt', value: 50 }]),
          style: { fill: '#16a34a', stroke: '#15803d', strokeWidth: 3 },
        },
      ],
      common: {
        alarmRule: {
          enabled: true,
          condition: condition([{ tagId: 'tag_cd_cod_mg_l', operator: 'gte', value: 50 }]),
          style: { fill: '#b91c1c' },
          badgeText: '出水超标',
        },
      },
    });

    const result = evaluateWidget(widget, values);

    expect(result.alarm).toBe(true);
    expect(result.badgeText).toBe('出水超标');
    // Alarm defaults override the style-rule stroke; explicit alarm style wins for fill.
    expect(result.appearance.stroke).toBe('#dc2626');
    expect(result.appearance.strokeWidth).toBe(2);
    expect(result.appearance.fill).toBe('#b91c1c');
  });

  it('does not raise an alarm when the alarm condition is false', () => {
    const widget = rectWidget({
      common: {
        alarmRule: {
          enabled: true,
          condition: condition([{ tagId: 'tag_cd_cod_mg_l', operator: 'gte', value: 100 }]),
        },
      },
    });

    const result = evaluateWidget(widget, values);

    expect(result.alarm).toBe(false);
    expect(result.badgeText).toBeNull();
    expect(result.appearance.stroke).toBe(DEFAULT_APPEARANCE.stroke);
  });

  it('treats an industrial fault slot reading true as an alarm even without an alarm rule', () => {
    const base = pumpWidget({
      semantic: { run: 'tag_cd_inlet_pump_run', fault: 'tag_cd_pump_fault' },
    });

    expect(evaluateWidget(base, { ...values, tag_cd_pump_fault: false }).alarm).toBe(false);

    const faulted = evaluateWidget(base, { ...values, tag_cd_pump_fault: true });
    expect(faulted.alarm).toBe(true);
    expect(faulted.badgeText).toBe('告警');
    expect(faulted.appearance.stroke).toBe('#dc2626');
  });

  it('hides a widget whose visibility rule no longer matches', () => {
    const widget = rectWidget({
      common: {
        visibleRule: condition([
          { tagId: 'tag_cd_inlet_pump_status', operator: 'eq', value: '运行' },
        ]),
      },
    });

    expect(evaluateWidget(widget, values).visible).toBe(true);
    expect(evaluateWidget(widget, { ...values, tag_cd_inlet_pump_status: '故障' }).visible).toBe(
      false,
    );
    expect(evaluateWidget(widget, {}).visible).toBe(false);
  });

  it('treats missing Tag readings as non-matching predicates for both all and any', () => {
    const anyWidget = rectWidget({
      styleRules: [
        {
          id: 'rule-any',
          condition: condition(
            [
              { tagId: 'tag_missing', operator: 'gt', value: 1 },
              { tagId: 'tag_cd_inlet_flow', operator: 'lt', value: 300 },
            ],
            'any',
          ),
          style: { fill: '#0ea5e9' },
        },
      ],
    });

    expect(evaluateWidget(anyWidget, values).appearance.fill).toBe('#0ea5e9');
    expect(evaluateWidget(anyWidget, {}).appearance.fill).toBe(DEFAULT_APPEARANCE.fill);
  });
});

describe('Industrial semantic slots and animations', () => {
  it('resolves bound Tag readings per slot and leaves unbound slots null', () => {
    const blower = pumpWidget({
      kind: 'blower',
      semantic: { run: 'tag_cd_inlet_pump_run', freq: 'tag_cd_blower_freq' },
    });

    expect(resolveSemanticValues(blower, values)).toEqual({
      run: true,
      freq: 35,
      fault: null,
    });
  });

  it('activates animations only while enabled and their condition holds', () => {
    const spin = {
      id: 'anim-spin',
      type: 'spin' as const,
      enabled: true,
      condition: condition([{ tagId: 'tag_cd_inlet_pump_run', operator: 'eq', value: true }]),
    };

    expect(isAnimationActive(spin, values)).toBe(true);
    expect(isAnimationActive(spin, { ...values, tag_cd_inlet_pump_run: false })).toBe(false);
    expect(isAnimationActive({ ...spin, enabled: false }, values)).toBe(false);
  });
});
