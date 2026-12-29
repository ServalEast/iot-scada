import { buildGatewayTopics, type GatewaySummary } from '@iot-scada/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderApp, stubWorkspace } from '@/test/app-harness';

function makeGateway(
  overrides: Partial<GatewaySummary> & { id: string; name: string },
): GatewaySummary {
  const now = new Date().toISOString();
  const mqttUsername = overrides.mqttUsername ?? `gw_${overrides.id}`;
  return {
    id: overrides.id,
    workspaceId: overrides.workspaceId ?? stubWorkspace.id,
    name: overrides.name,
    description: overrides.description ?? null,
    mqttUsername,
    mqttClientId: overrides.mqttClientId ?? mqttUsername,
    credentialState: overrides.credentialState ?? 'active',
    aclSyncStatus: overrides.aclSyncStatus ?? 'synced',
    isDemo: overrides.isDemo ?? false,
    online: overrides.online ?? false,
    statusChangedAt: overrides.statusChangedAt ?? null,
    lastSeenAt: overrides.lastSeenAt ?? null,
    deviceCount: overrides.deviceCount ?? 0,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
    topics:
      overrides.topics ??
      buildGatewayTopics(overrides.workspaceId ?? stubWorkspace.id, overrides.id),
  };
}

describe('Gateways Page (/gateways)', () => {
  const writeTextMock = vi.fn<(_text: string) => Promise<void>>().mockResolvedValue(undefined);

  beforeEach(() => {
    writeTextMock.mockClear();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });
  });

  it('renders KPI strip, gateway list with demo badge and needs_rotation warning, search, and status filter', async () => {
    const user = userEvent.setup();
    const gateways: GatewaySummary[] = [
      makeGateway({
        id: 'gw-1',
        name: '城东站主采集网关',
        mqttUsername: 'gw_cd_main_01',
        isDemo: true,
        online: true,
        deviceCount: 3,
        lastSeenAt: new Date(Date.now() - 2_000).toISOString(),
      }),
      makeGateway({
        id: 'gw-2',
        name: '二期生化池采集网关',
        mqttUsername: 'gw_cd_bio_02',
        online: true,
        deviceCount: 2,
        lastSeenAt: new Date(Date.now() - 5_000).toISOString(),
      }),
      makeGateway({
        id: 'gw-3',
        name: '备用排放口网关',
        mqttUsername: 'gw_cd_out_bak',
        online: false,
        credentialState: 'needs_rotation',
        aclSyncStatus: 'needs_rotation',
        deviceCount: 0,
      }),
    ];

    renderApp({ signedIn: true, route: '/gateways', gateways, tagTotal: 18 });

    expect(await screen.findByText('城东站主采集网关')).toBeInTheDocument();
    expect(screen.getByText('2 / 3')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getByText('18')).toBeInTheDocument();
    expect(screen.getByText('演示')).toBeInTheDocument();
    expect(screen.getByText('需轮换密码以恢复连接')).toBeInTheDocument();
    expect(screen.getByText('状态每 3 秒自动刷新')).toBeInTheDocument();

    // Filter offline
    await user.selectOptions(screen.getByLabelText('状态筛选'), 'offline');
    await waitFor(() => {
      expect(screen.queryByText('城东站主采集网关')).not.toBeInTheDocument();
    });
    expect(screen.getByText('备用排放口网关')).toBeInTheDocument();
    // KPI summary stays global across workspace
    expect(screen.getByText('2 / 3')).toBeInTheDocument();

    // Reset filter and search by username
    await user.selectOptions(screen.getByLabelText('状态筛选'), 'all');
    await user.type(screen.getByLabelText('搜索网关'), 'gw_cd_bio_02');
    await waitFor(() => {
      expect(screen.queryByText('城东站主采集网关')).not.toBeInTheDocument();
    });
    expect(screen.getByText('二期生化池采集网关')).toBeInTheDocument();
  });

  it('creates a Gateway, displays one-time credentials with copy actions, edits, rotates with confirmation, and deletes', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });
    renderApp({ signedIn: true, route: '/gateways', gateways: [] });

    // Empty state
    expect(await screen.findByText('暂无 Gateway')).toBeInTheDocument();

    // Open create modal
    const createButtons = screen.getAllByRole('button', { name: '新建 Gateway' });
    await user.click(createButtons[0]!);

    const createDialog = await screen.findByRole('dialog');
    await user.type(within(createDialog).getByLabelText('Gateway 名称 *'), '三期加药间网关');
    await user.type(
      within(createDialog).getByLabelText('位置 / 备注（可选）'),
      '加药间 1 号电控柜 4G DTU',
    );
    await user.click(within(createDialog).getByRole('button', { name: '创建并生成凭证' }));

    // One-time credentials dialog opens
    const credsDialog = await screen.findByRole('dialog');
    expect(within(credsDialog).getByText('Gateway 凭证已生成')).toBeInTheDocument();
    const initialPassword = within(credsDialog).getByTestId('one-time-password').textContent!;
    expect(initialPassword).toContain('iot_sec_');

    // Copy password
    await user.click(within(credsDialog).getByRole('button', { name: '复制密码' }));
    expect(writeTextMock).toHaveBeenCalledWith(initialPassword);

    // Copy single topic
    await user.click(within(credsDialog).getByRole('button', { name: '复制遥测上报 Topic' }));
    expect(writeTextMock).toHaveBeenLastCalledWith(
      expect.stringMatching(/^iot\/v1\/workspace-1\/gw-stub-\d+\/telemetry$/),
    );

    // Copy combined JSON
    await user.click(within(credsDialog).getByRole('button', { name: '复制连接配置 JSON' }));
    const jsonCopied = writeTextMock.mock.calls.at(-1)?.[0] ?? '';
    const parsedJson = JSON.parse(jsonCopied) as { password: string; topics: { cmd: string } };
    expect(parsedJson.password).toBe(initialPassword);
    expect(parsedJson.topics.cmd).toContain('/cmd');

    // Close dialog
    await user.click(within(credsDialog).getByRole('button', { name: '我已保存，关闭' }));
    expect(screen.queryByTestId('one-time-password')).not.toBeInTheDocument();

    // Edit gateway
    expect(await screen.findByText('三期加药间网关')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '编辑' }));
    const editDialog = await screen.findByRole('dialog');
    const editName = within(editDialog).getByLabelText('Gateway 名称 *');
    await user.clear(editName);
    await user.type(editName, '三期加药间主网关');
    await user.click(within(editDialog).getByRole('button', { name: '保存' }));
    expect(await screen.findByText('三期加药间主网关')).toBeInTheDocument();

    // Rotate password with confirmation warning
    await user.click(screen.getByRole('button', { name: '轮换' }));
    const rotateConfirmDialog = await screen.findByRole('dialog');
    expect(
      within(rotateConfirmDialog).getByText(/确认轮换「三期加药间主网关」密码/),
    ).toBeInTheDocument();
    expect(within(rotateConfirmDialog).getByText(/旧 MQTT 密码将立即失效/)).toBeInTheDocument();
    await user.click(
      within(rotateConfirmDialog).getByRole('button', { name: '确认轮换并断开旧连接' }),
    );

    const rotatedCredsDialog = await screen.findByRole('dialog');
    expect(within(rotatedCredsDialog).getByText('Gateway 密码已轮换')).toBeInTheDocument();
    const newPassword = within(rotatedCredsDialog).getByTestId('one-time-password').textContent!;
    expect(newPassword).not.toBe(initialPassword);
    await user.click(within(rotatedCredsDialog).getByRole('button', { name: '我已保存，关闭' }));

    // Delete gateway with confirmation
    await user.click(screen.getByRole('button', { name: '删除 三期加药间主网关' }));
    const deleteDialog = await screen.findByRole('dialog');
    await user.click(within(deleteDialog).getByRole('button', { name: '确认删除' }));
    await waitFor(() => {
      expect(screen.queryByText('三期加药间主网关')).not.toBeInTheDocument();
    });
    expect(screen.getByText('暂无 Gateway')).toBeInTheDocument();
  });

  it('hides all mutation controls for Viewer role', async () => {
    const viewerWorkspace = { ...stubWorkspace, role: 'Viewer' as const };
    renderApp({
      signedIn: true,
      route: '/gateways',
      workspace: viewerWorkspace,
      gateways: [makeGateway({ id: 'gw-v', name: '只读网关', online: true })],
    });

    expect(await screen.findByText('只读网关')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '新建 Gateway' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '编辑' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '轮换' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '删除 只读网关' })).not.toBeInTheDocument();
  });
});
