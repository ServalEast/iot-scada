import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { fetchMe, meQueryKey } from '@/lib/api';
import { authClient } from '@/lib/auth-client';
import { sessionQueryKey, useAuthSession } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { SystemStatus } from './system-status';
import { ThemeSwitcher } from './theme-switcher';

const navItems = [
  { label: '成员与邀请', to: '/', page: 'members' },
  { label: '空间设置', to: '/settings', page: 'settings' },
  { label: '个人资料', to: '/profile', page: 'profile' },
] as const;

const futureNavItems = [
  { label: '设备接入', milestone: 'M2' },
  { label: '组态画布', milestone: 'M3' },
  { label: '图表大屏', milestone: 'M3' },
  { label: '告警通知', milestone: 'M4' },
] as const;

export function AppShell({ children }: { children?: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const session = useAuthSession();
  const meQuery = useQuery({
    queryKey: meQueryKey,
    queryFn: fetchMe,
  });

  const isProfilePage = location.pathname === '/profile';
  const activePage = isProfilePage ? 'profile' : 'members';
  const currentPageLabel = isProfilePage ? '个人资料与安全' : '成员与邀请';

  const signOutMutation = useMutation({
    mutationFn: async () => {
      const result = await authClient.signOut();
      if (result.error) {
        throw new Error('退出登录失败，请稍后重试');
      }
    },
    onSuccess: () => {
      queryClient.setQueryData(sessionQueryKey, null);
      queryClient.removeQueries({ queryKey: meQueryKey });
      navigate('/login', { replace: true });
    },
  });

  const workspaceName = meQuery.data?.workspace.name ?? '加载中…';
  const user = meQuery.data?.user ?? session.data?.user;
  const displayName = user?.name ?? '';
  const avatarInitial = displayName.trim().slice(0, 1) || '用';
  const role = meQuery.data?.workspace.role;
  const breadcrumb = isProfilePage ? '个人账号 / 个人资料与安全' : `${workspaceName} / 成员与邀请`;

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      <aside className="flex w-60 shrink-0 flex-col border-r border-line bg-surface">
        <div className="flex h-[50px] items-center gap-2 px-4">
          <div
            aria-hidden="true"
            className="flex size-6 items-center justify-center rounded-sm bg-brand-solid text-[10px] font-bold leading-none text-white"
          >
            SC
          </div>
          <span className="text-base font-semibold tracking-tight text-ink">iot-scada</span>
        </div>

        <div className="mt-3 px-3.5">
          <button
            type="button"
            title="工作空间切换将在后续版本提供"
            className="flex h-9 w-full items-center justify-between gap-2 rounded-md bg-subtle px-2.5 text-sm font-medium text-ink transition-colors hover:bg-line/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="truncate">{workspaceName}</span>
            <span aria-hidden="true" className="text-xs text-ink-secondary">
              ▾
            </span>
          </button>
          <button
            type="button"
            title="新建 Workspace 将在后续版本提供"
            className="mt-2 flex h-7 w-full items-center gap-1 rounded-sm px-2 text-xs font-medium text-brand transition-colors hover:text-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            + 新建 Workspace
          </button>
        </div>

        <nav aria-label="主导航" className="mt-4 px-3">
          <ul className="flex flex-col gap-1">
            {navItems.map((item) => {
              const active = item.page === activePage;
              return (
                <li key={item.label}>
                  <Link
                    to={item.to}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex h-9 items-center rounded-md px-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      active
                        ? 'bg-brand-soft text-brand-soft-foreground'
                        : 'text-ink-secondary hover:bg-subtle hover:text-ink',
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
          <ul aria-label="即将推出的功能" className="mt-5 flex flex-col gap-1">
            {futureNavItems.map((item) => (
              <li key={item.label}>
                <span
                  aria-disabled="true"
                  className="flex h-8 cursor-not-allowed items-center px-2.5 text-sm text-ink-muted"
                >
                  {`${item.label} ${item.milestone}`}
                </span>
              </li>
            ))}
          </ul>
        </nav>

        <div className="mt-auto border-t border-line p-4">
          <SystemStatus />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-[50px] shrink-0 items-center justify-between gap-4 border-b border-line bg-surface px-5">
          <div className="min-w-0 truncate text-sm text-ink-secondary">{breadcrumb}</div>
          <div className="flex items-center gap-3">
            <ThemeSwitcher />
            <div className="flex items-center gap-2" aria-label="当前用户" title={user?.email}>
              <span
                aria-hidden="true"
                className="flex size-7 items-center justify-center rounded-full bg-subtle text-xs font-medium text-ink-secondary"
              >
                {avatarInitial}
              </span>
              <span className="flex flex-col leading-tight">
                <span className="text-xs font-medium text-ink">{displayName}</span>
                {role ? <span className="text-[11px] text-ink-muted">{role}</span> : null}
              </span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={signOutMutation.isPending}
              onClick={() => signOutMutation.mutate()}
            >
              {signOutMutation.isPending ? '退出中…' : '退出登录'}
            </Button>
            {signOutMutation.error ? (
              <span role="alert" className="text-xs text-danger">
                {signOutMutation.error.message}
              </span>
            ) : null}
          </div>
        </header>

        <main className="flex-1 p-6">
          {children ?? (
            <section className="rounded-lg border border-line bg-surface p-6">
              <h1 className="text-2xl font-bold leading-tight text-ink">{currentPageLabel}</h1>
              <p className="mt-2 text-sm text-ink-secondary">
                应用外壳已就绪。成员列表、角色控制、邀请链接与空间设置将在后续版本中接入。
              </p>
              <div className="mt-6">
                <Button disabled title="即将在后续版本提供">
                  + 生成邀请链接
                </Button>
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
