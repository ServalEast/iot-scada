import {
  buildGatewayTopics,
  type DeviceSummary,
  type GatewaySummary,
  type TagSummary,
  type TagTelemetryHistoryResponse,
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
    statusChangedAt: new Date(now.getTime() - 60_000).toISOString(),
    lastSeenAt: new Date(now.getTime() - 2_000).toISOString(),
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
    tagCount: 2,
    writableTagCount: 1,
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

  const makeHistory = (
    tag: TagSummary,
    range: '15m' | '1h' | '6h' | '24h',
    stats: TagTelemetryHistoryResponse['stats'],
    samples: TagTelemetryHistoryResponse['samples'],
  ): TagTelemetryHistoryResponse => ({
    tagId: tag.id,
    key: tag.key,
    dataType: tag.dataType,
    unit: tag.unit,
    range,
    from: new Date(now.getTime() - 3600_000).toISOString(),
    to: nowIso,
    stats,
    samples,
  });

  return { gateway, device, doTag, runTag, makeHistory, now };
}

describe('Device Detail live monitoring & history panel', () => {
  it('renders live values, polling pill, highlighted default tag, SVG trend preview, stats, and switches time ranges and tags', async () => {
    const user = userEvent.setup();
    const { gateway, device, doTag, runTag, makeHistory, now } = makeFixture();
    const ts1 = new Date(now.getTime() - 2_000).toISOString();
    const ts2 = new Date(now.getTime() - 60_000).toISOString();
    const ts3 = new Date(now.getTime() - 6 * 3600_000).toISOString();

    renderApp({
      signedIn: true,
      route: `/gateways/${gateway.id}/devices/${device.id}`,
      gateways: [gateway],
      devices: [device],
      tags: [doTag, runTag],
      latestTelemetry: {
        [device.id]: {
          gatewayOnline: true,
          gatewayLastSeenAt: ts1,
          values: [
            { tagId: doTag.id, key: doTag.key, value: 2.42, quality: 'good', ts: ts1 },
            { tagId: runTag.id, key: runTag.key, value: true, quality: 'good', ts: ts1 },
          ],
        },
      },
      telemetryHistory: {
        [doTag.id]: {
          '1h': makeHistory(doTag, '1h', { count: 2, min: 1.86, avg: 2.14, max: 2.42 }, [
            { ts: ts1, value: 2.42, quality: 'good' },
            { ts: ts2, value: 1.86, quality: 'good' },
          ]),
          '24h': makeHistory(doTag, '24h', { count: 3, min: 1.2, avg: 1.83, max: 2.42 }, [
            { ts: ts1, value: 2.42, quality: 'good' },
            { ts: ts2, value: 1.86, quality: 'good' },
            { ts: ts3, value: 1.2, quality: 'good' },
          ]),
        },
        [runTag.id]: {
          '1h': makeHistory(runTag, '1h', { count: 1, min: null, avg: null, max: null }, [
            { ts: ts1, value: true, quality: 'good' },
          ]),
        },
      },
    });

    expect(await screen.findByText('网关在线')).toBeInTheDocument();
    expect(screen.getByText('实时刷新 · 2s')).toBeInTheDocument();
    expect(screen.queryByText(/返回/)).not.toBeInTheDocument();

    // Live values shown
    expect(screen.getAllByText('2.42').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('运行中 (true)')).toBeInTheDocument();

    // Default selected numeric tag shows SVG sparkline and min/avg/max
    const historyPanel = screen.getByRole('complementary', { name: '历史 Telemetry 面板' });
    expect(
      await within(historyPanel).findByRole('img', { name: '溶解氧 (DO) 历史趋势折线图' }),
    ).toBeInTheDocument();
    expect(within(historyPanel).getByText('最小值').parentElement).toHaveTextContent('1.86');
    expect(within(historyPanel).getByText('平均值').parentElement).toHaveTextContent('2.14');
    expect(within(historyPanel).getByText('最大值').parentElement).toHaveTextContent('2.42');

    // Switch time range to 24h
    await user.click(screen.getByRole('tab', { name: '24h' }));
    await waitFor(() => {
      expect(within(historyPanel).getByText('最小值').parentElement).toHaveTextContent('1.2');
    });
    expect(within(historyPanel).getByText('平均值').parentElement).toHaveTextContent('1.83');

    // Switch selected tag to boolean tag
    await user.click(screen.getByRole('button', { name: '查看历史' }));
    await waitFor(() => {
      expect(
        screen.queryByRole('img', { name: '溶解氧 (DO) 历史趋势折线图' }),
      ).not.toBeInTheDocument();
    });
    expect(screen.queryByText('最小值')).not.toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: '历史 Telemetry 面板' })).toHaveTextContent(
      '鼓风机运行',
    );
  });

  it('refreshes live values on manual refresh trigger', async () => {
    const user = userEvent.setup();
    const { gateway, device, doTag, now } = makeFixture();
    const ts1 = new Date(now.getTime() - 2_000).toISOString();

    const { stub } = renderApp({
      signedIn: true,
      route: `/gateways/${gateway.id}/devices/${device.id}`,
      gateways: [gateway],
      devices: [device],
      tags: [doTag],
      latestTelemetry: {
        [device.id]: {
          gatewayOnline: true,
          gatewayLastSeenAt: ts1,
          values: [{ tagId: doTag.id, key: doTag.key, value: 2.1, quality: 'good', ts: ts1 }],
        },
      },
    });

    const firstMatches = await screen.findAllByText('2.1');
    expect(firstMatches.length).toBeGreaterThanOrEqual(1);

    stub.state.latestTelemetry[device.id] = {
      gatewayOnline: false,
      gatewayLastSeenAt: ts1,
      values: [{ tagId: doTag.id, key: doTag.key, value: 3.45, quality: 'good', ts: ts1 }],
    };

    await user.click(screen.getByRole('button', { name: '刷新实时数据' }));
    const updatedMatches = await screen.findAllByText('3.45');
    expect(updatedMatches.length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('网关离线')).toBeInTheDocument();
  });

  it('displays truncation hint when more than 20 history samples are returned', async () => {
    const { gateway, device, doTag, makeHistory, now } = makeFixture();
    const samples = Array.from({ length: 25 }, (_, i) => ({
      ts: new Date(now.getTime() - i * 10_000).toISOString(),
      value: 2 + i * 0.01,
      quality: 'good' as const,
    }));

    renderApp({
      signedIn: true,
      route: `/gateways/${gateway.id}/devices/${device.id}`,
      gateways: [gateway],
      devices: [device],
      tags: [doTag],
      telemetryHistory: {
        [doTag.id]: {
          '1h': makeHistory(doTag, '1h', { count: 25, min: 2, avg: 2.12, max: 2.24 }, samples),
        },
      },
    });

    expect(await screen.findByText('仅显示最近 20 条')).toBeInTheDocument();
  });
});
