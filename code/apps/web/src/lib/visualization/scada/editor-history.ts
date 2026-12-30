import type { Artboard, Canvas, Widget } from '@iot-scada/shared';
import { createVisualizationId } from '../visualization-repository';

export const MAX_EDITOR_HISTORY = 50;

export interface EditorHistoryState {
  past: Canvas[];
  present: Canvas;
  future: Canvas[];
  selectedIds: string[];
  dirty: boolean;
}

export function createEditorHistory(canvas: Canvas): EditorHistoryState {
  return {
    past: [],
    present: canvas,
    future: [],
    selectedIds: [],
    dirty: false,
  };
}

function commit(
  state: EditorHistoryState,
  nextCanvas: Canvas,
  selectedIds: string[] = state.selectedIds,
): EditorHistoryState {
  const past = [...state.past, state.present].slice(-MAX_EDITOR_HISTORY);
  return {
    past,
    present: nextCanvas,
    future: [],
    selectedIds,
    dirty: true,
  };
}

export function selectWidgets(
  state: EditorHistoryState,
  ids: readonly string[],
): EditorHistoryState {
  const validIds = new Set(state.present.widgets.map((widget) => widget.id));
  const selectedIds = [...new Set(ids)].filter((id) => validIds.has(id));
  return { ...state, selectedIds };
}

export function addWidgetToHistory(state: EditorHistoryState, widget: Widget): EditorHistoryState {
  return commit(state, { ...state.present, widgets: [...state.present.widgets, widget] }, [
    widget.id,
  ]);
}

export function updateWidgetsInHistory(
  state: EditorHistoryState,
  patches: ReadonlyMap<string, (widget: Widget) => Widget>,
  options: { recordHistory?: boolean } = {},
): EditorHistoryState {
  if (patches.size === 0) {
    return state;
  }
  const widgets = state.present.widgets.map((widget) => {
    const updater = patches.get(widget.id);
    return updater ? updater(widget) : widget;
  });
  const nextCanvas = { ...state.present, widgets };
  if (options.recordHistory === false) {
    return { ...state, present: nextCanvas, dirty: true };
  }
  return commit(state, nextCanvas);
}

export function updateWidgetInHistory(
  state: EditorHistoryState,
  widgetId: string,
  updater: (widget: Widget) => Widget,
  options: { recordHistory?: boolean } = {},
): EditorHistoryState {
  return updateWidgetsInHistory(state, new Map([[widgetId, updater]]), options);
}

export function deleteSelectedWidgets(state: EditorHistoryState): EditorHistoryState {
  if (state.selectedIds.length === 0) {
    return state;
  }
  const removed = new Set(state.selectedIds);
  const widgets = state.present.widgets.filter((widget) => !removed.has(widget.id));
  if (widgets.length === state.present.widgets.length) {
    return state;
  }
  return commit(state, { ...state.present, widgets }, []);
}

export function duplicateSelectedWidgets(state: EditorHistoryState): EditorHistoryState {
  if (state.selectedIds.length === 0) {
    return state;
  }
  const selected = new Set(state.selectedIds);
  const clones: Widget[] = [];
  for (const widget of state.present.widgets) {
    if (!selected.has(widget.id)) {
      continue;
    }
    clones.push({
      ...structuredClone(widget),
      id: createVisualizationId('widget'),
      name: `${widget.name} 副本`,
      frame: {
        ...widget.frame,
        x: widget.frame.x + 24,
        y: widget.frame.y + 24,
      },
    });
  }
  if (clones.length === 0) {
    return state;
  }
  return commit(
    state,
    { ...state.present, widgets: [...state.present.widgets, ...clones] },
    clones.map((clone) => clone.id),
  );
}

export function reorderSelectedWidgets(
  state: EditorHistoryState,
  direction: 'front' | 'back',
): EditorHistoryState {
  if (state.selectedIds.length === 0) {
    return state;
  }
  const selected = new Set(state.selectedIds);
  const picked = state.present.widgets.filter((widget) => selected.has(widget.id));
  const rest = state.present.widgets.filter((widget) => !selected.has(widget.id));
  if (picked.length === 0) {
    return state;
  }
  const widgets = direction === 'front' ? [...rest, ...picked] : [...picked, ...rest];
  return commit(state, { ...state.present, widgets });
}

export function alignSelectedWidgets(
  state: EditorHistoryState,
  alignment: 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom',
): EditorHistoryState {
  if (state.selectedIds.length < 2) {
    return state;
  }
  const selected = new Set(state.selectedIds);
  const targets = state.present.widgets.filter((widget) => selected.has(widget.id));
  if (targets.length < 2) {
    return state;
  }

  const minX = Math.min(...targets.map((w) => w.frame.x));
  const maxX = Math.max(...targets.map((w) => w.frame.x + w.frame.width));
  const minY = Math.min(...targets.map((w) => w.frame.y));
  const maxY = Math.max(...targets.map((w) => w.frame.y + w.frame.height));
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;

  const widgets = state.present.widgets.map((widget) => {
    if (!selected.has(widget.id)) {
      return widget;
    }
    const frame = { ...widget.frame };
    if (alignment === 'left') frame.x = minX;
    if (alignment === 'centerX') frame.x = Math.round(midX - frame.width / 2);
    if (alignment === 'right') frame.x = maxX - frame.width;
    if (alignment === 'top') frame.y = minY;
    if (alignment === 'centerY') frame.y = Math.round(midY - frame.height / 2);
    if (alignment === 'bottom') frame.y = maxY - frame.height;
    return { ...widget, frame };
  });
  return commit(state, { ...state.present, widgets });
}

export function updateCanvasMetaInHistory(
  state: EditorHistoryState,
  meta: Partial<{
    name: string;
    description: string | null;
    artboard: Artboard;
    background: string | null;
  }>,
): EditorHistoryState {
  return commit(state, {
    ...state.present,
    ...(meta.name !== undefined ? { name: meta.name } : {}),
    ...(meta.description !== undefined ? { description: meta.description } : {}),
    ...(meta.artboard !== undefined ? { artboard: meta.artboard } : {}),
    ...(meta.background !== undefined ? { background: meta.background } : {}),
  });
}

export function undoHistory(state: EditorHistoryState): EditorHistoryState {
  if (state.past.length === 0) {
    return state;
  }
  const previous = state.past[state.past.length - 1]!;
  const validIds = new Set(previous.widgets.map((widget) => widget.id));
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future].slice(0, MAX_EDITOR_HISTORY),
    selectedIds: state.selectedIds.filter((id) => validIds.has(id)),
    dirty: true,
  };
}

export function redoHistory(state: EditorHistoryState): EditorHistoryState {
  if (state.future.length === 0) {
    return state;
  }
  const next = state.future[0]!;
  const validIds = new Set(next.widgets.map((widget) => widget.id));
  return {
    past: [...state.past, state.present].slice(-MAX_EDITOR_HISTORY),
    present: next,
    future: state.future.slice(1),
    selectedIds: state.selectedIds.filter((id) => validIds.has(id)),
    dirty: true,
  };
}

export function markHistorySaved(state: EditorHistoryState, saved: Canvas): EditorHistoryState {
  return {
    ...state,
    present: saved,
    dirty: false,
  };
}
