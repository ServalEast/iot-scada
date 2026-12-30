import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createLocalVisualizationRepository } from '@/lib/visualization';
import { renderApp, stubWorkspace } from '@/test/app-harness';

vi.mock('echarts', () => ({
  init: vi.fn(() => ({
    setOption: vi.fn(),
    resize: vi.fn(),
    dispose: vi.fn(),
  })),
}));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
});

const DEMO_CANVAS_ID = 'canvas_demo_chengdong';
const DEMO_CANVAS_NAME = '城东污水处理站工艺流程图';

describe('SCADA Canvas Editor (/canvases/:canvasId)', () => {
  it('adds built-in widgets, edits inspector fields, supports undo/redo, and persists on Save', async () => {
    const user = userEvent.setup();
    const { unmount } = renderApp({
      signedIn: true,
      route: `/canvases/${DEMO_CANVAS_ID}`,
    });

    const breadcrumb = await screen.findByRole('navigation', { name: '面包屑' });
    expect(within(breadcrumb).getByRole('link', { name: '组态画布' })).toHaveAttribute(
      'href',
      '/canvases',
    );
    expect(within(breadcrumb).getByText(DEMO_CANVAS_NAME)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();

    // Expand pipe fittings and add a 90° elbow pipe
    const palette = screen.getByRole('complementary', { name: '元件库' });
    await user.click(within(palette).getByRole('button', { name: '工艺管道' }));
    const fittings = await within(palette).findByRole('group', { name: '工艺管道管件' });
    await user.click(within(fittings).getByRole('button', { name: '90° 弯管' }));

    expect(screen.getByText(/17 元件/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '保存' })).toBeEnabled();

    // Add a pump and configure its semantic Tag slots & L0 alarm rule
    await user.click(within(palette).getByRole('button', { name: '水泵' }));
    expect(screen.getByText(/18 元件/)).toBeInTheDocument();

    const inspector = screen.getByRole('complementary', { name: '属性检查器' });
    const nameInput = within(inspector).getByLabelText('元件名称');
    await user.clear(nameInput);
    await user.type(nameInput, '备用提升泵 P-02');
    await user.selectOptions(
      within(inspector).getByLabelText('运行状态 Tag'),
      'tag_cd_inlet_pump_run',
    );
    await user.selectOptions(
      within(inspector).getByLabelText('频率/转速 Tag'),
      'tag_cd_blower_freq',
    );

    // Switch to interaction tab and enable alarm rule
    await user.click(within(inspector).getByRole('tab', { name: '动效与交互' }));
    await user.click(within(inspector).getByLabelText('L0 告警覆盖规则'));
    await user.type(within(inspector).getByLabelText('告警角标文案'), '高危故障');

    // Switch to appearance tab and adjust width
    await user.click(within(inspector).getByRole('tab', { name: '外观' }));
    expect(within(inspector).getByLabelText('宽 W')).toBeInTheDocument();

    // Undo and redo
    await user.click(screen.getByRole('button', { name: '撤销' }));
    await user.click(screen.getByRole('button', { name: '重做' }));

    // Save and verify persistence across remount
    await user.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
    });

    const repo = createLocalVisualizationRepository();
    const persisted = repo.getCanvas(stubWorkspace.id, DEMO_CANVAS_ID)!;
    const savedPump = persisted.widgets.find((w) => w.name === '备用提升泵 P-02');
    expect(savedPump).toBeDefined();
    expect(savedPump?.category).toBe('industrial');
    if (savedPump?.category === 'industrial' && savedPump.kind === 'pump') {
      expect(savedPump.semantic.run).toBe('tag_cd_inlet_pump_run');
      expect(savedPump.semantic.freq).toBe('tag_cd_blower_freq');
    }

    unmount();
    renderApp({ signedIn: true, route: `/canvases/${DEMO_CANVAS_ID}` });
    expect(await screen.findByText(/18 元件/)).toBeInTheDocument();
  });

  it('embeds a newly created canvas into a dashboard via the embed dialog', async () => {
    const user = userEvent.setup();
    const repo = createLocalVisualizationRepository();
    repo.ensureSeeded(stubWorkspace.id);
    const demo = repo.getCanvas(stubWorkspace.id, DEMO_CANVAS_ID)!;
    repo.saveCanvas(stubWorkspace.id, {
      ...demo,
      id: 'canvas_custom_embed',
      name: '加药间工艺图',
    });

    renderApp({ signedIn: true, route: '/canvases/canvas_custom_embed' });
    await screen.findByRole('navigation', { name: '面包屑' });

    await user.click(screen.getByRole('button', { name: '嵌入大屏' }));
    const dialog = await screen.findByRole('dialog', { name: '嵌入图表大屏' });
    await user.click(within(dialog).getByRole('button', { name: '确认并打开大屏' }));

    await waitFor(() => {
      const updated = repo.getDashboard(stubWorkspace.id, 'dashboard_demo_chengdong')!;
      expect(
        updated.panels.some((p) => p.type === 'scada' && p.canvasId === 'canvas_custom_embed'),
      ).toBe(true);
    });
  });

  it('opens in read-only preview mode for a Viewer', async () => {
    renderApp({
      signedIn: true,
      route: `/canvases/${DEMO_CANVAS_ID}`,
      workspace: { ...stubWorkspace, role: 'Viewer' },
    });

    await screen.findByRole('navigation', { name: '面包屑' });
    expect(screen.queryByRole('complementary', { name: '元件库' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '保存' })).not.toBeInTheDocument();
  });
});
