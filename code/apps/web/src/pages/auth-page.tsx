import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { ThemeSwitcher } from '@/components/theme-switcher';
import { authClient } from '@/lib/auth-client';
import { getAuthErrorMessage } from '@/lib/auth-errors';
import { sessionQueryKey, useAuthSession } from '@/lib/auth';
import { cn } from '@/lib/utils';

type AuthTab = 'login' | 'register';

const loginSchema = z.object({
  email: z.string().trim().min(1, '请输入邮箱').pipe(z.email('请输入有效的邮箱地址')),
  password: z.string().min(1, '请输入密码').min(8, '密码至少需要 8 位'),
});

const registerSchema = z.object({
  name: z.string().trim().min(1, '请输入姓名'),
  email: z.string().trim().min(1, '请输入邮箱').pipe(z.email('请输入有效的邮箱地址')),
  password: z.string().min(1, '请输入密码').min(8, '密码至少需要 8 位'),
});

type LoginValues = z.infer<typeof loginSchema>;
type RegisterValues = z.infer<typeof registerSchema>;

const inputClassName =
  'h-[42px] w-full rounded-lg border border-line bg-surface px-3 text-[13px] text-ink placeholder:text-ink-muted transition-colors focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 aria-[invalid=true]:border-danger';

const HIGHLIGHTS = [
  {
    title: '多空间权限隔离',
    description: '通过 Workspace 与固定三档 Role（Owner / Editor / Viewer）管理站点与成员。',
  },
  {
    title: '浅色 / 深色双主题',
    description: '默认跟随系统外观，兼顾日常后台管理与监控室暗色大屏体验。',
  },
  {
    title: '内置污水处理站示范',
    description: 'M2 起自带设备模拟器与 MQTT 接入，开箱体验完整采集监控链路。',
  },
] as const;

const AUTH_HINT =
  '提示：新 User 注册成功后，系统将自动创建一个默认 Workspace，并将你设为唯一 Owner。';

function BrandPanel() {
  return (
    <aside className="relative flex shrink-0 flex-col overflow-hidden bg-[#0f172a] px-6 py-10 text-[#f8fafc] sm:px-10 lg:px-16 lg:pb-11 lg:pt-[88px]">
      <div aria-hidden="true" className="absolute inset-y-0 left-0 w-1.5 bg-[#0284c7]" />

      <div className="relative flex items-center gap-4">
        <div
          aria-hidden="true"
          className="flex size-11 items-center justify-center rounded-[10px] bg-[#0284c7] text-lg font-bold leading-[1.2] text-white"
        >
          SC
        </div>
        <span className="text-[28px] font-bold leading-[1.2] text-white">iot-scada</span>
      </div>

      <p className="relative mt-9 text-[22px] font-semibold leading-[1.2] text-[#e2e8f0]">
        开源工业物联网与组态监控平台
      </p>
      <p className="relative mt-3.5 max-w-[420px] text-sm leading-relaxed text-[#94a3b8]">
        轻量多 Workspace 隔离、实时设备采集、拖拽式 SCADA 组态与多渠道告警。
      </p>

      <div className="relative mt-10 hidden max-w-[420px] flex-col gap-[22px] lg:mt-[68px] lg:flex">
        {HIGHLIGHTS.map((highlight) => (
          <div
            key={highlight.title}
            className="flex min-h-[88px] items-start gap-3 rounded-[10px] border border-[#334155] bg-[#1e293b] px-[22px] py-4"
          >
            <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-[#38bdf8]" />
            <div className="min-w-0">
              <p className="text-sm font-semibold leading-[1.2] text-[#f8fafc]">
                {highlight.title}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-[#94a3b8]">
                {highlight.description}
              </p>
            </div>
          </div>
        ))}
      </div>

      <p className="relative mt-auto hidden pt-10 text-xs leading-[1.2] text-[#64748b] lg:block">
        MIT License · Open Source Platform
      </p>
    </aside>
  );
}

interface AuthFormProps {
  onAuthenticated: () => Promise<void>;
}

function FormField({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[13px] font-medium leading-[1.2] text-ink-secondary">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs leading-[1.3] text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function MutationError({ message }: { message?: string }) {
  if (!message) {
    return null;
  }
  return (
    <div
      role="alert"
      className="mt-4 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs leading-relaxed text-danger-soft-foreground"
    >
      {message}
    </div>
  );
}

function LoginForm({ onAuthenticated }: AuthFormProps) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const mutation = useMutation({
    mutationFn: async (values: LoginValues) => {
      const result = await authClient.signIn.email({
        email: values.email,
        password: values.password,
      });
      if (result.error) {
        throw new Error(getAuthErrorMessage(result.error, 'login'));
      }
      if (!result.data) {
        throw new Error(getAuthErrorMessage(null, 'login'));
      }
    },
    onSuccess: async () => {
      await onAuthenticated();
    },
  });

  return (
    <form
      aria-label="登录"
      noValidate
      className="mt-6"
      onSubmit={handleSubmit((values) => mutation.mutate(values))}
    >
      <div className="flex flex-col gap-4">
        <FormField id="login-email" label="邮箱" error={errors.email?.message}>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            placeholder="owner@example.com"
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? 'login-email-error' : undefined}
            className={inputClassName}
            {...register('email')}
          />
        </FormField>

        <FormField id="login-password" label="密码" error={errors.password?.message}>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            placeholder="请输入密码"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? 'login-password-error' : undefined}
            className={inputClassName}
            {...register('password')}
          />
        </FormField>
      </div>

      <MutationError message={mutation.error?.message} />

      <Button
        type="submit"
        disabled={mutation.isPending}
        className="mt-6 h-11 w-full rounded-lg text-sm font-medium"
      >
        {mutation.isPending ? '登录中…' : '登录'}
      </Button>
    </form>
  );
}

function RegisterForm({ onAuthenticated }: AuthFormProps) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: '', password: '' },
  });

  const mutation = useMutation({
    mutationFn: async (values: RegisterValues) => {
      const result = await authClient.signUp.email({
        name: values.name,
        email: values.email,
        password: values.password,
      });
      if (result.error) {
        throw new Error(getAuthErrorMessage(result.error, 'register'));
      }
      if (!result.data) {
        throw new Error(getAuthErrorMessage(null, 'register'));
      }
    },
    onSuccess: async () => {
      await onAuthenticated();
    },
  });

  return (
    <form
      aria-label="注册"
      noValidate
      className="mt-6"
      onSubmit={handleSubmit((values) => mutation.mutate(values))}
    >
      <div className="flex flex-col gap-4">
        <FormField id="register-name" label="姓名" error={errors.name?.message}>
          <input
            id="register-name"
            type="text"
            autoComplete="name"
            placeholder="请输入姓名"
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? 'register-name-error' : undefined}
            className={inputClassName}
            {...register('name')}
          />
        </FormField>

        <FormField id="register-email" label="邮箱" error={errors.email?.message}>
          <input
            id="register-email"
            type="email"
            autoComplete="email"
            placeholder="owner@example.com"
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? 'register-email-error' : undefined}
            className={inputClassName}
            {...register('email')}
          />
        </FormField>

        <FormField id="register-password" label="密码" error={errors.password?.message}>
          <input
            id="register-password"
            type="password"
            autoComplete="new-password"
            placeholder="至少 8 位"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? 'register-password-error' : undefined}
            className={inputClassName}
            {...register('password')}
          />
        </FormField>
      </div>

      <MutationError message={mutation.error?.message} />

      <Button
        type="submit"
        disabled={mutation.isPending}
        className="mt-6 h-11 w-full rounded-lg text-sm font-medium"
      >
        {mutation.isPending ? '注册中…' : '注册'}
      </Button>
    </form>
  );
}

export function AuthPage() {
  const [tab, setTab] = useState<AuthTab>('login');
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useAuthSession();

  const from = (location.state as { from?: string } | null)?.from;
  const redirectTo = from && from.startsWith('/') && from !== '/login' ? from : '/';

  if (session.data) {
    return <Navigate to={redirectTo} replace />;
  }

  const handleAuthenticated = async () => {
    await queryClient.invalidateQueries({ queryKey: sessionQueryKey });
    navigate(redirectTo, { replace: true });
  };

  const isLogin = tab === 'login';

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink lg:grid lg:grid-cols-[560px_minmax(0,1fr)]">
      <BrandPanel />

      <main className="relative flex min-h-[calc(100vh-200px)] flex-1 flex-col px-4 pb-10 pt-20 sm:px-6 lg:min-h-screen lg:px-10 lg:py-24">
        <div className="absolute right-4 top-5 sm:right-6 lg:right-9 lg:top-7">
          <ThemeSwitcher />
        </div>

        <div className="flex flex-1 items-center justify-center">
          <section
            aria-label="登录或注册"
            className="w-full max-w-[420px] rounded-[14px] border border-line bg-surface p-6 shadow-sm sm:p-9"
          >
            <div
              role="tablist"
              aria-label="登录或注册"
              className="flex h-10 items-center rounded-lg bg-subtle p-1"
            >
              {(
                [
                  { value: 'login', label: '登录' },
                  { value: 'register', label: '注册' },
                ] as const
              ).map((option) => {
                const active = tab === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="tab"
                    id={`auth-tab-${option.value}`}
                    aria-selected={active}
                    aria-controls={`auth-panel-${option.value}`}
                    onClick={() => setTab(option.value)}
                    className={cn(
                      'h-8 flex-1 rounded-md text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      active
                        ? 'bg-surface font-semibold text-ink shadow-sm'
                        : 'font-medium text-ink-muted hover:text-ink-secondary',
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            <div role="tabpanel" id={`auth-panel-${tab}`} aria-labelledby={`auth-tab-${tab}`}>
              <div className="mt-6">
                <h1 className="text-[22px] font-bold leading-[1.2] text-ink">
                  {isLogin ? '欢迎回来' : '创建账号'}
                </h1>
                <p className="mt-1.5 text-[13px] leading-[1.2] text-ink-muted">
                  {isLogin ? '使用邮箱与密码登录你的账号' : '使用邮箱与密码注册新账号'}
                </p>
              </div>

              {isLogin ? (
                <LoginForm onAuthenticated={handleAuthenticated} />
              ) : (
                <RegisterForm onAuthenticated={handleAuthenticated} />
              )}
            </div>

            <div className="mt-6 rounded-lg border border-[#bae6fd] bg-[#f0f9ff] px-4 py-3.5 text-xs leading-relaxed text-[#0369a1] dark:border-brand-soft-foreground/40 dark:bg-brand-soft dark:text-brand-soft-foreground">
              {AUTH_HINT}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
