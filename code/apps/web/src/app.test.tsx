import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp, requestsTo } from '@/test/app-harness';

describe('App Shell', () => {
  it('renders the minimal console shell without group headings, stack status, or duplicated controls', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({ signedIn: true, route: '/' });

    expect(await screen.findByText('iot-scada')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: '默认 Workspace' })).toBeInTheDocument();

    // No redundant group headings, exposed create link, stack status, or level-1 header bar
    expect(screen.queryByText('当前 Workspace')).not.toBeInTheDocument();
    expect(screen.queryByText('空间与账号')).not.toBeInTheDocument();
    expect(screen.queryByText('规划中模块')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ 新建 Workspace' })).not.toBeInTheDocument();
    expect(screen.queryByText('点击头像展开菜单')).not.toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/数据库已连接|数据库连接失败|正在检查数据库/),
    ).not.toBeInTheDocument();

    // Active Workspace name appears solely in the top-left switcher
    expect(screen.getAllByText('默认 Workspace')).toHaveLength(1);

    // Business modules sit directly in the sidebar navigation
    const nav = screen.getByRole('navigation', { name: '主导航' });
    expect(within(nav).getByRole('link', { name: '设备接入' })).toHaveAttribute(
      'href',
      '/gateways',
    );
    expect(within(nav).getByRole('link', { name: '组态画布' })).toHaveAttribute(
      'href',
      '/canvases',
    );
    expect(within(nav).getByRole('link', { name: '图表大屏' })).toHaveAttribute(
      'href',
      '/dashboards',
    );
    expect(within(nav).queryByText(/· M3/)).not.toBeInTheDocument();
    expect(within(nav).getByText('告警通知 · M4')).toHaveAttribute('aria-disabled', 'true');

    // Top-right duplicated controls are removed before opening the user menu
    expect(screen.queryByRole('group', { name: '主题切换' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '退出登录' })).not.toBeInTheDocument();

    // Bottom-left User menu trigger shows initial, display name, and Role
    const userTrigger = screen.getByRole('button', { name: '当前用户' });
    expect(within(userTrigger).getByText('周')).toBeInTheDocument();
    expect(within(userTrigger).getByText('周站长')).toBeInTheDocument();
    expect(within(userTrigger).getByText('Owner')).toBeInTheDocument();

    // Open dropdown menu and check consolidated items + compact theme switcher
    await user.click(userTrigger);
    const menu = await screen.findByRole('menu', { name: '用户菜单' });
    expect(within(menu).getByRole('menuitem', { name: '成员与邀请' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: '空间设置' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: '个人资料' })).toBeInTheDocument();
    expect(within(menu).queryByText('外观主题')).not.toBeInTheDocument();

    const themeGroup = within(menu).getByRole('group', { name: '主题切换' });
    expect(within(themeGroup).getByRole('button', { name: '系统' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(themeGroup).getByRole('button', { name: '浅色' })).toBeInTheDocument();
    expect(within(themeGroup).getByRole('button', { name: '深色' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: '退出登录' })).toBeInTheDocument();

    // Theme switching works inside the dropdown
    await user.click(within(themeGroup).getByRole('button', { name: '深色' }));
    expect(document.documentElement).toHaveClass('dark');
    expect(window.localStorage.getItem('iot-scada-theme')).toBe('dark');

    // Escape closes the dropdown
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('menu', { name: '用户菜单' })).not.toBeInTheDocument();
    });

    expect(requestsTo(stub.requests, 'GET', '/api/me')).toHaveLength(1);
    expect(requestsTo(stub.requests, 'GET', '/api/health')).toHaveLength(0);
  });

  it('navigates from the sidebar to the Canvases and Dashboards placeholder pages', async () => {
    const user = userEvent.setup();
    renderApp({ signedIn: true, route: '/' });

    await user.click(await screen.findByRole('link', { name: '组态画布' }));
    expect(await screen.findByRole('heading', { level: 1, name: '组态画布' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '组态画布' })).toHaveAttribute('aria-current', 'page');

    await user.click(screen.getByRole('link', { name: '图表大屏' }));
    expect(await screen.findByRole('heading', { level: 1, name: '图表大屏' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '图表大屏' })).toHaveAttribute('aria-current', 'page');
  });

  it('navigates to members, settings, and profile from the bottom-left User dropdown', async () => {
    const user = userEvent.setup();
    renderApp({ signedIn: true, route: '/' });

    const trigger = await screen.findByRole('button', { name: '当前用户' });
    await user.click(trigger);
    await user.click(
      within(await screen.findByRole('menu', { name: '用户菜单' })).getByRole('menuitem', {
        name: '空间设置',
      }),
    );

    expect(await screen.findByLabelText('Workspace 名称')).toHaveValue('默认 Workspace');
    expect(screen.queryByRole('menu', { name: '用户菜单' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '当前用户' }));
    await user.click(
      within(await screen.findByRole('menu', { name: '用户菜单' })).getByRole('menuitem', {
        name: '个人资料',
      }),
    );

    expect(await screen.findByLabelText('昵称')).toHaveValue('周站长');
    expect(screen.queryByRole('menu', { name: '用户菜单' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '当前用户' }));
    await user.click(
      within(await screen.findByRole('menu', { name: '用户菜单' })).getByRole('menuitem', {
        name: '成员与邀请',
      }),
    );

    expect(await screen.findByRole('tab', { name: '成员 (3)' })).toBeInTheDocument();
  });
});
