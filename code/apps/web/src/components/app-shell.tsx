import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut, Settings, User, Users } from 'lucide-react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { fetchMe, meQueryKey, workspacesQueryKey } from '@/lib/api';
import { authClient } from '@/lib/auth-client';
import { sessionQueryKey, useAuthSession } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { SystemStatus } from './system-status';
import { ThemeSwitcher } from './theme-switcher';
import { WorkspaceSwitcher } from './workspace-switcher';

const navItems = [
  { label: '成员与邀请', to: '/', end: true, icon: Users },
  { label: '空间设置', to: '/settings', end: false, icon: Settings },
  { label: '个人资料', to: '/profile', end: false, icon: User },
] as const;

const futureNavItems = [
  { label: '设备接入', milestone: 'M2' },
  { label: '组态画布', milestone: 'M3' },
  { label: '图表大屏', milestone: 'M3' },
  { label: '告警通知', milestone: 'M4' },
] as const;

const navLinkClassName = ({ isActive }: { isActive: boolean }) =>
  cn(
    'flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    isActive
      ? 'bg-brand-soft text-brand-soft-foreground'
      : 'text-ink-secondary hover:bg-subtle hover:text-ink',
  );

export function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useAuthSession();
  const meQuery = useQuery({
    queryKey: meQueryKey,
    queryFn: fetchMe,
  });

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
      queryClient.removeQueries({ queryKey: workspacesQueryKey });
      queryClient.removeQueries({ queryKey: ['invitations'] });
      queryClient.removeQueries({ queryKey: ['invitation'] });
      navigate('/login', { replace: true });
    },
  });

  const isProfilePage = location.pathname === '/profile';
  const isSettingsPage = location.pathname.startsWith('/settings');
  const currentPageLabel = isProfilePage
    ? '个人资料与安全'
    : isSettingsPage
      ? '空间设置'
      : '成员与邀请';
  const workspaceName =
    meQuery.data?.workspace.name ?? (meQuery.isError ? '暂无 Workspace' : '加载中…');
  const activeWorkspaceId = meQuery.data?.workspace.id;
  const user = meQuery.data?.user ?? session.data?.user;
  const displayName = user?.name ?? '';
  const avatarInitial = displayName.trim().slice(0, 1) || '用';
  const role = meQuery.data?.workspace.role;
  const breadcrumb = isProfilePage
    ? `个人账号 / ${currentPageLabel}`
    : `${workspaceName} / ${currentPageLabel}`;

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
          <p className="mb-1.5 text-[11px] font-medium leading-[1.2] text-ink-muted">
            当前 Workspace
          </p>
          <WorkspaceSwitcher workspaceName={workspaceName} activeWorkspaceId={activeWorkspaceId} />
        </div>

        <nav aria-label="主导航" className="mt-4 px-3">
          <ul className="flex flex-col gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.label}>
                  <NavLink to={item.to} end={item.end} className={navLinkClassName}>
                    <Icon aria-hidden="true" className="size-4 shrink-0" />
                    {item.label}
                  </NavLink>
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
              <LogOut aria-hidden="true" className="size-3.5" />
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
          <Outlet />
        </main>
      </div>
    </div>
  );
}
