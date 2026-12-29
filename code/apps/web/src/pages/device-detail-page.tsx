import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  telemetryRanges,
  type CommandValue,
  type CreateTagInput,
  type LatestTagValue,
  type TagSummary,
  type TelemetryRange,
  type TelemetryValue,
} from '@iot-scada/shared';
import { Pencil, Plus, RefreshCw, Tag, Trash2, TrendingUp, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { InlineTagControl, RecentCommandsCard } from '@/components/device-command-controls';
import { DeleteTagDialog, TagFormModal } from '@/components/tag-dialogs';
import { TelemetrySparkline } from '@/components/telemetry-sparkline';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InfoTooltip } from '@/components/ui/info-tooltip';
import { fetchMe, meQueryKey } from '@/lib/api';
import {
  createTag,
  deleteTag,
  deviceCommandsQueryKey,
  deviceDetailQueryKey,
  dispatchDeviceCommand,
  fetchDeviceCommands,
  fetchDeviceDetail,
  fetchDeviceLatestTelemetry,
  fetchTagTelemetryHistory,
  gatewayDetailQueryKey,
  latestTelemetryQueryKey,
  tagTelemetryHistoryQueryKey,
  updateTag,
} from '@/lib/devices-api';
import { formatRelativeTime, formatTime } from '@/lib/format';
import { gatewaysQueryKey } from '@/lib/gateways-api';
import { cn } from '@/lib/utils';

const POLL_INTERVAL_MS = 2_000;

function formatNumberValue(value: number): string {
  if (Number.isInteger(value)) {
    return String(value);
  }
  return Number(value.toFixed(2)).toString();
}

function formatTagValueText(
  value: TelemetryValue | null,
  dataType: TagSummary['dataType'],
): string {
  if (value === null) {
    return '—';
  }
  if (dataType === 'boolean' && typeof value === 'boolean') {
    return value ? '运行中 (true)' : '已停止 (false)';
  }
  if (typeof value === 'number') {
    return formatNumberValue(value);
  }
  return String(value);
}

function formatRangeHint(tag: TagSummary): string | null {
  if (tag.dataType !== 'number') {
    return null;
  }
  const hasMin = tag.min !== null && tag.min !== undefined;
  const hasMax = tag.max !== null && tag.max !== undefined;
  if (hasMin && hasMax) {
    return `${tag.min} ~ ${tag.max}`;
  }
  if (hasMin) {
    return `≥ ${tag.min}`;
  }
  if (hasMax) {
    return `≤ ${tag.max}`;
  }
  return null;
}

function formatStatValue(value: number | null): string {
  if (value === null) {
    return '—';
  }
  return Number(value.toFixed(2)).toString();
}

function QualityBadge({ quality }: { quality: 'good' | 'bad' | 'uncertain' }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium',
        quality === 'good' && 'bg-success/15 text-success',
        quality === 'uncertain' && 'bg-warning/15 text-warning',
        quality === 'bad' && 'bg-danger-soft text-danger-soft-foreground',
      )}
    >
      {quality}
    </span>
  );
}

export function DeviceDetailPage() {
  const { gatewayId = '', deviceId = '' } = useParams();
  const queryClient = useQueryClient();

  const [createTagOpen, setCreateTagOpen] = useState(false);
  const [editingTag, setEditingTag] = useState<TagSummary | null>(null);
  const [deletingTag, setDeletingTag] = useState<TagSummary | null>(null);
  const [selectedTagId, setSelectedTagId] = useState<string>('');
  const [range, setRange] = useState<TelemetryRange>('1h');
  const [commandError, setCommandError] = useState<string | null>(null);

  const meQuery = useQuery({
    queryKey: meQueryKey,
    queryFn: fetchMe,
  });

  const workspaceId = meQuery.data?.workspace.id ?? '';
  const role = meQuery.data?.workspace.role;
  const canManage = role === 'Owner' || role === 'Editor';
  const enabled = workspaceId.length > 0 && gatewayId.length > 0 && deviceId.length > 0;

  const detailQuery = useQuery({
    queryKey: deviceDetailQueryKey(workspaceId, gatewayId, deviceId),
    queryFn: () => fetchDeviceDetail(workspaceId, gatewayId, deviceId),
    enabled,
    refetchInterval: POLL_INTERVAL_MS,
  });

  const latestQuery = useQuery({
    queryKey: latestTelemetryQueryKey(workspaceId, gatewayId, deviceId),
    queryFn: () => fetchDeviceLatestTelemetry(workspaceId, gatewayId, deviceId),
    enabled,
    refetchInterval: POLL_INTERVAL_MS,
  });

  const commandsQuery = useQuery({
    queryKey: deviceCommandsQueryKey(workspaceId, gatewayId, deviceId),
    queryFn: () => fetchDeviceCommands(workspaceId, gatewayId, deviceId),
    enabled,
    refetchInterval: POLL_INTERVAL_MS,
  });

  const detail = detailQuery.data;
  const gateway = detail?.gateway;
  const device = detail?.device;
  const tags = useMemo(() => detail?.tags ?? [], [detail?.tags]);

  const selectedTag = useMemo(() => {
    if (tags.length === 0) {
      return null;
    }
    const exact = tags.find((t) => t.id === selectedTagId);
    if (exact) {
      return exact;
    }
    return tags.find((t) => t.dataType === 'number') ?? tags[0]!;
  }, [tags, selectedTagId]);

  const activeTagId = selectedTag?.id ?? '';

  const historyQuery = useQuery({
    queryKey: tagTelemetryHistoryQueryKey(workspaceId, gatewayId, deviceId, activeTagId, range),
    queryFn: () => fetchTagTelemetryHistory(workspaceId, gatewayId, deviceId, activeTagId, range),
    enabled: enabled && activeTagId.length > 0,
    refetchInterval: POLL_INTERVAL_MS,
  });

  const latestByTagId = useMemo(() => {
    const map = new Map<string, LatestTagValue>();
    for (const item of latestQuery.data?.values ?? []) {
      map.set(item.tagId, item);
    }
    return map;
  }, [latestQuery.data?.values]);

  const gatewayOnline = latestQuery.data?.gatewayOnline ?? gateway?.online ?? false;

  const invalidateAll = () => {
    void queryClient.invalidateQueries({
      queryKey: deviceDetailQueryKey(workspaceId, gatewayId, deviceId),
    });
    void queryClient.invalidateQueries({
      queryKey: latestTelemetryQueryKey(workspaceId, gatewayId, deviceId),
    });
    void queryClient.invalidateQueries({
      queryKey: gatewayDetailQueryKey(workspaceId, gatewayId),
    });
    void queryClient.invalidateQueries({
      queryKey: gatewaysQueryKey(workspaceId),
    });
  };

  const handleManualRefresh = () => {
    void detailQuery.refetch();
    void latestQuery.refetch();
    void commandsQuery.refetch();
    if (activeTagId) {
      void historyQuery.refetch();
    }
  };

  const dispatchCommandMutation = useMutation({
    mutationFn: ({ tagId, value }: { tagId: string; value: CommandValue }) =>
      dispatchDeviceCommand(workspaceId, gatewayId, deviceId, { tagId, value }),
    onMutate: () => {
      setCommandError(null);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: deviceCommandsQueryKey(workspaceId, gatewayId, deviceId),
      });
    },
    onError: (error) => {
      setCommandError(error.message);
      void queryClient.invalidateQueries({
        queryKey: deviceCommandsQueryKey(workspaceId, gatewayId, deviceId),
      });
    },
  });

  const createTagMutation = useMutation({
    mutationFn: (input: CreateTagInput) => createTag(workspaceId, gatewayId, deviceId, input),
    onSuccess: (res) => {
      setCreateTagOpen(false);
      if (!selectedTagId) {
        setSelectedTagId(res.tag.id);
      }
      invalidateAll();
    },
  });

  const editTagMutation = useMutation({
    mutationFn: ({ tagId, input }: { tagId: string; input: CreateTagInput }) =>
      updateTag(workspaceId, gatewayId, deviceId, tagId, input),
    onSuccess: () => {
      setEditingTag(null);
      invalidateAll();
    },
  });

  const deleteTagMutation = useMutation({
    mutationFn: (tagId: string) => deleteTag(workspaceId, gatewayId, deviceId, tagId),
    onSuccess: () => {
      setDeletingTag(null);
      invalidateAll();
    },
  });

  const selectedLatest = selectedTag ? latestByTagId.get(selectedTag.id) : undefined;
  const history = historyQuery.data;
  const isRefreshing =
    detailQuery.isFetching ||
    latestQuery.isFetching ||
    commandsQuery.isFetching ||
    historyQuery.isFetching;

  return (
    <div className="space-y-5">
      <div className="-mx-6 -mt-6 flex h-[52px] items-center border-b border-line bg-surface px-6">
        <nav aria-label="面包屑" className="flex min-w-0 items-center gap-2 text-xs">
          <Link
            to="/gateways"
            className="shrink-0 text-ink-secondary transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            设备接入
          </Link>
          <span aria-hidden="true" className="text-ink-muted">
            /
          </span>
          <Link
            to={`/gateways/${gatewayId}`}
            className="truncate text-ink-secondary transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {gateway ? gateway.name : 'Gateway'}
          </Link>
          <span aria-hidden="true" className="text-ink-muted">
            /
          </span>
          <span className="truncate font-medium text-ink">
            {device ? device.name : 'Device 详情'}
          </span>
        </nav>
      </div>

      <div className="mx-auto max-w-[1200px] space-y-5">
        {detailQuery.isError ? (
          <div
            role="alert"
            className="rounded-xl border border-danger/30 bg-danger-soft px-6 py-10 text-center text-sm text-danger-soft-foreground"
          >
            {detailQuery.error.message}
          </div>
        ) : meQuery.isLoading || detailQuery.isLoading || !detail || !device || !gateway ? (
          <div className="rounded-xl border border-line bg-surface px-6 py-14 text-center text-sm text-ink-muted">
            正在加载 Device 详情…
          </div>
        ) : (
          <>
            <header className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-semibold tracking-tight text-ink">{device.name}</h1>
                <code className="rounded-md bg-subtle px-2 py-0.5 font-mono text-xs text-ink-secondary">
                  {device.key}
                </code>
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium',
                    gatewayOnline ? 'bg-success/15 text-success' : 'bg-subtle text-ink-secondary',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'size-1.5 rounded-full',
                      gatewayOnline ? 'bg-success' : 'bg-ink-muted',
                    )}
                  />
                  {gatewayOnline ? '网关在线' : '网关离线'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-success/15 px-3 text-xs font-medium text-success">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
                  实时刷新 · 2s
                </span>

                {canManage ? (
                  <Button
                    type="button"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => {
                      createTagMutation.reset();
                      setCreateTagOpen(true);
                    }}
                  >
                    <Plus aria-hidden="true" className="size-4" />
                    新建 Tag
                  </Button>
                ) : null}

                <button
                  type="button"
                  aria-label="刷新实时数据"
                  onClick={handleManualRefresh}
                  className="inline-flex size-8 items-center justify-center rounded-lg border border-line bg-surface text-ink-secondary transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={cn('size-3.5', isRefreshing && 'animate-spin')}
                  />
                </button>
              </div>
            </header>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_336px]">
              <div className="min-w-0 space-y-5">
                <section className="overflow-hidden rounded-xl border border-line bg-surface">
                  <div className="flex items-center justify-between gap-3 px-5 py-4">
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-sm font-semibold text-ink">
                        Tag 点位实时监控 ({tags.length})
                      </h2>
                      <InfoTooltip
                        label="Tag 实时监控说明"
                        content="仅已注册的 Tag Key 且值类型匹配的遥测上报会被入库；选中任意 Tag 可在右侧查看 TimescaleDB 历史趋势与采样记录。"
                      />
                    </div>
                  </div>

                  {commandError ? (
                    <div
                      role="alert"
                      className="flex items-center justify-between gap-3 border-t border-danger/20 bg-danger-soft px-5 py-2.5 text-xs text-danger-soft-foreground"
                    >
                      <span>{commandError}</span>
                      <button
                        type="button"
                        aria-label="关闭指令错误提示"
                        onClick={() => setCommandError(null)}
                        className="rounded p-0.5 hover:bg-danger/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <X aria-hidden="true" className="size-3.5" />
                      </button>
                    </div>
                  ) : null}

                  {tags.length === 0 ? (
                    <div className="flex flex-col items-center justify-center border-t border-line px-5 py-14 text-center">
                      <div className="flex size-12 items-center justify-center rounded-xl bg-subtle text-ink-muted">
                        <Tag aria-hidden="true" className="size-6" />
                      </div>
                      <p className="mt-3 text-sm font-medium text-ink">暂无 Tag</p>
                      <p className="mt-1 text-xs text-ink-secondary">
                        注册 Tag 后，遥测白名单校验与历史监控将自动生效。
                      </p>
                      {canManage ? (
                        <Button
                          type="button"
                          size="sm"
                          className="mt-4 gap-1.5"
                          onClick={() => {
                            createTagMutation.reset();
                            setCreateTagOpen(true);
                          }}
                        >
                          <Plus aria-hidden="true" className="size-4" />
                          新建 Tag
                        </Button>
                      ) : null}
                    </div>
                  ) : (
                    <div className="overflow-x-auto border-t border-line">
                      <table
                        aria-label="Tag 点位实时监控列表"
                        className="w-full border-collapse text-left text-xs"
                      >
                        <thead>
                          <tr className="border-b border-line bg-subtle/60 text-ink-secondary">
                            <th className="whitespace-nowrap px-4 py-2.5 font-medium">
                              点位名称 / Key
                            </th>
                            <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">
                              类型 / 权限
                            </th>
                            <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">
                              当前实时值
                            </th>
                            <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">
                              {canManage ? '行内控制 / 历史' : '历史'}
                            </th>
                            {canManage ? (
                              <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-medium">
                                操作
                              </th>
                            ) : null}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {tags.map((tag) => {
                            const live = latestByTagId.get(tag.id);
                            const isSelected = tag.id === activeTagId;
                            const liveValue = live?.value ?? null;
                            const showInlineControl = canManage && tag.accessMode === 'rw';
                            const isTagDispatching =
                              dispatchCommandMutation.isPending &&
                              dispatchCommandMutation.variables?.tagId === tag.id;
                            return (
                              <tr
                                key={tag.id}
                                data-selected={isSelected ? 'true' : 'false'}
                                className={cn(
                                  'transition-colors',
                                  isSelected
                                    ? 'bg-brand-soft/30 shadow-[inset_3px_0_0_var(--token-brand-primary)]'
                                    : 'hover:bg-subtle/40',
                                )}
                              >
                                <td className="px-4 py-3">
                                  <p className="whitespace-nowrap text-[13px] font-medium text-ink">
                                    {tag.name}
                                  </p>
                                  <p className="mt-0.5 font-mono text-[11px] text-ink-muted">
                                    {tag.key}
                                  </p>
                                </td>
                                <td className="whitespace-nowrap px-2.5 py-3">
                                  <div className="flex items-center gap-1">
                                    <Badge
                                      variant="outline"
                                      className="h-5 px-1.5 font-mono text-[10px]"
                                    >
                                      {tag.dataType}
                                    </Badge>
                                    <span
                                      className={cn(
                                        'inline-flex h-5 items-center rounded-full px-1.5 font-mono text-[10px] font-medium',
                                        tag.accessMode === 'rw'
                                          ? 'bg-brand-soft text-brand-soft-foreground'
                                          : 'bg-subtle text-ink-secondary',
                                      )}
                                    >
                                      {tag.accessMode}
                                    </span>
                                  </div>
                                </td>
                                <td className="whitespace-nowrap px-2.5 py-3">
                                  <p
                                    className={cn(
                                      'text-[13px] font-semibold tabular-nums',
                                      tag.dataType === 'boolean' && liveValue === true
                                        ? 'text-success'
                                        : liveValue === null
                                          ? 'text-ink-muted'
                                          : 'text-ink',
                                    )}
                                  >
                                    {formatTagValueText(liveValue, tag.dataType)}
                                    {liveValue !== null && tag.unit ? (
                                      <span className="ml-1 text-[11px] font-normal text-ink-secondary">
                                        {tag.unit}
                                      </span>
                                    ) : null}
                                  </p>
                                  <p className="mt-0.5 text-[11px] text-ink-muted">
                                    {formatRelativeTime(live?.ts ?? null)}
                                  </p>
                                </td>
                                <td className="px-2.5 py-3">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {showInlineControl ? (
                                      <InlineTagControl
                                        tag={tag}
                                        liveValue={liveValue}
                                        isPending={isTagDispatching}
                                        onDispatch={(tagId, value) =>
                                          dispatchCommandMutation.mutate({ tagId, value })
                                        }
                                        onValidationError={(message) => setCommandError(message)}
                                      />
                                    ) : null}
                                    <button
                                      type="button"
                                      aria-pressed={isSelected}
                                      onClick={() => setSelectedTagId(tag.id)}
                                      className={cn(
                                        'inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                        isSelected
                                          ? 'bg-brand-soft text-brand-soft-foreground'
                                          : showInlineControl
                                            ? 'text-ink-secondary hover:bg-subtle hover:text-ink'
                                            : 'border border-line bg-surface text-ink-secondary hover:bg-subtle hover:text-ink',
                                      )}
                                    >
                                      <TrendingUp aria-hidden="true" className="size-3.5" />
                                      {isSelected ? '当前查看' : '查看历史'}
                                    </button>
                                  </div>
                                </td>
                                {canManage ? (
                                  <td className="whitespace-nowrap px-3.5 py-3">
                                    <div className="flex items-center justify-end gap-1">
                                      <button
                                        type="button"
                                        aria-label={`编辑 ${tag.name}`}
                                        onClick={() => {
                                          editTagMutation.reset();
                                          setEditingTag(tag);
                                        }}
                                        className="inline-flex size-7 items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                      >
                                        <Pencil aria-hidden="true" className="size-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`删除 ${tag.name}`}
                                        onClick={() => {
                                          deleteTagMutation.reset();
                                          setDeletingTag(tag);
                                        }}
                                        className="inline-flex size-7 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-danger-soft hover:text-danger-soft-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                      >
                                        <Trash2 aria-hidden="true" className="size-3.5" />
                                      </button>
                                    </div>
                                  </td>
                                ) : null}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                <RecentCommandsCard
                  commands={commandsQuery.data?.commands ?? []}
                  isLoading={commandsQuery.isLoading}
                  isError={commandsQuery.isError}
                  errorMessage={commandsQuery.error?.message}
                />
              </div>

              {selectedTag ? (
                <aside
                  aria-label="历史 Telemetry 面板"
                  className="space-y-4 rounded-xl border border-line bg-surface p-5 self-start"
                >
                  <div>
                    <p className="text-[11px] font-medium text-brand-soft-foreground">
                      历史 Telemetry · TimescaleDB
                    </p>
                    <div className="mt-1 flex items-baseline justify-between gap-3">
                      <h2 className="truncate text-base font-semibold text-ink">
                        {selectedTag.name}
                      </h2>
                      <p className="shrink-0 text-xl font-semibold tabular-nums text-ink">
                        {formatTagValueText(selectedLatest?.value ?? null, selectedTag.dataType)}
                        {selectedLatest?.value !== null &&
                        selectedLatest?.value !== undefined &&
                        selectedTag.unit ? (
                          <span className="ml-0.5 text-xs font-normal text-ink-secondary">
                            {selectedTag.unit}
                          </span>
                        ) : null}
                      </p>
                    </div>
                    <p className="mt-0.5 text-[11px] text-ink-muted">
                      <span className="font-mono">{selectedTag.key}</span> ·{' '}
                      {selectedTag.accessMode === 'rw' ? '读写' : '只读'}
                      {selectedTag.unit ? ` · 单位 ${selectedTag.unit}` : ''}
                      {formatRangeHint(selectedTag) ? ` · ${formatRangeHint(selectedTag)}` : ''}
                    </p>
                  </div>

                  <div
                    role="tablist"
                    aria-label="时间范围"
                    className="grid grid-cols-4 gap-1 rounded-lg bg-subtle p-1"
                  >
                    {telemetryRanges.map((item) => {
                      const active = item === range;
                      return (
                        <button
                          key={item}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setRange(item)}
                          className={cn(
                            'rounded-md py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            active
                              ? 'bg-surface text-ink shadow-sm'
                              : 'text-ink-secondary hover:text-ink',
                          )}
                        >
                          {item}
                        </button>
                      );
                    })}
                  </div>

                  {historyQuery.isError ? (
                    <div
                      role="alert"
                      className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-4 text-center text-xs text-danger-soft-foreground"
                    >
                      {historyQuery.error.message}
                    </div>
                  ) : historyQuery.isLoading && !history ? (
                    <div className="py-10 text-center text-xs text-ink-muted">
                      正在加载历史数据…
                    </div>
                  ) : (
                    <>
                      {selectedTag.dataType === 'number' ? (
                        <>
                          <TelemetrySparkline
                            tagName={selectedTag.name}
                            samples={history?.samples ?? []}
                          />
                          <div className="grid grid-cols-3 gap-2.5">
                            <div className="rounded-lg bg-subtle/70 px-3 py-2.5 text-center">
                              <p className="text-[11px] text-ink-muted">最小值</p>
                              <p className="mt-1 text-sm font-semibold tabular-nums text-ink">
                                {formatStatValue(history?.stats.min ?? null)}
                              </p>
                            </div>
                            <div className="rounded-lg bg-subtle/70 px-3 py-2.5 text-center">
                              <p className="text-[11px] text-ink-muted">平均值</p>
                              <p className="mt-1 text-sm font-semibold tabular-nums text-ink">
                                {formatStatValue(history?.stats.avg ?? null)}
                              </p>
                            </div>
                            <div className="rounded-lg bg-subtle/70 px-3 py-2.5 text-center">
                              <p className="text-[11px] text-ink-muted">最大值</p>
                              <p className="mt-1 text-sm font-semibold tabular-nums text-ink">
                                {formatStatValue(history?.stats.max ?? null)}
                              </p>
                            </div>
                          </div>
                        </>
                      ) : null}

                      <div>
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <h3 className="text-xs font-semibold text-ink">最近采样记录</h3>
                          {(history?.samples.length ?? 0) > 20 ? (
                            <span className="text-[11px] text-ink-muted">仅显示最近 20 条</span>
                          ) : null}
                        </div>
                        {(history?.samples.length ?? 0) === 0 ? (
                          <div className="rounded-lg border border-line bg-canvas px-4 py-6 text-center text-xs text-ink-muted">
                            暂无采样记录
                          </div>
                        ) : (
                          <div className="max-h-[260px] overflow-y-auto rounded-lg border border-line">
                            <table className="w-full border-collapse text-left text-xs">
                              <thead className="sticky top-0 bg-subtle/90 text-ink-secondary backdrop-blur-sm">
                                <tr className="border-b border-line">
                                  <th className="px-3 py-2 font-medium">采样时间</th>
                                  <th className="px-3 py-2 text-right font-medium">
                                    {selectedTag.unit ? `数值 (${selectedTag.unit})` : '数值'}
                                  </th>
                                  <th className="px-3 py-2 text-right font-medium">质量</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-line">
                                {(history?.samples ?? []).slice(0, 20).map((sample) => (
                                  <tr key={sample.ts} className="hover:bg-subtle/30">
                                    <td className="px-3 py-2 tabular-nums text-ink-secondary">
                                      {formatTime(sample.ts)}
                                    </td>
                                    <td className="px-3 py-2 text-right font-medium tabular-nums text-ink">
                                      {formatTagValueText(sample.value, selectedTag.dataType)}
                                    </td>
                                    <td className="px-3 py-2 text-right">
                                      <QualityBadge quality={sample.quality} />
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </aside>
              ) : null}
            </div>
          </>
        )}
      </div>

      {createTagOpen ? (
        <TagFormModal
          mode="create"
          isPending={createTagMutation.isPending}
          error={createTagMutation.error?.message ?? null}
          onClose={() => setCreateTagOpen(false)}
          onSubmit={(input) => createTagMutation.mutate(input)}
        />
      ) : null}

      {editingTag ? (
        <TagFormModal
          mode="edit"
          initialTag={editingTag}
          isPending={editTagMutation.isPending}
          error={editTagMutation.error?.message ?? null}
          onClose={() => setEditingTag(null)}
          onSubmit={(input) => editTagMutation.mutate({ tagId: editingTag.id, input })}
        />
      ) : null}

      {deletingTag ? (
        <DeleteTagDialog
          tag={deletingTag}
          isPending={deleteTagMutation.isPending}
          error={deleteTagMutation.error?.message ?? null}
          onClose={() => setDeletingTag(null)}
          onConfirm={() => deleteTagMutation.mutate(deletingTag.id)}
        />
      ) : null}
    </div>
  );
}
