import {
  animationTypes,
  comparisonOperators,
  type AnimationType,
  type Canvas,
  type ComparisonOperator,
  type Condition,
  type Dashboard,
  type StyleRule,
  type Widget,
  type WidgetAction,
  type WidgetAnimation,
} from '@iot-scada/shared';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronDown,
  ChevronRight,
  Copy,
  Layers,
  Plus,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import {
  createVisualizationId,
  DEMO_TAGS,
  INDUSTRIAL_SEMANTIC_SLOTS,
  WIDGET_KIND_LABELS,
} from '@/lib/visualization';

type InspectorTab = 'appearance' | 'binding' | 'interaction';

const SELECT_CLASS =
  'block h-8 w-full appearance-none rounded-md border border-line bg-canvas pl-2.5 pr-7 text-xs text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30';

const OPERATOR_LABELS: Record<ComparisonOperator, string> = {
  eq: '=',
  neq: '≠',
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤',
};

const ANIMATION_LABELS: Record<AnimationType, string> = {
  spin: '旋转 (Spin)',
  flow: '水流 (Flow)',
  blink: '闪烁 (Blink)',
  pulse: '脉冲 (Pulse)',
  float: '浮动 (Float)',
  shake: '振动 (Shake)',
  level: '液位 (Level)',
  needle: '指针 (Needle)',
};

const ARTBOARD_PRESETS = [
  { label: '1920 × 1080（大屏 16:9）', width: 1920, height: 1080 },
  { label: '1440 × 900（桌面 16:10）', width: 1440, height: 900 },
  { label: '1280 × 720（紧凑 16:9）', width: 1280, height: 720 },
] as const;

function parsePredicateValue(raw: string, tagId: string): string | number | boolean {
  const tag = DEMO_TAGS.find((item) => item.id === tagId);
  if (tag?.dataType === 'boolean') {
    return raw === 'true';
  }
  if (tag?.dataType === 'number') {
    const num = Number(raw);
    return Number.isFinite(num) ? num : 0;
  }
  return raw;
}

function makeDefaultCondition(): Condition {
  const firstTag = DEMO_TAGS[0]!;
  return {
    match: 'all',
    predicates: [
      {
        tagId: firstTag.id,
        operator: 'eq',
        value: firstTag.dataType === 'boolean' ? true : firstTag.dataType === 'number' ? 0 : '',
      },
    ],
  };
}

function SelectField({
  id,
  'aria-label': ariaLabel,
  value,
  onChange,
  children,
}: {
  id?: string;
  'aria-label'?: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="relative">
      <select
        id={id}
        aria-label={ariaLabel}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={SELECT_CLASS}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted"
      />
    </div>
  );
}

interface ConditionEditorProps {
  condition: Condition;
  onChange: (next: Condition) => void;
}

function ConditionEditor({ condition, onChange }: ConditionEditorProps) {
  const predicate = condition.predicates[0]!;
  const tag = DEMO_TAGS.find((item) => item.id === predicate.tagId);

  const patchPredicate = (patch: Partial<typeof predicate>) => {
    const nextPred = { ...predicate, ...patch };
    onChange({ ...condition, predicates: [nextPred, ...condition.predicates.slice(1)] });
  };

  return (
    <div className="space-y-1.5">
      <SelectField
        aria-label="条件点位"
        value={predicate.tagId}
        onChange={(tagId) => {
          const nextTag = DEMO_TAGS.find((item) => item.id === tagId);
          patchPredicate({
            tagId,
            value:
              nextTag?.dataType === 'boolean' ? true : nextTag?.dataType === 'number' ? 50 : '',
          });
        }}
      >
        {DEMO_TAGS.map((item) => (
          <option key={item.id} value={item.id}>
            {item.key} · {item.name}
          </option>
        ))}
      </SelectField>
      <div className="grid grid-cols-[76px_1fr] gap-1.5">
        <SelectField
          aria-label="比较运算符"
          value={predicate.operator}
          onChange={(op) => patchPredicate({ operator: op as ComparisonOperator })}
        >
          {comparisonOperators.map((op) => (
            <option key={op} value={op}>
              {OPERATOR_LABELS[op]}
            </option>
          ))}
        </SelectField>
        {tag?.dataType === 'boolean' ? (
          <SelectField
            aria-label="比较值"
            value={String(predicate.value)}
            onChange={(raw) => patchPredicate({ value: raw === 'true' })}
          >
            <option value="true">true</option>
            <option value="false">false</option>
          </SelectField>
        ) : (
          <Input
            aria-label="比较值"
            type={tag?.dataType === 'number' ? 'number' : 'text'}
            value={String(predicate.value)}
            onChange={(event) =>
              patchPredicate({ value: parsePredicateValue(event.target.value, predicate.tagId) })
            }
            className="h-8 bg-canvas px-2 text-xs tabular-nums"
          />
        )}
      </div>
    </div>
  );
}

export interface ScadaInspectorProps {
  canvas: Canvas;
  allCanvases: readonly Canvas[];
  allDashboards: readonly Dashboard[];
  selectedIds: readonly string[];
  onUpdateCanvasMeta: (
    meta: Partial<{
      name: string;
      artboard: { width: number; height: number };
      background: string | null;
    }>,
  ) => void;
  onUpdateWidget: (widgetId: string, updater: (widget: Widget) => Widget) => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onReorderSelected: (direction: 'front' | 'back') => void;
  onAlignSelected: (alignment: 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom') => void;
}

export function ScadaInspector({
  canvas,
  allCanvases,
  allDashboards,
  selectedIds,
  onUpdateCanvasMeta,
  onUpdateWidget,
  onDuplicateSelected,
  onDeleteSelected,
  onReorderSelected,
  onAlignSelected,
}: ScadaInspectorProps) {
  const [tab, setTab] = useState<InspectorTab>('binding');
  const [extraRulesOpen, setExtraRulesOpen] = useState(true);

  const selectedWidgets = canvas.widgets.filter((widget) => selectedIds.includes(widget.id));
  const selected = selectedWidgets.length === 1 ? selectedWidgets[0]! : null;

  if (selectedWidgets.length === 0) {
    return (
      <aside
        aria-label="属性检查器"
        className="flex w-[280px] shrink-0 flex-col border-l border-line bg-surface"
      >
        <div className="border-b border-line px-3.5 py-2.5">
          <h2 className="text-xs font-semibold text-ink">画布属性</h2>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto p-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="inspector-canvas-name" className="text-xs">
              画布名称
            </Label>
            <Input
              id="inspector-canvas-name"
              value={canvas.name}
              onChange={(event) => onUpdateCanvasMeta({ name: event.target.value })}
              className="h-8 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">逻辑画幅预设</Label>
            <SelectField
              aria-label="逻辑画幅预设"
              value={`${canvas.artboard.width}x${canvas.artboard.height}`}
              onChange={(value) => {
                const [w, h] = value.split('x').map(Number);
                if (w && h) {
                  onUpdateCanvasMeta({ artboard: { width: w, height: h } });
                }
              }}
            >
              {ARTBOARD_PRESETS.map((preset) => (
                <option key={preset.label} value={`${preset.width}x${preset.height}`}>
                  {preset.label}
                </option>
              ))}
            </SelectField>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="inspector-artboard-w" className="text-xs">
                宽度 (px)
              </Label>
              <Input
                id="inspector-artboard-w"
                type="number"
                min={320}
                value={canvas.artboard.width}
                onChange={(event) => {
                  const width = Number(event.target.value);
                  if (Number.isFinite(width) && width >= 320) {
                    onUpdateCanvasMeta({ artboard: { ...canvas.artboard, width } });
                  }
                }}
                className="h-8 text-xs tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="inspector-artboard-h" className="text-xs">
                高度 (px)
              </Label>
              <Input
                id="inspector-artboard-h"
                type="number"
                min={240}
                value={canvas.artboard.height}
                onChange={(event) => {
                  const height = Number(event.target.value);
                  if (Number.isFinite(height) && height >= 240) {
                    onUpdateCanvasMeta({ artboard: { ...canvas.artboard, height } });
                  }
                }}
                className="h-8 text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="inspector-canvas-bg" className="text-xs">
              画布背景色（可选）
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id="inspector-canvas-bg"
                type="color"
                value={canvas.background ?? '#ffffff'}
                onChange={(event) => onUpdateCanvasMeta({ background: event.target.value })}
                className="h-8 w-10 cursor-pointer p-1"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 flex-1 text-xs"
                onClick={() => onUpdateCanvasMeta({ background: null })}
              >
                跟随浅/深色主题
              </Button>
            </div>
          </div>

          <p className="rounded-lg bg-subtle/70 p-2.5 text-[11px] leading-relaxed text-ink-secondary">
            点击或从左侧拖入元件到画布；选中元件后可配置外观、语义 Tag 槽位、动效与交互规则。
          </p>
        </div>
      </aside>
    );
  }

  if (!selected) {
    return (
      <aside
        aria-label="属性检查器"
        className="flex w-[280px] shrink-0 flex-col border-l border-line bg-surface"
      >
        <div className="border-b border-line px-3.5 py-2.5">
          <h2 className="text-xs font-semibold text-ink">已选中 {selectedWidgets.length} 个元件</h2>
        </div>
        <div className="space-y-4 p-3.5">
          <div className="space-y-1.5">
            <Label className="text-xs">对齐</Label>
            <div className="grid grid-cols-6 gap-1">
              {[
                { key: 'left', icon: AlignStartVertical, label: '左对齐' },
                { key: 'centerX', icon: AlignCenterVertical, label: '水平居中' },
                { key: 'right', icon: AlignEndVertical, label: '右对齐' },
                { key: 'top', icon: AlignStartHorizontal, label: '顶对齐' },
                { key: 'centerY', icon: AlignCenterHorizontal, label: '垂直居中' },
                { key: 'bottom', icon: AlignEndHorizontal, label: '底对齐' },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <Button
                    key={item.key}
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label={item.label}
                    className="h-8 w-full"
                    onClick={() =>
                      onAlignSelected(
                        item.key as 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom',
                      )
                    }
                  >
                    <Icon aria-hidden="true" className="size-3.5" />
                  </Button>
                );
              })}
            </div>
          </div>

          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 flex-1 gap-1 text-xs"
              onClick={onDuplicateSelected}
            >
              <Copy aria-hidden="true" className="size-3.5" />
              复制
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="h-8 flex-1 gap-1 text-xs"
              onClick={onDeleteSelected}
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
              删除
            </Button>
          </div>
        </div>
      </aside>
    );
  }

  const update = (updater: (widget: Widget) => Widget) => onUpdateWidget(selected.id, updater);
  const categoryLabel = selected.category === 'industrial' ? '特定工业元素' : '基础元素';
  const action = selected.common.interaction.action;

  const updateRule = (ruleId: string, patch: Partial<StyleRule>) => {
    update((w) => ({
      ...w,
      styleRules: w.styleRules.map((rule) => (rule.id === ruleId ? { ...rule, ...patch } : rule)),
    }));
  };

  const addRule = () => {
    const newRule: StyleRule = {
      id: createVisualizationId('rule'),
      label: '附加规则',
      condition: makeDefaultCondition(),
      style: { stroke: '#dc2626', strokeWidth: 3 },
    };
    update((w) => ({ ...w, styleRules: [...w.styleRules, newRule] }));
  };

  const removeRule = (ruleId: string) => {
    update((w) => ({ ...w, styleRules: w.styleRules.filter((rule) => rule.id !== ruleId) }));
  };

  const addAnimation = () => {
    const next: WidgetAnimation = {
      id: createVisualizationId('anim'),
      type: selected.kind.startsWith('pipe_') ? 'flow' : 'spin',
      enabled: true,
      condition: null,
      speedTagId: null,
    };
    update((w) => ({
      ...w,
      common: { ...w.common, animations: [...w.common.animations, next] },
    }));
  };

  const updateAction = (nextAction: WidgetAction) => {
    update((w) => ({
      ...w,
      common: {
        ...w.common,
        interaction: { ...w.common.interaction, action: nextAction },
      },
    }));
  };

  const handleActionTypeChange = (type: WidgetAction['type']) => {
    const firstRw = DEMO_TAGS.find((tag) => tag.accessMode === 'rw') ?? DEMO_TAGS[0]!;
    if (type === 'none') {
      updateAction({ type: 'none' });
    } else if (type === 'toggleTag') {
      updateAction({ type: 'toggleTag', tagId: firstRw.id });
    } else if (type === 'writeTag') {
      updateAction({
        type: 'writeTag',
        tagId: firstRw.id,
        value: firstRw.dataType === 'boolean' ? true : 0,
      });
    } else if (type === 'detail') {
      updateAction({ type: 'detail' });
    } else if (type === 'navigate') {
      const target = allDashboards[0];
      updateAction({
        type: 'navigate',
        targetType: target ? 'dashboard' : 'canvas',
        targetId: target?.id ?? allCanvases[0]?.id ?? canvas.id,
      });
    } else if (type === 'controlPopover') {
      updateAction({
        type: 'controlPopover',
        tagId: firstRw.id,
        setpointTagId: 'tag_cd_blower_freq',
      });
    }
  };

  return (
    <aside
      aria-label="属性检查器"
      className="flex w-[280px] shrink-0 flex-col border-l border-line bg-surface"
    >
      {/* Tabs */}
      <div role="tablist" aria-label="检查器分组" className="grid grid-cols-3 border-b border-line">
        {(
          [
            { id: 'appearance', label: '外观' },
            { id: 'binding', label: '数据绑定' },
            { id: 'interaction', label: '动效与交互' },
          ] as const
        ).map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={cn(
                'relative h-10 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                active ? 'text-brand-soft-foreground' : 'text-ink-secondary hover:text-ink',
              )}
            >
              {item.label}
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-2 right-2 h-0.5 bg-brand"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Selected widget header */}
      <div className="border-b border-line p-3">
        <div className="flex items-center gap-2 rounded-lg bg-subtle px-2.5 py-2">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-brand-soft text-brand-soft-foreground">
            <Layers aria-hidden="true" className="size-3.5" />
          </div>
          <div className="min-w-0 flex-1">
            <Input
              aria-label="元件名称"
              value={selected.name}
              onChange={(event) => update((w) => ({ ...w, name: event.target.value }))}
              className="h-6 border-transparent bg-transparent px-1 text-xs font-semibold text-ink focus:border-brand focus:bg-surface"
            />
            <p className="px-1 text-[10px] text-ink-muted">
              {categoryLabel} · {selected.kind}（{WIDGET_KIND_LABELS[selected.kind]}）
            </p>
          </div>
        </div>

        <div className="mt-2 grid grid-cols-4 gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="置顶"
            className="h-7 px-0"
            onClick={() => onReorderSelected('front')}
          >
            <ArrowUpToLine aria-hidden="true" className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="置底"
            className="h-7 px-0"
            onClick={() => onReorderSelected('back')}
          >
            <ArrowDownToLine aria-hidden="true" className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="复制元件"
            className="h-7 px-0"
            onClick={onDuplicateSelected}
          >
            <Copy aria-hidden="true" className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="删除元件"
            className="h-7 px-0 text-danger hover:bg-danger-soft hover:text-danger"
            onClick={onDeleteSelected}
          >
            <Trash2 aria-hidden="true" className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* Tab body */}
      <div className="flex-1 space-y-4 overflow-y-auto p-3">
        {tab === 'appearance' ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { key: 'x', label: 'X' },
                  { key: 'y', label: 'Y' },
                  { key: 'width', label: '宽 W' },
                  { key: 'height', label: '高 H' },
                  { key: 'rotation', label: '旋转 °' },
                ] as const
              ).map((field) => (
                <div key={field.key} className="space-y-1">
                  <Label htmlFor={`frame-${field.key}`} className="text-[11px] text-ink-secondary">
                    {field.label}
                  </Label>
                  <Input
                    id={`frame-${field.key}`}
                    type="number"
                    value={Math.round(selected.frame[field.key])}
                    onChange={(event) => {
                      const val = Number(event.target.value);
                      if (!Number.isFinite(val)) return;
                      if ((field.key === 'width' || field.key === 'height') && val < 16) return;
                      update((w) => ({
                        ...w,
                        frame: { ...w.frame, [field.key]: val },
                      }));
                    }}
                    className="h-8 bg-canvas px-2 text-xs tabular-nums"
                  />
                </div>
              ))}
              <div className="space-y-1">
                <Label htmlFor="appearance-opacity" className="text-[11px] text-ink-secondary">
                  不透明度
                </Label>
                <Input
                  id="appearance-opacity"
                  type="number"
                  min={0}
                  max={1}
                  step={0.1}
                  value={selected.appearance.opacity ?? 1}
                  onChange={(event) => {
                    const opacity = Number(event.target.value);
                    if (Number.isFinite(opacity) && opacity >= 0 && opacity <= 1) {
                      update((w) => ({ ...w, appearance: { ...w.appearance, opacity } }));
                    }
                  }}
                  className="h-8 bg-canvas px-2 text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="appearance-fill" className="text-[11px] text-ink-secondary">
                  填充色
                </Label>
                <Input
                  id="appearance-fill"
                  type="color"
                  value={selected.appearance.fill ?? '#0284c7'}
                  onChange={(event) =>
                    update((w) => ({
                      ...w,
                      appearance: { ...w.appearance, fill: event.target.value },
                    }))
                  }
                  className="h-8 w-full cursor-pointer p-1"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="appearance-stroke" className="text-[11px] text-ink-secondary">
                  描边色
                </Label>
                <Input
                  id="appearance-stroke"
                  type="color"
                  value={selected.appearance.stroke ?? '#0369a1'}
                  onChange={(event) =>
                    update((w) => ({
                      ...w,
                      appearance: { ...w.appearance, stroke: event.target.value },
                    }))
                  }
                  className="h-8 w-full cursor-pointer p-1"
                />
              </div>
            </div>

            {selected.category === 'primitive' &&
            (selected.kind === 'text' ||
              selected.kind === 'rect' ||
              selected.kind === 'button' ||
              selected.kind === 'indicator') ? (
              <div className="space-y-2 border-t border-line pt-3">
                <div className="space-y-1">
                  <Label htmlFor="appearance-text" className="text-[11px] text-ink-secondary">
                    默认文案
                  </Label>
                  <Input
                    id="appearance-text"
                    value={selected.appearance.text ?? ''}
                    onChange={(event) =>
                      update((w) => ({
                        ...w,
                        appearance: { ...w.appearance, text: event.target.value },
                      }))
                    }
                    className="h-8 bg-canvas text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="appearance-fontsize" className="text-[11px] text-ink-secondary">
                      字号
                    </Label>
                    <Input
                      id="appearance-fontsize"
                      type="number"
                      min={10}
                      max={96}
                      value={selected.appearance.fontSize ?? 14}
                      onChange={(event) => {
                        const fontSize = Number(event.target.value);
                        if (Number.isFinite(fontSize) && fontSize >= 10) {
                          update((w) => ({
                            ...w,
                            appearance: { ...w.appearance, fontSize },
                          }));
                        }
                      }}
                      className="h-8 bg-canvas text-xs tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label
                      htmlFor="appearance-textcolor"
                      className="text-[11px] text-ink-secondary"
                    >
                      文字色
                    </Label>
                    <Input
                      id="appearance-textcolor"
                      type="color"
                      value={selected.appearance.textColor ?? '#0f172a'}
                      onChange={(event) =>
                        update((w) => ({
                          ...w,
                          appearance: { ...w.appearance, textColor: event.target.value },
                        }))
                      }
                      className="h-8 w-full cursor-pointer p-1"
                    />
                  </div>
                </div>
              </div>
            ) : null}

            {selected.category === 'industrial' && selected.kind === 'gauge' ? (
              <div className="space-y-2 border-t border-line pt-3">
                <p className="text-[11px] font-semibold text-ink">仪表量程与单位</p>
                <div className="grid grid-cols-3 gap-1.5">
                  <div className="space-y-1">
                    <Label htmlFor="gauge-min" className="text-[11px] text-ink-secondary">
                      下限
                    </Label>
                    <Input
                      id="gauge-min"
                      type="number"
                      value={selected.range.min}
                      onChange={(event) => {
                        const min = Number(event.target.value);
                        if (Number.isFinite(min)) {
                          update((w) =>
                            w.kind === 'gauge' ? { ...w, range: { ...w.range, min } } : w,
                          );
                        }
                      }}
                      className="h-8 bg-canvas px-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="gauge-max" className="text-[11px] text-ink-secondary">
                      上限
                    </Label>
                    <Input
                      id="gauge-max"
                      type="number"
                      value={selected.range.max}
                      onChange={(event) => {
                        const max = Number(event.target.value);
                        if (Number.isFinite(max)) {
                          update((w) =>
                            w.kind === 'gauge' ? { ...w, range: { ...w.range, max } } : w,
                          );
                        }
                      }}
                      className="h-8 bg-canvas px-1.5 text-xs tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="gauge-unit" className="text-[11px] text-ink-secondary">
                      单位
                    </Label>
                    <Input
                      id="gauge-unit"
                      value={selected.unit ?? ''}
                      onChange={(event) =>
                        update((w) =>
                          w.kind === 'gauge' ? { ...w, unit: event.target.value || null } : w,
                        )
                      }
                      className="h-8 bg-canvas px-1.5 text-xs"
                    />
                  </div>
                </div>
              </div>
            ) : null}
          </>
        ) : null}

        {tab === 'binding' ? (
          <>
            {selected.category === 'industrial' ? (
              <section className="space-y-2.5">
                <h3 className="text-xs font-semibold text-ink">专属语义槽位（开箱联动）</h3>
                {INDUSTRIAL_SEMANTIC_SLOTS[selected.kind].map((slotMeta) => {
                  const semanticRecord = selected.semantic as Record<string, string | null>;
                  const currentValue = semanticRecord[slotMeta.slot] ?? '';
                  return (
                    <div key={slotMeta.slot} className="space-y-1">
                      <Label
                        htmlFor={`slot-${slotMeta.slot}`}
                        className="text-[11px] font-medium text-ink-secondary"
                      >
                        {slotMeta.label}
                        {slotMeta.required ? ' *' : '（可选）'}
                        {slotMeta.hint ? ` · ${slotMeta.hint}` : ''}
                      </Label>
                      <SelectField
                        id={`slot-${slotMeta.slot}`}
                        aria-label={slotMeta.label}
                        value={currentValue}
                        onChange={(tagId) =>
                          update((w) => {
                            if (w.category !== 'industrial') return w;
                            return {
                              ...w,
                              semantic: {
                                ...w.semantic,
                                [slotMeta.slot]: tagId || null,
                              },
                            } as Widget;
                          })
                        }
                      >
                        <option value="">选择点位…</option>
                        {DEMO_TAGS.map((tag) => (
                          <option key={tag.id} value={tag.id}>
                            {tag.key} · {tag.name}
                            {tag.unit ? ` (${tag.unit})` : ''}
                          </option>
                        ))}
                      </SelectField>
                    </div>
                  );
                })}
              </section>
            ) : (
              <section className="space-y-2">
                <h3 className="text-xs font-semibold text-ink">实时数值点位</h3>
                <div className="space-y-1">
                  <Label htmlFor="primitive-value-tag" className="text-[11px] text-ink-secondary">
                    绑定显示 Tag（可选）
                  </Label>
                  <SelectField
                    id="primitive-value-tag"
                    aria-label="绑定显示 Tag"
                    value={selected.valueTagId ?? ''}
                    onChange={(tagId) =>
                      update((w) =>
                        w.category === 'primitive' ? { ...w, valueTagId: tagId || null } : w,
                      )
                    }
                  >
                    <option value="">未绑定</option>
                    {DEMO_TAGS.map((tag) => (
                      <option key={tag.id} value={tag.id}>
                        {tag.key} · {tag.name}
                        {tag.unit ? ` (${tag.unit})` : ''}
                      </option>
                    ))}
                  </SelectField>
                </div>
              </section>
            )}

            <section className="space-y-2 border-t border-line pt-3">
              <button
                type="button"
                aria-expanded={extraRulesOpen}
                onClick={() => setExtraRulesOpen((open) => !open)}
                className="flex w-full items-center justify-between text-left text-xs font-semibold text-ink"
              >
                <span>
                  {selected.category === 'industrial'
                    ? '附加条件规则（覆盖优先级更高）'
                    : '条件样式规则'}
                </span>
                {extraRulesOpen ? (
                  <ChevronDown aria-hidden="true" className="size-3.5 text-ink-muted" />
                ) : (
                  <ChevronRight aria-hidden="true" className="size-3.5 text-ink-muted" />
                )}
              </button>

              {extraRulesOpen ? (
                <div className="space-y-2">
                  {selected.styleRules.map((rule) => (
                    <div
                      key={rule.id}
                      className="space-y-2 rounded-lg border border-danger/30 bg-danger-soft/40 p-2"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <Input
                          aria-label="规则名称"
                          value={rule.label ?? ''}
                          placeholder="规则名称"
                          onChange={(event) => updateRule(rule.id, { label: event.target.value })}
                          className="h-7 bg-surface px-2 text-xs"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="删除条件规则"
                          className="size-7 text-danger hover:bg-danger-soft"
                          onClick={() => removeRule(rule.id)}
                        >
                          <Trash2 aria-hidden="true" className="size-3.5" />
                        </Button>
                      </div>
                      <ConditionEditor
                        condition={rule.condition}
                        onChange={(condition) => updateRule(rule.id, { condition })}
                      />
                      <div className="grid grid-cols-2 gap-1.5">
                        <Input
                          aria-label="触发填充色"
                          type="color"
                          value={rule.style.fill ?? '#dc2626'}
                          onChange={(event) =>
                            updateRule(rule.id, {
                              style: { ...rule.style, fill: event.target.value },
                            })
                          }
                          className="h-7 w-full cursor-pointer p-0.5"
                        />
                        <Input
                          aria-label="触发描边色"
                          type="color"
                          value={rule.style.stroke ?? '#dc2626'}
                          onChange={(event) =>
                            updateRule(rule.id, {
                              style: { ...rule.style, stroke: event.target.value },
                            })
                          }
                          className="h-7 w-full cursor-pointer p-0.5"
                        />
                      </div>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 w-full gap-1 text-xs"
                    onClick={addRule}
                  >
                    <Plus aria-hidden="true" className="size-3.5" />
                    添加条件规则
                  </Button>
                </div>
              ) : null}
            </section>
          </>
        ) : null}

        {tab === 'interaction' ? (
          <>
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-ink">L0 通用动效</h3>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1 px-2 text-[11px]"
                  onClick={addAnimation}
                >
                  <Plus aria-hidden="true" className="size-3" />
                  添加动效
                </Button>
              </div>
              {selected.common.animations.length === 0 ? (
                <p className="text-[11px] text-ink-muted">未配置额外动效</p>
              ) : (
                selected.common.animations.map((anim) => (
                  <div
                    key={anim.id}
                    className="space-y-1.5 rounded-lg border border-line bg-canvas p-2"
                  >
                    <div className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        aria-label="启用动效"
                        checked={anim.enabled}
                        onChange={(event) =>
                          update((w) => ({
                            ...w,
                            common: {
                              ...w.common,
                              animations: w.common.animations.map((item) =>
                                item.id === anim.id
                                  ? { ...item, enabled: event.target.checked }
                                  : item,
                              ),
                            },
                          }))
                        }
                        className="size-3.5 accent-brand"
                      />
                      <div className="flex-1">
                        <SelectField
                          aria-label="动效类型"
                          value={anim.type}
                          onChange={(type) =>
                            update((w) => ({
                              ...w,
                              common: {
                                ...w.common,
                                animations: w.common.animations.map((item) =>
                                  item.id === anim.id
                                    ? { ...item, type: type as AnimationType }
                                    : item,
                                ),
                              },
                            }))
                          }
                        >
                          {animationTypes.map((type) => (
                            <option key={type} value={type}>
                              {ANIMATION_LABELS[type]}
                            </option>
                          ))}
                        </SelectField>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="删除动效"
                        className="size-7 text-danger hover:bg-danger-soft"
                        onClick={() =>
                          update((w) => ({
                            ...w,
                            common: {
                              ...w.common,
                              animations: w.common.animations.filter((item) => item.id !== anim.id),
                            },
                          }))
                        }
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </section>

            <section className="space-y-2 border-t border-line pt-3">
              <div className="flex items-center justify-between">
                <Label htmlFor="alarm-enabled" className="text-xs font-semibold text-ink">
                  L0 告警覆盖规则
                </Label>
                <input
                  id="alarm-enabled"
                  type="checkbox"
                  checked={selected.common.alarmRule.enabled}
                  onChange={(event) =>
                    update((w) => ({
                      ...w,
                      common: {
                        ...w.common,
                        alarmRule: {
                          ...w.common.alarmRule,
                          enabled: event.target.checked,
                          condition:
                            event.target.checked && !w.common.alarmRule.condition
                              ? makeDefaultCondition()
                              : w.common.alarmRule.condition,
                        },
                      },
                    }))
                  }
                  className="size-4 accent-brand"
                />
              </div>
              {selected.common.alarmRule.enabled && selected.common.alarmRule.condition ? (
                <div className="space-y-2 rounded-lg border border-danger/30 bg-danger-soft/40 p-2">
                  <ConditionEditor
                    condition={selected.common.alarmRule.condition}
                    onChange={(condition) =>
                      update((w) => ({
                        ...w,
                        common: {
                          ...w.common,
                          alarmRule: { ...w.common.alarmRule, condition },
                        },
                      }))
                    }
                  />
                  <Input
                    aria-label="告警角标文案"
                    value={selected.common.alarmRule.badgeText ?? ''}
                    placeholder="告警角标（如：超标告警）"
                    onChange={(event) =>
                      update((w) => ({
                        ...w,
                        common: {
                          ...w.common,
                          alarmRule: {
                            ...w.common.alarmRule,
                            badgeText: event.target.value || undefined,
                          },
                        },
                      }))
                    }
                    className="h-7 bg-surface px-2 text-xs"
                  />
                </div>
              ) : null}
            </section>

            <section className="space-y-2 border-t border-line pt-3">
              <div className="flex items-center justify-between">
                <Label htmlFor="tooltip-enabled" className="text-xs font-semibold text-ink">
                  悬停实时 Tooltip
                </Label>
                <input
                  id="tooltip-enabled"
                  type="checkbox"
                  checked={selected.common.interaction.tooltip}
                  onChange={(event) =>
                    update((w) => ({
                      ...w,
                      common: {
                        ...w.common,
                        interaction: {
                          ...w.common.interaction,
                          tooltip: event.target.checked,
                        },
                      },
                    }))
                  }
                  className="size-4 accent-brand"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="interaction-action-type" className="text-[11px] text-ink-secondary">
                  运行态点击交互
                </Label>
                <SelectField
                  id="interaction-action-type"
                  aria-label="运行态点击交互"
                  value={action.type}
                  onChange={(nextType) => handleActionTypeChange(nextType as WidgetAction['type'])}
                >
                  <option value="none">无动作</option>
                  <option value="controlPopover">弹出启停 / 调频控制（写入 Tag）</option>
                  <option value="toggleTag">直接翻转布尔 Tag</option>
                  <option value="writeTag">写入固定值</option>
                  <option value="detail">查看点位详情浮层</option>
                  <option value="navigate">跳转画布 / 大屏</option>
                </SelectField>
              </div>

              {action.type === 'toggleTag' || action.type === 'controlPopover' ? (
                <div className="space-y-1">
                  <Label className="text-[11px] text-ink-secondary">目标控制 Tag</Label>
                  <SelectField
                    aria-label="目标控制 Tag"
                    value={action.tagId}
                    onChange={(tagId) => updateAction({ ...action, tagId })}
                  >
                    {DEMO_TAGS.map((tag) => (
                      <option key={tag.id} value={tag.id}>
                        {tag.key} · {tag.name}
                        {tag.accessMode === 'rw' ? ' [可写]' : ' [只读]'}
                      </option>
                    ))}
                  </SelectField>
                </div>
              ) : null}

              {action.type === 'controlPopover' ? (
                <div className="space-y-1">
                  <Label className="text-[11px] text-ink-secondary">
                    频率/数值设定 Tag（可选）
                  </Label>
                  <SelectField
                    aria-label="频率设定 Tag"
                    value={action.setpointTagId ?? ''}
                    onChange={(setpointTagId) =>
                      updateAction({ ...action, setpointTagId: setpointTagId || null })
                    }
                  >
                    <option value="">不设定</option>
                    {DEMO_TAGS.filter((tag) => tag.dataType === 'number').map((tag) => (
                      <option key={tag.id} value={tag.id}>
                        {tag.key} · {tag.name}
                        {tag.accessMode === 'rw' ? ' [可写]' : ' [只读]'}
                      </option>
                    ))}
                  </SelectField>
                </div>
              ) : null}

              {action.type === 'navigate' ? (
                <div className="space-y-1.5">
                  <SelectField
                    aria-label="跳转类型"
                    value={action.targetType}
                    onChange={(targetType) => {
                      const typed = targetType as 'canvas' | 'dashboard';
                      const firstId =
                        typed === 'dashboard'
                          ? (allDashboards[0]?.id ?? '')
                          : (allCanvases[0]?.id ?? canvas.id);
                      updateAction({ type: 'navigate', targetType: typed, targetId: firstId });
                    }}
                  >
                    <option value="dashboard">图表大屏</option>
                    <option value="canvas">组态画布</option>
                  </SelectField>
                  <SelectField
                    aria-label="跳转目标"
                    value={action.targetId}
                    onChange={(targetId) => updateAction({ ...action, targetId })}
                  >
                    {(action.targetType === 'dashboard' ? allDashboards : allCanvases).map(
                      (item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ),
                    )}
                  </SelectField>
                </div>
              ) : null}
            </section>
          </>
        ) : null}
      </div>
    </aside>
  );
}
