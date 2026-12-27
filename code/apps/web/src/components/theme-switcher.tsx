import { cn } from '@/lib/utils';
import { useTheme } from './theme-context';

const themeOptions = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
] as const;

export function ThemeSwitcher() {
  const { theme, setTheme } = useTheme();

  return (
    <div
      role="group"
      aria-label="主题切换"
      className="inline-flex h-8 items-center rounded-md bg-subtle p-0.5"
    >
      {themeOptions.map((option) => {
        const active = theme === option.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => setTheme(option.value)}
            className={cn(
              'h-7 rounded-sm px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              active ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink-secondary',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
