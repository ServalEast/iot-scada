import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createLocalVisualizationRepository,
  getSharedTelemetryDataSource,
} from '@/lib/visualization';
import { renderApp, stubWorkspace } from '@/test/app-harness';

const { setOptionMock } = vi.hoisted(() => ({ setOptionMock: vi.fn() }));

vi.mock('echarts', () => ({
  init: vi.fn(() => ({
    setOption: setOptionMock,
    resize: vi.fn(),
    dispose: vi.fn(),
  })),
}));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const DEMO_DASHBOARD_ID = 'dashboard_demo_chengdong';
const DIALOG_NAME = '新增与配置面板（Panel）';

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  setOptionMock.mockClear();
  const source = getSharedTelemetryDataSource();
  source.setJitterEnabled(false);
  source.setScenario('peak_load');
  source.setScenario('normal');
});

describe('Dashboard detail page (/dashboards/:dashboardId)', () => {
  it('renders the breadcrumb and all panel types with live readings from the shared data source', async () => {
    renderApp({ signedIn: true, route: `/dashboards/${DEMO_DASHBOARD_ID}` });

    const breadcrumb = await screen.findByRole('navigation', { name: '面包屑' });
    expect(within(breadcrumb).getByRole('link', { name: '图表大屏' })).toHaveAttribute(
      'href',
      '/dashboards',
    );
    expect(within(breadcrumb).getByText('城东污水处理站综合监控大屏')).toBeInTheDocument();

    const flow = await screen.findByRole('region', { name: '面板：进水流量' });
    expect(within(flow).getByText('126.4')).toBeInTheDocument();
    expect(within(flow).getByText('m³/h')).toBeInTheDocument();
    expect(within(flow).getByText('正常')).toBeInTheDocument();

    const cod = screen.getByRole('region', { name: '面板：出水 COD' });
    expect(within(cod).getByText('32.5')).toBeInTheDocument();
    expect(within(cod).getByText('达标（≤50）')).toBeInTheDocument();

    const scada = screen.getByRole('region', { name: '面板：工艺流程总览' });
    expect(within(scada).getByText('可点击控制')).toBeInTheDocument();
    expect(within(scada).getByRole('link', { name: '全屏查看' })).toHaveAttribute(
      'href',
      '/canvases/canvas_demo_chengdong?mode=preview',
    );
    expect(within(scada).getByText('设备控制')).toBeInTheDocument();

    const table = screen.getByRole('region', { name: '面板：关键点位状态' });
    expect(within(table).getByText('进水流量 · inlet_flow')).toBeInTheDocument();
    expect(within(table).getByText('126.4')).toBeInTheDocument();
    expect(within(table).getByText('出水 COD · cod_mg_l')).toBeInTheDocument();

    // ECharts-backed chart and gauge panels mount through the imperative wrapper.
    expect(setOptionMock).toHaveBeenCalled();
    const optionTypes = setOptionMock.mock.calls.map((call) => call[0]?.series?.[0]?.type);
    expect(optionTypes).toContain('line');
    expect(optionTypes).toContain('gauge');

    // View mode locks layout editing controls.
    expect(screen.queryByRole('button', { name: '添加面板' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '保存' })).not.toBeInTheDocument();
  });

  it('re-renders panels when the time range, scenario, or jitter toggle changes', async () => {
    const user = userEvent.setup();
    renderApp({ signedIn: true, route: `/dashboards/${DEMO_DASHBOARD_ID}` });

    const flow = await screen.findByRole('region', { name: '面板：进水流量' });
    expect(within(flow).getByText('126.4')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1h' })).toHaveAttribute('aria-pressed', 'true');

    // Time range: switching to 24h regenerates chart series with 49 samples.
    await user.click(screen.getByRole('button', { name: '24h' }));
    expect(screen.getByRole('button', { name: '24h' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => {
      const lineOptions = setOptionMock.mock.calls
        .map((call) => call[0])
        .filter((option) => option?.series?.[0]?.type === 'line');
      expect(lineOptions.at(-1)?.series?.[0]?.data?.length).toBe(49);
    });

    // Scenario: pump fault stop drops inlet flow to zero.
    await user.click(screen.getByRole('button', { name: '工况情景' }));
    await user.click(await screen.findByRole('option', { name: '水泵故障停机' }));
    await waitFor(() => {
      expect(within(flow).getByText('0.0')).toBeInTheDocument();
    });

    // Jitter switch toggles the 2-second live jitter.
    const jitterSwitch = screen.getByRole('switch', { name: '2s 微波动' });
    expect(jitterSwitch).toHaveAttribute('aria-checked', 'false');
    await user.click(jitterSwitch);
    expect(jitterSwitch).toHaveAttribute('aria-checked', 'true');
    await user.click(jitterSwitch);
    expect(jitterSwitch).toHaveAttribute('aria-checked', 'false');
  });

  it('adds, edits, deletes panels through the Panel dialog and persists on Save', async () => {
    const user = userEvent.setup();
    const { unmount } = renderApp({
      signedIn: true,
      route: `/dashboards/${DEMO_DASHBOARD_ID}?mode=edit`,
    });

    await screen.findByRole('region', { name: '面板：进水流量' });
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: '添加面板' }));
    const dialog = await screen.findByRole('dialog', { name: DIALOG_NAME });

    // Validation: title is required.
    await user.click(within(dialog).getByRole('button', { name: '添加到大屏' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('请输入面板标题');

    await user.click(within(dialog).getByRole('button', { name: '大数字指标卡' }));
    expect(within(dialog).getByRole('button', { name: '大数字指标卡' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.type(within(dialog).getByLabelText(/面板标题/), '鼓风机频率（新增）');
    await user.selectOptions(within(dialog).getByLabelText('绑定点位'), 'tag_cd_blower_freq');
    await user.type(within(dialog).getByLabelText('单位（可选）'), 'Hz');
    await user.click(within(dialog).getByRole('button', { name: '添加到大屏' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    const added = await screen.findByRole('region', { name: '面板：鼓风机频率（新增）' });
    expect(within(added).getByText('35.0')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '保存' })).toBeEnabled();

    // Edit an existing panel title
    await user.click(screen.getByRole('button', { name: '编辑面板：进水流量' }));
    const editDialog = await screen.findByRole('dialog', { name: DIALOG_NAME });
    const titleInput = within(editDialog).getByLabelText(/面板标题/);
    expect(titleInput).toHaveValue('进水流量');
    await user.clear(titleInput);
    await user.type(titleInput, '进水流量（实时）');
    await user.click(within(editDialog).getByRole('button', { name: '保存面板' }));
    expect(
      await screen.findByRole('region', { name: '面板：进水流量（实时）' }),
    ).toBeInTheDocument();

    // Delete the added panel
    await user.click(screen.getByRole('button', { name: '删除面板：鼓风机频率（新增）' }));
    await waitFor(() => {
      expect(
        screen.queryByRole('region', { name: '面板：鼓风机频率（新增）' }),
      ).not.toBeInTheDocument();
    });

    // Save persists to the repository and survives a reload
    await user.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
    });

    unmount();
    renderApp({ signedIn: true, route: `/dashboards/${DEMO_DASHBOARD_ID}` });
    expect(
      await screen.findByRole('region', { name: '面板：进水流量（实时）' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: '面板：鼓风机频率（新增）' }),
    ).not.toBeInTheDocument();
  });

  it('creates a multi-series area chart panel and a scada panel slot from the dialog', async () => {
    const user = userEvent.setup();
    renderApp({ signedIn: true, route: `/dashboards/${DEMO_DASHBOARD_ID}?mode=edit` });
    await screen.findByRole('region', { name: '面板：进水流量' });

    // Chart panel with two Tags and area style
    await user.click(screen.getByRole('button', { name: '添加面板' }));
    let dialog = await screen.findByRole('dialog', { name: DIALOG_NAME });
    await user.click(within(dialog).getByRole('button', { name: '折线 / 面积图' }));
    await user.type(within(dialog).getByLabelText(/面板标题/), '水质趋势对比');
    await user.selectOptions(within(dialog).getByLabelText('添加点位'), 'tag_cd_cod_mg_l');
    await user.selectOptions(within(dialog).getByLabelText('添加点位'), 'tag_cd_nh3_n_mg_l');
    expect(within(dialog).getByRole('button', { name: '移除点位：出水 COD' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '移除点位：出水氨氮' }));
    expect(
      within(dialog).queryByRole('button', { name: '移除点位：出水氨氮' }),
    ).not.toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText('添加点位'), 'tag_cd_nh3_n_mg_l');
    await user.click(within(dialog).getByRole('button', { name: '面积图' }));
    await user.click(within(dialog).getByRole('button', { name: '添加到大屏' }));

    expect(await screen.findByRole('region', { name: '面板：水质趋势对比' })).toBeInTheDocument();
    await waitFor(() => {
      const areaOptions = setOptionMock.mock.calls
        .map((call) => call[0])
        .filter((option) => option?.series?.[0]?.type === 'line');
      const latest = areaOptions.at(-1);
      expect(latest?.series).toHaveLength(2);
      expect(latest?.series?.[0]?.areaStyle).toBeDefined();
    });

    // SCADA panel renders a labeled placeholder slot ready for the embedded viewer
    await user.click(screen.getByRole('button', { name: '添加面板' }));
    dialog = await screen.findByRole('dialog', { name: DIALOG_NAME });
    await user.click(within(dialog).getByRole('button', { name: '内嵌 SCADA 画布' }));
    await user.type(within(dialog).getByLabelText(/面板标题/), '工艺流程图（副屏）');
    await user.click(within(dialog).getByRole('button', { name: '添加到大屏' }));

    const scadaPanel = await screen.findByRole('region', { name: '面板：工艺流程图（副屏）' });
    expect(within(scadaPanel).getByText('设备控制')).toBeInTheDocument();
  });

  it('syncs KPI card and status table when controlling a pump inside the embedded SCADA panel', async () => {
    const user = userEvent.setup();
    renderApp({ signedIn: true, route: `/dashboards/${DEMO_DASHBOARD_ID}` });

    const flow = await screen.findByRole('region', { name: '面板：进水流量' });
    const table = screen.getByRole('region', { name: '面板：关键点位状态' });
    const scada = screen.getByRole('region', { name: '面板：工艺流程总览' });
    expect(within(flow).getByText('126.4')).toBeInTheDocument();

    await user.click(within(scada).getByText('设备控制'));
    const menu = await within(scada).findByRole('menu', { name: '可交互元件' });
    await user.click(within(menu).getByRole('menuitem', { name: '进水泵 P-01' }));

    const controlDialog = await within(scada).findByRole('dialog', {
      name: '进水泵 P-01 · 写点控制',
    });
    await user.click(within(controlDialog).getByRole('button', { name: '停机' }));

    await waitFor(() => {
      expect(within(flow).getByText('0.0')).toBeInTheDocument();
      expect(within(table).getByText('0.0')).toBeInTheDocument();
    });
  });

  it('shows a safe fallback and persists rebinding when a referenced canvas is deleted in view mode', async () => {
    const user = userEvent.setup();
    const repo = createLocalVisualizationRepository();
    repo.ensureSeeded(stubWorkspace.id);
    const original = repo.getCanvas(stubWorkspace.id, 'canvas_demo_chengdong')!;
    repo.saveCanvas(stubWorkspace.id, {
      ...original,
      id: 'canvas_backup_chengdong',
      name: '城东备用工艺图',
    });
    repo.deleteCanvas(stubWorkspace.id, 'canvas_demo_chengdong');

    const { unmount } = renderApp({ signedIn: true, route: `/dashboards/${DEMO_DASHBOARD_ID}` });

    const scada = await screen.findByRole('region', { name: '面板：工艺流程总览' });
    expect(within(scada).getByText('关联画布不存在或已被删除')).toBeInTheDocument();

    await user.click(within(scada).getByRole('button', { name: '重新选择画布' }));
    const dialog = await screen.findByRole('dialog', { name: DIALOG_NAME });
    await user.selectOptions(within(dialog).getByLabelText('关联画布'), 'canvas_backup_chengdong');
    await user.click(within(dialog).getByRole('button', { name: '保存面板' }));

    await waitFor(() => {
      expect(within(scada).getByRole('link', { name: '全屏查看' })).toHaveAttribute(
        'href',
        '/canvases/canvas_backup_chengdong?mode=preview',
      );
    });

    // Must persist across reload without requiring the user to toggle edit mode
    unmount();
    renderApp({ signedIn: true, route: `/dashboards/${DEMO_DASHBOARD_ID}` });
    const reloaded = await screen.findByRole('region', { name: '面板：工艺流程总览' });
    expect(within(reloaded).getByRole('link', { name: '全屏查看' })).toHaveAttribute(
      'href',
      '/canvases/canvas_backup_chengdong?mode=preview',
    );
  });
});
