import {
  Activity,
  Circle,
  Droplets,
  Fan,
  Gauge,
  GitBranch,
  Lightbulb,
  Minus,
  MousePointerClick,
  Search,
  SlidersHorizontal,
  Square,
  Type,
  Waves,
} from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  INDUSTRIAL_PALETTE,
  PIPE_FITTING_SUBKINDS,
  PRIMITIVE_PALETTE,
  type CatalogWidgetKind,
  type PaletteGroupEntry,
} from '@/lib/visualization';

export const SCADA_DRAG_MIME = 'application/x-iot-scada-widget';

const ENTRY_ICONS: Record<string, typeof Square> = {
  rect: Square,
  circle: Circle,
  text: Type,
  indicator: Lightbulb,
  polyline: Minus,
  button: MousePointerClick,
  pipe: GitBranch,
  pump: Activity,
  blower: Fan,
  valve: SlidersHorizontal,
  tank: Droplets,
  gauge: Gauge,
};

interface ScadaPaletteProps {
  onAddWidget: (kind: CatalogWidgetKind) => void;
}

export function ScadaPalette({ onAddWidget }: ScadaPaletteProps) {
  const [search, setSearch] = useState('');
  const [pipeExpanded, setPipeExpanded] = useState(false);

  const keyword = search.trim().toLowerCase();
  const matches = (entry: PaletteGroupEntry) =>
    !keyword ||
    entry.label.toLowerCase().includes(keyword) ||
    entry.defaultKind.toLowerCase().includes(keyword) ||
    (entry.subKinds?.some((sub) => sub.label.toLowerCase().includes(keyword)) ?? false);

  const primitives = PRIMITIVE_PALETTE.filter(matches);
  const industrials = INDUSTRIAL_PALETTE.filter(matches);

  const handleDragStart = (event: DragEvent<HTMLButtonElement>, kind: CatalogWidgetKind) => {
    event.dataTransfer.setData(SCADA_DRAG_MIME, kind);
    event.dataTransfer.effectAllowed = 'copy';
  };

  const renderCard = (entry: PaletteGroupEntry) => {
    const Icon = ENTRY_ICONS[entry.id] ?? Waves;
    const isPipe = entry.id === 'pipe';
    return (
      <button
        key={entry.id}
        type="button"
        draggable
        aria-expanded={isPipe ? pipeExpanded : undefined}
        onDragStart={(event) => handleDragStart(event, entry.defaultKind)}
        onClick={() => {
          if (isPipe) {
            setPipeExpanded((open) => !open);
          } else {
            onAddWidget(entry.defaultKind);
          }
        }}
        className={cn(
          'flex h-[68px] flex-col items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          isPipe && pipeExpanded
            ? 'border-brand bg-brand-soft text-brand-soft-foreground'
            : 'border-line bg-canvas text-ink-secondary hover:border-brand/50 hover:bg-brand-soft/40 hover:text-ink',
        )}
      >
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        <span className="truncate">{entry.label}</span>
      </button>
    );
  };

  return (
    <aside
      aria-label="元件库"
      className="flex w-[240px] shrink-0 flex-col border-r border-line bg-surface"
    >
      <div className="border-b border-line p-3">
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted"
          />
          <Input
            aria-label="搜索内置元件"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜索内置元件..."
            className="h-8 bg-canvas pl-8 text-xs"
          />
        </div>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-3">
        <section>
          <h2 className="mb-2 text-[11px] font-semibold tracking-wide text-ink-muted">
            基础元素（{primitives.length}）
          </h2>
          {primitives.length === 0 ? (
            <p className="py-2 text-xs text-ink-muted">无匹配元件</p>
          ) : (
            <div className="grid grid-cols-2 gap-2">{primitives.map(renderCard)}</div>
          )}
        </section>

        <section>
          <h2 className="mb-2 text-[11px] font-semibold tracking-wide text-ink-muted">
            特定工业元素（{industrials.length}）
          </h2>
          {industrials.length === 0 ? (
            <p className="py-2 text-xs text-ink-muted">无匹配元件</p>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">{industrials.map(renderCard)}</div>
              {pipeExpanded || (keyword && industrials.some((item) => item.id === 'pipe')) ? (
                <div
                  role="group"
                  aria-label="工艺管道管件"
                  className="rounded-lg border border-line bg-canvas p-2"
                >
                  <p className="mb-1.5 text-[11px] font-medium text-ink-muted">选择管件类型</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {PIPE_FITTING_SUBKINDS.map((sub) => (
                      <button
                        key={sub.kind}
                        type="button"
                        draggable
                        onDragStart={(event) => handleDragStart(event, sub.kind)}
                        onClick={() => onAddWidget(sub.kind)}
                        className="rounded-md border border-line bg-surface px-2 py-1.5 text-[11px] font-medium text-ink-secondary transition-colors hover:border-brand hover:bg-brand-soft hover:text-brand-soft-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {sub.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
