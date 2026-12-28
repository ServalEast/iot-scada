import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MIN_PASSWORD_LENGTH,
  updateProfileSchema,
  type UpdateProfileInput,
  type ThemePreference,
} from '@iot-scada/shared';
import { useEffect, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useTheme } from '@/components/theme-context';
import { Button } from '@/components/ui/button';
import { ApiRequestError, changePassword, fetchMe, meQueryKey, updateProfile } from '@/lib/api';
import { sessionQueryKey } from '@/lib/auth';
import { cn } from '@/lib/utils';

const inputClassName =
  'h-10 w-full rounded-lg border border-line bg-surface px-3 text-[13px] text-ink placeholder:text-ink-muted transition-colors focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-secondary aria-[invalid=true]:border-danger';

const labelClassName = 'text-[13px] font-medium leading-[1.2] text-ink-secondary';

const passwordFormSchema = z
  .object({
    currentPassword: z.string({ error: '请输入当前密码' }).min(1, '请输入当前密码'),
    newPassword: z
      .string({ error: '请输入新密码' })
      .min(MIN_PASSWORD_LENGTH, '新密码至少需要 8 位')
      .max(128, '新密码不能超过 128 个字符'),
    confirmPassword: z.string({ error: '请再次输入新密码' }).min(1, '请再次输入新密码'),
  })
  .refine((values) => values.newPassword === values.confirmPassword, {
    path: ['confirmPassword'],
    message: '两次输入的新密码不一致',
  });

type PasswordFormValues = z.infer<typeof passwordFormSchema>;

interface ThemeCardOption {
  value: ThemePreference;
  title: string;
  description: string;
  swatchClassName: string;
}

const themeCardOptions: readonly ThemeCardOption[] = [
  {
    value: 'system',
    title: '跟随系统',
    description: '自动匹配操作系统亮暗模式',
    swatchClassName: 'border border-ink bg-[#f8fafc]',
  },
  {
    value: 'light',
    title: '浅色模式',
    description: '明亮清晰的日间控制台界面',
    swatchClassName: 'border border-line bg-white',
  },
  {
    value: 'dark',
    title: '深色模式',
    description: '低眩光暗色，适合监控室大屏',
    swatchClassName: 'border border-[#334155] bg-[#0f172a]',
  },
];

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
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={labelClassName}>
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

function resolveErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError) {
    if (error.status === 401) {
      return '登录已过期，请重新登录';
    }
    if (error.code === 'invalid_current_password') {
      return '当前密码不正确';
    }
    if (error.code === 'validation_error') {
      return error.message || fallback;
    }
    if (error.message) {
      return error.message;
    }
  }
  return fallback;
}

function BasicInfoCard() {
  const queryClient = useQueryClient();
  const meQuery = useQuery({ queryKey: meQueryKey, queryFn: fetchMe });
  const loadedName = meQuery.data?.user.name;
  const email = meQuery.data?.user.email ?? '';
  const avatarInitial = (loadedName ?? '').trim().slice(0, 1) || '用';

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<UpdateProfileInput>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: { name: '' },
  });

  useEffect(() => {
    if (loadedName !== undefined) {
      reset({ name: loadedName });
    }
  }, [loadedName, reset]);

  const mutation = useMutation({
    mutationFn: updateProfile,
    onSuccess: async (data) => {
      queryClient.setQueryData(meQueryKey, data);
      await queryClient.invalidateQueries({ queryKey: sessionQueryKey });
    },
  });

  return (
    <form
      aria-label="基本信息"
      noValidate
      className="rounded-xl border border-line bg-surface p-6"
      onSubmit={handleSubmit((values) => mutation.mutate(values))}
    >
      <h2 className="text-base font-bold leading-tight text-ink">基本信息</h2>

      <div className="mt-4 flex items-start gap-6">
        <div
          aria-hidden="true"
          className="flex size-16 shrink-0 items-center justify-center rounded-full bg-brand-solid text-2xl font-bold leading-none text-white"
        >
          {avatarInitial}
        </div>

        <div className="min-w-0 flex-1">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <FormField id="profile-name" label="昵称" error={errors.name?.message}>
              <input
                id="profile-name"
                type="text"
                autoComplete="nickname"
                placeholder="请输入昵称"
                aria-invalid={errors.name ? true : undefined}
                aria-describedby={errors.name ? 'profile-name-error' : undefined}
                className={inputClassName}
                {...register('name')}
              />
            </FormField>

            <FormField id="profile-email" label="邮箱（不可修改）">
              <input
                id="profile-email"
                type="email"
                value={email}
                disabled
                readOnly
                className={inputClassName}
              />
            </FormField>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              type="submit"
              disabled={mutation.isPending}
              className="h-10 rounded-lg px-6 text-[13px] font-medium"
            >
              {mutation.isPending ? '保存中…' : '保存资料'}
            </Button>
            {mutation.isSuccess ? (
              <span role="status" className="text-xs text-success">
                资料已保存
              </span>
            ) : null}
            {mutation.error ? (
              <span role="alert" className="text-xs text-danger">
                {resolveErrorMessage(mutation.error, '资料保存失败，请稍后重试')}
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </form>
  );
}

function AppearanceCard() {
  const { theme, setTheme } = useTheme();

  return (
    <section
      aria-labelledby="appearance-heading"
      className="rounded-xl border border-line bg-surface p-6"
    >
      <h2 id="appearance-heading" className="text-base font-bold leading-tight text-ink">
        外观主题
      </h2>

      <div
        role="group"
        aria-label="外观主题"
        className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-3"
      >
        {themeCardOptions.map((option) => {
          const active = theme === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              onClick={() => setTheme(option.value)}
              className={cn(
                'flex flex-col rounded-[10px] bg-surface p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active ? 'border-2 border-brand' : 'border border-line hover:border-ink-muted',
              )}
            >
              <span className="flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className={cn('h-6 w-8 shrink-0 rounded-[5px]', option.swatchClassName)}
                />
                <span
                  className={cn(
                    'text-[13px] font-semibold leading-[1.2]',
                    active ? 'text-brand' : 'text-ink',
                  )}
                >
                  {option.title}
                </span>
              </span>
              <span className="mt-2 text-[11px] leading-[1.4] text-ink-secondary">
                {option.description}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function PasswordCard() {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<PasswordFormValues>({
    resolver: zodResolver(passwordFormSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  const mutation = useMutation({
    mutationFn: changePassword,
    onSuccess: () => {
      reset();
    },
  });

  return (
    <form
      aria-label="修改密码"
      noValidate
      className="rounded-xl border border-line bg-surface p-6"
      onSubmit={handleSubmit((values) =>
        mutation.mutate({
          currentPassword: values.currentPassword,
          newPassword: values.newPassword,
        }),
      )}
    >
      <h2 className="text-base font-bold leading-tight text-ink">修改密码</h2>

      <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-3">
        <FormField
          id="profile-current-password"
          label="当前密码"
          error={errors.currentPassword?.message}
        >
          <input
            id="profile-current-password"
            type="password"
            autoComplete="current-password"
            placeholder="请输入当前密码"
            aria-invalid={errors.currentPassword ? true : undefined}
            aria-describedby={errors.currentPassword ? 'profile-current-password-error' : undefined}
            className={inputClassName}
            {...register('currentPassword')}
          />
        </FormField>

        <FormField id="profile-new-password" label="新密码" error={errors.newPassword?.message}>
          <input
            id="profile-new-password"
            type="password"
            autoComplete="new-password"
            placeholder="请输入至少 8 位新密码"
            aria-invalid={errors.newPassword ? true : undefined}
            aria-describedby={errors.newPassword ? 'profile-new-password-error' : undefined}
            className={inputClassName}
            {...register('newPassword')}
          />
        </FormField>

        <FormField
          id="profile-confirm-password"
          label="确认新密码"
          error={errors.confirmPassword?.message}
        >
          <input
            id="profile-confirm-password"
            type="password"
            autoComplete="new-password"
            placeholder="再次输入新密码"
            aria-invalid={errors.confirmPassword ? true : undefined}
            aria-describedby={errors.confirmPassword ? 'profile-confirm-password-error' : undefined}
            className={inputClassName}
            {...register('confirmPassword')}
          />
        </FormField>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          disabled={mutation.isPending}
          className="h-10 rounded-lg px-6 text-[13px] font-medium"
        >
          {mutation.isPending ? '更新中…' : '更新密码'}
        </Button>
        {mutation.isSuccess ? (
          <span role="status" className="text-xs text-success">
            密码已更新
          </span>
        ) : null}
        {mutation.error ? (
          <span role="alert" className="text-xs text-danger">
            {resolveErrorMessage(mutation.error, '密码修改失败，请稍后重试')}
          </span>
        ) : null}
      </div>
    </form>
  );
}

export function ProfilePage() {
  return (
    <div className="max-w-[820px]">
      <header>
        <h1 className="text-2xl font-bold leading-tight text-ink">个人资料与安全</h1>
        <p className="mt-1.5 text-[13px] leading-[1.2] text-ink-secondary">
          管理你的昵称、界面主题偏好与登录密码
        </p>
      </header>

      <div className="mt-6 flex flex-col gap-6">
        <BasicInfoCard />
        <AppearanceCard />
        <PasswordCard />
      </div>
    </div>
  );
}
