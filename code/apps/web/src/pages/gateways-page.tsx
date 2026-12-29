import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  GatewayConnectionCredentials,
  GatewayStatusFilter,
  GatewaySummary,
} from '@iot-scada/shared';
import {
  Activity,
  ChevronDown,
  Cpu,
  Plus,
  Router,
  Search,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CreateGatewayModal,
  CredentialsDialog,
  DeleteGatewayDialog,
  EditGatewayModal,
  RotateGatewayDialog,
} from '@/components/gateway-dialogs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InfoTooltip } from '@/components/ui/info-tooltip';
import { Input } from '@/components/ui/input';
import { fetchMe, meQueryKey } from '@/lib/api';
import { formatLastSeen } from '@/lib/format';
import {
  createGateway,
  deleteGateway,
  fetchGateways,
  gatewayListQueryKey,
  gatewaysQueryKey,
  rotateGatewayPassword,
  updateGateway,
} from '@/lib/gateways-api';
import { cn } from '@/lib/utils';

const POLL_INTERVAL_MS = 3_000;

interface IssuedCredentialsState {
  mode: 'create' | 'rotate';
  gateway: GatewaySummary;
  credentials: GatewayConnectionCredentials;
}

export function GatewaysPage() {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState<GatewayStatusFilter>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [editingGateway, setEditingGateway] = useState<GatewaySummary | null>(null);
  const [rotatingGateway, setRotatingGateway] = useState<GatewaySummary | null>(null);
  const [deletingGateway, setDeletingGateway] = useState<GatewaySummary | null>(null);
  const [issuedCredentials, setIssuedCredentials] = useState<IssuedCredentialsState | null>(null);

  const meQuery = useQuery({
    queryKey: meQueryKey,
    queryFn: fetchMe,
  });

  const workspaceId = meQuery.data?.workspace.id ?? '';
  const role = meQuery.data?.workspace.role;
  const canManage = role === 'Owner' || role === 'Editor';

  const trimmedSearch = searchInput.trim();
  const listQuery = useQuery({
    queryKey: gatewayListQueryKey(workspaceId, { q: trimmedSearch, status: statusFilter }),
    queryFn: () => fetchGateways(workspaceId, { q: trimmedSearch, status: statusFilter }),
    enabled: workspaceId.length > 0,
    refetchInterval: POLL_INTERVAL_MS,
    placeholderData: (previous) => previous,
  });

  const invalidateGateways = () =>
    queryClient.invalidateQueries({ queryKey: gatewaysQueryKey(workspaceId) });

  const createMutation = useMutation({
    mutationFn: (input: { name: string; description: string | null }) =>
      createGateway(workspaceId, input),
    onSuccess: (result) => {
      setCreateOpen(false);
      setIssuedCredentials({
        mode: 'create',
        gateway: result.gateway,
        credentials: result.credentials,
      });
      void invalidateGateways();
    },
  });

  const editMutation = useMutation({
    mutationFn: ({
      gatewayId,
      input,
    }: {
      gatewayId: string;
      input: { name: string; description: string | null };
    }) => updateGateway(workspaceId, gatewayId, input),
    onSuccess: () => {
      setEditingGateway(null);
      void invalidateGateways();
    },
  });

  const rotateMutation = useMutation({
    mutationFn: (gatewayId: string) => rotateGatewayPassword(workspaceId, gatewayId),
    onSuccess: (result) => {
      setRotatingGateway(null);
      setIssuedCredentials({
        mode: 'rotate',
        gateway: result.gateway,
        credentials: result.credentials,
      });
      void invalidateGateways();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (gatewayId: string) => deleteGateway(workspaceId, gatewayId),
    onSuccess: () => {
      setDeletingGateway(null);
      void invalidateGateways();
    },
  });

  const gateways = listQuery.data?.gateways ?? [];
  const summary = listQuery.data?.summary ?? {
    gatewayOnline: 0,
    gatewayTotal: 0,
    deviceTotal: 0,
    tagTotal: 0,
  };

  return (
    <div className="mx-auto max-w-[1160px] space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="flex items-center gap-3.5 rounded-xl border border-line bg-surface p-4">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-success/15 text-success">
            <Wifi aria-hidden="true" className="size-5" />
          </div>
          <div>
            <p className="text-xs text-ink-secondary">在线 Gateway</p>
            <p className="mt-0.5 text-xl font-semibold tabular-nums text-ink">
              {summary.gatewayOnline} / {summary.gatewayTotal}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-xl border border-line bg-surface p-4">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand-soft-foreground">
            <Cpu aria-hidden="true" className="size-5" />
          </div>
          <div>
            <p className="text-xs text-ink-secondary">已接入 Device</p>
            <p className="mt-0.5 text-xl font-semibold tabular-nums text-ink">
              {summary.deviceTotal}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-xl border border-line bg-surface p-4">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand-soft-foreground">
            <Activity aria-hidden="true" className="size-5" />
          </div>
          <div>
            <p className="text-xs text-ink-secondary">已注册 Tag 点位</p>
            <p className="mt-0.5 text-xl font-semibold tabular-nums text-ink">{summary.tagTotal}</p>
          </div>
        </div>
      </div>

      <section className="overflow-hidden rounded-xl border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-semibold text-ink">
              Gateway 列表 ({summary.gatewayTotal})
            </h2>
            <InfoTooltip
              label="Gateway 隔离说明"
              content="每台 Gateway 通过 Mosquitto Dynamic Security 严格隔离在专属 iot/v1/{workspaceId}/{gatewayId}/... Topic 命名空间下，禁止跨 Workspace 访问。"
            />
          </div>
          {canManage ? (
            <Button
              type="button"
              size="sm"
              className="gap-1.5"
              onClick={() => {
                createMutation.reset();
                setCreateOpen(true);
              }}
            >
              <Plus aria-hidden="true" className="size-4" />
              新建 Gateway
            </Button>
          ) : null}
        </div>

        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 px-5 pb-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-64">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
              />
              <Input
                aria-label="搜索网关"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="搜索网关名称或 Username..."
                className="h-9 pl-8 text-xs"
              />
            </div>

            <div className="relative">
              <select
                aria-label="状态筛选"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as GatewayStatusFilter)}
                className="block h-9 appearance-none rounded-md border border-line bg-surface pl-3 pr-8 text-xs font-medium leading-9 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="all">状态：全部</option>
                <option value="online">状态：在线</option>
                <option value="offline">状态：离线</option>
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted"
              />
            </div>
          </div>

          <span className="text-xs text-ink-muted">状态每 3 秒自动刷新</span>
        </div>

        {listQuery.isError ? (
          <div
            role="alert"
            className="border-t border-line px-5 py-10 text-center text-sm text-danger"
          >
            {listQuery.error.message}
          </div>
        ) : meQuery.isLoading || listQuery.isLoading ? (
          <div className="border-t border-line px-5 py-12 text-center text-sm text-ink-muted">
            正在加载 Gateway 列表…
          </div>
        ) : gateways.length === 0 ? (
          <div className="flex flex-col items-center justify-center border-t border-line px-5 py-14 text-center">
            <div className="flex size-12 items-center justify-center rounded-xl bg-subtle text-ink-muted">
              <Router aria-hidden="true" className="size-6" />
            </div>
            <p className="mt-3 text-sm font-medium text-ink">
              {trimmedSearch || statusFilter !== 'all' ? '未找到匹配的 Gateway' : '暂无 Gateway'}
            </p>
            <p className="mt-1 text-xs text-ink-secondary">
              {trimmedSearch || statusFilter !== 'all'
                ? '请调整搜索关键词或在线状态筛选条件。'
                : '创建 Gateway 后即可获取专属 MQTT 凭证与隔离 Topic。'}
            </p>
            {canManage && !trimmedSearch && statusFilter === 'all' ? (
              <Button
                type="button"
                size="sm"
                className="mt-4 gap-1.5"
                onClick={() => {
                  createMutation.reset();
                  setCreateOpen(true);
                }}
              >
                <Plus aria-hidden="true" className="size-4" />
                新建 Gateway
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-line bg-subtle/60 text-ink-secondary">
                  <th className="px-5 py-2.5 font-medium">Gateway / Username</th>
                  <th className="px-4 py-2.5 font-medium">在线状态</th>
                  <th className="px-4 py-2.5 font-medium">Device</th>
                  <th className="px-4 py-2.5 font-medium">最近上报</th>
                  <th className="px-5 py-2.5 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {gateways.map((gateway) => {
                  const needsRotation =
                    gateway.credentialState === 'needs_rotation' ||
                    gateway.aclSyncStatus === 'needs_rotation';
                  return (
                    <tr key={gateway.id} className="transition-colors hover:bg-subtle/40">
                      <td className="px-5 py-3.5">
                        <div className="flex items-start gap-3">
                          <div
                            className={cn(
                              'flex size-9 shrink-0 items-center justify-center rounded-lg',
                              gateway.online
                                ? 'bg-brand-soft text-brand-soft-foreground'
                                : 'bg-subtle text-ink-muted',
                            )}
                          >
                            {gateway.online ? (
                              <Router aria-hidden="true" className="size-4" />
                            ) : (
                              <WifiOff aria-hidden="true" className="size-4" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <Link
                                to={`/gateways/${gateway.id}`}
                                className="truncate text-[13px] font-medium text-ink transition-colors hover:text-brand-soft-foreground"
                              >
                                {gateway.name}
                              </Link>
                              {gateway.isDemo ? (
                                <Badge className="px-2 py-0 text-[10px]">演示</Badge>
                              ) : null}
                            </div>
                            <p className="mt-0.5 font-mono text-[11px] text-ink-muted">
                              {gateway.mqttUsername}
                            </p>
                            {needsRotation ? (
                              <p className="mt-0.5 text-[11px] font-medium text-warning">
                                需轮换密码以恢复连接
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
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
                      </td>
                      <td className="px-4 py-3.5 tabular-nums text-ink">
                        {gateway.deviceCount} 台
                      </td>
                      <td className="px-4 py-3.5 tabular-nums text-ink-secondary">
                        {formatLastSeen(gateway.lastSeenAt)}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-2">
                          <Link
                            to={`/gateways/${gateway.id}`}
                            className="inline-flex h-7 items-center rounded-md bg-brand-soft px-2.5 text-xs font-medium text-brand-soft-foreground transition-colors hover:bg-brand-soft/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            详情
                          </Link>
                          {canManage ? (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 px-2.5 text-xs"
                                onClick={() => {
                                  editMutation.reset();
                                  setEditingGateway(gateway);
                                }}
                              >
                                编辑
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 px-2.5 text-xs"
                                onClick={() => {
                                  rotateMutation.reset();
                                  setRotatingGateway(gateway);
                                }}
                              >
                                轮换
                              </Button>
                              <button
                                type="button"
                                aria-label={`删除 ${gateway.name}`}
                                onClick={() => {
                                  deleteMutation.reset();
                                  setDeletingGateway(gateway);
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
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t border-line px-5 py-3 text-xs text-ink-muted">
          共 {gateways.length} 条 Gateway
        </div>
      </section>

      {createOpen ? (
        <CreateGatewayModal
          isPending={createMutation.isPending}
          error={createMutation.error?.message ?? null}
          onClose={() => setCreateOpen(false)}
          onSubmit={(input) => createMutation.mutate(input)}
        />
      ) : null}

      {editingGateway ? (
        <EditGatewayModal
          gateway={editingGateway}
          isPending={editMutation.isPending}
          error={editMutation.error?.message ?? null}
          onClose={() => setEditingGateway(null)}
          onSubmit={(input) => editMutation.mutate({ gatewayId: editingGateway.id, input })}
        />
      ) : null}

      {rotatingGateway ? (
        <RotateGatewayDialog
          gateway={rotatingGateway}
          isPending={rotateMutation.isPending}
          error={rotateMutation.error?.message ?? null}
          onClose={() => setRotatingGateway(null)}
          onConfirm={() => rotateMutation.mutate(rotatingGateway.id)}
        />
      ) : null}

      {deletingGateway ? (
        <DeleteGatewayDialog
          gateway={deletingGateway}
          isPending={deleteMutation.isPending}
          error={deleteMutation.error?.message ?? null}
          onClose={() => setDeletingGateway(null)}
          onConfirm={() => deleteMutation.mutate(deletingGateway.id)}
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
    </div>
  );
}
