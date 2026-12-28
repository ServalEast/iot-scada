import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp, requestsTo, STUB_PASSWORD } from '@/test/app-harness';

const expiresAt = new Date(2027, 0, 4, 23, 59).toISOString();
const createdAt = new Date(2026, 11, 28, 10, 0).toISOString();

const validInvitation = {
  status: 'valid' as const,
  invitation: {
    workspace: { id: 'workspace-2', name: '城东污水处理站' },
    role: 'Editor' as const,
    inviter: { id: 'user-2', name: '老张', email: 'owner@example.com' },
    expiresAt,
    createdAt,
    alreadyMember: false,
  },
};

describe('Invitation acceptance page', () => {
  it('shows the Workspace, preset Role, permissions and expiry, then accepts into the Workspace', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({
      signedIn: true,
      route: '/invite/token-valid',
      invitationDetails: { 'token-valid': validInvitation },
    });

    expect(
      await screen.findByRole('heading', { level: 1, name: '受邀加入工作空间' }),
    ).toBeInTheDocument();
    expect(screen.getByText('iot-scada')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '主题切换' })).toBeInTheDocument();
    expect(screen.getByText('老张（owner@example.com）邀请你加入')).toBeInTheDocument();

    expect(screen.getByText('Workspace')).toBeInTheDocument();
    expect(screen.getByText('城东污水处理站')).toBeInTheDocument();
    expect(screen.getByText('预设 Role')).toBeInTheDocument();
    expect(screen.getByText('Editor（编辑者）')).toBeInTheDocument();
    expect(screen.getByText('权限说明')).toBeInTheDocument();
    expect(screen.getByText('可管理设备、组态与告警，不含空间管理')).toBeInTheDocument();
    expect(screen.getByText('有效期至')).toBeInTheDocument();
    expect(screen.getByText('2027-01-04 23:59')).toBeInTheDocument();
    expect(screen.getByText('当前登录：owner@example.com')).toBeInTheDocument();

    expect(screen.getByRole('button', { name: '切换其他账号' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '暂不加入' })).toBeInTheDocument();
    expect(screen.queryByText(/你已是该 Workspace 的成员/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '接受邀请并进入空间' }));

    await waitFor(() => {
      expect(requestsTo(stub.requests, 'POST', '/api/invitations/token-valid/accept')).toHaveLength(
        1,
      );
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: '成员与邀请管理' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('城东污水处理站 / 成员与邀请')).toBeInTheDocument();
    const userChip = await screen.findByLabelText('当前用户');
    expect(within(userChip).getByText('Editor')).toBeInTheDocument();
  });

  it('handles an already-member acceptance gracefully with a hint', async () => {
    renderApp({
      signedIn: true,
      route: '/invite/token-already',
      invitationDetails: {
        'token-already': {
          status: 'valid',
          invitation: {
            ...validInvitation.invitation,
            role: 'Viewer',
            alreadyMember: true,
          },
        },
      },
    });

    expect(
      await screen.findByRole('heading', { level: 1, name: '受邀加入工作空间' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Viewer（查看者）')).toBeInTheDocument();
    expect(screen.getByText('仅可查看，不可修改设备、组态与告警')).toBeInTheDocument();
    expect(screen.getByText(/你已是该 Workspace 的成员/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '接受邀请并进入空间' })).toBeInTheDocument();
  });

  it('renders a clear expired invitation state without an accept action', async () => {
    renderApp({
      signedIn: true,
      route: '/invite/token-expired',
      invitationDetails: { 'token-expired': { status: 'expired' } },
    });

    expect(
      await screen.findByRole('heading', { level: 1, name: '邀请链接已过期' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/该邀请链接已超过有效期/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '接受邀请并进入空间' })).not.toBeInTheDocument();
  });

  it('renders a clear revoked invitation state without an accept action', async () => {
    renderApp({
      signedIn: true,
      route: '/invite/token-revoked',
      invitationDetails: { 'token-revoked': { status: 'revoked' } },
    });

    expect(
      await screen.findByRole('heading', { level: 1, name: '邀请链接已被撤销' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/该邀请链接已被 Workspace 的 Owner 撤销/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '接受邀请并进入空间' })).not.toBeInTheDocument();
  });

  it('renders a clear invalid invitation state for unknown tokens', async () => {
    renderApp({
      signedIn: true,
      route: '/invite/token-missing',
      invitationDetails: { 'token-missing': { status: 'invalid' } },
    });

    expect(
      await screen.findByRole('heading', { level: 1, name: '邀请链接无效' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/该邀请链接不存在或已失效/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '接受邀请并进入空间' })).not.toBeInTheDocument();
  });

  it('redirects unauthenticated visitors to login and returns to the invitation afterward', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({
      signedIn: false,
      route: '/invite/token-valid',
      invitationDetails: { 'token-valid': validInvitation },
    });

    expect(await screen.findByRole('heading', { level: 1, name: '欢迎回来' })).toBeInTheDocument();
    expect(requestsTo(stub.requests, 'GET', '/api/invitations/token-valid')).toHaveLength(0);

    const form = screen.getByRole('form', { name: '登录' });
    await user.type(within(form).getByLabelText('邮箱'), 'owner@example.com');
    await user.type(within(form).getByLabelText('密码'), STUB_PASSWORD);
    await user.click(within(form).getByRole('button', { name: '登录' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: '受邀加入工作空间' }),
    ).toBeInTheDocument();
    expect(requestsTo(stub.requests, 'GET', '/api/invitations/token-valid')).toHaveLength(1);
  });

  it('switches accounts by signing out and returning to login with the invitation path preserved', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({
      signedIn: true,
      route: '/invite/token-valid',
      invitationDetails: { 'token-valid': validInvitation },
    });

    await screen.findByRole('heading', { level: 1, name: '受邀加入工作空间' });
    await user.click(screen.getByRole('button', { name: '切换其他账号' }));

    expect(await screen.findByRole('heading', { level: 1, name: '欢迎回来' })).toBeInTheDocument();
    expect(requestsTo(stub.requests, 'POST', '/api/auth/sign-out')).toHaveLength(1);

    const form = screen.getByRole('form', { name: '登录' });
    await user.type(within(form).getByLabelText('邮箱'), 'owner@example.com');
    await user.type(within(form).getByLabelText('密码'), STUB_PASSWORD);
    await user.click(within(form).getByRole('button', { name: '登录' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: '受邀加入工作空间' }),
    ).toBeInTheDocument();
  });

  it('lets the User decline the Invitation and return to the app', async () => {
    const user = userEvent.setup();
    renderApp({
      signedIn: true,
      route: '/invite/token-valid',
      invitationDetails: { 'token-valid': validInvitation },
    });

    await screen.findByRole('heading', { level: 1, name: '受邀加入工作空间' });
    await user.click(screen.getByRole('button', { name: '暂不加入' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: '成员与邀请管理' }),
    ).toBeInTheDocument();
  });
});
