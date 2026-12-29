import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderApp, requestsTo, stubUser, stubWorkspace } from '@/test/app-harness';

const ownerMembers = [
  {
    id: 'member-1',
    userId: stubUser.id,
    name: stubUser.name,
    email: stubUser.email,
    role: 'Owner' as const,
  },
  {
    id: 'member-2',
    userId: 'user-2',
    name: '李工',
    email: 'editor@example.com',
    role: 'Editor' as const,
  },
  {
    id: 'member-3',
    userId: 'user-3',
    name: '王总',
    email: 'viewer@example.com',
    role: 'Viewer' as const,
  },
];

const expiresAt = new Date(2027, 0, 4, 23, 59).toISOString();
const createdAt = new Date(2026, 11, 28, 10, 0).toISOString();

describe('Members and Invitations page', () => {
  it('omits redundant headings and inline notes, keeps Owner info behind an info tooltip, and lets the Owner manage Roles', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({ signedIn: true, route: '/', members: ownerMembers });

    expect(await screen.findByRole('tab', { name: '成员 (3)' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(
      screen.queryByRole('heading', { level: 1, name: '成员与邀请管理' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('管理当前 Workspace 的 Member、Role 与可复制 Invitation 链接'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/说明：每个 Workspace 有且仅有一名 Owner/)).not.toBeInTheDocument();
    expect(screen.getAllByText('默认 Workspace')).toHaveLength(1);
    expect(screen.getByRole('tab', { name: '有效邀请 (0)' })).toBeInTheDocument();

    const infoButton = screen.getByRole('button', { name: '成员与所有权说明' });
    await user.hover(infoButton);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      '每个 Workspace 有且仅有一名 Owner；如需变更 Owner，请前往「空间设置」发起所有权转让。',
    );
    await user.unhover(infoButton);

    const table = screen.getByRole('table');
    expect(within(table).getByText('Member / 邮箱')).toBeInTheDocument();
    expect(within(table).getByText('Role（角色）')).toBeInTheDocument();
    expect(within(table).getByText('操作')).toBeInTheDocument();

    const ownerRow = await screen.findByRole('row', { name: /周站长（我）/ });
    expect(within(ownerRow).getByText('owner@example.com')).toBeInTheDocument();
    expect(within(ownerRow).getByText('Owner')).toBeInTheDocument();
    expect(within(ownerRow).getByText('不可移出')).toBeInTheDocument();
    expect(within(ownerRow).queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '退出空间' })).not.toBeInTheDocument();

    const editorRow = await screen.findByRole('row', { name: /李工/ });
    const editorSelect = within(editorRow).getByRole('combobox', {
      name: '修改 李工 的 Role',
    });
    expect(editorSelect).toHaveValue('Editor');
    expect(
      within(editorSelect)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Editor', 'Viewer']);

    await user.selectOptions(editorSelect, 'Viewer');
    await waitFor(() => {
      expect(
        requestsTo(stub.requests, 'PATCH', '/api/workspaces/workspace-1/members/member-2'),
      ).toHaveLength(1);
    });
    expect(
      requestsTo(stub.requests, 'PATCH', '/api/workspaces/workspace-1/members/member-2')[0]?.body,
    ).toEqual({ role: 'Viewer' });
    await waitFor(() => {
      expect(
        within(screen.getByRole('row', { name: /李工/ })).getByRole('combobox', {
          name: '修改 李工 的 Role',
        }),
      ).toHaveValue('Viewer');
    });

    const viewerRow = screen.getByRole('row', { name: /王总/ });
    await user.click(within(viewerRow).getByRole('button', { name: '移出 王总' }));
    await waitFor(() => {
      expect(
        requestsTo(stub.requests, 'DELETE', '/api/workspaces/workspace-1/members/member-3'),
      ).toHaveLength(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole('row', { name: /王总/ })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: '成员 (2)' })).toBeInTheDocument();
  });

  it('hides administration controls from a non-Owner Member and lets them leave the Workspace', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({
      signedIn: true,
      route: '/',
      workspace: { ...stubWorkspace, id: 'workspace-1', name: '城东污水处理站', role: 'Editor' },
      members: [
        {
          id: 'member-owner',
          userId: 'user-owner',
          name: '周站长',
          email: 'owner@example.com',
          role: 'Owner',
        },
        {
          id: 'member-self',
          userId: stubUser.id,
          name: '李工',
          email: 'editor@example.com',
          role: 'Editor',
        },
      ],
    });

    expect(await screen.findByRole('button', { name: '城东污水处理站' })).toBeInTheDocument();
    expect(screen.getAllByText('城东污水处理站')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '+ 生成邀请链接' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^移出/ })).not.toBeInTheDocument();

    const leaveButton = screen.getByRole('button', { name: '退出空间' });
    await user.click(leaveButton);

    await waitFor(() => {
      expect(requestsTo(stub.requests, 'POST', '/api/workspaces/workspace-1/leave')).toHaveLength(
        1,
      );
    });
    expect(await screen.findByRole('button', { name: '默认 Workspace' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: '+ 生成邀请链接' })).toBeInTheDocument();
  });

  it('lists active Invitations and copies or revokes them', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const { stub } = renderApp({
      signedIn: true,
      route: '/',
      members: ownerMembers,
      invitations: [
        {
          id: 'invite-1',
          role: 'Editor',
          expiresAt,
          createdAt,
          inviterName: '周站长',
        },
      ],
    });

    const invitationsTab = await screen.findByRole('tab', { name: '有效邀请 (1)' });
    await user.click(invitationsTab);

    expect(screen.getByRole('heading', { name: '有效邀请链接（1）' })).toBeInTheDocument();
    const linkText = `${window.location.origin}/invite/invite-1`;
    expect(screen.getByText(linkText)).toBeInTheDocument();
    expect(
      screen.getByText(/预设 Role：Editor · 有效期至 2027-01-04 · 创建者：周站长/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '复制' }));
    expect(writeText).toHaveBeenCalledWith(linkText);

    await user.click(screen.getByRole('button', { name: '撤销' }));
    await waitFor(() => {
      expect(
        requestsTo(stub.requests, 'DELETE', '/api/workspaces/workspace-1/invitations/invite-1'),
      ).toHaveLength(1);
    });
    await waitFor(() => {
      expect(screen.queryByText(linkText)).not.toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: '有效邀请 (0)' })).toBeInTheDocument();
    expect(screen.getByText('暂无有效邀请链接')).toBeInTheDocument();
  });

  it('creates an Invitation from the modal with Editor/Viewer Role only and copies the generated link', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const { stub } = renderApp({
      signedIn: true,
      route: '/',
      members: ownerMembers,
      invitations: [],
    });

    await screen.findByRole('tab', { name: '成员 (3)' });
    await user.click(screen.getByRole('button', { name: '+ 生成邀请链接' }));

    const dialog = screen.getByRole('dialog', { name: '生成邀请链接' });
    expect(
      within(dialog).getByText('复制链接分享给同事，打开后即可加入「默认 Workspace」。'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('预设 Role（不可直接邀请为 Owner）')).toBeInTheDocument();
    const roleGroup = within(dialog).getByRole('radiogroup', { name: '预设 Role' });
    const radios = within(roleGroup).getAllByRole('radio');
    expect(radios.map((radio) => radio.textContent)).toEqual([
      'Editor（编辑者）',
      'Viewer（查看者）',
    ]);
    expect(within(dialog).getByRole('radio', { name: 'Editor（编辑者）' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(within(dialog).getByText(/7 天有效（\d{4}-\d{2}-\d{2} 过期）/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('radio', { name: 'Viewer（查看者）' }));
    expect(within(dialog).getByRole('radio', { name: 'Viewer（查看者）' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await user.click(within(dialog).getByRole('button', { name: '生成链接' }));

    await waitFor(() => {
      expect(
        requestsTo(stub.requests, 'POST', '/api/workspaces/workspace-1/invitations'),
      ).toHaveLength(1);
    });
    expect(
      requestsTo(stub.requests, 'POST', '/api/workspaces/workspace-1/invitations')[0]?.body,
    ).toEqual({ role: 'Viewer' });

    const generatedLink = `${window.location.origin}/invite/inv-generated-1`;
    expect(await within(dialog).findByText(generatedLink)).toBeInTheDocument();
    expect(within(dialog).getByText('已生成邀请链接')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: '复制链接' }));
    expect(writeText).toHaveBeenCalledWith(generatedLink);
    expect(await within(dialog).findByText('已复制')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: '关闭' }));
    expect(screen.queryByRole('dialog', { name: '生成邀请链接' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '有效邀请 (1)' })).toBeInTheDocument();
  });
});
