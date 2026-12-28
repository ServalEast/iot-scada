import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp, requestsTo, STUB_PASSWORD } from '@/test/app-harness';

const DISPLAY_NAME = '林工';
const EMAIL = 'owner@example.com';

async function openProfile(route = '/profile') {
  const view = renderApp({ signedIn: true, route });
  expect(
    await screen.findByRole('heading', { level: 1, name: '个人资料与安全' }),
  ).toBeInTheDocument();
  return view;
}

describe('User profile and security page', () => {
  it('navigates from the App Shell to /profile with profile content and read-only email', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({ signedIn: true, route: '/' });

    expect(
      await screen.findByRole('heading', { level: 1, name: '成员与邀请管理' }),
    ).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: '主导航' });
    await user.click(within(nav).getByRole('link', { name: '个人资料' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: '个人资料与安全' }),
    ).toBeInTheDocument();
    expect(screen.getByText('管理你的昵称、界面主题偏好与登录密码')).toBeInTheDocument();
    expect(screen.getByText('个人账号 / 个人资料与安全')).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: '个人资料' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    const basicCard = screen.getByRole('form', { name: '基本信息' });
    expect(within(basicCard).getByText('基本信息')).toBeInTheDocument();
    expect(within(basicCard).getByText('林')).toBeInTheDocument();
    const nameInput = within(basicCard).getByLabelText('昵称');
    await waitFor(() => expect(nameInput).toHaveValue(DISPLAY_NAME));
    const emailInput = within(basicCard).getByLabelText('邮箱（不可修改）');
    expect(emailInput).toHaveValue(EMAIL);
    expect(emailInput).toBeDisabled();
    expect(within(basicCard).getByRole('button', { name: '保存资料' })).toBeInTheDocument();

    expect(screen.getByRole('heading', { level: 2, name: '外观主题' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: '修改密码' })).toBeInTheDocument();
    expect(screen.getByText('自动匹配操作系统亮暗模式')).toBeInTheDocument();
    expect(screen.getByText('明亮清晰的日间控制台界面')).toBeInTheDocument();
    expect(screen.getByText('低眩光暗色，适合监控室大屏')).toBeInTheDocument();

    const passwordForm = screen.getByRole('form', { name: '修改密码' });
    expect(within(passwordForm).getByLabelText('当前密码')).toBeInTheDocument();
    expect(within(passwordForm).getByLabelText('新密码')).toBeInTheDocument();
    expect(within(passwordForm).getByLabelText('确认新密码')).toBeInTheDocument();
    expect(within(passwordForm).getByRole('button', { name: '更新密码' })).toBeInTheDocument();
    expect(requestsTo(stub.requests, 'PATCH', '/api/me')).toHaveLength(0);
  });

  it('redirects unauthenticated access to /profile to the Auth screen', async () => {
    renderApp({ signedIn: false, route: '/profile' });

    expect(await screen.findByRole('heading', { level: 1, name: '欢迎回来' })).toBeInTheDocument();
  });

  it('updates the display name and reflects it in the App Shell user chip', async () => {
    const user = userEvent.setup();
    const { stub } = await openProfile();

    const basicCard = screen.getByRole('form', { name: '基本信息' });
    const nameInput = within(basicCard).getByLabelText('昵称');
    await waitFor(() => expect(nameInput).toHaveValue(DISPLAY_NAME));

    await user.clear(nameInput);
    await user.type(nameInput, '张工');
    await user.click(within(basicCard).getByRole('button', { name: '保存资料' }));

    expect(await screen.findByText('资料已保存')).toBeInTheDocument();
    const patchRequests = requestsTo(stub.requests, 'PATCH', '/api/me');
    expect(patchRequests).toHaveLength(1);
    expect(patchRequests[0]?.body).toEqual({ name: '张工' });
    expect(stub.state.user.name).toBe('张工');

    const userChip = screen.getByLabelText('当前用户');
    expect(within(userChip).getByText('张工')).toBeInTheDocument();
    expect(within(basicCard).getByText('张')).toBeInTheDocument();
    expect(within(basicCard).getByLabelText('邮箱（不可修改）')).toHaveValue(EMAIL);
  });

  it('validates the display name before saving', async () => {
    const user = userEvent.setup();
    const { stub } = await openProfile();

    const basicCard = screen.getByRole('form', { name: '基本信息' });
    const nameInput = within(basicCard).getByLabelText('昵称');
    await waitFor(() => expect(nameInput).toHaveValue(DISPLAY_NAME));

    await user.clear(nameInput);
    await user.click(within(basicCard).getByRole('button', { name: '保存资料' }));

    expect(await screen.findByText('请输入昵称')).toBeInTheDocument();
    expect(requestsTo(stub.requests, 'PATCH', '/api/me')).toHaveLength(0);
  });

  it('syncs the appearance theme cards with the top-bar switcher and persists the choice', async () => {
    const user = userEvent.setup();
    const first = await openProfile();
    const themeGroup = screen.getByRole('group', { name: '外观主题' });
    const topBarSwitcher = screen.getByRole('group', { name: '主题切换' });

    expect(within(themeGroup).getByRole('button', { name: /跟随系统/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(topBarSwitcher).getByRole('button', { name: '跟随系统' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(within(themeGroup).getByRole('button', { name: /深色模式/ }));
    expect(within(themeGroup).getByRole('button', { name: /深色模式/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(topBarSwitcher).getByRole('button', { name: '深色' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(window.localStorage.getItem('iot-scada-theme')).toBe('dark');
    expect(document.documentElement).toHaveClass('dark');

    await user.click(within(topBarSwitcher).getByRole('button', { name: '浅色' }));
    expect(within(themeGroup).getByRole('button', { name: /浅色模式/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(window.localStorage.getItem('iot-scada-theme')).toBe('light');
    expect(document.documentElement).not.toHaveClass('dark');

    first.unmount();
    await openProfile();
    expect(
      within(screen.getByRole('group', { name: '外观主题' })).getByRole('button', {
        name: /浅色模式/,
      }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(screen.getByRole('group', { name: '主题切换' })).getByRole('button', {
        name: '浅色',
      }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('validates the new password length and confirmation match before submitting', async () => {
    const user = userEvent.setup();
    const { stub } = await openProfile();
    const form = screen.getByRole('form', { name: '修改密码' });

    await user.type(within(form).getByLabelText('当前密码'), STUB_PASSWORD);
    await user.type(within(form).getByLabelText('新密码'), 'short');
    await user.type(within(form).getByLabelText('确认新密码'), 'different');
    await user.click(within(form).getByRole('button', { name: '更新密码' }));

    expect(await screen.findByText('新密码至少需要 8 位')).toBeInTheDocument();
    expect(screen.getByText('两次输入的新密码不一致')).toBeInTheDocument();
    expect(requestsTo(stub.requests, 'POST', '/api/me/password')).toHaveLength(0);
  });

  it('changes the password and clears the form on success', async () => {
    const user = userEvent.setup();
    const { stub } = await openProfile();
    const form = screen.getByRole('form', { name: '修改密码' });

    await user.type(within(form).getByLabelText('当前密码'), STUB_PASSWORD);
    await user.type(within(form).getByLabelText('新密码'), 'NewPassw0rd!');
    await user.type(within(form).getByLabelText('确认新密码'), 'NewPassw0rd!');
    await user.click(within(form).getByRole('button', { name: '更新密码' }));

    expect(await screen.findByText('密码已更新')).toBeInTheDocument();
    const passwordRequests = requestsTo(stub.requests, 'POST', '/api/me/password');
    expect(passwordRequests).toHaveLength(1);
    expect(passwordRequests[0]?.body).toEqual({
      currentPassword: STUB_PASSWORD,
      newPassword: 'NewPassw0rd!',
    });
    expect(stub.state.password).toBe('NewPassw0rd!');
    expect(within(form).getByLabelText('当前密码')).toHaveValue('');
    expect(within(form).getByLabelText('新密码')).toHaveValue('');
    expect(within(form).getByLabelText('确认新密码')).toHaveValue('');
  });

  it('shows a Chinese error when the current password is incorrect', async () => {
    const user = userEvent.setup();
    const { stub } = await openProfile();
    const form = screen.getByRole('form', { name: '修改密码' });

    await user.type(within(form).getByLabelText('当前密码'), 'WrongPass1!');
    await user.type(within(form).getByLabelText('新密码'), 'NewPassw0rd!');
    await user.type(within(form).getByLabelText('确认新密码'), 'NewPassw0rd!');
    await user.click(within(form).getByRole('button', { name: '更新密码' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('当前密码不正确');
    expect(stub.state.password).toBe(STUB_PASSWORD);
    expect(requestsTo(stub.requests, 'POST', '/api/me/password')).toHaveLength(1);
  });
});
