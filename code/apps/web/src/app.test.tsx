import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderApp, requestsTo } from '@/test/app-harness';

describe('App Shell', () => {
  it('renders the Simplified Chinese shell with the authenticated User and reports PostgreSQL health', async () => {
    const { stub } = renderApp({ signedIn: true, route: '/' });

    expect(
      await screen.findByRole('heading', { level: 1, name: '成员与邀请管理' }),
    ).toBeInTheDocument();
    expect(screen.getByText('iot-scada')).toBeInTheDocument();
    expect(await screen.findAllByText('默认 Workspace / 成员与邀请')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /默认 Workspace/ })).toBeInTheDocument();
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

    const userChip = screen.getByLabelText('当前用户');
    expect(within(userChip).getByText('林工')).toBeInTheDocument();
    expect(within(userChip).getByText('Owner')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '退出登录' })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('数据库已连接');
    });

    expect(requestsTo(stub.requests, 'GET', '/api/me')).toHaveLength(1);
    expect(requestsTo(stub.requests, 'GET', '/api/health')).toHaveLength(1);
    const [healthCall] = stub.fetchMock.mock.calls.filter(([input]) => {
      const url =
        typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      return url.includes('/api/health');
    });
    expect(healthCall).toBeDefined();
  });

  it('shows a database failure status when the API reports the database is down', async () => {
    renderApp({ signedIn: true, route: '/', health: 'error' });

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('数据库连接失败');
    });
  });

  it('shows a database failure status when the API request fails', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    renderApp({ signedIn: true, route: '/', health: 'network-error' });

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('数据库连接失败');
    });
    consoleErrorSpy.mockRestore();
  });
});
