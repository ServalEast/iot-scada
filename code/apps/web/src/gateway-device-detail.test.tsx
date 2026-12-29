import {
  buildGatewayRoleName,
  buildGatewayTopics,
  type DeviceSummary,
  type GatewaySummary,
  type TagSummary,
} from '@iot-scada/shared';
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
    description:
      overrides.description ?? '主工艺段直连 MQTT 采集网关 · 覆盖进水泵房、生化曝气池与出水监测口',
    mqttUsername,
    mqttClientId: overrides.mqttClientId ?? mqttUsername,
    credentialState: overrides.credentialState ?? 'active',
    aclSyncStatus: overrides.aclSyncStatus ?? 'synced',
    isDemo: overrides.isDemo ?? true,
    online: overrides.online ?? true,
    statusChangedAt: overrides.statusChangedAt ?? new Date(Date.now() - 60_000).toISOString(),
    lastSeenAt: overrides.lastSeenAt ?? new Date(Date.now() - 2_000).toISOString(),
    deviceCount: overrides.deviceCount ?? 1,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
    topics:
      overrides.topics ??
      buildGatewayTopics(overrides.workspaceId ?? stubWorkspace.id, overrides.id),
  };
}

function makeDevice(
  overrides: Partial<DeviceSummary> & { id: string; gatewayId: string; name: string; key: string },
): DeviceSummary {
  const now = new Date().toISOString();
  return {
    id: overrides.id,
    workspaceId: overrides.workspaceId ?? stubWorkspace.id,
    gatewayId: overrides.gatewayId,
    name: overrides.name,
    key: overrides.key,
    description: overrides.description ?? '进水流量、液位、1# 提升泵启停与状态',
    tagCount: overrides.tagCount ?? 0,
    writableTagCount: overrides.writableTagCount ?? 0,
    lastReportedAt: overrides.lastReportedAt ?? null,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

function makeTag(
  overrides: Partial<TagSummary> & {
    id: string;
    gatewayId: string;
    deviceId: string;
    key: string;
    name: string;
  },
): TagSummary {
  const now = new Date().toISOString();
  return {
    id: overrides.id,
    workspaceId: overrides.workspaceId ?? stubWorkspace.id,
    gatewayId: overrides.gatewayId,
    deviceId: overrides.deviceId,
    key: overrides.key,
    name: overrides.name,
    dataType: overrides.dataType ?? 'number',
    accessMode: overrides.accessMode ?? 'ro',
    unit: overrides.unit ?? 'm³/h',
    min: overrides.min ?? null,
    max: overrides.max ?? null,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

describe('Gateway Detail & Device Tag Registry', () => {
  const writeTextMock = vi.fn<(_text: string) => Promise<void>>().mockResolvedValue(undefined);

  beforeEach(() => {
    writeTextMock.mockClear();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });
  });

  it('navigates from /gateways via 详情 link, displays connection/ACL summary, copyable topics, and supports Device CRUD', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });
    const gw = makeGateway({
      id: 'gw-cd-01',
      name: '城东站主采集网关',
      mqttUsername: 'gw_cd_main_01',
    });
    const dev = makeDevice({
      id: 'dev-1',
      gatewayId: gw.id,
      name: '进水提升泵房',
      key: 'inlet_pump_house',
      tagCount: 2,
      writableTagCount: 1,
    });
    const tags: TagSummary[] = [
      makeTag({
        id: 'tag-1',
        gatewayId: gw.id,
        deviceId: dev.id,
        key: 'inlet_flow',
        name: '进水流量',
        min: 0,
        max: 500,
      }),
      makeTag({
        id: 'tag-2',
        gatewayId: gw.id,
        deviceId: dev.id,
        key: 'inlet_pump_on',
        name: '1# 提升泵开关',
        dataType: 'boolean',
        accessMode: 'rw',
        unit: null,
      }),
    ];

    renderApp({ signedIn: true, route: '/gateways', gateways: [gw], devices: [dev], tags });

    // Click 详情 link on /gateways
    const detailLink = await screen.findByRole('link', { name: '详情' });
    await user.click(detailLink);

    // Concise breadcrumb without redundant ← 返回 link
    expect(await screen.findByRole('navigation', { name: '面包屑' })).toHaveTextContent(
      '设备接入/城东站主采集网关',
    );
    expect(screen.queryByText(/返回/)).not.toBeInTheDocument();

    // Connection & ACL summary
    expect(screen.getByText('ACL 已同步')).toBeInTheDocument();
    expect(screen.getByText(buildGatewayRoleName(stubWorkspace.id, gw.id))).toBeInTheDocument();
    expect(screen.getByText('gw_cd_main_01')).toBeInTheDocument();

    // Copy canonical telemetry topic
    await user.click(screen.getByRole('button', { name: '复制 telemetry Topic' }));
    expect(writeTextMock).toHaveBeenCalledWith(gw.topics.telemetry);

    // Copy sample payload
    await user.click(screen.getByRole('button', { name: '复制遥测示例载荷' }));
    expect(JSON.parse(writeTextMock.mock.calls.at(-1)?.[0] ?? '{}')).toHaveProperty('values');

    // Child device table shows Tag counts and 管理点位 link
    expect(screen.getByText('进水提升泵房')).toBeInTheDocument();
    expect(screen.getByText('2 个')).toBeInTheDocument();
    expect(screen.getByText('1 个 (rw)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '管理点位' })).toHaveAttribute(
      'href',
      `/gateways/${gw.id}/devices/${dev.id}`,
    );

    // Create Device
    await user.click(screen.getByRole('button', { name: '新建 Device' }));
    const createDialog = await screen.findByRole('dialog');
    await user.type(within(createDialog).getByLabelText('Device 名称 *'), '生化曝气池');
    await user.type(within(createDialog).getByLabelText('Device Key *'), 'aeration_basin');
    await user.type(
      within(createDialog).getByLabelText('工艺说明（可选）'),
      '溶解氧 DO、鼓风机频率设定',
    );
    await user.click(within(createDialog).getByRole('button', { name: '创建 Device' }));
    expect(await screen.findByText('生化曝气池')).toBeInTheDocument();

    // Edit Device
    await user.click(screen.getByRole('button', { name: '编辑 生化曝气池' }));
    const editDialog = await screen.findByRole('dialog');
    const nameInput = within(editDialog).getByLabelText('Device 名称 *');
    await user.clear(nameInput);
    await user.type(nameInput, '一期生化曝气池');
    await user.click(within(editDialog).getByRole('button', { name: '保存' }));
    expect(await screen.findByText('一期生化曝气池')).toBeInTheDocument();

    // Delete Device
    await user.click(screen.getByRole('button', { name: '删除 一期生化曝气池' }));
    const deleteDialog = await screen.findByRole('dialog');
    await user.click(within(deleteDialog).getByRole('button', { name: '确认删除' }));
    await waitFor(() => {
      expect(screen.queryByText('一期生化曝气池')).not.toBeInTheDocument();
    });
  });

  it('supports Tag registry CRUD with range validation on /gateways/:gatewayId/devices/:deviceId', async () => {
    const user = userEvent.setup();
    const gw = makeGateway({ id: 'gw-1', name: '城东站主采集网关' });
    const dev = makeDevice({
      id: 'dev-1',
      gatewayId: gw.id,
      name: '生化曝气池',
      key: 'aeration_basin',
    });

    renderApp({
      signedIn: true,
      route: `/gateways/${gw.id}/devices/${dev.id}`,
      gateways: [gw],
      devices: [dev],
      tags: [],
    });

    expect(await screen.findByText('暂无 Tag')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: '面包屑' })).toHaveTextContent(
      '设备接入/城东站主采集网关/生化曝气池',
    );

    // Create invalid number tag (min > max) -> shows validation error
    await user.click(screen.getAllByRole('button', { name: '新建 Tag' })[0]!);
    const createDialog = await screen.findByRole('dialog');
    await user.type(within(createDialog).getByLabelText('显示名 *'), '鼓风机频率设定');
    await user.type(within(createDialog).getByLabelText('Tag Key *'), 'blower_freq_sp');
    await user.selectOptions(within(createDialog).getByLabelText('读写权限 *'), 'rw');
    await user.type(within(createDialog).getByLabelText('单位（可选）'), 'Hz');
    await user.type(within(createDialog).getByLabelText('最小值 min（可选）'), '60');
    await user.type(within(createDialog).getByLabelText('最大值 max（可选）'), '50');
    await user.click(within(createDialog).getByRole('button', { name: '创建 Tag' }));
    expect(await within(createDialog).findByText('最小值不能大于最大值')).toBeInTheDocument();

    // Fix range and submit
    const minInput = within(createDialog).getByLabelText('最小值 min（可选）');
    await user.clear(minInput);
    await user.type(minInput, '0');
    await user.click(within(createDialog).getByRole('button', { name: '创建 Tag' }));

    expect(await screen.findAllByText('鼓风机频率设定')).not.toHaveLength(0);
    const historyPanel = screen.getByRole('complementary', { name: '历史 Telemetry 面板' });
    expect(historyPanel).toHaveTextContent('0 ~ 50');
    const tagTable = screen.getByRole('table', { name: 'Tag 点位实时监控列表' });
    expect(within(tagTable).getByText('rw')).toBeInTheDocument();

    // Edit Tag: switch dataType to boolean hides min/max inputs
    await user.click(screen.getByRole('button', { name: '编辑 鼓风机频率设定' }));
    const editDialog = await screen.findByRole('dialog');
    await user.selectOptions(within(editDialog).getByLabelText('数据类型 *'), 'boolean');
    expect(within(editDialog).queryByLabelText('最小值 min（可选）')).not.toBeInTheDocument();
    await user.click(within(editDialog).getByRole('button', { name: '保存' }));
    expect(await within(tagTable).findByText('boolean')).toBeInTheDocument();

    // Delete Tag
    await user.click(screen.getByRole('button', { name: '删除 鼓风机频率设定' }));
    const deleteDialog = await screen.findByRole('dialog');
    await user.click(within(deleteDialog).getByRole('button', { name: '确认删除' }));
    await waitFor(() => {
      expect(screen.queryByText('鼓风机频率设定')).not.toBeInTheDocument();
    });
    expect(screen.getByText('暂无 Tag')).toBeInTheDocument();
  });

  it('renders LWT status timestamp from statusChangedAt instead of lastSeenAt', async () => {
    const statusAt = new Date('2026-12-29T03:04:05.000Z');
    const lastSeenAt = new Date('2026-12-29T09:10:11.000Z');
    const gw = makeGateway({
      id: 'gw-lwt',
      name: '状态时间戳网关',
      online: true,
      statusChangedAt: statusAt.toISOString(),
      lastSeenAt: lastSeenAt.toISOString(),
    });

    renderApp({
      signedIn: true,
      route: `/gateways/${gw.id}`,
      gateways: [gw],
    });

    const lwtLabel = await screen.findByText('最近状态变更 (LWT)');
    const lwtRow = lwtLabel.closest('div')!;
    expect(lwtRow).toHaveTextContent(`上线于`);
    expect(lwtRow).toHaveTextContent(`:${String(statusAt.getSeconds()).padStart(2, '0')}`);
    expect(lwtRow).not.toHaveTextContent(`:${String(lastSeenAt.getSeconds()).padStart(2, '0')}`);
  });

  it('hides mutation actions for Viewer role while keeping read navigation visible', async () => {
    const viewerWorkspace = { ...stubWorkspace, role: 'Viewer' as const };
    const gw = makeGateway({ id: 'gw-v', name: '只读网关' });
    const dev = makeDevice({
      id: 'dev-v',
      gatewayId: gw.id,
      name: '出水监测口',
      key: 'effluent_monitor',
    });
    const tag = makeTag({
      id: 'tag-v',
      gatewayId: gw.id,
      deviceId: dev.id,
      key: 'cod_mg_l',
      name: 'COD',
      unit: 'mg/L',
    });

    renderApp({
      signedIn: true,
      route: `/gateways/${gw.id}`,
      workspace: viewerWorkspace,
      gateways: [gw],
      devices: [dev],
      tags: [tag],
    });

    expect(await screen.findByText('出水监测口')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '管理点位' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '编辑信息' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '轮换密码' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '删除 Gateway' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '新建 Device' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '编辑 出水监测口' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '删除 出水监测口' })).not.toBeInTheDocument();
  });
});
