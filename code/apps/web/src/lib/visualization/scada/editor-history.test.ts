import { describe, expect, it } from 'vitest';
import { buildDemoCanvas } from '../demo-seeds';
import {
  addWidgetToHistory,
  alignSelectedWidgets,
  createEditorHistory,
  deleteSelectedWidgets,
  duplicateSelectedWidgets,
  markHistorySaved,
  redoHistory,
  reorderSelectedWidgets,
  selectWidgets,
  undoHistory,
  updateCanvasMetaInHistory,
  updateWidgetInHistory,
} from './editor-history';
import { createWidgetFromCatalog } from './widget-catalog';

describe('editor-history', () => {
  it('adds, updates, duplicates, deletes, and undoes/redoes widget changes', () => {
    const initial = buildDemoCanvas();
    let state = createEditorHistory(initial);
    expect(state.dirty).toBe(false);

    const added = createWidgetFromCatalog('pump', { x: 500, y: 500 });
    state = addWidgetToHistory(state, added);
    expect(state.dirty).toBe(true);
    expect(state.selectedIds).toEqual([added.id]);
    expect(state.present.widgets).toHaveLength(initial.widgets.length + 1);

    state = updateWidgetInHistory(state, added.id, (w) => ({ ...w, name: '新进水泵' }));
    expect(state.present.widgets.find((w) => w.id === added.id)?.name).toBe('新进水泵');

    state = duplicateSelectedWidgets(state);
    expect(state.present.widgets).toHaveLength(initial.widgets.length + 2);
    const cloneId = state.selectedIds[0]!;
    expect(cloneId).not.toBe(added.id);

    state = deleteSelectedWidgets(state);
    expect(state.present.widgets).toHaveLength(initial.widgets.length + 1);

    state = undoHistory(state);
    expect(state.present.widgets).toHaveLength(initial.widgets.length + 2);

    state = redoHistory(state);
    expect(state.present.widgets).toHaveLength(initial.widgets.length + 1);

    state = markHistorySaved(state, state.present);
    expect(state.dirty).toBe(false);
  });

  it('reorders, aligns multi-selection, and updates canvas meta', () => {
    const initial = buildDemoCanvas();
    const first = initial.widgets[0]!;
    const second = initial.widgets[1]!;

    let state = selectWidgets(createEditorHistory(initial), [first.id]);
    state = reorderSelectedWidgets(state, 'front');
    expect(state.present.widgets.at(-1)?.id).toBe(first.id);

    state = reorderSelectedWidgets(state, 'back');
    expect(state.present.widgets[0]?.id).toBe(first.id);

    state = selectWidgets(state, [first.id, second.id]);
    state = alignSelectedWidgets(state, 'left');
    const alignedFirst = state.present.widgets.find((w) => w.id === first.id)!;
    const alignedSecond = state.present.widgets.find((w) => w.id === second.id)!;
    expect(alignedFirst.frame.x).toBe(alignedSecond.frame.x);

    state = updateCanvasMetaInHistory(state, {
      name: '新画布名',
      artboard: { width: 1440, height: 900 },
    });
    expect(state.present.name).toBe('新画布名');
    expect(state.present.artboard).toEqual({ width: 1440, height: 900 });
  });
});
