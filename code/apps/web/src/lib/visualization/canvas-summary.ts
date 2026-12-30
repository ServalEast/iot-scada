import type { Canvas, Condition, Dashboard, Widget } from '@iot-scada/shared';
import { DEMO_CANVAS_ID, DEMO_DASHBOARD_ID } from './demo-seeds';

export type CanvasStatus = 'demo' | 'embedded' | 'draft';

function collectConditionTags(condition: Condition | null | undefined, tags: Set<string>): void {
  if (!condition) {
    return;
  }
  for (const predicate of condition.predicates) {
    tags.add(predicate.tagId);
  }
}

function collectWidgetTags(widget: Widget, tags: Set<string>): void {
  if (widget.category === 'primitive' && widget.valueTagId) {
    tags.add(widget.valueTagId);
  }
  if (widget.category === 'industrial') {
    for (const tagId of Object.values(widget.semantic)) {
      if (tagId) {
        tags.add(tagId);
      }
    }
  }
  for (const rule of widget.styleRules) {
    collectConditionTags(rule.condition, tags);
  }
  collectConditionTags(widget.common.visibleRule, tags);
  collectConditionTags(widget.common.alarmRule.condition, tags);
  for (const animation of widget.common.animations) {
    collectConditionTags(animation.condition, tags);
    if (animation.speedTagId) {
      tags.add(animation.speedTagId);
    }
  }
  const action = widget.common.interaction.action;
  if (action.type !== 'none') {
    tags.add(action.tagId);
  }
}

/** Distinct Tag ids referenced anywhere on the Canvas (bindings, rules, actions). */
export function countBoundTags(canvas: Canvas): number {
  const tags = new Set<string>();
  for (const widget of canvas.widgets) {
    collectWidgetTags(widget, tags);
  }
  return tags.size;
}

function isEmbeddedInDashboards(canvasId: string, dashboards: readonly Dashboard[]): boolean {
  return dashboards.some((dashboard) =>
    dashboard.panels.some((panel) => panel.type === 'scada' && panel.canvasId === canvasId),
  );
}

/**
 * Status shown on a Canvas card: the seeded demo Canvas wins over everything,
 * then any Canvas embedded in a Dashboard Panel, otherwise a draft.
 */
export function canvasStatus(
  canvas: Canvas,
  dashboards: readonly Dashboard[],
  demoCanvasId: string = DEMO_CANVAS_ID,
): CanvasStatus {
  if (canvas.id === demoCanvasId) {
    return 'demo';
  }
  return isEmbeddedInDashboards(canvas.id, dashboards) ? 'embedded' : 'draft';
}

/** Distinct Tag ids referenced by a Dashboard's data Panels (scada Panels excluded). */
export function countDashboardBoundTags(dashboard: Dashboard): number {
  const tags = new Set<string>();
  for (const panel of dashboard.panels) {
    if (panel.type === 'chart') {
      for (const series of panel.series) {
        tags.add(series.tagId);
      }
    } else if (panel.type === 'stat' || panel.type === 'gauge') {
      tags.add(panel.tagId);
    } else if (panel.type === 'table') {
      for (const tagId of panel.tagIds) {
        tags.add(tagId);
      }
    }
  }
  return tags.size;
}

export function hasScadaPanel(dashboard: Dashboard): boolean {
  return dashboard.panels.some((panel) => panel.type === 'scada');
}

export type DashboardStatus = 'demo' | 'embedded' | 'charts';

/** Status shown on a Dashboard card: seeded demo first, then embedded SCADA, else charts-only. */
export function dashboardStatus(
  dashboard: Dashboard,
  demoDashboardId: string = DEMO_DASHBOARD_ID,
): DashboardStatus {
  if (dashboard.id === demoDashboardId) {
    return 'demo';
  }
  return hasScadaPanel(dashboard) ? 'embedded' : 'charts';
}

/** Picks a non-colliding "副本" name for duplicating a Canvas or Dashboard. */
export function duplicateName(baseName: string, existingNames: Iterable<string>): string {
  const taken = new Set(existingNames);
  const first = `${baseName} 副本`;
  if (!taken.has(first)) {
    return first;
  }
  let index = 2;
  while (taken.has(`${baseName} 副本 ${index}`)) {
    index += 1;
  }
  return `${baseName} 副本 ${index}`;
}
