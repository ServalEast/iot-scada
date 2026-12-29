import { Monitor, Moon, Sun } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useTheme } from './theme-context';

const defaultThemeOptions = [
  { value: 'system', label: '跟随系统', icon: Monitor },
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
] as const;

const compactThemeOptions = [
  { value: 'system', label: '系统', icon: Monitor },
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
] as const;

export function ThemeSwitcher({ compact = false }: { compact?: boolean }) {
  const { theme, setTheme } = useTheme();
  const options = compact ? compactThemeOptions : defaultThemeOptions;

  return (
    <div
      role="group"
      aria-label="主题切换"
      className={cn(
        'inline-flex h-8 items-center rounded-md bg-subtle p-0.5',
        compact && 'flex w-full',
      )}
    >
      {options.map((option) => {
        const active = theme === option.value;
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => setTheme(option.value)}
            className={cn(
              'inline-flex h-7 items-center justify-center gap-1 rounded-sm text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              compact ? 'flex-1 px-1.5' : 'gap-1.5 px-2.5',
              active ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink-secondary',
            )}
          >
            {compact ? null : <Icon aria-hidden="true" className="size-3.5 shrink-0" />}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
