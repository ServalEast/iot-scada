import { useEffect, useState } from 'react';
import { fetchHealth } from '@/lib/api';
import { cn } from '@/lib/utils';

type HealthState = 'loading' | 'ok' | 'error';

const statusLabels: Record<HealthState, string> = {
  loading: '正在检查数据库…',
  ok: '数据库已连接',
  error: '数据库连接失败',
};

export function SystemStatus() {
  const [state, setState] = useState<HealthState>('loading');

  useEffect(() => {
    let active = true;

    fetchHealth()
      .then((health) => {
        if (!active) {
          return;
        }
        setState(health.status === 'ok' && health.database === 'up' ? 'ok' : 'error');
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }
        console.error('Failed to load health status.', error);
        setState('error');
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <div role="status" className="flex items-center gap-2 text-xs text-ink-muted">
      <span
        aria-hidden="true"
        className={cn(
          'size-2 shrink-0 rounded-full',
          state === 'ok' && 'bg-success',
          state === 'error' && 'bg-danger',
          state === 'loading' && 'animate-pulse bg-ink-muted',
        )}
      />
      <span>{statusLabels[state]}</span>
    </div>
  );
}
