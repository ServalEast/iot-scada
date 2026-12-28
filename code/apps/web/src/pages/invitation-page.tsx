import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InvitableRole } from '@iot-scada/shared';
import { useNavigate, useParams } from 'react-router-dom';
import { ThemeSwitcher } from '@/components/theme-switcher';
import { meQueryKey, workspacesQueryKey } from '@/lib/api';
import { sessionQueryKey, useAuthSession } from '@/lib/auth';
import { authClient } from '@/lib/auth-client';
import { formatDateTime } from '@/lib/format';
import { ApiRequestError, acceptInvitation, fetchInvitationDetail } from '@/lib/members-api';
import { cn } from '@/lib/utils';

const roleLabels: Record<InvitableRole, string> = {
  Editor: 'Editor（编辑者）',
  Viewer: 'Viewer（查看者）',
};

const roleDescriptions: Record<InvitableRole, string> = {
  Editor: '可管理设备、组态与告警，不含空间管理',
  Viewer: '仅可查看，不可修改设备、组态与告警',
};

function invitationErrorCopy(code: string): { title: string; description: string } {
  if (code === 'invitation_expired') {
    return {
      title: '邀请链接已过期',
      description: '该邀请链接已超过有效期，请联系 Workspace 的 Owner 重新生成邀请链接。',
    };
  }
  if (code === 'invitation_revoked') {
    return {
      title: '邀请链接已被撤销',
      description:
        '该邀请链接已被 Workspace 的 Owner 撤销，如需加入请联系 Owner 重新生成邀请链接。',
    };
  }
  return {
    title: '邀请链接无效',
    description: '该邀请链接不存在或已失效，请确认链接是否完整。',
  };
}

export function InvitationPage() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useAuthSession();
  const currentEmail = session.data?.user.email ?? '';

  const detailQuery = useQuery({
    queryKey: ['invitation', token],
    queryFn: () => fetchInvitationDetail(token),
    enabled: Boolean(token),
    retry: false,
  });

  const acceptMutation = useMutation({
    mutationFn: () => acceptInvitation(token),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: meQueryKey }),
        queryClient.invalidateQueries({ queryKey: workspacesQueryKey }),
        queryClient.invalidateQueries({ queryKey: sessionQueryKey }),
      ]);
      navigate('/', { replace: true });
    },
    onError: async (error) => {
      if (error instanceof ApiRequestError) {
        await queryClient.invalidateQueries({ queryKey: ['invitation', token] });
      }
    },
  });

  const switchAccountMutation = useMutation({
    mutationFn: async () => {
      const result = await authClient.signOut();
      if (result.error) {
        throw new Error('切换账号失败，请稍后重试');
      }
    },
    onSuccess: () => {
      queryClient.setQueryData(sessionQueryKey, null);
      queryClient.removeQueries({ queryKey: meQueryKey });
      queryClient.removeQueries({ queryKey: workspacesQueryKey });
      queryClient.removeQueries({ queryKey: ['invitations'] });
      queryClient.removeQueries({ queryKey: ['invitation'] });
      navigate('/login', { replace: true, state: { from: `/invite/${token}` } });
    },
  });

  const invitation = detailQuery.data;
  const errorCode =
    detailQuery.error instanceof ApiRequestError
      ? (detailQuery.error.code ?? 'invitation_not_found')
      : 'invitation_not_found';

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-line bg-surface px-4 sm:px-10">
        <div className="flex items-center gap-2.5">
          <div
            aria-hidden="true"
            className="flex size-7 items-center justify-center rounded-[7px] bg-brand-solid text-xs font-bold leading-none text-white"
          >
            SC
          </div>
          <span className="text-base font-bold leading-tight text-ink">iot-scada</span>
        </div>
        <ThemeSwitcher />
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <section className="w-full max-w-[480px] rounded-2xl border border-line bg-surface px-6 py-9 shadow-sm sm:px-10 sm:py-10">
          {detailQuery.isPending ? (
            <p role="status" className="text-center text-sm text-ink-secondary">
              正在加载邀请信息…
            </p>
          ) : detailQuery.isError || !invitation ? (
            <div className="text-center">
              <div
                aria-hidden="true"
                className="mx-auto flex size-[72px] items-center justify-center rounded-full bg-danger-soft text-[22px] font-bold leading-none text-danger"
              >
                !
              </div>
              <h1 className="mt-5 text-2xl font-bold leading-tight text-ink">
                {invitationErrorCopy(errorCode).title}
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-ink-secondary">
                {invitationErrorCopy(errorCode).description}
              </p>
              <button
                type="button"
                onClick={() => navigate('/')}
                className="mt-6 inline-flex h-10 items-center justify-center rounded-lg border border-line bg-surface px-4 text-[13px] font-medium text-ink transition-colors hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                返回首页
              </button>
            </div>
          ) : (
            <div className="text-center">
              <div
                aria-hidden="true"
                className="mx-auto flex size-[72px] items-center justify-center rounded-full bg-brand-soft text-[22px] font-bold leading-none text-brand-soft-foreground"
              >
                IN
              </div>
              <h1 className="mt-5 text-2xl font-bold leading-tight text-ink">受邀加入工作空间</h1>
              <p className="mt-2 text-sm text-ink-secondary">
                {`${invitation.inviter.name}（${invitation.inviter.email}）邀请你加入`}
              </p>

              <dl className="mt-6 grid grid-cols-[96px_minmax(0,1fr)] gap-y-2.5 rounded-[10px] border border-line bg-canvas px-5 py-4 text-left text-xs leading-[18px]">
                <dt className="font-medium text-ink-secondary">Workspace</dt>
                <dd className="font-semibold text-ink">{invitation.workspace.name}</dd>
                <dt className="font-medium text-ink-secondary">预设 Role</dt>
                <dd className="font-semibold text-ink">{roleLabels[invitation.role]}</dd>
                <dt className="font-medium text-ink-secondary">权限说明</dt>
                <dd className="font-semibold text-ink">{roleDescriptions[invitation.role]}</dd>
                <dt className="font-medium text-ink-secondary">有效期至</dt>
                <dd className="font-semibold text-ink">{formatDateTime(invitation.expiresAt)}</dd>
              </dl>

              {invitation.alreadyMember ? (
                <p className="mt-3 rounded-md bg-subtle px-3 py-2 text-xs text-ink-secondary">
                  你已是该 Workspace 的成员，接受后将切换到该 Workspace。
                </p>
              ) : null}

              {acceptMutation.error ? (
                <p role="alert" className="mt-3 text-xs text-danger">
                  {acceptMutation.error instanceof ApiRequestError
                    ? acceptMutation.error.code === 'invitation_expired'
                      ? '邀请链接已过期'
                      : acceptMutation.error.code === 'invitation_revoked'
                        ? '邀请链接已被撤销'
                        : '接受邀请失败，请稍后重试'
                    : '接受邀请失败，请稍后重试'}
                </p>
              ) : null}

              <button
                type="button"
                disabled={acceptMutation.isPending}
                onClick={() => acceptMutation.mutate()}
                className="mt-6 h-11 w-full rounded-lg bg-brand-solid text-sm font-medium text-white transition-colors hover:bg-brand-solid-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                {acceptMutation.isPending ? '正在加入…' : '接受邀请并进入空间'}
              </button>

              <div className="mt-4 flex items-center justify-center gap-4 text-[13px] font-medium text-ink-secondary">
                <button
                  type="button"
                  disabled={switchAccountMutation.isPending}
                  onClick={() => switchAccountMutation.mutate()}
                  className="transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  切换其他账号
                </button>
                <span aria-hidden="true" className="text-ink-muted">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  暂不加入
                </button>
              </div>

              {switchAccountMutation.error ? (
                <p role="alert" className={cn('mt-2 text-xs text-danger')}>
                  {switchAccountMutation.error.message}
                </p>
              ) : null}

              <p className="mt-2 text-xs text-ink-muted">{`当前登录：${currentEmail}`}</p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
