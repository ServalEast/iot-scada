import { exportDashboardJson } from '@iot-scada/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createLocalVisualizationRepository } from '@/lib/visualization';
import { renderApp, stubWorkspace } from '@/test/app-harness';

const DEMO_DASHBOARD_NAME = '城东污水处理站综合监控大屏';
const DEMO_DASHBOARD_ID = 'dashboard_demo_chengdong';
const WORKSPACE_ID = stubWorkspace.id;

describe('Dashboards Page (/dashboards)', () => {
  it('renders the seeded demo Dashboard card with preview, panel counts, badge, and links', async () => {
    renderApp({ signedIn: true, route: '/dashboards' });

    expect(await screen.findByRole('heading', { level: 1, name: '图表大屏' })).toBeInTheDocument();

    const card = await screen.findByRole('article', { name: DEMO_DASHBOARD_NAME });
    expect(
      within(card).getByRole('img', { name: `${DEMO_DASHBOARD_NAME} 缩略图` }),
    ).toBeInTheDocument();
    expect(within(card).getByText('内置示例')).toBeInTheDocument();
    expect(
      within(card).getByText('7 个面板 · 含内嵌 SCADA 画布 · 绑定 6 点位'),
    ).toBeInTheDocument();
    expect(within(card).getByText(/更新于/)).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: '编辑' })).toHaveAttribute(
      'href',
      `/dashboards/${DEMO_DASHBOARD_ID}?mode=edit`,
    );
    expect(within(card).getByRole('link', { name: '打开' })).toHaveAttribute(
      'href',
      `/dashboards/${DEMO_DASHBOARD_ID}`,
    );
  });

  it('shows 仅图表 for a Dashboard without a SCADA Panel', async () => {
    const repository = createLocalVisualizationRepository();
    repository.ensureSeeded(WORKSPACE_ID);
    const demoDashboard = repository.getDashboard(WORKSPACE_ID, DEMO_DASHBOARD_ID)!;
    repository.saveDashboard(WORKSPACE_ID, {
      ...demoDashboard,
      id: 'dashboard_charts_only',
      name: '进出水能耗与负荷分析',
      panels: demoDashboard.panels.filter((panel) => panel.type !== 'scada'),
    });

    renderApp({ signedIn: true, route: '/dashboards' });

    const card = await screen.findByRole('article', { name: '进出水能耗与负荷分析' });
    expect(within(card).getByText('仅图表')).toBeInTheDocument();
    expect(within(card).queryByText(/含内嵌 SCADA 画布/)).not.toBeInTheDocument();
  });

  it('filters cards live by name and shows an empty state when nothing matches', async () => {
    const user = userEvent.setup();
    renderApp({ signedIn: true, route: '/dashboards' });
    await screen.findByRole('article', { name: DEMO_DASHBOARD_NAME });

    const search = screen.getByLabelText('搜索大屏名称');
    await user.type(search, '不存在的大屏');
    expect(screen.queryByRole('article', { name: DEMO_DASHBOARD_NAME })).not.toBeInTheDocument();
    expect(screen.getByText('未找到匹配的大屏')).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, '城东');
    expect(screen.getByRole('article', { name: DEMO_DASHBOARD_NAME })).toBeInTheDocument();
  });

  it('creates, renames, duplicates, deletes, and persists Dashboards per Workspace', async () => {
    const user = userEvent.setup();
    const { unmount } = renderApp({ signedIn: true, route: '/dashboards' });
    await screen.findByRole('article', { name: DEMO_DASHBOARD_NAME });

    // Create with inline validation
    await user.click(screen.getByRole('button', { name: '新建大屏' }));
    const createDialog = await screen.findByRole('dialog', { name: '新建大屏' });
    await user.click(within(createDialog).getByRole('button', { name: '创建大屏' }));
    expect(within(createDialog).getByRole('alert')).toHaveTextContent('请输入大屏名称');
    await user.type(within(createDialog).getByLabelText('大屏名称'), '进水泵房监控大屏');
    await user.click(within(createDialog).getByRole('button', { name: '创建大屏' }));

    const created = await screen.findByRole('article', { name: '进水泵房监控大屏' });
    expect(within(created).getByText('0 个面板 · 绑定 0 点位')).toBeInTheDocument();

    // Rename
    await user.click(within(created).getByRole('button', { name: '更多操作：进水泵房监控大屏' }));
    let menu = await screen.findByRole('menu', { name: '大屏操作：进水泵房监控大屏' });
    await user.click(within(menu).getByRole('menuitem', { name: '重命名' }));
    const renameDialog = await screen.findByRole('dialog', { name: '重命名大屏' });
    const nameInput = within(renameDialog).getByLabelText('大屏名称');
    await user.clear(nameInput);
    await user.type(nameInput, '泵房总览大屏');
    await user.click(within(renameDialog).getByRole('button', { name: '保存' }));

    const renamed = await screen.findByRole('article', { name: '泵房总览大屏' });

    // Duplicate
    await user.click(within(renamed).getByRole('button', { name: '更多操作：泵房总览大屏' }));
    menu = await screen.findByRole('menu', { name: '大屏操作：泵房总览大屏' });
    await user.click(within(menu).getByRole('menuitem', { name: '复制' }));
    const copy = await screen.findByRole('article', { name: '泵房总览大屏 副本' });

    // Delete the copy with confirmation
    await user.click(within(copy).getByRole('button', { name: '更多操作：泵房总览大屏 副本' }));
    menu = await screen.findByRole('menu', { name: '大屏操作：泵房总览大屏 副本' });
    await user.click(within(menu).getByRole('menuitem', { name: '删除' }));
    const deleteDialog = await screen.findByRole('dialog', {
      name: '删除大屏「泵房总览大屏 副本」？',
    });
    await user.click(within(deleteDialog).getByRole('button', { name: '确认删除' }));
    await waitFor(() => {
      expect(screen.queryByRole('article', { name: '泵房总览大屏 副本' })).not.toBeInTheDocument();
    });

    // Persists across reloads
    unmount();
    renderApp({ signedIn: true, route: '/dashboards' });
    expect(await screen.findByRole('article', { name: '泵房总览大屏' })).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: '泵房总览大屏 副本' })).not.toBeInTheDocument();
  });

  it('exports a valid Dashboard JSON envelope and imports valid files while rejecting invalid ones', async () => {
    const user = userEvent.setup();
    let capturedBlob: Blob | null = null;
    let downloadedName: string | null = null;

    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn((blob: Blob) => {
        capturedBlob = blob;
        return 'blob:mock-dashboard-export';
      }),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloadedName = this.download;
    });

    const repository = createLocalVisualizationRepository();
    repository.ensureSeeded(WORKSPACE_ID);
    const demoDashboard = repository.getDashboard(WORKSPACE_ID, DEMO_DASHBOARD_ID)!;
    const validJson = exportDashboardJson(
      { ...demoDashboard, id: 'dashboard_from_outside', name: '外部导入的监控大屏' },
      new Date(),
    );
    const demoCanvas = repository.getCanvas(WORKSPACE_ID, 'canvas_demo_chengdong')!;
    const canvasJson = repository.exportCanvas(demoCanvas);

    renderApp({ signedIn: true, route: '/dashboards' });
    const card = await screen.findByRole('article', { name: DEMO_DASHBOARD_NAME });

    await user.click(
      within(card).getByRole('button', { name: `更多操作：${DEMO_DASHBOARD_NAME}` }),
    );
    const menu = await screen.findByRole('menu', { name: `大屏操作：${DEMO_DASHBOARD_NAME}` });
    await user.click(within(menu).getByRole('menuitem', { name: '导出 JSON' }));

    expect(downloadedName).toBe(`${DEMO_DASHBOARD_NAME}.json`);
    const parsed = JSON.parse(await capturedBlob!.text());
    expect(parsed).toMatchObject({
      format: 'iot-scada.visualization',
      version: 1,
      kind: 'dashboard',
      dashboard: { id: DEMO_DASHBOARD_ID, name: DEMO_DASHBOARD_NAME },
    });

    const fileInput = screen.getByLabelText('选择要导入的 JSON 文件');
    await user.upload(
      fileInput,
      new File([validJson], 'dashboard.json', { type: 'application/json' }),
    );
    expect(await screen.findByRole('article', { name: '外部导入的监控大屏' })).toBeInTheDocument();

    await user.upload(
      fileInput,
      new File(['{ broken'], 'broken.json', { type: 'application/json' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('导入失败');
    expect(screen.getAllByRole('article')).toHaveLength(2);

    await user.upload(
      fileInput,
      new File([canvasJson], 'canvas.json', { type: 'application/json' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('导入失败');
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('hides management actions for a Viewer while allowing opening', async () => {
    renderApp({
      signedIn: true,
      route: '/dashboards',
      workspace: { ...stubWorkspace, role: 'Viewer' },
    });

    const card = await screen.findByRole('article', { name: DEMO_DASHBOARD_NAME });
    expect(screen.queryByRole('button', { name: '新建大屏' })).not.toBeInTheDocument();
    expect(
      within(card).queryByRole('button', { name: `更多操作：${DEMO_DASHBOARD_NAME}` }),
    ).not.toBeInTheDocument();
    expect(within(card).queryByRole('link', { name: '编辑' })).not.toBeInTheDocument();
    expect(within(card).getByRole('link', { name: '打开' })).toBeInTheDocument();
  });
});
