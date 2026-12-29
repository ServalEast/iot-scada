import type {
  CommandStatus,
  CommandSummary,
  CommandValue,
  TagSummary,
  TelemetryValue,
} from '@iot-scada/shared';
import { Send } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InfoTooltip } from '@/components/ui/info-tooltip';
import { formatTime } from '@/lib/format';
import { cn } from '@/lib/utils';

function formatCompactRange(tag: TagSummary): string | null {
  if (tag.dataType !== 'number') {
    return null;
  }
  const hasMin = tag.min !== null && tag.min !== undefined;
  const hasMax = tag.max !== null && tag.max !== undefined;
  const unitSuffix = tag.unit ? ` ${tag.unit}` : '';
  if (hasMin && hasMax) {
    return `${tag.min}–${tag.max}${unitSuffix}`;
  }
  if (hasMin) {
    return `≥ ${tag.min}${unitSuffix}`;
  }
  if (hasMax) {
    return `≤ ${tag.max}${unitSuffix}`;
  }
  return null;
}

function formatCommandValue(cmd: CommandSummary): string {
  if (typeof cmd.value === 'boolean') {
    return cmd.value ? 'true' : 'false';
  }
  if (typeof cmd.value === 'number') {
    const formatted = Number.isInteger(cmd.value)
      ? String(cmd.value)
      : Number(cmd.value.toFixed(2)).toString();
    return cmd.tagUnit ? `${formatted} ${cmd.tagUnit}` : formatted;
  }
  return cmd.value;
}

function formatCommandReason(cmd: CommandSummary): string {
  if (cmd.status === 'pending') {
    return '正在下发指令…';
  }
  if (cmd.status === 'sent') {
    return '等待网关 cmd/ack 回执…';
  }
  if (cmd.status === 'succeeded') {
    if (cmd.errorReason) {
      return cmd.errorReason;
    }
    const shortId = cmd.id.slice(0, 8);
    if (cmd.sentAt && cmd.completedAt) {
      const durationMs = Math.max(
        0,
        new Date(cmd.completedAt).getTime() - new Date(cmd.sentAt).getTime(),
      );
      return `${shortId} · 已执行 (${(durationMs / 1000).toFixed(1)}s)`;
    }
    return `${shortId} · 已执行`;
  }
  if (cmd.status === 'timeout') {
    return cmd.errorReason ?? '超过 10 秒未收到回执';
  }
  return cmd.errorReason ?? '指令执行失败';
}

const COMMAND_STATUS_VARIANTS: Record<CommandStatus, NonNullable<BadgeProps['variant']>> = {
  pending: 'secondary',
  sent: 'default',
  succeeded: 'success',
  failed: 'destructive',
  timeout: 'warning',
};

export function CommandStatusBadge({ status }: { status: CommandStatus }) {
  return (
    <Badge variant={COMMAND_STATUS_VARIANTS[status]} className="h-6 justify-center px-2.5">
      {status}
    </Badge>
  );
}

export interface InlineTagControlProps {
  tag: TagSummary;
  liveValue: TelemetryValue | null;
  isPending: boolean;
  onDispatch: (tagId: string, value: CommandValue) => void;
  onValidationError: (message: string) => void;
}

export function InlineTagControl({
  tag,
  liveValue,
  isPending,
  onDispatch,
  onValidationError,
}: InlineTagControlProps) {
  const [draft, setDraft] = useState<string>('');

  if (tag.dataType === 'boolean') {
    const isOn = liveValue === true;
    return (
      <div className="flex items-center gap-2">
        <button
          type="button"
          role="switch"
          aria-checked={isOn}
          aria-label={`切换 ${tag.name}`}
          disabled={isPending}
          onClick={() => onDispatch(tag.id, !isOn)}
          className={cn(
            'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
            isOn ? 'bg-brand-solid' : 'bg-subtle ring-1 ring-inset ring-line',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'inline-block size-4.5 rounded-full bg-white shadow-sm transition-transform',
              isOn ? 'translate-x-[22px]' : 'translate-x-[3px]',
            )}
          />
        </button>
        <span className="text-[11px] text-ink-muted">点击启停</span>
      </div>
    );
  }

  const rangeHint = formatCompactRange(tag);
  const placeholder =
    liveValue !== null
      ? String(liveValue)
      : tag.dataType === 'number'
        ? tag.min !== null
          ? String(tag.min)
          : '0'
        : '设定值';

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (tag.dataType === 'number') {
      if (trimmed.length === 0) {
        onValidationError(`请输入「${tag.name}」的设定数值`);
        return;
      }
      const numeric = Number(trimmed);
      if (!Number.isFinite(numeric)) {
        onValidationError(`「${tag.name}」设定值必须为有效数字`);
        return;
      }
      const belowMin = tag.min !== null && tag.min !== undefined && numeric < tag.min;
      const aboveMax = tag.max !== null && tag.max !== undefined && numeric > tag.max;
      if (belowMin || aboveMax) {
        onValidationError(
          rangeHint ? `超出允许范围（${rangeHint}）` : `「${tag.name}」设定值超出允许范围`,
        );
        return;
      }
      onDispatch(tag.id, numeric);
      return;
    }

    if (trimmed.length === 0) {
      onValidationError(`请输入「${tag.name}」的设定文本`);
      return;
    }
    onDispatch(tag.id, trimmed);
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="flex items-center gap-1.5">
      <input
        type={tag.dataType === 'number' ? 'number' : 'text'}
        step={tag.dataType === 'number' ? 'any' : undefined}
        min={tag.dataType === 'number' && tag.min !== null ? tag.min : undefined}
        max={tag.dataType === 'number' && tag.max !== null ? tag.max : undefined}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder={placeholder}
        aria-label={`${tag.name} 设定值`}
        disabled={isPending}
        className={cn(
          'h-7 rounded-md border border-line bg-surface px-2 text-xs text-ink tabular-nums placeholder:text-ink-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:bg-subtle disabled:text-ink-secondary',
          tag.dataType === 'number' ? 'w-14' : 'w-20',
        )}
      />
      <Button
        type="submit"
        size="sm"
        disabled={isPending}
        aria-label={`下发 ${tag.name}`}
        className="h-7 gap-1 whitespace-nowrap px-2 text-xs"
      >
        <Send aria-hidden="true" className="size-3" />
        下发
      </Button>
      {rangeHint ? (
        <span className="whitespace-nowrap text-[11px] tabular-nums text-ink-muted">
          {rangeHint}
        </span>
      ) : null}
    </form>
  );
}

export interface RecentCommandsCardProps {
  commands: CommandSummary[];
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
}

export function RecentCommandsCard({
  commands,
  isLoading,
  isError,
  errorMessage,
}: RecentCommandsCardProps) {
  return (
    <section className="overflow-hidden rounded-xl border border-line bg-surface">
      <div className="flex items-center gap-1.5 px-5 py-4">
        <h2 className="text-sm font-semibold text-ink">最近 Command 控制回执</h2>
        <InfoTooltip
          label="Command 控制回执说明"
          content="每条指令记录都会追踪 pending → sent → succeeded / failed / timeout 状态；超过 10 秒未收到网关 cmd/ack 回执将自动标记为 timeout。"
        />
      </div>

      {isError ? (
        <div
          role="alert"
          className="border-t border-line bg-danger-soft px-5 py-4 text-xs text-danger-soft-foreground"
        >
          {errorMessage ?? '加载控制回执失败'}
        </div>
      ) : isLoading && commands.length === 0 ? (
        <div className="border-t border-line px-5 py-8 text-center text-xs text-ink-muted">
          正在加载控制回执…
        </div>
      ) : commands.length === 0 ? (
        <div className="border-t border-line px-5 py-8 text-center text-xs text-ink-muted">
          暂无控制指令记录
        </div>
      ) : (
        <div className="overflow-x-auto border-t border-line">
          <table
            aria-label="最近 Command 控制回执列表"
            className="w-full min-w-[560px] border-collapse text-left text-xs"
          >
            <thead>
              <tr className="border-b border-line bg-subtle/60 text-ink-secondary">
                <th className="px-5 py-2.5 font-medium">时间 / 操作人</th>
                <th className="px-3 py-2.5 font-medium">目标 Tag → 设定值</th>
                <th className="px-3 py-2.5 font-medium">状态</th>
                <th className="px-5 py-2.5 font-medium">回执 / 原因</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {commands.map((cmd) => (
                <tr key={cmd.id} className="hover:bg-subtle/30">
                  <td className="whitespace-nowrap px-5 py-3 tabular-nums text-ink-secondary">
                    {formatTime(cmd.issuedAt)} · {cmd.actorName}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 font-medium tabular-nums text-ink">
                    {cmd.tagKey} → {formatCommandValue(cmd)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">
                    <CommandStatusBadge status={cmd.status} />
                  </td>
                  <td className="px-5 py-3 text-ink-secondary">{formatCommandReason(cmd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
