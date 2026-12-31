import { describe, expect, it } from 'vitest';
import { DEMO_TAG_MAP } from '../demo-tags';
import {
  INDUSTRIAL_PALETTE,
  PIPE_FITTING_SUBKINDS,
  PRIMITIVE_PALETTE,
  createWidgetFromCatalog,
  extractWidgetBoundTagIds,
  resolveWritableControls,
} from './widget-catalog';

describe('widget-catalog', () => {
  it('exposes 6 primitives, 6 industrial widget groups, and 4 pipe fittings', () => {
    expect(PRIMITIVE_PALETTE).toHaveLength(6);
    expect(INDUSTRIAL_PALETTE).toHaveLength(6);
    expect(PIPE_FITTING_SUBKINDS.map((item) => item.kind)).toEqual([
      'pipe_straight',
      'pipe_elbow',
      'pipe_tee',
      'pipe_poly',
    ]);
  });

  it('instantiates valid default widgets snapped to the 8px grid for every built-in kind', () => {
    const kinds = [
      ...PRIMITIVE_PALETTE.map((entry) => entry.defaultKind),
      ...INDUSTRIAL_PALETTE.filter((entry) => entry.id !== 'pipe').map(
        (entry) => entry.defaultKind,
      ),
      ...PIPE_FITTING_SUBKINDS.map((entry) => entry.kind),
    ];

    for (const kind of kinds) {
      const widget = createWidgetFromCatalog(kind, { x: 401, y: 307 });
      expect(widget.kind).toBe(kind);
      expect(widget.frame.x % 8).toBe(0);
      expect(widget.frame.y % 8).toBe(0);
    }
  });

  it('collects distinct bound tags across slots, rules, animations, and actions', () => {
    const pump = createWidgetFromCatalog('pump', { x: 200, y: 200 });
    if (pump.category !== 'industrial' || pump.kind !== 'pump') {
      throw new Error('expected pump');
    }
    pump.semantic.run = 'tag_cd_inlet_pump_run';
    pump.semantic.freq = 'tag_cd_blower_freq';
    pump.common.interaction.action = {
      type: 'controlPopover',
      tagId: 'tag_cd_blower_run',
      setpointTagId: 'tag_cd_blower_freq',
    };
    pump.common.alarmRule = {
      enabled: true,
      condition: {
        match: 'all',
        predicates: [{ tagId: 'tag_cd_cod_mg_l', operator: 'gte', value: 50 }],
      },
    };

    expect(extractWidgetBoundTagIds(pump).sort()).toEqual([
      'tag_cd_blower_freq',
      'tag_cd_blower_run',
      'tag_cd_cod_mg_l',
      'tag_cd_inlet_pump_run',
    ]);

    const writable = resolveWritableControls(pump, DEMO_TAG_MAP);
    expect(writable.toggleTag?.id).toBe('tag_cd_blower_run');
    expect(writable.setpointTag?.id).toBe('tag_cd_blower_freq');
  });

  it('ignores read-only tags when resolving writable runtime controls', () => {
    const tank = createWidgetFromCatalog('tank', { x: 100, y: 100 });
    if (tank.category === 'industrial' && tank.kind === 'tank') {
      tank.semantic.level = 'tag_cd_sump_level';
    }
    expect(resolveWritableControls(tank, DEMO_TAG_MAP)).toEqual({
      toggleTag: null,
      setpointTag: null,
    });
  });
});
