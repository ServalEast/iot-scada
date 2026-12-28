import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ChevronDown } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import {
  updateWorkspaceSchema,
  type TransferWorkspaceOwnershipInput,
  type UpdateWorkspaceInput,
} from '@iot-scada/shared';
import { Modal } from '@/components/modal';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  deleteWorkspace,
  fetchMe,
  fetchWorkspaceMembers,
  meQueryKey,
  transferWorkspaceOwnership,
  updateWorkspace,
  workspaceMembersQueryKey,
  workspacesQueryKey,
} from '@/lib/api';
import { sessionQueryKey } from '@/lib/auth';

const inputClassName = 'mt-1.5';

export function WorkspaceSettingsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [confirmationName, setConfirmationName] = useState('');
  const [selectedOwnerId, setSelectedOwnerId] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const meQuery = useQuery({
    queryKey: meQueryKey,
    queryFn: fetchMe,
  });
  const workspace = meQuery.data?.workspace;
  const workspaceId = workspace?.id;
  const workspaceName = workspace?.name;
  const isOwner = workspace?.role === 'Owner';

  const membersQuery = useQuery({
    queryKey: workspaceMembersQueryKey(workspace?.id ?? 'none'),
    queryFn: () => fetchWorkspaceMembers(workspace!.id),
    enabled: Boolean(workspace && isOwner),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<UpdateWorkspaceInput>({
    resolver: zodResolver(updateWorkspaceSchema),
    defaultValues: { name: '' },
  });

  useEffect(() => {
    if (workspaceId && workspaceName) {
      reset({ name: workspaceName });
    }
  }, [workspaceId, workspaceName, reset]);

  const renameMutation = useMutation({
    mutationFn: (input: UpdateWorkspaceInput) => {
      if (!workspace) {
        throw new Error('Workspace 尚未加载完成');
      }
      return updateWorkspace(workspace.id, input);
    },
    onSuccess: async (data) => {
      setNotice('名称已保存');
      reset({ name: data.workspace.name });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: meQueryKey }),
        queryClient.invalidateQueries({ queryKey: workspacesQueryKey }),
      ]);
    },
  });

  const members = useMemo(() => membersQuery.data?.members ?? [], [membersQuery.data?.members]);
  const currentUserId = meQuery.data?.user.id;
  const transferCandidates = useMemo(
    () => members.filter((member) => member.userId !== currentUserId && member.role !== 'Owner'),
    [members, currentUserId],
  );

  const newOwnerMemberId =
    transferCandidates.find((member) => member.id === selectedOwnerId)?.id ??
    transferCandidates[0]?.id ??
    '';
  const selectedTarget = transferCandidates.find((member) => member.id === newOwnerMemberId);

  const transferMutation = useMutation({
    mutationFn: (input: TransferWorkspaceOwnershipInput) => {
      if (!workspace) {
        throw new Error('Workspace 尚未加载完成');
      }
      return transferWorkspaceOwnership(workspace.id, input);
    },
    onSuccess: async () => {
      setTransferOpen(false);
      setConfirmationName('');
      setNotice('所有权已转让，你现在是 Editor。');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: meQueryKey }),
        queryClient.invalidateQueries({ queryKey: workspacesQueryKey }),
        queryClient.invalidateQueries({ queryKey: sessionQueryKey }),
        ...(workspace
          ? [queryClient.invalidateQueries({ queryKey: workspaceMembersQueryKey(workspace.id) })]
          : []),
      ]);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => {
      if (!workspace) {
        throw new Error('Workspace 尚未加载完成');
      }
      return deleteWorkspace(workspace.id);
    },
    onSuccess: async () => {
      setDeleteOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: meQueryKey }),
        queryClient.invalidateQueries({ queryKey: workspacesQueryKey }),
        queryClient.invalidateQueries({ queryKey: sessionQueryKey }),
      ]);
      navigate('/', { replace: true });
    },
  });

  if (meQuery.isPending) {
    return (
      <section className="max-w-[980px] rounded-xl border border-line bg-surface p-6">
        <h1 className="text-[24px] font-bold leading-[1.2] text-ink">空间设置</h1>
        <p className="mt-2 text-[13px] text-ink-secondary">加载中…</p>
      </section>
    );
  }

  if (!workspace) {
    return (
      <section className="max-w-[980px] rounded-xl border border-line bg-surface p-6">
        <h1 className="text-[24px] font-bold leading-[1.2] text-ink">空间设置</h1>
        <div
          role="alert"
          className="mt-4 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs leading-relaxed text-danger-soft-foreground"
        >
          无法加载当前 Workspace，请创建或切换一个 Workspace 后重试。
        </div>
      </section>
    );
  }

  const closeTransferModal = () => {
    setTransferOpen(false);
    setConfirmationName('');
    transferMutation.reset();
  };

  const openDeleteModal = () => {
    deleteMutation.reset();
    setDeleteOpen(true);
  };

  const submitTransfer = () => {
    if (!selectedTarget || confirmationName !== workspace.name) {
      return;
    }
    transferMutation.mutate({
      newOwnerMemberId: selectedTarget.id,
      confirmationName,
    });
  };

  return (
    <div className="max-w-[980px]">
      <h1 className="text-[24px] font-bold leading-[1.2] text-ink">空间设置</h1>
      <p className="mt-1.5 text-[13px] leading-[1.2] text-ink-secondary">
        管理 Workspace 基本信息、唯一 Owner 所有权转让与空间删除
      </p>

      {notice ? (
        <div
          role="status"
          className="mt-4 rounded-md border border-brand/30 bg-brand-soft px-3 py-2 text-xs leading-relaxed text-brand-soft-foreground"
        >
          {notice}
        </div>
      ) : null}

      {!isOwner ? (
        <div className="mt-4 rounded-lg border border-line bg-subtle px-4 py-3 text-xs leading-relaxed text-ink-secondary">
          {`只读模式：仅 Owner 可重命名 Workspace、转让所有权或删除 Workspace。你当前的角色为 ${workspace.role}。`}
        </div>
      ) : null}

      <div className="mt-6 flex flex-col gap-5">
        <Card>
          <CardContent>
            <CardTitle>基本信息</CardTitle>
            <form
              aria-label="基本信息"
              noValidate
              className="mt-4"
              onSubmit={handleSubmit((values) => {
                setNotice(null);
                renameMutation.mutate(values);
              })}
            >
              <Label htmlFor="workspace-name">Workspace 名称</Label>
              <Input
                id="workspace-name"
                type="text"
                autoComplete="off"
                disabled={!isOwner}
                aria-invalid={errors.name ? true : undefined}
                aria-describedby={errors.name ? 'workspace-name-error' : undefined}
                className={`${inputClassName} max-w-[480px]`}
                {...register('name')}
              />
              {errors.name ? (
                <p id="workspace-name-error" className="mt-1 text-xs leading-[1.3] text-danger">
                  {errors.name.message}
                </p>
              ) : null}
              {renameMutation.error ? (
                <div
                  role="alert"
                  className="mt-4 max-w-[480px] rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs leading-relaxed text-danger-soft-foreground"
                >
                  {renameMutation.error.message}
                </div>
              ) : null}
              <div className="mt-3">
                <Button
                  type="submit"
                  disabled={!isOwner || renameMutation.isPending}
                  className="h-10 rounded-lg px-5"
                >
                  {renameMutation.isPending ? '保存中…' : '保存名称'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {isOwner ? (
          <Card>
            <CardContent>
              <CardTitle>转让所有权（仅 Owner 可见）</CardTitle>
              <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-[#fde68a] bg-[#fffbeb] px-3 py-3 text-xs font-medium leading-[1.4] text-[#92400e] dark:border-warning/40 dark:bg-warning/10 dark:text-warning">
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
                <span>
                  每个 Workspace 任意时刻有且仅有 1 名 Owner；转让后你的 Role 将自动变为 Editor。
                </span>
              </div>

              <div className="mt-4">
                <Label htmlFor="new-owner-select">选择新 Owner（仅限当前成员）</Label>
                <div className="relative mt-1.5 max-w-[480px]">
                  <select
                    id="new-owner-select"
                    value={newOwnerMemberId}
                    onChange={(event) => setSelectedOwnerId(event.target.value)}
                    disabled={membersQuery.isPending || transferCandidates.length === 0}
                    className="block h-10 w-full appearance-none rounded-lg border border-line bg-surface pl-3 pr-9 text-[13px] text-ink transition-colors focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-secondary disabled:opacity-70"
                  >
                    {membersQuery.isPending ? <option value="">加载中…</option> : null}
                    {!membersQuery.isPending && transferCandidates.length === 0 ? (
                      <option value="">暂无可转让的 Member</option>
                    ) : null}
                    {transferCandidates.map((member) => (
                      <option key={member.id} value={member.id}>
                        {`${member.name} (${member.email} · ${member.role})`}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-ink-secondary"
                  />
                </div>
              </div>

              {membersQuery.error ? (
                <div
                  role="alert"
                  className="mt-4 max-w-[480px] rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs leading-relaxed text-danger-soft-foreground"
                >
                  {membersQuery.error.message}
                </div>
              ) : null}

              <div className="mt-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!selectedTarget || transferMutation.isPending}
                  className="h-10 rounded-lg px-5"
                  onClick={() => {
                    transferMutation.reset();
                    setConfirmationName('');
                    setTransferOpen(true);
                  }}
                >
                  发起转让
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}

        {isOwner ? (
          <Card className="border-[#fca5a5] dark:border-danger/40">
            <CardContent>
              <CardTitle className="text-danger">危险区域</CardTitle>
              <p className="mt-3 text-[13px] leading-[1.4] text-ink-secondary">
                删除工作空间将永久移除该空间下的所有成员关系、邀请链接与关联数据，操作不可恢复。
              </p>
              <div className="mt-4">
                <Button
                  type="button"
                  variant="destructive"
                  className="h-10 rounded-lg px-5"
                  onClick={openDeleteModal}
                >
                  删除工作空间
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}
      </div>

      {transferOpen && selectedTarget ? (
        <Modal titleId="transfer-owner-title" onClose={closeTransferModal}>
          <h2 id="transfer-owner-title" className="text-lg font-bold leading-[1.2] text-ink">
            确认转让所有权
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
            {`将「${workspace.name}」的唯一 Owner 权限转让给 ${selectedTarget.name}。完成后你将变为 Editor。`}
          </p>
          <form
            aria-label="确认转让所有权"
            className="mt-4"
            onSubmit={(event) => {
              event.preventDefault();
              submitTransfer();
            }}
          >
            <Label htmlFor="transfer-confirmation-name">请输入空间名称以确认</Label>
            <Input
              id="transfer-confirmation-name"
              type="text"
              autoComplete="off"
              value={confirmationName}
              onChange={(event) => setConfirmationName(event.target.value)}
              className={inputClassName}
            />
            {transferMutation.error ? (
              <div
                role="alert"
                className="mt-4 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs leading-relaxed text-danger-soft-foreground"
              >
                {transferMutation.error.message}
              </div>
            ) : null}
            <div className="mt-5 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-10 rounded-lg"
                onClick={closeTransferModal}
              >
                取消
              </Button>
              <Button
                type="submit"
                variant="destructive"
                className="h-10 rounded-lg px-6"
                disabled={confirmationName !== workspace.name || transferMutation.isPending}
              >
                {transferMutation.isPending ? '转让中…' : '确认转让'}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {deleteOpen ? (
        <Modal titleId="delete-workspace-title" onClose={() => setDeleteOpen(false)}>
          <h2 id="delete-workspace-title" className="text-lg font-bold leading-[1.2] text-ink">
            确认删除工作空间
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
            {`确定要永久删除「${workspace.name}」吗？删除后该空间下的所有成员关系、邀请链接与关联数据将被移除，操作不可恢复。`}
          </p>
          {deleteMutation.error ? (
            <div
              role="alert"
              className="mt-4 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs leading-relaxed text-danger-soft-foreground"
            >
              {deleteMutation.error.message}
            </div>
          ) : null}
          <div className="mt-5 flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-10 rounded-lg"
              onClick={() => setDeleteOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="h-10 rounded-lg px-6"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
            >
              {deleteMutation.isPending ? '删除中…' : '确认删除'}
            </Button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
