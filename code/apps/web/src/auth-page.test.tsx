import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp, requestsTo, STUB_PASSWORD } from '@/test/app-harness';

const HINT_TEXT =
  '提示：新 User 注册成功后，系统将自动创建一个默认 Workspace，并将你设为唯一 Owner。';

describe('Auth screen', () => {
  it('matches the Penpot copy and layout content for the sign-in view', async () => {
    renderApp({ signedIn: false, route: '/login' });

    expect(await screen.findByRole('heading', { level: 1, name: '欢迎回来' })).toBeInTheDocument();
    expect(screen.getByText('iot-scada')).toBeInTheDocument();
    expect(screen.getByText('开源工业物联网与组态监控平台')).toBeInTheDocument();
    expect(
      screen.getByText('轻量多 Workspace 隔离、实时设备采集、拖拽式 SCADA 组态与多渠道告警。'),
    ).toBeInTheDocument();
    expect(screen.getByText('多空间权限隔离')).toBeInTheDocument();
    expect(
      screen.getByText('通过 Workspace 与固定三档 Role（Owner / Editor / Viewer）管理站点与成员。'),
    ).toBeInTheDocument();
    expect(screen.getByText('浅色 / 深色双主题')).toBeInTheDocument();
    expect(
      screen.getByText('默认跟随系统外观，兼顾日常后台管理与监控室暗色大屏体验。'),
    ).toBeInTheDocument();
    expect(screen.getByText('内置污水处理站示范')).toBeInTheDocument();
    expect(
      screen.getByText('M2 起自带设备模拟器与 MQTT 接入，开箱体验完整采集监控链路。'),
    ).toBeInTheDocument();
    expect(screen.getByText('MIT License · Open Source Platform')).toBeInTheDocument();
    expect(screen.getByText('使用邮箱与密码登录你的账号')).toBeInTheDocument();
    expect(screen.getByText(HINT_TEXT)).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '主题切换' })).toBeInTheDocument();

    const tabs = screen.getByRole('tablist', { name: '登录或注册' });
    expect(within(tabs).getByRole('tab', { name: '登录' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(within(tabs).getByRole('tab', { name: '注册' })).toHaveAttribute(
      'aria-selected',
      'false',
    );

    const form = screen.getByRole('form', { name: '登录' });
    expect(within(form).getByLabelText('邮箱')).toHaveAttribute('type', 'email');
    expect(within(form).getByLabelText('密码')).toHaveAttribute('type', 'password');
    expect(within(form).getByRole('button', { name: '登录' })).toHaveAttribute('type', 'submit');
    expect(within(form).queryByLabelText('姓名')).not.toBeInTheDocument();
  });

  it('switches to the registration tab with name, email, and password fields', async () => {
    const user = userEvent.setup();
    renderApp({ signedIn: false, route: '/login' });

    await user.click(await screen.findByRole('tab', { name: '注册' }));

    expect(screen.getByRole('tab', { name: '注册' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { level: 1, name: '创建账号' })).toBeInTheDocument();
    expect(screen.getByText('使用邮箱与密码注册新账号')).toBeInTheDocument();
    expect(screen.getByText(HINT_TEXT)).toBeInTheDocument();

    const form = screen.getByRole('form', { name: '注册' });
    expect(within(form).getByLabelText('姓名')).toBeInTheDocument();
    expect(within(form).getByLabelText('邮箱')).toBeInTheDocument();
    expect(within(form).getByLabelText('密码')).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: '注册' })).toBeInTheDocument();
  });

  it('validates login fields before submitting', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({ signedIn: false, route: '/login' });

    await user.click(await screen.findByRole('button', { name: '登录' }));
    expect(await screen.findByText('请输入邮箱')).toBeInTheDocument();
    expect(screen.getByText('请输入密码')).toBeInTheDocument();

    const form = screen.getByRole('form', { name: '登录' });
    await user.type(within(form).getByLabelText('邮箱'), 'not-an-email');
    await user.type(within(form).getByLabelText('密码'), 'short');
    await user.click(within(form).getByRole('button', { name: '登录' }));

    expect(await screen.findByText('请输入有效的邮箱地址')).toBeInTheDocument();
    expect(screen.getByText('密码至少需要 8 位')).toBeInTheDocument();
    expect(requestsTo(stub.requests, 'POST', '/api/auth/sign-in/email')).toHaveLength(0);
  });

  it('signs in and lands in the App Shell with the real session User and Workspace', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({ signedIn: false, route: '/login' });

    const form = await screen.findByRole('form', { name: '登录' });
    await user.type(within(form).getByLabelText('邮箱'), 'owner@example.com');
    await user.type(within(form).getByLabelText('密码'), STUB_PASSWORD);
    await user.click(within(form).getByRole('button', { name: '登录' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: '成员与邀请管理' }),
    ).toBeInTheDocument();

    const signInRequests = requestsTo(stub.requests, 'POST', '/api/auth/sign-in/email');
    expect(signInRequests).toHaveLength(1);
    expect(signInRequests[0]?.body).toEqual({
      email: 'owner@example.com',
      password: STUB_PASSWORD,
    });

    const userChip = await screen.findByLabelText('当前用户');
    expect(within(userChip).getByText('林工')).toBeInTheDocument();
    expect(within(userChip).getByText('Owner')).toBeInTheDocument();
    expect(await screen.findAllByText(/默认 Workspace/)).not.toHaveLength(0);
  });

  it('shows a Chinese error message when login credentials are rejected', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({ signedIn: false, route: '/login' });

    const form = await screen.findByRole('form', { name: '登录' });
    await user.type(within(form).getByLabelText('邮箱'), 'owner@example.com');
    await user.type(within(form).getByLabelText('密码'), 'WrongPass1!');
    await user.click(within(form).getByRole('button', { name: '登录' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('邮箱或密码错误');
    expect(screen.getByRole('heading', { level: 1, name: '欢迎回来' })).toBeInTheDocument();
    expect(requestsTo(stub.requests, 'POST', '/api/auth/sign-in/email')).toHaveLength(1);
    expect(requestsTo(stub.requests, 'GET', '/api/me')).toHaveLength(0);
  });

  it('validates registration fields and registers a new User into a default Workspace', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({ signedIn: false, route: '/login' });

    await user.click(await screen.findByRole('tab', { name: '注册' }));
    const form = screen.getByRole('form', { name: '注册' });
    await user.click(within(form).getByRole('button', { name: '注册' }));
    expect(await screen.findByText('请输入姓名')).toBeInTheDocument();
    expect(screen.getByText('请输入邮箱')).toBeInTheDocument();
    expect(screen.getByText('请输入密码')).toBeInTheDocument();

    await user.type(within(form).getByLabelText('姓名'), '王工');
    await user.type(within(form).getByLabelText('邮箱'), 'wang@example.com');
    await user.type(within(form).getByLabelText('密码'), STUB_PASSWORD);
    await user.click(within(form).getByRole('button', { name: '注册' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: '成员与邀请管理' }),
    ).toBeInTheDocument();

    const signUpRequests = requestsTo(stub.requests, 'POST', '/api/auth/sign-up/email');
    expect(signUpRequests).toHaveLength(1);
    expect(signUpRequests[0]?.body).toEqual({
      name: '王工',
      email: 'wang@example.com',
      password: STUB_PASSWORD,
    });

    const userChip = await screen.findByLabelText('当前用户');
    expect(within(userChip).getByText('王工')).toBeInTheDocument();
    expect(await screen.findAllByText(/默认 Workspace/)).not.toHaveLength(0);
  });

  it('shows a clean duplicate-email error on registration', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({ signedIn: false, route: '/login' });

    await user.click(await screen.findByRole('tab', { name: '注册' }));
    const form = screen.getByRole('form', { name: '注册' });
    await user.type(within(form).getByLabelText('姓名'), '重复用户');
    await user.type(within(form).getByLabelText('邮箱'), 'existing@example.com');
    await user.type(within(form).getByLabelText('密码'), STUB_PASSWORD);
    await user.click(within(form).getByRole('button', { name: '注册' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '该邮箱已注册，请直接登录或使用其他邮箱',
    );
    expect(screen.getByRole('heading', { level: 1, name: '创建账号' })).toBeInTheDocument();
    expect(requestsTo(stub.requests, 'POST', '/api/auth/sign-up/email')).toHaveLength(1);
  });

  it('redirects authenticated Users from the Auth screen to the App Shell', async () => {
    renderApp({ signedIn: true, route: '/login' });

    expect(
      await screen.findByRole('heading', { level: 1, name: '成员与邀请管理' }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('heading', { level: 1, name: '欢迎回来' })).not.toBeInTheDocument();
    });
  });
});
