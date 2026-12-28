import { createColumnHelper, tableFeatures, useTable, type ColumnDef } from '@tanstack/react-table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  INVITATION_TTL_DAYS,
  type InvitableRole,
  type InvitationSummary,
  type MemberSummary,
  type MeResponse,
} from '@iot-scada/shared';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { fetchMe, meQueryKey, workspaceMembersQueryKey, workspacesQueryKey } from '@/lib/api';
import { sessionQueryKey } from '@/lib/auth';
import { copyToClipboard } from '@/lib/clipboard';
import { formatDate } from '@/lib/format';
import {
  createInvitation,
  fetchInvitations,
  fetchMembers,
  getMemberActionErrorMessage,
  leaveWorkspace,
  removeMember,
  revokeInvitation,
  updateMemberRole,
} from '@/lib/members-api';
import { cn } from '@/lib/utils';

const features = tableFeatures({});
const memberColumnHelper = createColumnHelper<typeof features, MemberSummary>();

const DAY_MS = 86_400_000;

const INVITATIONS_QUERY_KEY = (workspaceId: string) => ['invitations', workspaceId] as const;

const roleLabels: Record<InvitableRole, string> = {
  Editor: 'Editor（编辑者）',
  Viewer: 'Viewer（查看者）',
};

function roleBadgeClassName(role: MemberSummary['role']): string {
  if (role === 'Owner') {
    return 'bg-brand-soft text-brand-soft-foreground';
  }
  if (role === 'Editor') {
    return 'bg-[#dcfce7] text-[#15803d] dark:bg-success/20 dark:text-success';
  }
  return 'bg-subtle text-ink-secondary';
}

function roleSelectClassName(role: InvitableRole): string {
  if (role === 'Editor') {
    return 'bg-[#dcfce7] text-[#15803d] dark:bg-success/20 dark:text-success';
  }
  return 'bg-subtle text-ink-secondary';
}

function avatarClassName(role: MemberSummary['role']): string {
  if (role === 'Owner') {
    return 'bg-brand-solid';
  }
  if (role === 'Editor') {
    return 'bg-success';
  }
  return 'bg-[#64748b] dark:bg-[#64748b]';
}

function memberInitial(name: string): string {
  return name.trim().slice(0, 1) || '用';
}

interface InviteModalProps {
  workspaceId: string;
  workspaceName: string;
  initialExpiry: Date;
  onClose: () => void;
}

function InviteModal({ workspaceId, workspaceName, initialExpiry, onClose }: InviteModalProps) {
  const queryClient = useQueryClient();
  const [selectedRole, setSelectedRole] = useState<InvitableRole>('Editor');
  const [createdInvitation, setCreatedInvitation] = useState<InvitationSummary | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: (role: InvitableRole) => createInvitation(workspaceId, { role }),
    onSuccess: async (invitation) => {
      setCreatedInvitation(invitation);
      setCopied(false);
      setError(null);
      await queryClient.invalidateQueries({
        queryKey: INVITATIONS_QUERY_KEY(workspaceId),
      });
    },
    onError: (mutationError) => {
      setError(getMemberActionErrorMessage(mutationError));
    },
  });

  const previewExpiry = createdInvitation ? new Date(createdInvitation.expiresAt) : initialExpiry;
  const shareUrl = createdInvitation
    ? `${window.location.origin}/invite/${createdInvitation.id}`
    : '';

  const handleCopy = async () => {
    if (!shareUrl) {
      return;
    }
    try {
      await copyToClipboard(shareUrl);
      setCopied(true);
      setError(null);
    } catch {
      setError('复制失败，请手动复制链接。');
    }
  };

  const handlePrimaryAction = () => {
    if (createdInvitation) {
      void handleCopy();
      return;
    }
    createMutation.mutate(selectedRole);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-modal-title"
        className="w-full max-w-[376px] rounded-2xl border border-line bg-surface p-6 shadow-xl"
      >
        <h2 id="invite-modal-title" className="text-lg font-bold leading-tight text-ink">
          生成邀请链接
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
          {`复制链接分享给同事，打开后即可加入「${workspaceName}」。`}
        </p>

        <div className="mt-5">
          <p className="text-xs font-medium text-ink-secondary">
            预设 Role（不可直接邀请为 Owner）
          </p>
          <div role="radiogroup" aria-label="预设 Role" className="mt-2 grid grid-cols-2 gap-3">
            {(['Editor', 'Viewer'] as const).map((role) => {
              const selected = selectedRole === role;
              return (
                <button
                  key={role}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={createMutation.isPending}
                  onClick={() => {
                    setSelectedRole(role);
                    if (createdInvitation) {
                      setCreatedInvitation(null);
                      setCopied(false);
                    }
                  }}
                  className={cn(
                    'h-[42px] rounded-lg border text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
                    selected
                      ? 'border-brand/40 bg-brand-soft font-semibold text-brand-soft-foreground'
                      : 'border-line bg-surface font-medium text-ink-secondary hover:bg-subtle',
                  )}
                >
                  {roleLabels[role]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-5">
          <p className="text-[13px] font-medium text-ink-secondary">链接有效期</p>
          <div className="mt-2 flex h-10 items-center rounded-lg bg-subtle px-3 text-[13px] text-ink-secondary">
            {`${INVITATION_TTL_DAYS} 天有效（${formatDate(previewExpiry)} 过期）`}
          </div>
        </div>

        {createdInvitation ? (
          <div className="mt-4">
            <p className="text-[13px] font-medium text-ink-secondary">已生成邀请链接</p>
            <div className="mt-2 flex h-10 items-center overflow-hidden rounded-lg bg-subtle px-3 text-[13px] text-ink-secondary">
              <span className="truncate">{shareUrl}</span>
            </div>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="mt-4 text-xs text-danger">
            {error}
          </p>
        ) : null}

        <div className="mt-6 flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className="h-10 flex-1 rounded-lg border border-line bg-surface text-[13px] font-medium text-ink transition-colors hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            关闭
          </button>
          <button
            type="button"
            disabled={createMutation.isPending}
            onClick={handlePrimaryAction}
            className="h-10 flex-[2] rounded-lg bg-brand-solid text-[13px] font-semibold text-white transition-colors hover:bg-brand-solid-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {createdInvitation
              ? copied
                ? '已复制'
                : '复制链接'
              : createMutation.isPending
                ? '生成中…'
                : '生成链接'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function MembersPage() {
  const meQuery = useQuery({
    queryKey: meQueryKey,
    queryFn: fetchMe,
  });

  if (meQuery.isPending) {
    return <p className="text-sm text-ink-secondary">正在加载工作空间…</p>;
  }
  if (meQuery.isError) {
    return (
      <p role="alert" className="text-sm text-danger">
        无法加载当前工作空间，请稍后重试。
      </p>
    );
  }

  return <MembersPageContent key={meQuery.data.workspace.id} me={meQuery.data} />;
}

function MembersPageContent({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const workspace = me.workspace;
  const isOwner = workspace.role === 'Owner';
  const [activeTab, setActiveTab] = useState<'members' | 'invitations'>('members');
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteInitialExpiry, setInviteInitialExpiry] = useState<Date | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedInvitationId, setCopiedInvitationId] = useState<string | null>(null);

  const membersQuery = useQuery({
    queryKey: workspaceMembersQueryKey(workspace.id),
    queryFn: () => fetchMembers(workspace.id),
  });
  const invitationsQuery = useQuery({
    queryKey: INVITATIONS_QUERY_KEY(workspace.id),
    queryFn: () => fetchInvitations(workspace.id),
    enabled: isOwner,
  });

  const members = useMemo(() => membersQuery.data ?? [], [membersQuery.data]);
  const invitations = isOwner ? (invitationsQuery.data ?? []) : [];

  const roleMutation = useMutation({
    mutationFn: ({ memberId, role }: { memberId: string; role: InvitableRole }) =>
      updateMemberRole(workspace.id, memberId, { role }),
    onSuccess: async () => {
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: workspaceMembersQueryKey(workspace.id) });
    },
    onError: (error) => {
      setActionError(getMemberActionErrorMessage(error));
    },
  });

  const removeMutation = useMutation({
    mutationFn: (memberId: string) => removeMember(workspace.id, memberId),
    onSuccess: async () => {
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: workspaceMembersQueryKey(workspace.id) });
    },
    onError: (error) => {
      setActionError(getMemberActionErrorMessage(error));
    },
  });

  const leaveMutation = useMutation({
    mutationFn: () => leaveWorkspace(workspace.id),
    onSuccess: async () => {
      setActionError(null);
      setStatusMessage('已退出该 Workspace');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: meQueryKey }),
        queryClient.invalidateQueries({ queryKey: sessionQueryKey }),
        queryClient.invalidateQueries({ queryKey: workspacesQueryKey }),
      ]);
    },
    onError: (error) => {
      setActionError(getMemberActionErrorMessage(error));
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (invitationId: string) => revokeInvitation(workspace.id, invitationId),
    onSuccess: async () => {
      setActionError(null);
      await queryClient.invalidateQueries({
        queryKey: INVITATIONS_QUERY_KEY(workspace.id),
      });
    },
    onError: (error) => {
      setActionError(getMemberActionErrorMessage(error));
    },
  });

  const columns = useMemo<ColumnDef<typeof features, MemberSummary>[]>(
    () =>
      memberColumnHelper.columns([
        memberColumnHelper.accessor('name', {
          header: 'Member / 邮箱',
          cell: ({ row }) => {
            const member = row.original;
            const isSelf = member.userId === me.user.id;
            return (
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white',
                    avatarClassName(member.role),
                  )}
                >
                  {memberInitial(member.name)}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold leading-tight text-ink">
                    {`${member.name}${isSelf ? '（我）' : ''}`}
                  </p>
                  <p className="mt-1 truncate text-xs leading-tight text-ink-secondary">
                    {member.email}
                  </p>
                </div>
              </div>
            );
          },
        }),
        memberColumnHelper.accessor('role', {
          header: 'Role（角色）',
          cell: ({ row }) => {
            const member = row.original;
            if (member.role === 'Owner' || !isOwner) {
              return (
                <span
                  className={cn(
                    'inline-flex h-[26px] items-center rounded-full px-3 text-[11px] font-medium',
                    roleBadgeClassName(member.role),
                  )}
                >
                  {member.role}
                </span>
              );
            }
            const editableRole = member.role as InvitableRole;
            return (
              <span className="relative inline-flex">
                <select
                  aria-label={`修改 ${member.name} 的 Role`}
                  value={editableRole}
                  disabled={roleMutation.isPending}
                  onChange={(event) => {
                    roleMutation.mutate({
                      memberId: member.id,
                      role: event.target.value as InvitableRole,
                    });
                  }}
                  className={cn(
                    'h-[26px] cursor-pointer appearance-none rounded-full border-0 pl-3 pr-6 text-[11px] font-medium focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-60',
                    roleSelectClassName(editableRole),
                  )}
                >
                  <option value="Editor">Editor</option>
                  <option value="Viewer">Viewer</option>
                </select>
                <svg
                  aria-hidden="true"
                  className="pointer-events-none absolute right-2 top-1/2 size-3 -translate-y-1/2"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M4 6l4 4 4-4" />
                </svg>
              </span>
            );
          },
        }),
        memberColumnHelper.display({
          id: 'actions',
          header: '操作',
          cell: ({ row }) => {
            const member = row.original;
            if (member.role === 'Owner') {
              return <span className="text-[13px] font-medium text-ink-muted">不可移出</span>;
            }
            if (!isOwner) {
              return null;
            }
            return (
              <button
                type="button"
                aria-label={`移出 ${member.name}`}
                disabled={removeMutation.isPending}
                onClick={() => removeMutation.mutate(member.id)}
                className="text-[13px] font-medium text-danger transition-colors hover:text-danger/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                移出
              </button>
            );
          },
        }),
      ]),
    [isOwner, me.user.id, removeMutation, roleMutation],
  );

  const table = useTable({ features, columns, data: members });

  const handleCopyInvitation = async (invitation: InvitationSummary) => {
    const link = `${window.location.origin}/invite/${invitation.id}`;
    try {
      await copyToClipboard(link);
      setCopiedInvitationId(invitation.id);
      setActionError(null);
    } catch {
      setActionError('复制失败，请手动复制链接。');
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1128px]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold leading-tight text-ink">成员与邀请管理</h1>
          <p className="mt-1.5 text-[13px] text-ink-secondary">
            管理当前 Workspace 的 Member、Role 与可复制 Invitation 链接
          </p>
        </div>
        {isOwner ? (
          <Button
            type="button"
            onClick={() => {
              setInviteInitialExpiry(new Date(Date.now() + INVITATION_TTL_DAYS * DAY_MS));
              setInviteModalOpen(true);
            }}
            className="h-10 rounded-lg bg-brand-solid px-4 text-[13px] font-medium text-white hover:bg-brand-solid-hover"
          >
            + 生成邀请链接
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            disabled={leaveMutation.isPending}
            onClick={() => leaveMutation.mutate()}
            className="h-10 rounded-lg border border-line bg-surface px-4 text-[13px] font-medium text-danger hover:bg-danger-soft"
          >
            {leaveMutation.isPending ? '退出中…' : '退出空间'}
          </Button>
        )}
      </div>

      {statusMessage ? (
        <p
          role="status"
          className="mt-4 rounded-md border border-line bg-subtle px-3 py-2 text-xs text-ink-secondary"
        >
          {statusMessage}
        </p>
      ) : null}
      {actionError ? (
        <p
          role="alert"
          className="mt-4 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger-soft-foreground"
        >
          {actionError}
        </p>
      ) : null}

      <div role="tablist" aria-label="成员与邀请" className="mt-5 flex gap-7 border-b border-line">
        <button
          type="button"
          role="tab"
          id="members-tab"
          aria-selected={activeTab === 'members'}
          aria-controls="members-panel"
          onClick={() => setActiveTab('members')}
          className={cn(
            'relative -mb-px pb-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            activeTab === 'members'
              ? 'font-semibold text-brand after:absolute after:inset-x-0 after:-bottom-px after:h-[3px] after:bg-brand'
              : 'font-medium text-ink-secondary hover:text-ink',
          )}
        >
          {`成员 (${members.length})`}
        </button>
        {isOwner ? (
          <button
            type="button"
            role="tab"
            id="invitations-tab"
            aria-selected={activeTab === 'invitations'}
            aria-controls="invitations-panel"
            onClick={() => setActiveTab('invitations')}
            className={cn(
              'relative -mb-px pb-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              activeTab === 'invitations'
                ? 'font-semibold text-brand after:absolute after:inset-x-0 after:-bottom-px after:h-[3px] after:bg-brand'
                : 'font-medium text-ink-secondary hover:text-ink',
            )}
          >
            {`有效邀请 (${invitations.length})`}
          </button>
        ) : null}
      </div>

      {activeTab === 'members' ? (
        <div role="tabpanel" id="members-panel" aria-labelledby="members-tab" className="mt-5">
          <section className="overflow-hidden rounded-xl border border-line bg-surface">
            <table className="w-full border-collapse text-left">
              <thead className="bg-canvas">
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr key={headerGroup.id} className="h-11">
                    {headerGroup.headers.map((header) => (
                      <th
                        key={header.id}
                        scope="col"
                        className={cn(
                          'px-6 text-xs font-semibold text-ink-secondary',
                          header.column.id === 'name' && 'w-[45%]',
                          header.column.id === 'role' && 'w-[30%]',
                        )}
                      >
                        {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map((row) => (
                  <tr key={row.id} className="border-t border-line">
                    {row.getAllCells().map((cell) => (
                      <td key={cell.id} className="px-6 py-4 align-middle">
                        <table.FlexRender cell={cell} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-line px-6 py-4 text-xs leading-relaxed text-ink-secondary">
              说明：每个 Workspace 有且仅有一名 Owner；如需变更
              Owner，请前往「空间设置」发起所有权转让。
            </p>
          </section>
        </div>
      ) : (
        <div
          role="tabpanel"
          id="invitations-panel"
          aria-labelledby="invitations-tab"
          className="mt-5"
        >
          <section className="rounded-xl border border-line bg-surface p-6">
            <h2 className="text-[15px] font-semibold leading-tight text-ink">
              {`有效邀请链接（${invitations.length}）`}
            </h2>
            {invitations.length === 0 ? (
              <p className="mt-4 text-sm text-ink-muted">暂无有效邀请链接</p>
            ) : (
              <ul className="mt-4 flex flex-col gap-3">
                {invitations.map((invitation) => {
                  const link = `${window.location.origin}/invite/${invitation.id}`;
                  return (
                    <li
                      key={invitation.id}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-line bg-canvas px-4 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium text-ink" title={link}>
                          {link}
                        </p>
                        <p className="mt-1 text-xs text-ink-secondary">
                          {`预设 Role：${invitation.role} · 有效期至 ${formatDate(invitation.expiresAt)} · 创建者：${invitation.inviterName}`}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => void handleCopyInvitation(invitation)}
                          className="h-[34px] min-w-[72px] rounded-md border border-line bg-surface px-3 text-xs font-medium text-ink transition-colors hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {copiedInvitationId === invitation.id ? '已复制' : '复制'}
                        </button>
                        <button
                          type="button"
                          disabled={revokeMutation.isPending}
                          onClick={() => revokeMutation.mutate(invitation.id)}
                          className="h-[34px] min-w-[72px] rounded-md border border-danger/20 bg-danger-soft px-3 text-xs font-medium text-danger transition-colors hover:bg-danger/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                        >
                          撤销
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      {inviteModalOpen && inviteInitialExpiry ? (
        <InviteModal
          workspaceId={workspace.id}
          workspaceName={workspace.name}
          initialExpiry={inviteInitialExpiry}
          onClose={() => {
            setInviteModalOpen(false);
            setInviteInitialExpiry(null);
          }}
        />
      ) : null}
    </div>
  );
}
