import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp, requestsTo, stubWorkspace } from '@/test/app-harness';

const secondWorkspace = {
  id: 'workspace-2',
  name: '城南污水处理站',
  slug: 'chengnan',
  role: 'Owner' as const,
};

describe('Workspace Settings screen', () => {
  it('renders the Penpot settings layout for an Owner and renames the Workspace', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({ signedIn: true, route: '/settings' });

    expect(await screen.findByRole('heading', { level: 1, name: '空间设置' })).toBeInTheDocument();
    expect(
      await screen.findByText('管理 Workspace 基本信息、唯一 Owner 所有权转让与空间删除'),
    ).toBeInTheDocument();
    expect(await screen.findByText('默认 Workspace / 空间设置')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: '主导航' });
    expect(within(nav).getByRole('link', { name: '空间设置' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    expect(screen.getByRole('heading', { level: 2, name: '基本信息' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: '转让所有权（仅 Owner 可见）' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: '危险区域' })).toBeInTheDocument();
    expect(screen.getByText(/每个 Workspace 任意时刻有且仅有 1 名 Owner/)).toBeInTheDocument();

    const nameInput = screen.getByLabelText('Workspace 名称');
    expect(nameInput).toHaveValue('默认 Workspace');
    expect(nameInput).toBeEnabled();

    const ownerSelect = (await screen.findByLabelText(
      '选择新 Owner（仅限当前成员）',
    )) as HTMLSelectElement;
    await waitFor(() => {
      expect(ownerSelect).toHaveValue('member-editor');
    });
    const optionLabels = Array.from(ownerSelect.options).map((option) => option.textContent);
    expect(optionLabels).toEqual([
      '李工 (editor@example.com · Editor)',
      '王总 (viewer@example.com · Viewer)',
    ]);

    await user.clear(nameInput);
    await user.type(nameInput, '城东污水处理站');
    await user.click(screen.getByRole('button', { name: '保存名称' }));

    await waitFor(() => {
      expect(requestsTo(stub.requests, 'PATCH', '/api/workspaces/workspace-1')).toHaveLength(1);
    });
    expect(requestsTo(stub.requests, 'PATCH', '/api/workspaces/workspace-1')[0]?.body).toEqual({
      name: '城东污水处理站',
    });
    expect(await screen.findByText('城东污水处理站 / 空间设置')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /城东污水处理站/ })).toBeInTheDocument();
    expect(await screen.findByText('名称已保存')).toBeInTheDocument();
  });

  it('requires typing the exact Workspace name in the ownership transfer confirmation modal', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({ signedIn: true, route: '/settings' });

    await screen.findByRole('heading', { level: 1, name: '空间设置' });
    const ownerSelect = await screen.findByLabelText('选择新 Owner（仅限当前成员）');
    expect(screen.getByLabelText('Workspace 名称')).toHaveValue('默认 Workspace');
    await waitFor(() => {
      expect(ownerSelect).toHaveValue('member-editor');
    });

    await user.click(screen.getByRole('button', { name: '发起转让' }));
    const dialog = await screen.findByRole('dialog', { name: '确认转让所有权' });
    expect(
      within(dialog).getByText(
        '将「默认 Workspace」的唯一 Owner 权限转让给 李工。完成后你将变为 Editor。',
      ),
    ).toBeInTheDocument();

    const confirmInput = within(dialog).getByLabelText('请输入空间名称以确认');
    const confirmButton = within(dialog).getByRole('button', { name: '确认转让' });
    expect(confirmButton).toBeDisabled();

    await user.type(confirmInput, '错误的空间名');
    expect(confirmButton).toBeDisabled();
    expect(requestsTo(stub.requests, 'POST', '/api/workspaces/workspace-1/transfer')).toHaveLength(
      0,
    );

    await user.clear(confirmInput);
    await user.type(confirmInput, '默认 Workspace');
    expect(confirmButton).toBeEnabled();
    await user.click(confirmButton);

    await waitFor(() => {
      expect(
        requestsTo(stub.requests, 'POST', '/api/workspaces/workspace-1/transfer'),
      ).toHaveLength(1);
    });
    expect(
      requestsTo(stub.requests, 'POST', '/api/workspaces/workspace-1/transfer')[0]?.body,
    ).toEqual({
      newOwnerMemberId: 'member-editor',
      confirmationName: '默认 Workspace',
    });

    expect(await screen.findByText(/所有权已转让/)).toBeInTheDocument();
    expect(
      await screen.findByText(/只读模式：仅 Owner 可重命名 Workspace、转让所有权或删除 Workspace/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: '确认转让所有权' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '发起转让' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '删除工作空间' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Workspace 名称')).toBeDisabled();
    expect(screen.getByRole('button', { name: '保存名称' })).toBeDisabled();
    const userChip = screen.getByLabelText('当前用户');
    await waitFor(() => {
      expect(within(userChip).getByText('Editor')).toBeInTheDocument();
    });
  });

  it('deletes the Workspace only after confirming in the modal and switches to another Workspace', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({
      signedIn: true,
      route: '/settings',
      workspaces: [stubWorkspace, secondWorkspace],
      activeWorkspaceId: stubWorkspace.id,
    });

    await screen.findByRole('heading', { level: 1, name: '空间设置' });
    await user.click(await screen.findByRole('button', { name: '删除工作空间' }));
    let dialog = await screen.findByRole('dialog', { name: '确认删除工作空间' });
    expect(within(dialog).getByText(/默认 Workspace/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '取消' }));
    expect(screen.queryByRole('dialog', { name: '确认删除工作空间' })).not.toBeInTheDocument();
    expect(requestsTo(stub.requests, 'DELETE', '/api/workspaces/workspace-1')).toHaveLength(0);

    await user.click(await screen.findByRole('button', { name: '删除工作空间' }));
    dialog = await screen.findByRole('dialog', { name: '确认删除工作空间' });
    await user.click(within(dialog).getByRole('button', { name: '确认删除' }));

    await waitFor(() => {
      expect(requestsTo(stub.requests, 'DELETE', '/api/workspaces/workspace-1')).toHaveLength(1);
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: '成员与邀请管理' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('城南污水处理站 / 成员与邀请')).toBeInTheDocument();
    expect(stub.state.workspaces.map((workspace) => workspace.id)).toEqual(['workspace-2']);
  });

  it.each(['Editor', 'Viewer'] as const)(
    'is read-only for %s Members with no admin controls',
    async (role) => {
      renderApp({
        signedIn: true,
        route: '/settings',
        workspaces: [{ ...stubWorkspace, role }],
        activeWorkspaceId: stubWorkspace.id,
      });

      expect(
        await screen.findByRole('heading', { level: 1, name: '空间设置' }),
      ).toBeInTheDocument();
      expect(
        await screen.findByText(
          new RegExp(
            `只读模式：仅 Owner 可重命名 Workspace、转让所有权或删除 Workspace。你当前的角色为 ${role}`,
          ),
        ),
      ).toBeInTheDocument();
      expect(screen.getByLabelText('Workspace 名称')).toBeDisabled();
      expect(screen.getByRole('button', { name: '保存名称' })).toBeDisabled();
      expect(screen.queryByRole('heading', { name: '转让所有权（仅 Owner 可见）' })).toBeNull();
      expect(screen.queryByRole('button', { name: '发起转让' })).toBeNull();
      expect(screen.queryByRole('heading', { name: '危险区域' })).toBeNull();
      expect(screen.queryByRole('button', { name: '删除工作空间' })).toBeNull();
    },
  );
});
