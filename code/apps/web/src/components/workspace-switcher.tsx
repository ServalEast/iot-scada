import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { createWorkspaceSchema, type CreateWorkspaceInput } from '@iot-scada/shared';
import { Modal } from '@/components/modal';
import { Button } from '@/components/ui/button';
import {
  activateWorkspace,
  createWorkspace,
  fetchWorkspaces,
  meQueryKey,
  workspacesQueryKey,
} from '@/lib/api';
import { sessionQueryKey } from '@/lib/auth';
import { cn } from '@/lib/utils';

const inputClassName =
  'mt-1.5 h-10 w-full rounded-lg border border-line bg-surface px-3 text-[13px] text-ink placeholder:text-ink-muted transition-colors focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 aria-[invalid=true]:border-danger';

function CreateWorkspaceDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CreateWorkspaceInput>({
    resolver: zodResolver(createWorkspaceSchema),
    defaultValues: { name: '' },
  });

  const mutation = useMutation({
    mutationFn: createWorkspace,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: meQueryKey }),
        queryClient.invalidateQueries({ queryKey: workspacesQueryKey }),
        queryClient.invalidateQueries({ queryKey: sessionQueryKey }),
      ]);
      onClose();
    },
  });

  return (
    <Modal titleId="create-workspace-title" onClose={onClose} className="max-w-[400px]">
      <h2 id="create-workspace-title" className="text-lg font-bold leading-[1.2] text-ink">
        新建 Workspace
      </h2>
      <form
        aria-label="新建 Workspace"
        noValidate
        className="mt-4"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
      >
        <label
          htmlFor="create-workspace-name"
          className="block text-[13px] font-medium leading-[1.2] text-ink-secondary"
        >
          Workspace 名称
        </label>
        <input
          id="create-workspace-name"
          type="text"
          autoComplete="off"
          placeholder="例如：城东污水处理站"
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? 'create-workspace-name-error' : undefined}
          className={inputClassName}
          {...register('name')}
        />
        {errors.name ? (
          <p id="create-workspace-name-error" className="mt-1 text-xs leading-[1.3] text-danger">
            {errors.name.message}
          </p>
        ) : null}

        {mutation.error ? (
          <div
            role="alert"
            className="mt-4 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs leading-relaxed text-danger-soft-foreground"
          >
            {mutation.error.message}
          </div>
        ) : null}

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" className="h-10 rounded-lg" onClick={onClose}>
            取消
          </Button>
          <Button type="submit" className="h-10 rounded-lg" disabled={mutation.isPending}>
            {mutation.isPending ? '创建中…' : '创建'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface WorkspaceSwitcherProps {
  workspaceName: string;
  activeWorkspaceId?: string;
}

export function WorkspaceSwitcher({ workspaceName, activeWorkspaceId }: WorkspaceSwitcherProps) {
  const queryClient = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const workspacesQuery = useQuery({
    queryKey: workspacesQueryKey,
    queryFn: fetchWorkspaces,
  });
  const workspaces = workspacesQuery.data?.workspaces ?? [];

  const activateMutation = useMutation({
    mutationFn: activateWorkspace,
    onSuccess: async () => {
      setMenuOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: meQueryKey }),
        queryClient.invalidateQueries({ queryKey: workspacesQueryKey }),
        queryClient.invalidateQueries({ queryKey: sessionQueryKey }),
      ]);
    },
  });

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [menuOpen]);

  const handleSelect = (targetId: string) => {
    if (targetId === activeWorkspaceId) {
      setMenuOpen(false);
      return;
    }
    activateMutation.mutate(targetId);
  };

  return (
    <>
      <div ref={containerRef} className="relative">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls="workspace-switcher-menu"
          onClick={() => setMenuOpen((open) => !open)}
          className="flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-line bg-subtle px-2.5 text-[13px] font-semibold text-ink transition-colors hover:border-brand/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="truncate">{workspaceName}</span>
          <svg
            aria-hidden="true"
            className="size-4 shrink-0 text-ink-secondary"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5.5 6.25 8 3.75l2.5 2.5" />
            <path d="M5.5 9.75 8 12.25l2.5-2.5" />
          </svg>
        </button>

        {menuOpen ? (
          <div
            id="workspace-switcher-menu"
            role="menu"
            aria-label="切换 Workspace"
            className="absolute left-0 right-0 z-40 mt-1 max-h-72 overflow-auto rounded-lg border border-line bg-surface p-1 shadow-lg"
          >
            {workspacesQuery.isPending ? (
              <p className="px-2.5 py-2 text-xs text-ink-muted">加载中…</p>
            ) : null}
            {workspacesQuery.isError ? (
              <p role="alert" className="px-2.5 py-2 text-xs text-danger">
                {workspacesQuery.error.message}
              </p>
            ) : null}
            {workspaces.map((workspace) => {
              const active = workspace.id === activeWorkspaceId;
              return (
                <button
                  key={workspace.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  disabled={activateMutation.isPending}
                  onClick={() => handleSelect(workspace.id)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    active
                      ? 'bg-brand-soft text-brand-soft-foreground'
                      : 'text-ink hover:bg-subtle',
                  )}
                >
                  <span className="truncate font-medium">{workspace.name}</span>
                  <span className="shrink-0 text-[11px] text-ink-secondary">{workspace.role}</span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {activateMutation.error ? (
        <p role="alert" className="mt-1.5 text-xs leading-relaxed text-danger">
          {activateMutation.error.message}
        </p>
      ) : null}

      <button
        type="button"
        onClick={() => {
          setMenuOpen(false);
          setCreateOpen(true);
        }}
        className="mt-2 flex h-7 w-full items-center gap-1 rounded-sm px-2 text-xs font-medium text-brand transition-colors hover:text-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        + 新建 Workspace
      </button>

      {createOpen ? <CreateWorkspaceDialog onClose={() => setCreateOpen(false)} /> : null}
    </>
  );
}
