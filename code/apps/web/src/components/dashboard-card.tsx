import type { Dashboard } from '@iot-scada/shared';
import { Copy, Download, Ellipsis, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { DashboardThumbnail } from '@/components/dashboard-thumbnail';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatRelativeTime } from '@/lib/format';
import { hasScadaPanel, type DashboardStatus } from '@/lib/visualization';

interface DashboardCardProps {
  dashboard: Dashboard;
  status: DashboardStatus;
  boundTagCount: number;
  canManage: boolean;
  onRename: () => void;
  onDuplicate: () => void;
  onExport: () => void;
  onDelete: () => void;
}

const STATUS_BADGES: Record<
  DashboardStatus,
  { label: string; variant: 'default' | 'success' | 'secondary' }
> = {
  demo: { label: '内置示例', variant: 'default' },
  embedded: { label: '内嵌画布', variant: 'success' },
  charts: { label: '仅图表', variant: 'secondary' },
};

const MENU_ITEM_CLASS =
  'flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px] font-medium text-ink-secondary transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function DashboardCard({
  dashboard,
  status,
  boundTagCount,
  canManage,
  onRename,
  onDuplicate,
  onExport,
  onDelete,
}: DashboardCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const badge = STATUS_BADGES[status];
  const embedded = hasScadaPanel(dashboard);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  return (
    <article
      aria-label={dashboard.name}
      className="flex flex-col rounded-xl border border-line bg-surface transition-shadow hover:shadow-md"
    >
      <div className="p-3">
        <div className="h-[150px] rounded-lg bg-slate-900 px-3 py-2">
          <DashboardThumbnail dashboard={dashboard} />
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 px-4">
        <h2 className="truncate text-[15px] font-semibold text-ink">{dashboard.name}</h2>
        <Badge variant={badge.variant} className="shrink-0">
          {badge.label}
        </Badge>
      </div>

      <p className="mt-1.5 px-4 text-xs tabular-nums text-ink-secondary">
        {dashboard.panels.length} 个面板 · {embedded ? '含内嵌 SCADA 画布 · ' : ''}绑定{' '}
        {boundTagCount} 点位
      </p>

      <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-line px-4 py-3">
        <span className="text-xs text-ink-muted">
          更新于 {formatRelativeTime(dashboard.updatedAt)}
        </span>

        <div className="flex items-center gap-2">
          {canManage ? (
            <Button asChild variant="outline" size="sm" className="h-8 px-3 text-xs">
              <Link to={`/dashboards/${dashboard.id}?mode=edit`}>编辑</Link>
            </Button>
          ) : null}
          <Button asChild size="sm" className="h-8 px-3 text-xs">
            <Link to={`/dashboards/${dashboard.id}`}>打开</Link>
          </Button>
          {canManage ? (
            <div ref={menuRef} className="relative">
              <button
                type="button"
                aria-label={`更多操作：${dashboard.name}`}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((open) => !open)}
                className="inline-flex size-8 items-center justify-center rounded-md border border-line text-ink-secondary transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Ellipsis aria-hidden="true" className="size-4" />
              </button>
              {menuOpen ? (
                <div
                  role="menu"
                  aria-label={`大屏操作：${dashboard.name}`}
                  className="absolute bottom-full right-0 z-30 mb-1.5 w-40 rounded-lg border border-line bg-surface p-1 shadow-lg"
                >
                  <button
                    type="button"
                    role="menuitem"
                    className={MENU_ITEM_CLASS}
                    onClick={() => {
                      setMenuOpen(false);
                      onRename();
                    }}
                  >
                    <Pencil aria-hidden="true" className="size-4 shrink-0" />
                    重命名
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={MENU_ITEM_CLASS}
                    onClick={() => {
                      setMenuOpen(false);
                      onDuplicate();
                    }}
                  >
                    <Copy aria-hidden="true" className="size-4 shrink-0" />
                    复制
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={MENU_ITEM_CLASS}
                    onClick={() => {
                      setMenuOpen(false);
                      onExport();
                    }}
                  >
                    <Download aria-hidden="true" className="size-4 shrink-0" />
                    导出 JSON
                  </button>
                  <div className="my-1 border-t border-line" />
                  <button
                    type="button"
                    role="menuitem"
                    className={`${MENU_ITEM_CLASS} text-danger hover:text-danger`}
                    onClick={() => {
                      setMenuOpen(false);
                      onDelete();
                    }}
                  >
                    <Trash2 aria-hidden="true" className="size-4 shrink-0" />
                    删除
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </article>
  );
}
