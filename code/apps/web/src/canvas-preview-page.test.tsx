import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { getSharedTelemetryDataSource } from '@/lib/visualization';
import { renderApp } from '@/test/app-harness';

const DEMO_CANVAS_ID = 'canvas_demo_chengdong';

beforeEach(() => {
  const source = getSharedTelemetryDataSource();
  source.setJitterEnabled(false);
  source.setScenario('peak_load');
  source.setScenario('normal');
});

describe('SCADA Runtime Preview (/canvases/:canvasId?mode=preview)', () => {
  it('switches scenarios, shows active alarm summary bar, and toggles 2s jitter', async () => {
    const user = userEvent.setup();
    renderApp({
      signedIn: true,
      route: `/canvases/${DEMO_CANVAS_ID}?mode=preview`,
    });

    await screen.findByText('城东污水处理站工艺流程图 · 运行预览');
    expect(screen.getByRole('button', { name: '返回编辑' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '进入大屏视图' })).toHaveAttribute(
      'href',
      '/dashboards/dashboard_demo_chengdong',
    );
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    // Switch to effluent alarm scenario
    await user.click(screen.getByRole('button', { name: '工况情景' }));
    await user.click(await screen.findByRole('option', { name: '出水超标告警' }));
    const alarmBar = await screen.findByRole('status');
    expect(alarmBar).toHaveTextContent('出水 COD 仪表');
    expect(alarmBar).toHaveTextContent('出水超标');

    // Switch to pump fault scenario
    await user.click(screen.getByRole('button', { name: '工况情景' }));
    await user.click(await screen.findByRole('option', { name: '水泵故障停机' }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('进水泵 P-01');
      expect(screen.getByRole('status')).toHaveTextContent('集水井');
    });

    // Jitter switch
    const jitter = screen.getByRole('switch', { name: '2s 微波动' });
    expect(jitter).toHaveAttribute('aria-checked', 'false');
    await user.click(jitter);
    expect(jitter).toHaveAttribute('aria-checked', 'true');
    await user.click(jitter);
    expect(jitter).toHaveAttribute('aria-checked', 'false');
  });

  it('opens the simulated write-back control popover and updates the shared data source', async () => {
    const user = userEvent.setup();
    const source = getSharedTelemetryDataSource();
    renderApp({
      signedIn: true,
      route: `/canvases/${DEMO_CANVAS_ID}?mode=preview`,
    });

    await screen.findByText('城东污水处理站工艺流程图 · 运行预览');

    // Open accessible quick control list and select pump P-01
    await user.click(screen.getByText('设备控制'));
    const menu = await screen.findByRole('menu', { name: '可交互元件' });
    await user.click(within(menu).getByRole('menuitem', { name: '进水泵 P-01' }));

    const dialog = await screen.findByRole('dialog', { name: '进水泵 P-01 · 写点控制' });
    expect(within(dialog).getByText('模拟写')).toBeInTheDocument();
    expect(within(dialog).getByText('运行中')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: '停机' }));
    expect(source.getReading('tag_cd_inlet_pump_run')?.value).toBe(false);
    expect(source.getReading('tag_cd_inlet_flow')?.value).toBe(0);
    expect(within(dialog).getByText('已停机')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: '启动' }));
    expect(source.getReading('tag_cd_inlet_pump_run')?.value).toBe(true);
    expect(source.getReading('tag_cd_inlet_flow')?.value as number).toBeGreaterThan(0);

    // Control blower frequency setpoint (reopen menu after previous selection auto-closed it)
    expect(menu.closest('details')).not.toHaveAttribute('open');
    await user.click(screen.getByText('设备控制'));
    const reopenedMenu = await screen.findByRole('menu', { name: '可交互元件' });
    await user.click(within(reopenedMenu).getByRole('menuitem', { name: '鼓风机 B-01' }));
    const blowerDialog = await screen.findByRole('dialog', { name: '鼓风机 B-01 · 写点控制' });
    const freqInput = within(blowerDialog).getByLabelText(/鼓风机频率/);
    await user.clear(freqInput);
    await user.type(freqInput, '45');
    await user.click(within(blowerDialog).getByRole('button', { name: '设定频率' }));
    expect(source.getReading('tag_cd_blower_freq')?.value).toBe(45);
  });
});
