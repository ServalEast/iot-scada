import type { TelemetryValue } from '../telemetry';
import type {
  Appearance,
  Condition,
  IndustrialWidget,
  TagPredicate,
  Widget,
  WidgetAnimation,
} from './schemas';

/** Values keyed by Tag id; missing or `null` entries mean "no reading". */
export type TagValues = Readonly<Record<string, TelemetryValue | null | undefined>>;

export interface ResolvedAppearance {
  fill: string;
  stroke: string;
  strokeWidth: number;
  textColor: string;
  fontSize: number;
  text: string | null;
  opacity: number;
  visible: boolean;
}

export const DEFAULT_APPEARANCE: ResolvedAppearance = {
  fill: '#2563eb',
  stroke: '#1e3a8a',
  strokeWidth: 1,
  textColor: '#0f172a',
  fontSize: 14,
  text: null,
  opacity: 1,
  visible: true,
};

export const DEFAULT_ALARM_APPEARANCE: Appearance = {
  stroke: '#dc2626',
  strokeWidth: 2,
};

export const DEFAULT_ALARM_BADGE_TEXT = '告警';

export function evaluatePredicate(predicate: TagPredicate, values: TagValues): boolean {
  const actual = values[predicate.tagId];
  if (actual === null || actual === undefined) {
    return false;
  }
  const expected = predicate.value;
  switch (predicate.operator) {
    case 'eq':
      return actual === expected;
    case 'neq':
      return actual !== expected;
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      if (typeof actual !== 'number' || typeof expected !== 'number') {
        return false;
      }
      if (predicate.operator === 'gt') return actual > expected;
      if (predicate.operator === 'gte') return actual >= expected;
      if (predicate.operator === 'lt') return actual < expected;
      return actual <= expected;
    }
    default:
      return false;
  }
}

export function evaluateCondition(condition: Condition, values: TagValues): boolean {
  if (condition.predicates.length === 0) {
    return false;
  }
  return condition.match === 'any'
    ? condition.predicates.some((predicate) => evaluatePredicate(predicate, values))
    : condition.predicates.every((predicate) => evaluatePredicate(predicate, values));
}

/** Merges defined `patch` fields over a resolved appearance without mutating `base`. */
export function applyAppearance(base: ResolvedAppearance, patch: Appearance): ResolvedAppearance {
  const next: ResolvedAppearance = { ...base };
  if (patch.fill !== undefined) next.fill = patch.fill;
  if (patch.stroke !== undefined) next.stroke = patch.stroke;
  if (patch.strokeWidth !== undefined) next.strokeWidth = patch.strokeWidth;
  if (patch.textColor !== undefined) next.textColor = patch.textColor;
  if (patch.fontSize !== undefined) next.fontSize = patch.fontSize;
  if (patch.text !== undefined) next.text = patch.text;
  if (patch.opacity !== undefined) next.opacity = patch.opacity;
  if (patch.visible !== undefined) next.visible = patch.visible;
  return next;
}

export function resolveSemanticValues(
  widget: IndustrialWidget,
  values: TagValues,
): Record<string, TelemetryValue | null> {
  const resolved: Record<string, TelemetryValue | null> = {};
  for (const [slot, tagId] of Object.entries(widget.semantic)) {
    if (!tagId) {
      resolved[slot] = null;
      continue;
    }
    const value = values[tagId];
    resolved[slot] = value === undefined ? null : value;
  }
  return resolved;
}

function faultTagId(widget: Widget): string | null {
  if (widget.category !== 'industrial') {
    return null;
  }
  if ('fault' in widget.semantic) {
    return widget.semantic.fault;
  }
  return null;
}

/**
 * Alarm is active when the L0 `alarmRule` is enabled and its condition holds,
 * or when the widget's industrial `fault` slot reads `true`.
 */
export function isWidgetAlarmActive(widget: Widget, values: TagValues): boolean {
  const rule = widget.common.alarmRule;
  const byRule =
    rule.enabled && rule.condition !== null && evaluateCondition(rule.condition, values);
  const faultTag = faultTagId(widget);
  const byFault = faultTag !== null && values[faultTag] === true;
  return byRule || byFault;
}

export interface WidgetEvaluation {
  visible: boolean;
  alarm: boolean;
  badgeText: string | null;
  appearance: ResolvedAppearance;
  /** Resolved industrial Tag slot readings keyed by slot name; empty for primitives. */
  semantic: Record<string, TelemetryValue | null>;
}

/**
 * Evaluates a Widget against live Tag readings with strict precedence:
 * static default appearance → style rules / semantic bindings → L0 alarm
 * overrides → visibility rule.
 */
export function evaluateWidget(widget: Widget, values: TagValues): WidgetEvaluation {
  let appearance = applyAppearance(DEFAULT_APPEARANCE, widget.appearance);

  for (const rule of widget.styleRules) {
    if (evaluateCondition(rule.condition, values)) {
      appearance = applyAppearance(appearance, rule.style);
    }
  }

  const alarm = isWidgetAlarmActive(widget, values);
  if (alarm) {
    appearance = applyAppearance(appearance, {
      ...DEFAULT_ALARM_APPEARANCE,
      ...(widget.common.alarmRule.style ?? {}),
    });
  }

  const visibleRule = widget.common.visibleRule;
  const visible =
    appearance.visible && (visibleRule === null || evaluateCondition(visibleRule, values));

  return {
    visible,
    alarm,
    badgeText: alarm ? (widget.common.alarmRule.badgeText ?? DEFAULT_ALARM_BADGE_TEXT) : null,
    appearance,
    semantic: widget.category === 'industrial' ? resolveSemanticValues(widget, values) : {},
  };
}

export function isAnimationActive(animation: WidgetAnimation, values: TagValues): boolean {
  if (!animation.enabled) {
    return false;
  }
  return animation.condition === null || animation.condition === undefined
    ? true
    : evaluateCondition(animation.condition, values);
}
