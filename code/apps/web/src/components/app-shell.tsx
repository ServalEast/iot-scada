import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Bell,
  ChevronsUpDown,
  Layers,
  LogOut,
  Router,
  Settings,
  User,
  Users,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { fetchMe, meQueryKey, workspacesQueryKey } from '@/lib/api';
import { authClient } from '@/lib/auth-client';
import { sessionQueryKey, useAuthSession } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { ThemeSwitcher } from './theme-switcher';
import { WorkspaceSwitcher } from './workspace-switcher';

const businessNavItems = [
  { label: '设备接入', to: '/gateways', icon: Router },
  { label: '组态画布', to: '/canvases', icon: Layers },
  { label: '图表大屏', to: '/dashboards', icon: BarChart3 },
  { label: '告警通知 · M4', to: null, icon: Bell },
] as const;

const accountMenuItems = [
  { label: '成员与邀请', to: '/', end: true, icon: Users },
  { label: '空间设置', to: '/settings', end: false, icon: Settings },
  { label: '个人资料', to: '/profile', end: false, icon: User },
] as const;

export function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useAuthSession();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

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
      setUserMenuOpen(false);
      queryClient.setQueryData(sessionQueryKey, null);
      queryClient.removeQueries({ queryKey: meQueryKey });
      queryClient.removeQueries({ queryKey: workspacesQueryKey });
      queryClient.removeQueries({ queryKey: ['invitations'] });
      queryClient.removeQueries({ queryKey: ['invitation'] });
      navigate('/login', { replace: true });
    },
  });

  useEffect(() => {
    if (!userMenuOpen) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [userMenuOpen]);

  const workspaceName =
    meQuery.data?.workspace.name ?? (meQuery.isError ? '暂无 Workspace' : '加载中…');
  const activeWorkspaceId = meQuery.data?.workspace.id;
  const user = meQuery.data?.user ?? session.data?.user;
  const displayName = user?.name ?? '';
  const avatarInitial = displayName.trim().slice(0, 1) || '用';
  const role = meQuery.data?.workspace.role;

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-line bg-surface">
        <div className="flex h-[52px] items-center gap-2 px-4">
          <div
            aria-hidden="true"
            className="flex size-6 items-center justify-center rounded-sm bg-brand-solid text-[10px] font-bold leading-none text-white"
          >
            SC
          </div>
          <span className="text-base font-semibold tracking-tight text-ink">iot-scada</span>
        </div>

        <div className="mt-2 px-3">
          <WorkspaceSwitcher workspaceName={workspaceName} activeWorkspaceId={activeWorkspaceId} />
        </div>

        <nav aria-label="主导航" className="mt-4 px-3">
          <ul className="flex flex-col gap-1">
            {businessNavItems.map((item) => {
              const Icon = item.icon;
              if (item.to) {
                const active = location.pathname.startsWith(item.to);
                return (
                  <li key={item.label}>
                    <Link
                      to={item.to}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        active
                          ? 'bg-brand-soft text-brand-soft-foreground'
                          : 'text-ink-secondary hover:bg-subtle hover:text-ink',
                      )}
                    >
                      <Icon aria-hidden="true" className="size-4 shrink-0" />
                      {item.label}
                    </Link>
                  </li>
                );
              }
              return (
                <li key={item.label}>
                  <span
                    aria-disabled="true"
                    className="flex h-9 cursor-not-allowed items-center gap-2.5 rounded-md px-2.5 text-sm text-ink-muted"
                  >
                    <Icon aria-hidden="true" className="size-4 shrink-0" />
                    {item.label}
                  </span>
                </li>
              );
            })}
          </ul>
        </nav>

        <div ref={userMenuRef} className="relative mt-auto border-t border-line p-3">
          {userMenuOpen ? (
            <div
              id="user-menu"
              role="menu"
              aria-label="用户菜单"
              className="absolute bottom-full left-3 right-3 z-40 mb-2 rounded-xl border border-line bg-surface p-1.5 shadow-lg"
            >
              {accountMenuItems.map((item) => {
                const Icon = item.icon;
                const active = item.end
                  ? location.pathname === item.to
                  : location.pathname.startsWith(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    role="menuitem"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setUserMenuOpen(false)}
                    className={cn(
                      'flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      active
                        ? 'bg-brand-soft text-brand-soft-foreground'
                        : 'text-ink-secondary hover:bg-subtle hover:text-ink',
                    )}
                  >
                    <Icon aria-hidden="true" className="size-4 shrink-0" />
                    {item.label}
                  </Link>
                );
              })}

              <div className="my-1.5 border-t border-line" />

              <div className="px-1 py-0.5">
                <ThemeSwitcher compact />
              </div>

              <div className="my-1.5 border-t border-line" />

              <button
                type="button"
                role="menuitem"
                disabled={signOutMutation.isPending}
                onClick={() => signOutMutation.mutate()}
                className="flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] font-medium text-danger transition-colors hover:bg-danger-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <LogOut aria-hidden="true" className="size-4 shrink-0" />
                {signOutMutation.isPending ? '退出中…' : '退出登录'}
              </button>
            </div>
          ) : null}

          <button
            type="button"
            aria-label="当前用户"
            aria-haspopup="menu"
            aria-expanded={userMenuOpen}
            aria-controls="user-menu"
            title={user?.email}
            onClick={() => setUserMenuOpen((open) => !open)}
            className="flex w-full items-center justify-between gap-2.5 rounded-xl border border-brand/30 bg-brand-soft px-3 py-2 text-left transition-colors hover:border-brand/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-full border border-brand/20 bg-surface text-xs font-semibold text-brand-soft-foreground"
              >
                {avatarInitial}
              </span>
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="truncate text-[13px] font-semibold text-ink">{displayName}</span>
                {role ? (
                  <span className="text-[11px] font-medium text-brand-soft-foreground">{role}</span>
                ) : null}
              </span>
            </span>
            <ChevronsUpDown
              aria-hidden="true"
              className="size-4 shrink-0 text-brand-soft-foreground"
            />
          </button>

          {signOutMutation.error ? (
            <p role="alert" className="mt-1.5 px-1 text-xs text-danger">
              {signOutMutation.error.message}
            </p>
          ) : null}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <main className="flex-1 p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
