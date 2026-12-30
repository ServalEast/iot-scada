import {
  PANEL_TITLE_MAX_LENGTH,
  type Canvas,
  type Dashboard,
  type Panel,
  type PanelThreshold,
  type PanelType,
} from '@iot-scada/shared';
import { ChevronDown, Gauge, Hash, Layers, Table2, TrendingUp, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Modal } from '@/components/modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { createVisualizationId, DEMO_TAGS, DEMO_TAG_MAP } from '@/lib/visualization';

const PANEL_TYPE_OPTIONS: readonly { type: PanelType; label: string; icon: typeof Layers }[] = [
  { type: 'scada', label: '内嵌 SCADA 画布', icon: Layers },
  { type: 'chart', label: '折线 / 面积图', icon: TrendingUp },
  { type: 'stat', label: '大数字指标卡', icon: Hash },
  { type: 'gauge', label: '仪表盘', icon: Gauge },
  { type: 'table', label: '指标状态表', icon: Table2 },
];

const DEFAULT_WIDTH: Record<PanelType, number> = {
  scada: 8,
  chart: 6,
  stat: 3,
  gauge: 3,
  table: 6,
};

const DEFAULT_HEIGHT: Record<PanelType, number> = {
  scada: 12,
  chart: 6,
  stat: 3,
  gauge: 3,
  table: 6,
};

const WIDTH_OPTIONS = [3, 4, 5, 6, 8, 12] as const;

const SELECT_CLASS =
  'block h-10 w-full appearance-none rounded-lg border border-line bg-surface pl-3 pr-8 text-[13px] text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30';

export interface PanelDialogProps {
  mode: 'create' | 'edit';
  dashboard: Dashboard;
  panel?: Panel;
  canvases: readonly Canvas[];
  onClose: () => void;
  onSubmit: (panel: Panel) => void;
}

function initialTagIds(panel: Panel | undefined): string[] {
  if (!panel) {
    return [];
  }
  if (panel.type === 'chart') {
    return panel.series.map((series) => series.tagId);
  }
  if (panel.type === 'table') {
    return panel.tagIds;
  }
  if (panel.type === 'stat' || panel.type === 'gauge') {
    return [panel.tagId];
  }
  return [];
}

export function PanelDialog({
  mode,
  dashboard,
  panel,
  canvases,
  onClose,
  onSubmit,
}: PanelDialogProps) {
  const initialType: PanelType = panel?.type ?? 'chart';
  const [type, setType] = useState<PanelType>(initialType);
  const [title, setTitle] = useState(panel?.title ?? '');
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>(initialTagIds(panel));
  const [canvasId, setCanvasId] = useState(
    panel?.type === 'scada' ? panel.canvasId : (canvases[0]?.id ?? ''),
  );
  const [chartType, setChartType] = useState<'line' | 'area'>(
    panel?.type === 'chart' ? panel.chartType : 'line',
  );
  const [unit, setUnit] = useState(panel && 'unit' in panel ? (panel.unit ?? '') : '');
  const [thresholdText, setThresholdText] = useState(
    panel && 'thresholds' in panel && panel.thresholds[0] ? String(panel.thresholds[0].value) : '',
  );
  const [width, setWidth] = useState(panel ? panel.layout.w : DEFAULT_WIDTH[initialType]);
  const [validationError, setValidationError] = useState<string | null>(null);

  const titleId = 'panel-dialog-title';
  const multiTag = type === 'chart' || type === 'table';
  const singleTag = type === 'stat' || type === 'gauge';
  const showThreshold = type === 'chart' || type === 'stat' || type === 'gauge';
  const availableTags = DEMO_TAGS.filter((tag) => !selectedTagIds.includes(tag.id));

  const handleTypeChange = (nextType: PanelType) => {
    setType(nextType);
    if (!panel) {
      setWidth(DEFAULT_WIDTH[nextType]);
      if (nextType === 'stat' || nextType === 'gauge') {
        setSelectedTagIds((current) => current.slice(0, 1));
      }
    }
  };

  const addTag = (tagId: string) => {
    if (!tagId) {
      return;
    }
    if (singleTag) {
      setSelectedTagIds([tagId]);
      return;
    }
    setSelectedTagIds((current) => (current.includes(tagId) ? current : [...current, tagId]));
  };

  const removeTag = (tagId: string) => {
    setSelectedTagIds((current) => current.filter((id) => id !== tagId));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (trimmedTitle.length === 0) {
      setValidationError('请输入面板标题');
      return;
    }
    if (trimmedTitle.length > PANEL_TITLE_MAX_LENGTH) {
      setValidationError(`面板标题不能超过 ${PANEL_TITLE_MAX_LENGTH} 个字符`);
      return;
    }
    if (type === 'scada' && canvasId.length === 0) {
      setValidationError('请选择要关联的画布');
      return;
    }
    if (type !== 'scada' && selectedTagIds.length === 0) {
      setValidationError(singleTag ? '请选择绑定点位' : '请至少绑定一个点位');
      return;
    }

    let thresholds: PanelThreshold[] = [];
    if (showThreshold) {
      const raw = thresholdText.trim();
      if (raw.length > 0) {
        const value = Number(raw);
        if (!Number.isFinite(value)) {
          setValidationError('告警阈值必须为有效数字');
          return;
        }
        thresholds = [{ value, color: '#dc2626' }];
      }
    }
    setValidationError(null);

    const bottom = dashboard.panels.reduce(
      (max, item) => Math.max(max, item.layout.y + item.layout.h),
      0,
    );
    const layout = panel ? panel.layout : { x: 0, y: bottom, w: width, h: DEFAULT_HEIGHT[type] };
    const base = {
      id: panel?.id ?? createVisualizationId('panel'),
      title: trimmedTitle,
      layout,
    };
    const unitValue = unit.trim().length > 0 ? unit.trim() : null;

    let next: Panel;
    switch (type) {
      case 'scada':
        next = { ...base, type: 'scada', canvasId };
        break;
      case 'chart':
        next = {
          ...base,
          type: 'chart',
          chartType,
          series: selectedTagIds.map((tagId) => ({ tagId, label: null, color: null })),
          unit: unitValue,
          thresholds,
        };
        break;
      case 'stat':
        next = {
          ...base,
          type: 'stat',
          tagId: selectedTagIds[0]!,
          unit: unitValue,
          precision: panel?.type === 'stat' ? panel.precision : 1,
          thresholds,
        };
        break;
      case 'gauge': {
        const tag = DEMO_TAG_MAP.get(selectedTagIds[0]!);
        next = {
          ...base,
          type: 'gauge',
          tagId: selectedTagIds[0]!,
          min: panel?.type === 'gauge' ? panel.min : (tag?.min ?? 0),
          max: panel?.type === 'gauge' ? panel.max : (tag?.max ?? 100),
          unit: unitValue,
          thresholds,
        };
        break;
      }
      case 'table':
        next = { ...base, type: 'table', tagIds: selectedTagIds };
        break;
    }
    onSubmit(next);
  };

  return (
    <Modal titleId={titleId} onClose={onClose} className="max-w-[640px]">
      <div className="flex items-start justify-between gap-3">
        <h2 id={titleId} className="text-lg font-semibold text-ink">
          新增与配置面板（Panel）
        </h2>
        <button
          type="button"
          aria-label="关闭"
          onClick={onClose}
          className="rounded-md p-1 text-ink-muted transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div className="space-y-1.5">
          <Label>面板类型 *</Label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {PANEL_TYPE_OPTIONS.map((option) => {
              const Icon = option.icon;
              const selected = type === option.type;
              return (
                <button
                  key={option.type}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => handleTypeChange(option.type)}
                  className={cn(
                    'flex flex-col items-center gap-1.5 rounded-lg border px-2 py-2.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    selected
                      ? 'border-brand bg-brand-soft text-brand-soft-foreground'
                      : 'border-line bg-surface text-ink-secondary hover:bg-subtle',
                  )}
                >
                  <Icon aria-hidden="true" className="size-4" />
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="panel-title">面板标题 *</Label>
          <Input
            id="panel-title"
            value={title}
            maxLength={PANEL_TITLE_MAX_LENGTH}
            placeholder="例如：出水 COD / 进水流量趋势"
            onChange={(event) => setTitle(event.target.value)}
            autoFocus
          />
        </div>

        {type === 'scada' ? (
          <div className="space-y-1.5">
            <Label htmlFor="panel-canvas">关联画布 *</Label>
            <div className="relative">
              <select
                id="panel-canvas"
                aria-label="关联画布"
                value={canvasId}
                onChange={(event) => setCanvasId(event.target.value)}
                className={SELECT_CLASS}
              >
                {canvases.length === 0 ? <option value="">暂无可选画布</option> : null}
                {canvases.map((canvas) => (
                  <option key={canvas.id} value={canvas.id}>
                    {canvas.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
              />
            </div>
          </div>
        ) : multiTag ? (
          <div className="space-y-1.5">
            <Label>绑定点位（Tag）*</Label>
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface p-2">
              {selectedTagIds.map((tagId) => {
                const tag = DEMO_TAG_MAP.get(tagId);
                const label = tag ? tag.name : tagId;
                return (
                  <span
                    key={tagId}
                    className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2.5 py-1 text-xs font-medium text-brand-soft-foreground"
                  >
                    {label}
                    <button
                      type="button"
                      aria-label={`移除点位：${label}`}
                      onClick={() => removeTag(tagId)}
                      className="rounded-full p-0.5 transition-colors hover:bg-brand/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X aria-hidden="true" className="size-3" />
                    </button>
                  </span>
                );
              })}
              <div className="relative">
                <select
                  aria-label="添加点位"
                  value=""
                  onChange={(event) => addTag(event.target.value)}
                  className="h-7 appearance-none rounded-md border border-line bg-surface pl-2 pr-7 text-xs text-ink-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">添加其他点位...</option>
                  {availableTags.map((tag) => (
                    <option key={tag.id} value={tag.id}>
                      {tag.name}（{tag.deviceName}）
                    </option>
                  ))}
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted"
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="panel-tag">绑定点位（Tag）*</Label>
            <div className="relative">
              <select
                id="panel-tag"
                aria-label="绑定点位"
                value={selectedTagIds[0] ?? ''}
                onChange={(event) => addTag(event.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">请选择点位</option>
                {DEMO_TAGS.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.name}（{tag.deviceName}）
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
              />
            </div>
          </div>
        )}

        {type === 'chart' ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>图表样式</Label>
              <div className="flex h-10 items-center gap-1 rounded-lg border border-line bg-surface p-1">
                {(['line', 'area'] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={chartType === option}
                    onClick={() => setChartType(option)}
                    className={cn(
                      'h-full flex-1 rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      chartType === option
                        ? 'bg-brand-soft text-brand-soft-foreground'
                        : 'text-ink-secondary hover:bg-subtle',
                    )}
                  >
                    {option === 'line' ? '折线图' : '面积图'}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="panel-unit">单位（可选）</Label>
              <Input
                id="panel-unit"
                value={unit}
                placeholder="例如：mg/L"
                onChange={(event) => setUnit(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="panel-threshold">告警参考线阈值（可选）</Label>
              <Input
                id="panel-threshold"
                type="number"
                step="any"
                value={thresholdText}
                placeholder="例如：50"
                onChange={(event) => setThresholdText(event.target.value)}
              />
            </div>
          </div>
        ) : null}

        {type === 'stat' || type === 'gauge' ? (
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="panel-unit">单位（可选）</Label>
              <Input
                id="panel-unit"
                value={unit}
                placeholder="例如：mg/L"
                onChange={(event) => setUnit(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="panel-threshold">告警阈值（可选）</Label>
              <Input
                id="panel-threshold"
                type="number"
                step="any"
                value={thresholdText}
                placeholder="例如：50"
                onChange={(event) => setThresholdText(event.target.value)}
              />
            </div>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="panel-width">默认栅格宽度（12 列）</Label>
          <div className="relative">
            <select
              id="panel-width"
              aria-label="默认栅格宽度"
              value={width}
              onChange={(event) => setWidth(Number(event.target.value))}
              className={SELECT_CLASS}
            >
              {!WIDTH_OPTIONS.includes(width as (typeof WIDTH_OPTIONS)[number]) ? (
                <option value={width}>{width} 列</option>
              ) : null}
              {WIDTH_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option} 列
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
            />
          </div>
        </div>

        {validationError ? (
          <p role="alert" className="text-xs text-danger">
            {validationError}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <Button type="button" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button type="submit">{mode === 'create' ? '添加到大屏' : '保存面板'}</Button>
        </div>
      </form>
    </Modal>
  );
}
