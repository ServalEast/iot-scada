import { exportCanvasJson } from '@iot-scada/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createLocalVisualizationRepository } from '@/lib/visualization';
import { renderApp, stubWorkspace } from '@/test/app-harness';

const DEMO_CANVAS_NAME = '城东污水处理站工艺流程图';
const DEMO_CANVAS_ID = 'canvas_demo_chengdong';
const WORKSPACE_ID = stubWorkspace.id;

describe('Canvases Page (/canvases)', () => {
  it('renders the seeded demo Canvas card with preview, dimensions, counts, badge, and links', async () => {
    renderApp({ signedIn: true, route: '/canvases' });

    expect(await screen.findByRole('heading', { level: 1, name: '组态画布' })).toBeInTheDocument();

    const card = await screen.findByRole('article', { name: DEMO_CANVAS_NAME });
    expect(
      within(card).getByRole('img', { name: `${DEMO_CANVAS_NAME} 缩略图` }),
    ).toBeInTheDocument();
    expect(within(card).getByText('内置示例')).toBeInTheDocument();
    expect(within(card).getByText('1920×1080 · 16 个元件 · 绑定 8 点位')).toBeInTheDocument();
    expect(within(card).getByText(/更新于/)).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: '预览' })).toHaveAttribute(
      'href',
      `/canvases/${DEMO_CANVAS_ID}?mode=preview`,
    );
    expect(within(card).getByRole('link', { name: '编辑' })).toHaveAttribute(
      'href',
      `/canvases/${DEMO_CANVAS_ID}`,
    );
  });

  it('shows 已嵌入大屏 for a Canvas embedded in a Dashboard Panel', async () => {
    const repository = createLocalVisualizationRepository();
    repository.ensureSeeded(WORKSPACE_ID);
    const demoCanvas = repository.getCanvas(WORKSPACE_ID, DEMO_CANVAS_ID)!;
    repository.saveCanvas(WORKSPACE_ID, {
      ...demoCanvas,
      id: 'canvas_embedded',
      name: '出水消毒监测工段',
    });
    const demoDashboard = repository.getDashboard(WORKSPACE_ID, 'dashboard_demo_chengdong')!;
    repository.saveDashboard(WORKSPACE_ID, {
      ...demoDashboard,
      panels: [
        ...demoDashboard.panels,
        {
          id: 'panel_embedded',
          type: 'scada',
          title: '消毒工段',
          layout: { x: 0, y: 16, w: 6, h: 6 },
          canvasId: 'canvas_embedded',
        },
      ],
    });

    renderApp({ signedIn: true, route: '/canvases' });

    const card = await screen.findByRole('article', { name: '出水消毒监测工段' });
    expect(within(card).getByText('已嵌入大屏')).toBeInTheDocument();
  });

  it('filters cards live by name and shows a clear empty state when nothing matches', async () => {
    const user = userEvent.setup();
    renderApp({ signedIn: true, route: '/canvases' });
    await screen.findByRole('article', { name: DEMO_CANVAS_NAME });

    const search = screen.getByLabelText('搜索画布名称');
    await user.type(search, '不存在的画布');

    expect(screen.queryByRole('article', { name: DEMO_CANVAS_NAME })).not.toBeInTheDocument();
    expect(screen.getByText('未找到匹配的画布')).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, '城东');
    expect(screen.getByRole('article', { name: DEMO_CANVAS_NAME })).toBeInTheDocument();
  });

  it('creates a Canvas with name and artboard, persists it across reloads, and validates input', async () => {
    const user = userEvent.setup();
    const { unmount } = renderApp({ signedIn: true, route: '/canvases' });
    await screen.findByRole('article', { name: DEMO_CANVAS_NAME });

    await user.click(screen.getByRole('button', { name: '新建画布' }));
    const dialog = await screen.findByRole('dialog', { name: '新建画布' });

    // Empty name is rejected inline.
    await user.click(within(dialog).getByRole('button', { name: '创建画布' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('请输入画布名称');

    await user.type(within(dialog).getByLabelText('画布名称'), '进水提升泵站简图');
    const widthInput = within(dialog).getByLabelText('逻辑画幅宽度');
    await user.clear(widthInput);
    await user.type(widthInput, '1440');
    const heightInput = within(dialog).getByLabelText('逻辑画幅高度');
    await user.clear(heightInput);
    await user.type(heightInput, '900');
    await user.click(within(dialog).getByRole('button', { name: '创建画布' }));

    const card = await screen.findByRole('article', { name: '进水提升泵站简图' });
    expect(within(card).getByText('1440×900 · 0 个元件 · 绑定 0 点位')).toBeInTheDocument();
    expect(within(card).getByText('草稿')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    unmount();
    renderApp({ signedIn: true, route: '/canvases' });
    expect(await screen.findByRole('article', { name: '进水提升泵站简图' })).toBeInTheDocument();
  });

  it('renames, duplicates, and deletes a Canvas through the card action menu', async () => {
    const user = userEvent.setup();
    renderApp({ signedIn: true, route: '/canvases' });
    const card = await screen.findByRole('article', { name: DEMO_CANVAS_NAME });

    await user.click(within(card).getByRole('button', { name: `更多操作：${DEMO_CANVAS_NAME}` }));
    let menu = await screen.findByRole('menu', { name: `画布操作：${DEMO_CANVAS_NAME}` });
    await user.click(within(menu).getByRole('menuitem', { name: '重命名' }));

    const renameDialog = await screen.findByRole('dialog', { name: '重命名画布' });
    const nameInput = within(renameDialog).getByLabelText('画布名称');
    expect(nameInput).toHaveValue(DEMO_CANVAS_NAME);
    await user.clear(nameInput);
    await user.type(nameInput, '工艺总图');
    await user.click(within(renameDialog).getByRole('button', { name: '保存' }));

    const renamed = await screen.findByRole('article', { name: '工艺总图' });
    expect(screen.queryByRole('article', { name: DEMO_CANVAS_NAME })).not.toBeInTheDocument();

    await user.click(within(renamed).getByRole('button', { name: '更多操作：工艺总图' }));
    menu = await screen.findByRole('menu', { name: '画布操作：工艺总图' });
    await user.click(within(menu).getByRole('menuitem', { name: '复制' }));

    const copy = await screen.findByRole('article', { name: '工艺总图 副本' });
    expect(within(copy).getByText('草稿')).toBeInTheDocument();

    await user.click(within(copy).getByRole('button', { name: '更多操作：工艺总图 副本' }));
    menu = await screen.findByRole('menu', { name: '画布操作：工艺总图 副本' });
    await user.click(within(menu).getByRole('menuitem', { name: '删除' }));

    const deleteDialog = await screen.findByRole('dialog', { name: '删除画布「工艺总图 副本」？' });
    await user.click(within(deleteDialog).getByRole('button', { name: '确认删除' }));

    await waitFor(() => {
      expect(screen.queryByRole('article', { name: '工艺总图 副本' })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('article', { name: '工艺总图' })).toBeInTheDocument();
  });

  it('exports a Canvas as a valid JSON envelope file', async () => {
    const user = userEvent.setup();
    let capturedBlob: Blob | null = null;
    let downloadedName: string | null = null;

    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn((blob: Blob) => {
        capturedBlob = blob;
        return 'blob:mock-canvas-export';
      }),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloadedName = this.download;
    });

    renderApp({ signedIn: true, route: '/canvases' });
    const card = await screen.findByRole('article', { name: DEMO_CANVAS_NAME });

    await user.click(within(card).getByRole('button', { name: `更多操作：${DEMO_CANVAS_NAME}` }));
    const menu = await screen.findByRole('menu', { name: `画布操作：${DEMO_CANVAS_NAME}` });
    await user.click(within(menu).getByRole('menuitem', { name: '导出 JSON' }));

    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(downloadedName).toBe(`${DEMO_CANVAS_NAME}.json`);
    expect(capturedBlob).not.toBeNull();
    const parsed = JSON.parse(await capturedBlob!.text());
    expect(parsed).toMatchObject({
      format: 'iot-scada.visualization',
      version: 1,
      kind: 'canvas',
      canvas: { id: DEMO_CANVAS_ID, name: DEMO_CANVAS_NAME },
    });
  });

  it('imports a valid Canvas JSON file and rejects malformed or wrong-kind files without corrupting stored data', async () => {
    const user = userEvent.setup();
    const repository = createLocalVisualizationRepository();
    repository.ensureSeeded(WORKSPACE_ID);
    const demoCanvas = repository.getCanvas(WORKSPACE_ID, DEMO_CANVAS_ID)!;
    const validJson = exportCanvasJson(
      { ...demoCanvas, id: 'canvas_from_outside', name: '外部导入的工艺流程' },
      new Date(),
    );
    const demoDashboard = repository.getDashboard(WORKSPACE_ID, 'dashboard_demo_chengdong')!;
    const dashboardJson = repository.exportDashboard(demoDashboard);

    renderApp({ signedIn: true, route: '/canvases' });
    await screen.findByRole('article', { name: DEMO_CANVAS_NAME });

    const fileInput = screen.getByLabelText('选择要导入的 JSON 文件');
    await user.upload(
      fileInput,
      new File([validJson], 'canvas-export.json', { type: 'application/json' }),
    );
    expect(await screen.findByRole('article', { name: '外部导入的工艺流程' })).toBeInTheDocument();

    await user.upload(
      fileInput,
      new File(['{ not valid json'], 'broken.json', { type: 'application/json' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('导入失败');
    expect(screen.getAllByRole('article')).toHaveLength(2);

    await user.upload(
      fileInput,
      new File([dashboardJson], 'dashboard-export.json', { type: 'application/json' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('导入失败');
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getByRole('article', { name: DEMO_CANVAS_NAME })).toBeInTheDocument();
  });

  it('keeps management actions hidden for a Viewer while allowing preview', async () => {
    renderApp({
      signedIn: true,
      route: '/canvases',
      workspace: { ...stubWorkspace, role: 'Viewer' },
    });

    const card = await screen.findByRole('article', { name: DEMO_CANVAS_NAME });
    expect(screen.queryByRole('button', { name: '新建画布' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '导入 JSON' })).not.toBeInTheDocument();
    expect(
      within(card).queryByRole('button', { name: `更多操作：${DEMO_CANVAS_NAME}` }),
    ).not.toBeInTheDocument();
    expect(within(card).queryByRole('link', { name: '编辑' })).not.toBeInTheDocument();
    expect(within(card).getByRole('link', { name: '预览' })).toBeInTheDocument();
  });
});
