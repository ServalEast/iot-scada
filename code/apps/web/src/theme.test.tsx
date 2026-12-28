import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ThemeProvider } from '@/components/theme-provider';
import { ThemeSwitcher } from '@/components/theme-switcher';
import { installMatchMedia } from '@/test/match-media';

function renderSwitcher() {
  return render(
    <ThemeProvider>
      <ThemeSwitcher />
    </ThemeProvider>,
  );
}

describe('theme switching', () => {
  it('defaults to System and follows the OS dark preference', () => {
    installMatchMedia(true);

    renderSwitcher();

    expect(screen.getByRole('button', { name: '跟随系统' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(document.documentElement).toHaveClass('dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'system');
    expect(document.documentElement).toHaveAttribute('data-resolved-theme', 'dark');
  });

  it('switches between Light, Dark and System and persists the preference', async () => {
    const user = userEvent.setup();
    installMatchMedia(false);

    renderSwitcher();

    await user.click(screen.getByRole('button', { name: '浅色' }));
    expect(screen.getByRole('button', { name: '浅色' })).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement).not.toHaveClass('dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
    expect(window.localStorage.getItem('iot-scada-theme')).toBe('light');

    await user.click(screen.getByRole('button', { name: '深色' }));
    expect(screen.getByRole('button', { name: '深色' })).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement).toHaveClass('dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(window.localStorage.getItem('iot-scada-theme')).toBe('dark');

    await user.click(screen.getByRole('button', { name: '跟随系统' }));
    expect(screen.getByRole('button', { name: '跟随系统' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(document.documentElement).not.toHaveClass('dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'system');
    expect(window.localStorage.getItem('iot-scada-theme')).toBe('system');
  });

  it('restores a persisted theme preference on mount', () => {
    window.localStorage.setItem('iot-scada-theme', 'dark');
    installMatchMedia(false);

    renderSwitcher();

    expect(screen.getByRole('button', { name: '深色' })).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement).toHaveClass('dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  });

  it('follows OS theme changes while in System mode', () => {
    const media = installMatchMedia(false);

    renderSwitcher();
    expect(document.documentElement).not.toHaveClass('dark');

    act(() => {
      media.fireChange(true);
    });

    expect(document.documentElement).toHaveClass('dark');
    expect(document.documentElement).toHaveAttribute('data-resolved-theme', 'dark');
  });

  it('falls back to System when the stored value is invalid', () => {
    window.localStorage.setItem('iot-scada-theme', 'solarized');
    installMatchMedia(true);

    renderSwitcher();

    expect(screen.getByRole('button', { name: '跟随系统' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(document.documentElement).toHaveClass('dark');
  });
});
