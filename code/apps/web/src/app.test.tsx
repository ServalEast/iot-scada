import { render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import App from '@/app';
import { ThemeProvider } from '@/components/theme-provider';
import { installMatchMedia } from '@/test/match-media';

function stubHealthFetch(status: 'ok' | 'error') {
  const healthy = status === 'ok';
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({ status, database: healthy ? 'up' : 'down' }), {
        status: healthy ? 200 : 503,
        headers: { 'content-type': 'application/json' },
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderApp() {
  return render(
    <ThemeProvider>
      <App />
    </ThemeProvider>,
  );
}

describe('App Shell', () => {
  it('renders the Simplified Chinese shell and reports PostgreSQL health through the typed API client', async () => {
    installMatchMedia(false);
    const fetchMock = stubHealthFetch('ok');

    renderApp();

    expect(screen.getByText('iot-scada')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: '成员与邀请' })).toBeInTheDocument();
    expect(screen.getByText('城东污水处理站 / 成员与邀请')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /城东污水处理站/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ 新建 Workspace' })).toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: '主导航' });
    expect(within(nav).getByText('成员与邀请')).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByText('空间设置')).toBeInTheDocument();
    expect(within(nav).getByText('个人资料')).toBeInTheDocument();
    expect(within(nav).getByText('设备接入 M2')).toHaveAttribute('aria-disabled', 'true');
    expect(within(nav).getByText('组态画布 M3')).toHaveAttribute('aria-disabled', 'true');
    expect(within(nav).getByText('图表大屏 M3')).toHaveAttribute('aria-disabled', 'true');
    expect(within(nav).getByText('告警通知 M4')).toHaveAttribute('aria-disabled', 'true');

    expect(screen.getByRole('group', { name: '主题切换' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '跟随系统' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText('访客')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('数据库已连接');
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input] = fetchMock.mock.calls[0] ?? [];
    const url =
      typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
    expect(url).toContain('/api/health');
  });

  it('shows a database failure status when the API reports the database is down', async () => {
    installMatchMedia(false);
    stubHealthFetch('error');

    renderApp();

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('数据库连接失败');
    });
  });

  it('shows a database failure status when the API request fails', async () => {
    installMatchMedia(false);
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));

    renderApp();

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('数据库连接失败');
    });
    consoleErrorSpy.mockRestore();
  });
});
