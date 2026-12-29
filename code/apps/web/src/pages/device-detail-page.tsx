import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateTagInput, TagSummary } from '@iot-scada/shared';
import { Pencil, Plus, Tag, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { DeleteTagDialog, TagFormModal } from '@/components/tag-dialogs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InfoTooltip } from '@/components/ui/info-tooltip';
import { fetchMe, meQueryKey } from '@/lib/api';
import {
  createTag,
  deleteTag,
  deviceDetailQueryKey,
  fetchDeviceDetail,
  gatewayDetailQueryKey,
  updateTag,
} from '@/lib/devices-api';
import { gatewaysQueryKey } from '@/lib/gateways-api';
import { cn } from '@/lib/utils';

function formatRange(tag: TagSummary): string {
  if (tag.dataType !== 'number') {
    return '—';
  }
  const hasMin = tag.min !== null && tag.min !== undefined;
  const hasMax = tag.max !== null && tag.max !== undefined;
  if (!hasMin && !hasMax) {
    return '未限制';
  }
  if (hasMin && hasMax) {
    return `${tag.min} ~ ${tag.max}`;
  }
  if (hasMin) {
    return `≥ ${tag.min}`;
  }
  return `≤ ${tag.max}`;
}

export function DeviceDetailPage() {
  const { gatewayId = '', deviceId = '' } = useParams();
  const queryClient = useQueryClient();

  const [createTagOpen, setCreateTagOpen] = useState(false);
  const [editingTag, setEditingTag] = useState<TagSummary | null>(null);
  const [deletingTag, setDeletingTag] = useState<TagSummary | null>(null);

  const meQuery = useQuery({
    queryKey: meQueryKey,
    queryFn: fetchMe,
  });

  const workspaceId = meQuery.data?.workspace.id ?? '';
  const role = meQuery.data?.workspace.role;
  const canManage = role === 'Owner' || role === 'Editor';

  const detailQuery = useQuery({
    queryKey: deviceDetailQueryKey(workspaceId, gatewayId, deviceId),
    queryFn: () => fetchDeviceDetail(workspaceId, gatewayId, deviceId),
    enabled: workspaceId.length > 0 && gatewayId.length > 0 && deviceId.length > 0,
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({
      queryKey: deviceDetailQueryKey(workspaceId, gatewayId, deviceId),
    });
    void queryClient.invalidateQueries({
      queryKey: gatewayDetailQueryKey(workspaceId, gatewayId),
    });
    void queryClient.invalidateQueries({
      queryKey: gatewaysQueryKey(workspaceId),
    });
  };

  const createTagMutation = useMutation({
    mutationFn: (input: CreateTagInput) => createTag(workspaceId, gatewayId, deviceId, input),
    onSuccess: () => {
      setCreateTagOpen(false);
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

  const detail = detailQuery.data;
  const gateway = detail?.gateway;
  const device = detail?.device;
  const tags = detail?.tags ?? [];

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

      <div className="mx-auto max-w-[1160px] space-y-5">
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
            <header className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-2xl font-semibold tracking-tight text-ink">{device.name}</h1>
                  <code className="rounded-md bg-subtle px-2 py-0.5 font-mono text-xs text-ink-secondary">
                    {device.key}
                  </code>
                </div>
                {device.description ? (
                  <p className="mt-1.5 text-sm text-ink-secondary">{device.description}</p>
                ) : null}
              </div>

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
            </header>

            <section className="overflow-hidden rounded-xl border border-line bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-sm font-semibold text-ink">
                    Tag 点位注册表（{tags.length}）
                  </h2>
                  <InfoTooltip
                    label="Tag 白名单说明"
                    content="仅在此注册的 Tag Key 且值类型匹配的遥测上报会被平台入库；rw 点位支持在后续版本中下发远程控制指令。"
                  />
                </div>
                <span className="text-xs text-ink-muted">
                  可写点位：{device.writableTagCount} / {tags.length}
                </span>
              </div>

              {tags.length === 0 ? (
                <div className="flex flex-col items-center justify-center border-t border-line px-5 py-14 text-center">
                  <div className="flex size-12 items-center justify-center rounded-xl bg-subtle text-ink-muted">
                    <Tag aria-hidden="true" className="size-6" />
                  </div>
                  <p className="mt-3 text-sm font-medium text-ink">暂无 Tag</p>
                  <p className="mt-1 text-xs text-ink-secondary">
                    注册 Tag 后，遥测白名单校验与指令控制将自动生效。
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
                  <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-line bg-subtle/60 text-ink-secondary">
                        <th className="px-5 py-2.5 font-medium">Tag 名称 / Key</th>
                        <th className="px-4 py-2.5 font-medium">类型</th>
                        <th className="px-4 py-2.5 font-medium">权限</th>
                        <th className="px-4 py-2.5 font-medium">单位</th>
                        <th className="px-4 py-2.5 font-medium">范围 (min ~ max)</th>
                        {canManage ? (
                          <th className="px-5 py-2.5 text-right font-medium">操作</th>
                        ) : null}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {tags.map((tag) => (
                        <tr key={tag.id} className="transition-colors hover:bg-subtle/40">
                          <td className="px-5 py-3.5">
                            <p className="text-[13px] font-medium text-ink">{tag.name}</p>
                            <p className="mt-0.5 font-mono text-[11px] text-ink-muted">{tag.key}</p>
                          </td>
                          <td className="px-4 py-3.5">
                            <Badge variant="outline" className="h-5 px-2 font-mono text-[10px]">
                              {tag.dataType}
                            </Badge>
                          </td>
                          <td className="px-4 py-3.5">
                            <span
                              className={cn(
                                'inline-flex items-center rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium',
                                tag.accessMode === 'rw'
                                  ? 'bg-brand-soft text-brand-soft-foreground'
                                  : 'bg-subtle text-ink-secondary',
                              )}
                            >
                              {tag.accessMode}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-ink-secondary">{tag.unit ?? '—'}</td>
                          <td className="px-4 py-3.5 tabular-nums text-ink-secondary">
                            {formatRange(tag)}
                          </td>
                          {canManage ? (
                            <td className="px-5 py-3.5">
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  aria-label={`编辑 ${tag.name}`}
                                  onClick={() => {
                                    editTagMutation.reset();
                                    setEditingTag(tag);
                                  }}
                                  className="inline-flex size-7 items-center justify-center rounded-md border border-line bg-surface text-ink-secondary transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                                  className="inline-flex size-7 items-center justify-center rounded-md border border-danger/30 bg-danger-soft text-danger-soft-foreground transition-colors hover:bg-danger/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <Trash2 aria-hidden="true" className="size-3.5" />
                                </button>
                              </div>
                            </td>
                          ) : null}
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
