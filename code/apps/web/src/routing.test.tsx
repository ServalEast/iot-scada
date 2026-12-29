import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp, requestsTo } from '@/test/app-harness';

describe('protected routing and sign-out', () => {
  it('redirects unauthenticated access to the protected shell to the Auth screen', async () => {
    const { stub } = renderApp({ signedIn: false, route: '/' });

    expect(await screen.findByRole('heading', { level: 1, name: '欢迎回来' })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 1, name: '成员与邀请管理' }),
    ).not.toBeInTheDocument();
    expect(requestsTo(stub.requests, 'GET', '/api/me')).toHaveLength(0);
  });

  it('signs out from the bottom-left User dropdown and returns to the Auth screen', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({ signedIn: true, route: '/' });

    const trigger = await screen.findByRole('button', { name: '当前用户' });
    await user.click(trigger);
    const menu = await screen.findByRole('menu', { name: '用户菜单' });
    await user.click(within(menu).getByRole('menuitem', { name: '退出登录' }));

    expect(await screen.findByRole('heading', { level: 1, name: '欢迎回来' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '当前用户' })).not.toBeInTheDocument();
    });
    expect(requestsTo(stub.requests, 'POST', '/api/auth/sign-out')).toHaveLength(1);

    const form = screen.getByRole('form', { name: '登录' });
    expect(within(form).getByLabelText('邮箱')).toBeInTheDocument();
    expect(stub.state.signedIn).toBe(false);
  });
});
