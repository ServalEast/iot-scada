import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp, requestsTo, stubWorkspace } from '@/test/app-harness';

const secondWorkspace = {
  id: 'workspace-2',
  name: '城东污水处理站',
  slug: 'chengdong',
  role: 'Editor' as const,
};

describe('Sidebar Workspace switcher', () => {
  it('lists the Workspaces the User belongs to with their Role and switches the active Workspace', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({
      signedIn: true,
      route: '/',
      workspaces: [stubWorkspace, secondWorkspace],
      activeWorkspaceId: stubWorkspace.id,
    });

    expect(
      await screen.findByRole('heading', { level: 1, name: '成员与邀请管理' }),
    ).toBeInTheDocument();
    const switcher = await screen.findByRole('button', { name: /默认 Workspace/ });
    await user.click(switcher);

    const menu = await screen.findByRole('menu', { name: '切换 Workspace' });
    const currentOption = within(menu).getByRole('menuitemradio', { name: /默认 Workspace/ });
    expect(currentOption).toHaveAttribute('aria-checked', 'true');
    const otherOption = within(menu).getByRole('menuitemradio', { name: /城东污水处理站/ });
    expect(otherOption).toHaveAttribute('aria-checked', 'false');
    expect(within(otherOption).getByText('Editor')).toBeInTheDocument();

    await user.click(otherOption);

    await waitFor(() => {
      expect(
        requestsTo(stub.requests, 'POST', '/api/workspaces/workspace-2/activate'),
      ).toHaveLength(1);
    });
    expect(await screen.findByRole('button', { name: /城东污水处理站/ })).toBeInTheDocument();
    expect(await screen.findByText('城东污水处理站 / 成员与邀请')).toBeInTheDocument();
    const userChip = screen.getByLabelText('当前用户');
    await waitFor(() => {
      expect(within(userChip).getByText('Editor')).toBeInTheDocument();
    });
    expect(screen.queryByRole('menu', { name: '切换 Workspace' })).not.toBeInTheDocument();
  });

  it('creates a new Workspace from the switcher, becomes its Owner, and auto-switches to it', async () => {
    const user = userEvent.setup();
    const { stub } = renderApp({
      signedIn: true,
      route: '/',
      workspaces: [stubWorkspace],
      activeWorkspaceId: stubWorkspace.id,
    });

    await screen.findByRole('heading', { level: 1, name: '成员与邀请管理' });
    await user.click(screen.getByRole('button', { name: '+ 新建 Workspace' }));

    const dialog = await screen.findByRole('dialog', { name: '新建 Workspace' });
    const submit = within(dialog).getByRole('button', { name: '创建' });
    await user.click(submit);
    expect(await within(dialog).findByText('请输入 Workspace 名称')).toBeInTheDocument();
    expect(requestsTo(stub.requests, 'POST', '/api/workspaces')).toHaveLength(0);

    await user.type(within(dialog).getByLabelText('Workspace 名称'), '城南污水厂');
    await user.click(submit);

    await waitFor(() => {
      expect(requestsTo(stub.requests, 'POST', '/api/workspaces')).toHaveLength(1);
    });
    expect(requestsTo(stub.requests, 'POST', '/api/workspaces')[0]?.body).toEqual({
      name: '城南污水厂',
    });
    expect(await screen.findByRole('button', { name: /城南污水厂/ })).toBeInTheDocument();
    expect(await screen.findByText('城南污水厂 / 成员与邀请')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '新建 Workspace' })).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /城南污水厂/ }));
    const menu = await screen.findByRole('menu', { name: '切换 Workspace' });
    expect(within(menu).getByRole('menuitemradio', { name: /城南污水厂.*Owner/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('shows the empty state and still allows creating a Workspace when the User has none', async () => {
    const user = userEvent.setup();
    renderApp({ signedIn: true, route: '/', workspaces: [] });

    expect(await screen.findByRole('button', { name: '暂无 Workspace' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '+ 新建 Workspace' }));
    const dialog = await screen.findByRole('dialog', { name: '新建 Workspace' });
    await user.type(within(dialog).getByLabelText('Workspace 名称'), '新空间');
    await user.click(within(dialog).getByRole('button', { name: '创建' }));
    expect(await screen.findByRole('button', { name: /新空间/ })).toBeInTheDocument();
  });
});
