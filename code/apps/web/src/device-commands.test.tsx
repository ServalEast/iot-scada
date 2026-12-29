import {
  buildGatewayTopics,
  type CommandSummary,
  type DeviceSummary,
  type GatewaySummary,
  type TagSummary,
} from '@iot-scada/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp, stubWorkspace } from '@/test/app-harness';

function makeFixture() {
  const now = new Date();
  const nowIso = now.toISOString();
  const gateway: GatewaySummary = {
    id: 'gw-1',
    workspaceId: stubWorkspace.id,
    name: '城东站主采集网关',
    description: null,
    mqttUsername: 'gw_cd_main_01',
    mqttClientId: 'gw_cd_main_01',
    credentialState: 'active',
    aclSyncStatus: 'synced',
    isDemo: true,
    online: true,
    statusChangedAt: nowIso,
    lastSeenAt: nowIso,
    deviceCount: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
    topics: buildGatewayTopics(stubWorkspace.id, 'gw-1'),
  };
  const device: DeviceSummary = {
    id: 'dev-1',
    workspaceId: stubWorkspace.id,
    gatewayId: gateway.id,
    name: '生化曝气池',
    key: 'aeration_basin',
    description: null,
    tagCount: 4,
    writableTagCount: 3,
    lastReportedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const doTag: TagSummary = {
    id: 'tag-do',
    workspaceId: stubWorkspace.id,
    gatewayId: gateway.id,
    deviceId: device.id,
    key: 'do_level',
    name: '溶解氧 (DO)',
    dataType: 'number',
    accessMode: 'ro',
    unit: 'mg/L',
    min: 0,
    max: 10,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const runTag: TagSummary = {
    id: 'tag-run',
    workspaceId: stubWorkspace.id,
    gatewayId: gateway.id,
    deviceId: device.id,
    key: 'blower_run',
    name: '鼓风机运行',
    dataType: 'boolean',
    accessMode: 'rw',
    unit: null,
    min: null,
    max: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const freqTag: TagSummary = {
    id: 'tag-freq',
    workspaceId: stubWorkspace.id,
    gatewayId: gateway.id,
    deviceId: device.id,
    key: 'blower_freq',
    name: '鼓风机频率',
    dataType: 'number',
    accessMode: 'rw',
    unit: 'Hz',
    min: 0,
    max: 50,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const modeTag: TagSummary = {
    id: 'tag-mode',
    workspaceId: stubWorkspace.id,
    gatewayId: gateway.id,
    deviceId: device.id,
    key: 'control_mode',
    name: '控制模式',
    dataType: 'string',
    accessMode: 'rw',
    unit: null,
    min: null,
    max: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const makeCmd = (
    overrides: Partial<CommandSummary> & { id: string; status: CommandSummary['status'] },
  ): CommandSummary => ({
    workspaceId: stubWorkspace.id,
    gatewayId: gateway.id,
    deviceId: device.id,
    tagId: freqTag.id,
    tagKey: freqTag.key,
    tagName: freqTag.name,
    tagDataType: freqTag.dataType,
    tagUnit: freqTag.unit,
    issuedByUserId: 'user-editor',
    actorName: '李工',
    value: 45,
    errorReason: null,
    issuedAt: nowIso,
    sentAt: nowIso,
    completedAt: nowIso,
    ...overrides,
  });

  return { gateway, device, doTag, runTag, freqTag, modeTag, makeCmd, nowIso };
}

describe('Device Detail inline Command controls & receipt table', () => {
  it('renders inline controls for rw tags, dispatches boolean/number/string commands, shows range errors, and displays all 5 status badges', async () => {
    const user = userEvent.setup();
    const { gateway, device, doTag, runTag, freqTag, modeTag, makeCmd, nowIso } = makeFixture();
    const initialCommands: CommandSummary[] = [
      makeCmd({
        id: 'cmd_pend1',
        status: 'pending',
        sentAt: null,
        completedAt: null,
        actorName: '周站长',
      }),
      makeCmd({
        id: 'cmd_sent1',
        status: 'sent',
        tagId: runTag.id,
        tagKey: runTag.key,
        tagName: runTag.name,
        tagDataType: 'boolean',
        tagUnit: null,
        value: true,
        completedAt: null,
      }),
      makeCmd({
        id: 'cmd_94a100',
        status: 'succeeded',
        sentAt: new Date(new Date(nowIso).getTime() - 300).toISOString(),
        completedAt: nowIso,
      }),
      makeCmd({
        id: 'cmd_fail1',
        status: 'failed',
        value: 60,
        errorReason: '超出允许范围 (0–50 Hz)',
      }),
      makeCmd({
        id: 'cmd_time1',
        status: 'timeout',
        tagId: runTag.id,
        tagKey: runTag.key,
        tagName: runTag.name,
        tagDataType: 'boolean',
        tagUnit: null,
        value: false,
        errorReason: '超过 10 秒未收到回执',
        actorName: '周站长',
      }),
    ];

    const { stub } = renderApp({
      signedIn: true,
      route: `/gateways/${gateway.id}/devices/${device.id}`,
      gateways: [gateway],
      devices: [device],
      tags: [doTag, runTag, freqTag, modeTag],
      latestTelemetry: {
        [device.id]: {
          gatewayOnline: true,
          gatewayLastSeenAt: nowIso,
          values: [
            { tagId: doTag.id, key: doTag.key, value: 2.42, quality: 'good', ts: nowIso },
            { tagId: runTag.id, key: runTag.key, value: true, quality: 'good', ts: nowIso },
            { tagId: freqTag.id, key: freqTag.key, value: 38.5, quality: 'good', ts: nowIso },
            { tagId: modeTag.id, key: modeTag.key, value: 'auto', quality: 'good', ts: nowIso },
          ],
        },
      },
      commands: initialCommands,
    });

    // Recent Command table shows all 5 distinct status badges, actors, and reasons
    const cmdTable = await screen.findByRole('table', { name: '最近 Command 控制回执列表' });
    expect(within(cmdTable).getByText('pending')).toBeInTheDocument();
    expect(within(cmdTable).getByText('sent')).toBeInTheDocument();
    expect(within(cmdTable).getByText('succeeded')).toBeInTheDocument();
    expect(within(cmdTable).getByText('failed')).toBeInTheDocument();
    expect(within(cmdTable).getByText('timeout')).toBeInTheDocument();
    expect(within(cmdTable).getByText('超出允许范围 (0–50 Hz)')).toBeInTheDocument();
    expect(within(cmdTable).getByText('超过 10 秒未收到回执')).toBeInTheDocument();
    expect(within(cmdTable).getByText(/已执行/)).toBeInTheDocument();

    // Compact range hint displayed on numeric rw tag
    expect(screen.getByText('0–50 Hz')).toBeInTheDocument();

    // Toggle boolean rw tag switch (currently true -> dispatches false)
    const toggle = screen.getByRole('switch', { name: '切换 鼓风机运行' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(toggle);
    await waitFor(() => {
      expect(within(cmdTable).getAllByText('blower_run → false')).toHaveLength(2);
    });

    // Out-of-range numeric value is rejected client-side before calling the API
    const freqInput = screen.getByLabelText('鼓风机频率 设定值');
    expect(freqInput).toHaveAttribute('min', '0');
    expect(freqInput).toHaveAttribute('max', '50');
    const postCountBeforeInvalid = stub.requests.filter(
      (r) => r.method === 'POST' && r.path.endsWith('/commands'),
    ).length;
    await user.clear(freqInput);
    await user.type(freqInput, '60');
    await user.click(screen.getByRole('button', { name: '下发 鼓风机频率' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('超出允许范围');
    expect(
      stub.requests.filter((r) => r.method === 'POST' && r.path.endsWith('/commands')),
    ).toHaveLength(postCountBeforeInvalid);

    // Valid numeric value dispatches and appears in receipt table
    await user.clear(freqInput);
    await user.type(freqInput, '42.5');
    await user.click(screen.getByRole('button', { name: '下发 鼓风机频率' }));
    await waitFor(() => {
      expect(within(cmdTable).getByText('blower_freq → 42.5 Hz')).toBeInTheDocument();
    });

    // Valid string value dispatches and appears in receipt table
    const modeInput = screen.getByLabelText('控制模式 设定值');
    await user.clear(modeInput);
    await user.type(modeInput, 'manual');
    await user.click(screen.getByRole('button', { name: '下发 控制模式' }));
    await waitFor(() => {
      expect(within(cmdTable).getByText('control_mode → manual')).toBeInTheDocument();
    });
  });

  it('hides all inline control widgets for Viewer while still rendering recent Command receipt table', async () => {
    const { gateway, device, runTag, freqTag, makeCmd } = makeFixture();
    const viewerWorkspace = { ...stubWorkspace, role: 'Viewer' as const };

    renderApp({
      signedIn: true,
      route: `/gateways/${gateway.id}/devices/${device.id}`,
      workspace: viewerWorkspace,
      gateways: [gateway],
      devices: [device],
      tags: [runTag, freqTag],
      commands: [makeCmd({ id: 'cmd_v1', status: 'succeeded', actorName: '李工' })],
    });

    const cmdTable = await screen.findByRole('table', { name: '最近 Command 控制回执列表' });
    expect(within(cmdTable).getByText('succeeded')).toBeInTheDocument();
    expect(within(cmdTable).getByText(/李工/)).toBeInTheDocument();

    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /下发/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/设定值/)).not.toBeInTheDocument();
  });
});
