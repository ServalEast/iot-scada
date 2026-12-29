import { describe, expect, it } from 'vitest';
import {
  COMMAND_TIMEOUT_MS,
  commandAckPayloadSchema,
  commandListResponseSchema,
  commandMqttPayloadSchema,
  commandStatusSchema,
  commandStatuses,
  dispatchCommandSchema,
} from './commands';

describe('command shared schemas', () => {
  it('defines the 5 canonical command statuses and default 10s timeout', () => {
    expect(commandStatuses).toEqual(['pending', 'sent', 'succeeded', 'failed', 'timeout']);
    expect(COMMAND_TIMEOUT_MS).toBe(10_000);
    for (const status of commandStatuses) {
      expect(commandStatusSchema.parse(status)).toBe(status);
    }
    expect(commandStatusSchema.safeParse('cancelled').success).toBe(false);
  });

  it('validates command dispatch input with finite number, boolean, or string values', () => {
    expect(dispatchCommandSchema.parse({ tagId: 'tag-1', value: 45.5 })).toEqual({
      tagId: 'tag-1',
      value: 45.5,
    });
    expect(dispatchCommandSchema.parse({ tagId: 'tag-2', value: false })).toEqual({
      tagId: 'tag-2',
      value: false,
    });
    expect(dispatchCommandSchema.parse({ tagId: 'tag-3', value: 'auto' })).toEqual({
      tagId: 'tag-3',
      value: 'auto',
    });

    expect(dispatchCommandSchema.safeParse({ tagId: '', value: true }).success).toBe(false);
    expect(dispatchCommandSchema.safeParse({ tagId: 'tag-1', value: Number.NaN }).success).toBe(
      false,
    );
    expect(dispatchCommandSchema.safeParse({ tagId: 'tag-1', value: null }).success).toBe(false);
  });

  it('validates MQTT cmd and cmd/ack payloads strictly', () => {
    expect(
      commandMqttPayloadSchema.parse({ commandId: 'cmd_123', tagKey: 'blower_freq', value: 45 }),
    ).toEqual({
      commandId: 'cmd_123',
      tagKey: 'blower_freq',
      value: 45,
    });
    expect(commandMqttPayloadSchema.safeParse({ commandId: 'cmd_123', tagKey: '' }).success).toBe(
      false,
    );

    expect(commandAckPayloadSchema.parse({ commandId: 'cmd_123', ok: true })).toEqual({
      commandId: 'cmd_123',
      ok: true,
    });
    expect(
      commandAckPayloadSchema.parse({ commandId: 'cmd_123', ok: false, error: '变频器故障' }),
    ).toEqual({
      commandId: 'cmd_123',
      ok: false,
      error: '变频器故障',
    });
    expect(commandAckPayloadSchema.safeParse({ commandId: 'cmd_123', ok: 'yes' }).success).toBe(
      false,
    );
  });

  it('validates command list response contract', () => {
    const parsed = commandListResponseSchema.parse({
      commands: [
        {
          id: 'cmd_94a1',
          workspaceId: 'ws-1',
          gatewayId: 'gw-1',
          deviceId: 'dev-1',
          tagId: 'tag-1',
          tagKey: 'blower_freq',
          tagName: '鼓风机频率',
          tagDataType: 'number',
          tagUnit: 'Hz',
          issuedByUserId: 'user-1',
          actorName: '李工',
          value: 45,
          status: 'succeeded',
          errorReason: null,
          issuedAt: '2026-04-01T14:27:50.000Z',
          sentAt: '2026-04-01T14:27:50.050Z',
          completedAt: '2026-04-01T14:27:50.350Z',
        },
      ],
    });
    expect(parsed.commands).toHaveLength(1);
    expect(parsed.commands[0]?.actorName).toBe('李工');
  });
});
