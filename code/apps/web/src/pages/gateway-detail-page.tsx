import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  DeviceSummary,
  GatewayAclSyncStatus,
  GatewayConnectionCredentials,
  GatewaySummary,
} from '@iot-scada/shared';
import { Activity, Check, Copy, Cpu, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  CreateDeviceModal,
  DeleteDeviceDialog,
  EditDeviceModal,
} from '@/components/device-dialogs';
import {
  CredentialsDialog,
  DeleteGatewayDialog,
  EditGatewayModal,
  RotateGatewayDialog,
} from '@/components/gateway-dialogs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InfoTooltip } from '@/components/ui/info-tooltip';
import { fetchMe, meQueryKey } from '@/lib/api';
import { copyToClipboard } from '@/lib/clipboard';
import {
  createDevice,
  deleteDevice,
  fetchGatewayDetail,
  gatewayDetailQueryKey,
  updateDevice,
} from '@/lib/devices-api';
import { formatDateTime, formatLastSeen, formatTime } from '@/lib/format';
import {
  deleteGateway,
  gatewaysQueryKey,
  rotateGatewayPassword,
  updateGateway,
} from '@/lib/gateways-api';
import { cn } from '@/lib/utils';

const POLL_INTERVAL_MS = 3_000;

interface IssuedCredentialsState {
  mode: 'rotate';
  gateway: GatewaySummary;
  credentials: GatewayConnectionCredentials;
}

const ACL_STATUS_META: Record<GatewayAclSyncStatus, { label: string; className: string }> = {
  synced: {
    label: 'ACL 已同步',
    className: 'bg-success/15 text-success',
  },
  pending: {
    label: 'ACL 待同步',
    className: 'bg-subtle text-ink-secondary',
  },
  needs_rotation: {
    label: '需轮换密码',
    className: 'bg-warning/15 text-warning',
  },
  error: {
    label: 'ACL 异常',
    className: 'bg-danger-soft text-danger-soft-foreground',
  },
};

function formatStatusChange(gateway: GatewaySummary): string {
  if (!gateway.statusChangedAt) {
    return '暂无状态记录';
  }
  const date = new Date(gateway.statusChangedAt);
  const formatted = `${formatDateTime(date)}:${String(date.getSeconds()).padStart(2, '0')}`;
  return gateway.online ? `上线于 ${formatted}` : `离线于 ${formatted}`;
}

export function GatewayDetailPage() {
  const { gatewayId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [editingGateway, setEditingGateway] = useState(false);
  const [rotatingGateway, setRotatingGateway] = useState(false);
  const [deletingGateway, setDeletingGateway] = useState(false);
  const [issuedCredentials, setIssuedCredentials] = useState<IssuedCredentialsState | null>(null);
  const [createDeviceOpen, setCreateDeviceOpen] = useState(false);
  const [editingDevice, setEditingDevice] = useState<DeviceSummary | null>(null);
  const [deletingDevice, setDeletingDevice] = useState<DeviceSummary | null>(null);

  const meQuery = useQuery({
    queryKey: meQueryKey,
    queryFn: fetchMe,
  });

  const workspaceId = meQuery.data?.workspace.id ?? '';
  const role = meQuery.data?.workspace.role;
  const canManage = role === 'Owner' || role === 'Editor';

  const detailQuery = useQuery({
    queryKey: gatewayDetailQueryKey(workspaceId, gatewayId),
    queryFn: () => fetchGatewayDetail(workspaceId, gatewayId),
    enabled: workspaceId.length > 0 && gatewayId.length > 0,
    refetchInterval: POLL_INTERVAL_MS,
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: gatewaysQueryKey(workspaceId) });
    void queryClient.invalidateQueries({
      queryKey: gatewayDetailQueryKey(workspaceId, gatewayId),
    });
  };

  const editGatewayMutation = useMutation({
    mutationFn: (input: { name: string; description: string | null }) =>
      updateGateway(workspaceId, gatewayId, input),
    onSuccess: () => {
      setEditingGateway(false);
      invalidateAll();
    },
  });

  const rotateGatewayMutation = useMutation({
    mutationFn: () => rotateGatewayPassword(workspaceId, gatewayId),
    onSuccess: (result) => {
      setRotatingGateway(false);
      setIssuedCredentials({
        mode: 'rotate',
        gateway: result.gateway,
        credentials: result.credentials,
      });
      invalidateAll();
    },
  });

  const deleteGatewayMutation = useMutation({
    mutationFn: () => deleteGateway(workspaceId, gatewayId),
    onSuccess: () => {
      setDeletingGateway(false);
      void queryClient.invalidateQueries({ queryKey: gatewaysQueryKey(workspaceId) });
      navigate('/gateways', { replace: true });
    },
  });

  const createDeviceMutation = useMutation({
    mutationFn: (input: { name: string; key: string; description: string | null }) =>
      createDevice(workspaceId, gatewayId, input),
    onSuccess: () => {
      setCreateDeviceOpen(false);
      invalidateAll();
    },
  });

  const editDeviceMutation = useMutation({
    mutationFn: ({
      deviceId,
      input,
    }: {
      deviceId: string;
      input: { name: string; key: string; description: string | null };
    }) => updateDevice(workspaceId, gatewayId, deviceId, input),
    onSuccess: () => {
      setEditingDevice(null);
      invalidateAll();
    },
  });

  const deleteDeviceMutation = useMutation({
    mutationFn: (deviceId: string) => deleteDevice(workspaceId, gatewayId, deviceId),
    onSuccess: () => {
      setDeletingDevice(null);
      invalidateAll();
    },
  });

  const handleCopy = async (key: string, value: string) => {
    try {
      await copyToClipboard(value);
      setCopiedKey(key);
      setCopyError(null);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1800);
    } catch {
      setCopyError('复制失败，请手动选中文本复制。');
    }
  };

  const renderCopyIcon = (key: string) =>
    copiedKey === key ? (
      <Check aria-hidden="true" className="size-3.5 text-success" />
    ) : (
      <Copy aria-hidden="true" className="size-3.5" />
    );

  const detail = detailQuery.data;
  const gateway = detail?.gateway;
  const devices = detail?.devices ?? [];
  const aclMeta = gateway ? ACL_STATUS_META[gateway.aclSyncStatus] : ACL_STATUS_META.pending;
  const sampleJson = detail ? JSON.stringify(detail.samplePayload) : '';
  const usernameDisplay = gateway
    ? gateway.mqttUsername === gateway.mqttClientId
      ? gateway.mqttUsername
      : `${gateway.mqttUsername} / ${gateway.mqttClientId}`
    : '';

  const topicRows = gateway
    ? ([
        {
          key: 'telemetry',
          method: 'PUB',
          badgeClass: 'bg-success/15 text-success',
          topic: gateway.topics.telemetry,
          ariaLabel: '复制 telemetry Topic',
        },
        {
          key: 'status',
          method: 'PUB',
          badgeClass: 'bg-warning/15 text-warning',
          topic: gateway.topics.status,
          ariaLabel: '复制 status Topic',
        },
        {
          key: 'cmd',
          method: 'SUB',
          badgeClass: 'bg-brand-soft text-brand-soft-foreground',
          topic: gateway.topics.cmd,
          ariaLabel: '复制 cmd Topic',
        },
        {
          key: 'cmdAck',
          method: 'PUB',
          badgeClass: 'bg-subtle text-ink-secondary',
          topic: gateway.topics.cmdAck,
          ariaLabel: '复制 cmd/ack Topic',
        },
      ] as const)
    : [];

  return (
    <div className="space-y-5">
      <div className="-mx-6 -mt-6 flex h-[52px] items-center border-b border-line bg-surface px-6">
        <nav aria-label="面包屑" className="flex items-center gap-2 text-xs">
          <Link
            to="/gateways"
            className="text-ink-secondary transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            设备接入
          </Link>
          <span aria-hidden="true" className="text-ink-muted">
            /
          </span>
          <span className="truncate font-medium text-ink">
            {gateway ? gateway.name : 'Gateway 详情'}
          </span>
        </nav>
      </div>

      <div className="mx-auto max-w-[1160px] space-y-5">
        {detailQuery.isError ? (
          <div
            role="alert"
            className="rounded-xl border border-danger/30 bg-danger-soft px-6 py-10 text-center text-sm text-danger-soft-foreground"
          >
            {detailQuery.error.message}
          </div>
        ) : meQuery.isLoading || detailQuery.isLoading || !detail || !gateway ? (
          <div className="rounded-xl border border-line bg-surface px-6 py-14 text-center text-sm text-ink-muted">
            正在加载 Gateway 详情…
          </div>
        ) : (
          <>
            <header className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-2xl font-semibold tracking-tight text-ink">{gateway.name}</h1>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium',
                      gateway.online
                        ? 'bg-success/15 text-success'
                        : 'bg-subtle text-ink-secondary',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'size-1.5 rounded-full',
                        gateway.online ? 'bg-success' : 'bg-ink-muted',
                      )}
                    />
                    {gateway.online ? '在线' : '离线'}
                  </span>
                  {gateway.isDemo ? <Badge>演示网关</Badge> : null}
                  {gateway.credentialState === 'needs_rotation' ? (
                    <span className="inline-flex items-center rounded-full bg-warning/15 px-2.5 py-0.5 text-[11px] font-medium text-warning">
                      需轮换密码
                    </span>
                  ) : null}
                </div>
                {gateway.description ? (
                  <p className="mt-1.5 text-sm text-ink-secondary">{gateway.description}</p>
                ) : null}
              </div>

              {canManage ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => {
                      editGatewayMutation.reset();
                      setEditingGateway(true);
                    }}
                  >
                    <Pencil aria-hidden="true" className="size-3.5" />
                    编辑信息
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => {
                      rotateGatewayMutation.reset();
                      setRotatingGateway(true);
                    }}
                  >
                    <RefreshCw aria-hidden="true" className="size-3.5" />
                    轮换密码
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5 border-danger/30 bg-danger-soft text-danger-soft-foreground hover:bg-danger/20"
                    onClick={() => {
                      deleteGatewayMutation.reset();
                      setDeletingGateway(true);
                    }}
                  >
                    <Trash2 aria-hidden="true" className="size-3.5" />
                    删除 Gateway
                  </Button>
                </div>
              ) : null}
            </header>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section className="rounded-xl border border-line bg-surface p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-ink">连接与状态摘要</h2>
                  <span
                    className={cn(
                      'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium',
                      aclMeta.className,
                    )}
                  >
                    {aclMeta.label}
                  </span>
                </div>

                <dl className="mt-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-4">
                    <dt className="shrink-0 whitespace-nowrap text-ink-secondary">
                      Username / Client ID
                    </dt>
                    <dd className="truncate font-mono font-medium text-ink">{usernameDisplay}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <dt className="shrink-0 whitespace-nowrap text-ink-secondary">Broker 地址</dt>
                    <dd className="truncate font-mono font-medium text-ink">
                      {detail.broker.host}:{detail.broker.port} (MQTT 3.1.1 / 5.0)
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <dt className="shrink-0 whitespace-nowrap text-ink-secondary">
                      最近状态变更 (LWT)
                    </dt>
                    <dd className="truncate tabular-nums font-medium text-ink">
                      {formatStatusChange(gateway)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <dt className="shrink-0 whitespace-nowrap text-ink-secondary">最近遥测上报</dt>
                    <dd className="truncate tabular-nums font-medium text-ink">
                      {gateway.lastSeenAt
                        ? `${formatLastSeen(gateway.lastSeenAt)}（周期 2–3s）`
                        : '从未上报'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <dt className="shrink-0 whitespace-nowrap text-ink-secondary">ACL 角色</dt>
                    <dd className="truncate font-mono font-medium text-ink">
                      {detail.aclRoleName}
                    </dd>
                  </div>
                </dl>
              </section>

              <section className="rounded-xl border border-line bg-surface p-5">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-sm font-semibold text-ink">标准 MQTT Topic 契约</h2>
                  <InfoTooltip
                    label="Topic 契约说明"
                    content="Gateway 仅被允许发布 telemetry / status / cmd/ack 并订阅自身 cmd Topic；所有 Topic 均按 workspaceId 与 gatewayId 双向默认拒绝隔离。"
                  />
                </div>

                <ul className="mt-4 space-y-2">
                  {topicRows.map((row) => (
                    <li key={row.key} className="flex items-center gap-2.5">
                      <span
                        className={cn(
                          'inline-flex w-10 shrink-0 items-center justify-center rounded-full py-0.5 text-[10px] font-semibold',
                          row.badgeClass,
                        )}
                      >
                        {row.method}
                      </span>
                      <code
                        title={row.topic}
                        className="min-w-0 flex-1 break-all font-mono text-[11px] leading-snug text-ink"
                      >
                        {row.topic}
                      </code>
                      <button
                        type="button"
                        aria-label={row.ariaLabel}
                        onClick={() => void handleCopy(`topic-${row.key}`, row.topic)}
                        className="shrink-0 rounded p-1 text-ink-secondary transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {renderCopyIcon(`topic-${row.key}`)}
                      </button>
                    </li>
                  ))}
                </ul>

                <div className="mt-3.5 flex items-center justify-between gap-2 rounded-lg bg-subtle px-3 py-2">
                  <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-secondary">
                    <span className="font-sans text-ink-secondary">遥测示例：</span>
                    {sampleJson}
                  </code>
                  <button
                    type="button"
                    aria-label="复制遥测示例载荷"
                    onClick={() => void handleCopy('sample-payload', sampleJson)}
                    className="shrink-0 rounded p-1 text-ink-secondary transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {renderCopyIcon('sample-payload')}
                  </button>
                </div>

                {copyError ? (
                  <p role="alert" className="mt-2 text-xs text-danger">
                    {copyError}
                  </p>
                ) : null}
              </section>
            </div>

            <section className="overflow-hidden rounded-xl border border-line bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-sm font-semibold text-ink">
                    下属 Device（{devices.length}）
                  </h2>
                  <InfoTooltip
                    label="Device 与 Tag 命名空间说明"
                    content="Device Key 在同一 Gateway 内唯一；Tag Key 在同一 Gateway 的扁平遥测载荷命名空间内全局唯一。"
                  />
                </div>
                {canManage ? (
                  <Button
                    type="button"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => {
                      createDeviceMutation.reset();
                      setCreateDeviceOpen(true);
                    }}
                  >
                    <Plus aria-hidden="true" className="size-4" />
                    新建 Device
                  </Button>
                ) : null}
              </div>

              {devices.length === 0 ? (
                <div className="flex flex-col items-center justify-center border-t border-line px-5 py-14 text-center">
                  <div className="flex size-12 items-center justify-center rounded-xl bg-subtle text-ink-muted">
                    <Cpu aria-hidden="true" className="size-6" />
                  </div>
                  <p className="mt-3 text-sm font-medium text-ink">暂无 Device</p>
                  <p className="mt-1 text-xs text-ink-secondary">
                    添加逻辑设备后即可注册遥测与控制 Tag 点位。
                  </p>
                  {canManage ? (
                    <Button
                      type="button"
                      size="sm"
                      className="mt-4 gap-1.5"
                      onClick={() => {
                        createDeviceMutation.reset();
                        setCreateDeviceOpen(true);
                      }}
                    >
                      <Plus aria-hidden="true" className="size-4" />
                      新建 Device
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div className="overflow-x-auto border-t border-line">
                  <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-line bg-subtle/60 text-ink-secondary">
                        <th className="whitespace-nowrap px-5 py-2.5 font-medium">
                          Device 名称 / Key
                        </th>
                        <th className="px-4 py-2.5 font-medium">工艺说明</th>
                        <th className="whitespace-nowrap px-4 py-2.5 font-medium">Tag 总数</th>
                        <th className="whitespace-nowrap px-4 py-2.5 font-medium">可写点位</th>
                        <th className="whitespace-nowrap px-4 py-2.5 font-medium">最近上报</th>
                        <th className="whitespace-nowrap px-5 py-2.5 text-right font-medium">
                          操作
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {devices.map((device) => (
                        <tr key={device.id} className="transition-colors hover:bg-subtle/40">
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-3">
                              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand-soft-foreground">
                                <Activity aria-hidden="true" className="size-4" />
                              </div>
                              <div className="min-w-0">
                                <Link
                                  to={`/gateways/${gateway.id}/devices/${device.id}`}
                                  className="block truncate text-[13px] font-medium text-ink transition-colors hover:text-brand-soft-foreground"
                                >
                                  {device.name}
                                </Link>
                                <p className="mt-0.5 truncate font-mono text-[11px] text-ink-muted">
                                  {device.key}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-ink-secondary">
                            {device.description ?? '—'}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 tabular-nums font-medium text-ink">
                            {device.tagCount} 个
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <span
                              className={cn(
                                'inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums',
                                device.writableTagCount > 0
                                  ? 'bg-brand-soft text-brand-soft-foreground'
                                  : 'bg-subtle text-ink-secondary',
                              )}
                            >
                              {device.writableTagCount > 0
                                ? `${device.writableTagCount} 个 (rw)`
                                : '0 个 (ro)'}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-ink-secondary">
                            {device.lastReportedAt
                              ? `${formatLastSeen(device.lastReportedAt)}`
                              : `暂无上报 · ${formatTime(device.updatedAt)}`}
                          </td>
                          <td className="whitespace-nowrap px-5 py-3.5">
                            <div className="flex items-center justify-end gap-2">
                              <Link
                                to={`/gateways/${gateway.id}/devices/${device.id}`}
                                className="inline-flex h-7 items-center whitespace-nowrap rounded-md bg-brand-soft px-2.5 text-xs font-medium text-brand-soft-foreground transition-colors hover:bg-brand-soft/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                管理点位
                              </Link>
                              {canManage ? (
                                <>
                                  <button
                                    type="button"
                                    aria-label={`编辑 ${device.name}`}
                                    onClick={() => {
                                      editDeviceMutation.reset();
                                      setEditingDevice(device);
                                    }}
                                    className="inline-flex size-7 items-center justify-center rounded-md border border-line bg-surface text-ink-secondary transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  >
                                    <Pencil aria-hidden="true" className="size-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`删除 ${device.name}`}
                                    onClick={() => {
                                      deleteDeviceMutation.reset();
                                      setDeletingDevice(device);
                                    }}
                                    className="inline-flex size-7 items-center justify-center rounded-md border border-danger/30 bg-danger-soft text-danger-soft-foreground transition-colors hover:bg-danger/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  >
                                    <Trash2 aria-hidden="true" className="size-3.5" />
                                  </button>
                                </>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {editingGateway && gateway ? (
        <EditGatewayModal
          gateway={gateway}
          isPending={editGatewayMutation.isPending}
          error={editGatewayMutation.error?.message ?? null}
          onClose={() => setEditingGateway(false)}
          onSubmit={(input) => editGatewayMutation.mutate(input)}
        />
      ) : null}

      {rotatingGateway && gateway ? (
        <RotateGatewayDialog
          gateway={gateway}
          isPending={rotateGatewayMutation.isPending}
          error={rotateGatewayMutation.error?.message ?? null}
          onClose={() => setRotatingGateway(false)}
          onConfirm={() => rotateGatewayMutation.mutate()}
        />
      ) : null}

      {deletingGateway && gateway ? (
        <DeleteGatewayDialog
          gateway={gateway}
          isPending={deleteGatewayMutation.isPending}
          error={deleteGatewayMutation.error?.message ?? null}
          onClose={() => setDeletingGateway(false)}
          onConfirm={() => deleteGatewayMutation.mutate()}
        />
      ) : null}

      {issuedCredentials ? (
        <CredentialsDialog
          mode={issuedCredentials.mode}
          gateway={issuedCredentials.gateway}
          credentials={issuedCredentials.credentials}
          onClose={() => setIssuedCredentials(null)}
        />
      ) : null}

      {createDeviceOpen ? (
        <CreateDeviceModal
          isPending={createDeviceMutation.isPending}
          error={createDeviceMutation.error?.message ?? null}
          onClose={() => setCreateDeviceOpen(false)}
          onSubmit={(input) => createDeviceMutation.mutate(input)}
        />
      ) : null}

      {editingDevice ? (
        <EditDeviceModal
          device={editingDevice}
          isPending={editDeviceMutation.isPending}
          error={editDeviceMutation.error?.message ?? null}
          onClose={() => setEditingDevice(null)}
          onSubmit={(input) => editDeviceMutation.mutate({ deviceId: editingDevice.id, input })}
        />
      ) : null}

      {deletingDevice ? (
        <DeleteDeviceDialog
          device={deletingDevice}
          isPending={deleteDeviceMutation.isPending}
          error={deleteDeviceMutation.error?.message ?? null}
          onClose={() => setDeletingDevice(null)}
          onConfirm={() => deleteDeviceMutation.mutate(deletingDevice.id)}
        />
      ) : null}
    </div>
  );
}
