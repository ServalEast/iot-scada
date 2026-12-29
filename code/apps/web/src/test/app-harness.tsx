import {
  buildGatewayRoleName,
  buildGatewayTopics,
  buildSampleTelemetryPayload,
  telemetryRangeToMs,
  type CommandSummary,
  type DeviceLatestTelemetryResponse,
  type DeviceSummary,
  type GatewaySummary,
  type TagSummary,
  type TagTelemetryHistoryResponse,
  type TelemetryRange,
} from '@iot-scada/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import App from '@/app';
import { ThemeProvider } from '@/components/theme-provider';
import { installMatchMedia } from '@/test/match-media';

export type HealthMode = 'ok' | 'error' | 'network-error';

export interface StubUser {
  id: string;
  name: string;
  email: string;
}

export interface StubWorkspace {
  id: string;
  name: string;
  slug: string;
  role: 'Owner' | 'Editor' | 'Viewer';
}

export interface StubMember {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: 'Owner' | 'Editor' | 'Viewer';
}

export interface StubInvitation {
  id: string;
  role: 'Editor' | 'Viewer';
  expiresAt: string;
  createdAt: string;
  inviterName: string;
}

export interface StubInvitationDetailInput {
  workspace?: { id: string; name: string };
  role?: 'Editor' | 'Viewer';
  inviter?: { id: string; name: string; email: string };
  expiresAt?: string;
  createdAt?: string;
  alreadyMember?: boolean;
}

export type StubInvitationOutcome =
  | { status: 'valid'; invitation?: StubInvitationDetailInput }
  | { status: 'expired' }
  | { status: 'revoked' }
  | { status: 'invalid' };

export interface ApiRequestRecord {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

export interface ApiStubOptions {
  signedIn?: boolean;
  health?: HealthMode;
  workspace?: StubWorkspace;
  workspaces?: StubWorkspace[];
  activeWorkspaceId?: string;
  members?: StubMember[];
  invitations?: StubInvitation[];
  invitationDetails?: Record<string, StubInvitationOutcome>;
  gateways?: GatewaySummary[];
  devices?: DeviceSummary[];
  tags?: TagSummary[];
  tagTotal?: number;
  latestTelemetry?: Record<string, DeviceLatestTelemetryResponse>;
  telemetryHistory?: Record<string, Partial<Record<TelemetryRange, TagTelemetryHistoryResponse>>>;
  commands?: CommandSummary[];
}

export const stubUser: StubUser = {
  id: 'user-1',
  name: '周站长',
  email: 'owner@example.com',
};

export const stubWorkspace: StubWorkspace = {
  id: 'workspace-1',
  name: '默认 Workspace',
  slug: 'default-user-1',
  role: 'Owner',
};

export const STUB_PASSWORD = 'Passw0rd!';

const WORKSPACE_NAME_MAX_LENGTH = 50;
const DAY_MS = 86_400_000;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function readRequestBody(input: RequestInfo | URL, init?: RequestInit): string | null {
  if (typeof init?.body === 'string') {
    return init.body;
  }
  if (input instanceof Request && init?.body === undefined) {
    return null;
  }
  return null;
}

async function readRequestJson(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Record<string, unknown> | null> {
  const direct = readRequestBody(input, init);
  if (direct) {
    return JSON.parse(direct) as Record<string, unknown>;
  }
  if (input instanceof Request && init?.body === undefined) {
    const text = await input.clone().text();
    return text ? (JSON.parse(text) as Record<string, unknown>) : null;
  }
  return null;
}

function isValidWorkspaceName(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= WORKSPACE_NAME_MAX_LENGTH;
}

function authError() {
  return jsonResponse({ error: 'unauthorized', message: 'Authentication is required.' }, 401);
}

function forbiddenError() {
  return jsonResponse(
    { error: 'forbidden', message: 'You do not have permission to perform this action.' },
    403,
  );
}

function validationError() {
  return jsonResponse(
    { error: 'validation_error', message: 'Role must be Editor or Viewer.' },
    400,
  );
}

function decodeSegment(segment: string): string {
  return decodeURIComponent(segment);
}

export function installApiStub(options: ApiStubOptions = {}) {
  const healthMode = options.health ?? 'ok';
  const initialWorkspaces = (options.workspaces ?? [options.workspace ?? stubWorkspace]).map(
    (workspace) => ({ ...workspace }),
  );
  const initialWorkspace =
    initialWorkspaces.find((workspace) => workspace.id === options.activeWorkspaceId) ??
    initialWorkspaces[0] ??
    null;
  const initialMembers: StubMember[] = options.members
    ? options.members.map((member) => ({ ...member }))
    : [
        {
          id: 'member-owner',
          userId: stubUser.id,
          name: stubUser.name,
          email: stubUser.email,
          role: 'Owner',
        },
        {
          id: 'member-editor',
          userId: 'user-editor',
          name: '李工',
          email: 'editor@example.com',
          role: 'Editor',
        },
        {
          id: 'member-viewer',
          userId: 'user-viewer',
          name: '王总',
          email: 'viewer@example.com',
          role: 'Viewer',
        },
      ];
  const initialInvitations: StubInvitation[] = options.invitations
    ? options.invitations.map((invitation) => ({ ...invitation }))
    : [];

  const state = {
    signedIn: options.signedIn ?? false,
    user: { ...stubUser },
    workspaces: initialWorkspaces,
    workspace: initialWorkspace as StubWorkspace | null,
    members: initialMembers,
    password: STUB_PASSWORD,
    invitations: initialInvitations,
    invitationDetails: { ...(options.invitationDetails ?? {}) } as Record<
      string,
      StubInvitationOutcome
    >,
    generatedInvitationCount: 0,
    gateways: options.gateways
      ? options.gateways.map((g) => ({ ...g, topics: { ...g.topics } }))
      : [],
    devices: options.devices ? options.devices.map((d) => ({ ...d })) : [],
    tags: options.tags ? options.tags.map((t) => ({ ...t })) : [],
    tagTotal: options.tagTotal ?? 0,
    latestTelemetry: options.latestTelemetry ?? {},
    telemetryHistory: options.telemetryHistory ?? {},
    commands: options.commands ? options.commands.map((cmd) => ({ ...cmd })) : [],
    gatewayCounter: 0,
    deviceCounter: 0,
    tagCounter: 0,
    commandCounter: 0,
  };
  const requests: ApiRequestRecord[] = [];
  let workspaceCounter = initialWorkspaces.length;

  const findWorkspace = (id: string) => state.workspaces.find((workspace) => workspace.id === id);

  function activateWorkspace(workspace: StubWorkspace) {
    state.workspace = workspace;
    const existing = state.workspaces.find((item) => item.id === workspace.id);
    if (existing) {
      Object.assign(existing, workspace);
    } else {
      state.workspaces.push(workspace);
    }
  }

  function findInvitationOutcome(token: string): StubInvitationOutcome | null {
    const configured = state.invitationDetails[token];
    if (configured) {
      return configured;
    }
    const invitation = state.invitations.find((item) => item.id === token);
    if (!invitation) {
      return null;
    }
    return {
      status: 'valid',
      invitation: {
        workspace: state.workspace
          ? { id: state.workspace.id, name: state.workspace.name }
          : { id: 'workspace-1', name: stubWorkspace.name },
        role: invitation.role,
        inviter: { id: 'user-inviter', name: invitation.inviterName, email: 'owner@example.com' },
        expiresAt: invitation.expiresAt,
        createdAt: invitation.createdAt,
        alreadyMember: state.members.some((member) => member.userId === state.user.id),
      },
    };
  }

  function buildInvitationDetail(token: string, input?: StubInvitationDetailInput) {
    return {
      id: token,
      workspace: input?.workspace ?? {
        id: state.workspace?.id ?? stubWorkspace.id,
        name: state.workspace?.name ?? stubWorkspace.name,
      },
      role: input?.role ?? 'Editor',
      inviter: input?.inviter ?? {
        id: 'user-inviter',
        name: state.user.name,
        email: state.user.email,
      },
      expiresAt: input?.expiresAt ?? new Date(Date.now() + 7 * DAY_MS).toISOString(),
      createdAt: input?.createdAt ?? new Date().toISOString(),
      alreadyMember:
        input?.alreadyMember ?? state.members.some((member) => member.userId === state.user.id),
    };
  }

  function invitationError(outcome: StubInvitationOutcome | null): Response | null {
    if (!outcome || outcome.status === 'invalid') {
      return jsonResponse(
        { error: 'invitation_not_found', message: 'Invitation was not found.' },
        404,
      );
    }
    if (outcome.status === 'expired') {
      return jsonResponse(
        { error: 'invitation_expired', message: 'This Invitation has expired.' },
        410,
      );
    }
    if (outcome.status === 'revoked') {
      return jsonResponse(
        { error: 'invitation_revoked', message: 'This Invitation has been revoked.' },
        410,
      );
    }
    return null;
  }

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(rawUrl, 'http://localhost');
    const method = (
      init?.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    const body = await readRequestJson(input, init);
    requests.push({ method, path: url.pathname, body });

    if (method === 'GET' && url.pathname === '/api/auth/get-session') {
      if (!state.signedIn) {
        return jsonResponse(null);
      }
      return jsonResponse({
        user: state.user,
        session: {
          id: 'session-1',
          userId: state.user.id,
          token: 'session-token',
          expiresAt: new Date(Date.now() + DAY_MS).toISOString(),
          activeOrganizationId: state.workspace?.id ?? null,
        },
      });
    }

    if (method === 'POST' && url.pathname === '/api/auth/sign-in/email') {
      const email = typeof body?.email === 'string' ? body.email : '';
      const password = typeof body?.password === 'string' ? body.password : '';
      if (email === stubUser.email && password === state.password) {
        state.signedIn = true;
        return jsonResponse({ token: 'session-token', user: state.user });
      }
      return jsonResponse(
        { message: 'Invalid email or password', code: 'INVALID_EMAIL_OR_PASSWORD' },
        401,
      );
    }

    if (method === 'POST' && url.pathname === '/api/auth/sign-up/email') {
      const email = typeof body?.email === 'string' ? body.email : '';
      if (email === 'existing@example.com') {
        return jsonResponse(
          {
            message: 'User already exists. Use another email.',
            code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL',
          },
          422,
        );
      }
      state.signedIn = true;
      state.user = {
        ...stubUser,
        name: typeof body?.name === 'string' ? body.name : stubUser.name,
        email,
      };
      return jsonResponse({ token: 'session-token', user: state.user });
    }

    if (method === 'POST' && url.pathname === '/api/auth/sign-out') {
      state.signedIn = false;
      return jsonResponse({ success: true });
    }

    if (method === 'GET' && url.pathname === '/api/me') {
      if (!state.signedIn) {
        return jsonResponse({ error: 'unauthorized' }, 401);
      }
      if (!state.workspace) {
        return jsonResponse({ error: 'workspace_not_found' }, 404);
      }
      return jsonResponse({ user: state.user, workspace: state.workspace });
    }

    if (method === 'PATCH' && url.pathname === '/api/me') {
      if (!state.signedIn) {
        return jsonResponse({ error: 'unauthorized' }, 401);
      }
      if (!state.workspace) {
        return jsonResponse({ error: 'workspace_not_found' }, 404);
      }
      const name = typeof body?.name === 'string' ? body.name.trim() : '';
      if (!name) {
        return jsonResponse({ error: 'validation_error', message: '请输入昵称' }, 400);
      }
      state.user = { ...state.user, name };
      return jsonResponse({ user: state.user, workspace: state.workspace });
    }

    if (method === 'POST' && url.pathname === '/api/me/password') {
      if (!state.signedIn) {
        return jsonResponse({ error: 'unauthorized' }, 401);
      }
      const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
      const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
      if (currentPassword !== state.password) {
        return jsonResponse({ error: 'invalid_current_password', message: '当前密码不正确' }, 400);
      }
      if (newPassword.length < 8) {
        return jsonResponse({ error: 'validation_error', message: '新密码至少需要 8 位' }, 400);
      }
      state.password = newPassword;
      return jsonResponse({ status: true });
    }

    if (method === 'GET' && url.pathname === '/api/workspaces') {
      if (!state.signedIn) {
        return jsonResponse({ error: 'unauthorized' }, 401);
      }
      return jsonResponse({ workspaces: state.workspaces });
    }

    if (method === 'POST' && url.pathname === '/api/workspaces') {
      if (!state.signedIn) {
        return jsonResponse({ error: 'unauthorized' }, 401);
      }
      if (!isValidWorkspaceName(body?.name)) {
        return jsonResponse({ error: 'invalid_request' }, 400);
      }
      workspaceCounter += 1;
      const workspace: StubWorkspace = {
        id: `workspace-${workspaceCounter}`,
        name: body.name.trim(),
        slug: `workspace-${workspaceCounter}`,
        role: 'Owner',
      };
      state.workspaces.push(workspace);
      state.workspace = workspace;
      return jsonResponse({ workspace }, 201);
    }

    const membersMatch = /^\/api\/workspaces\/([^/]+)\/members$/.exec(url.pathname);
    if (method === 'GET' && membersMatch) {
      if (!state.signedIn) {
        return authError();
      }
      if (!state.workspace || decodeSegment(membersMatch[1]!) !== state.workspace.id) {
        return forbiddenError();
      }
      return jsonResponse({ members: state.members });
    }

    const activateMatch = /^\/api\/workspaces\/([^/]+)\/activate$/.exec(url.pathname);
    if (method === 'POST' && activateMatch) {
      if (!state.signedIn) {
        return jsonResponse({ error: 'unauthorized' }, 401);
      }
      const workspace = findWorkspace(decodeSegment(activateMatch[1]!));
      if (!workspace) {
        return jsonResponse({ error: 'workspace_not_found' }, 404);
      }
      state.workspace = workspace;
      return jsonResponse({ workspace });
    }

    const transferMatch = /^\/api\/workspaces\/([^/]+)\/transfer$/.exec(url.pathname);
    if (method === 'POST' && transferMatch) {
      if (!state.signedIn) {
        return jsonResponse({ error: 'unauthorized' }, 401);
      }
      const workspace = findWorkspace(decodeSegment(transferMatch[1]!));
      if (!workspace) {
        return jsonResponse({ error: 'workspace_not_found' }, 404);
      }
      if (workspace.role !== 'Owner') {
        return jsonResponse({ error: 'forbidden' }, 403);
      }
      const target = state.members.find((member) => member.id === body?.newOwnerMemberId);
      if (!target) {
        return jsonResponse({ error: 'member_not_found' }, 404);
      }
      if (target.userId === state.user.id) {
        return jsonResponse({ error: 'cannot_transfer_to_self' }, 400);
      }
      if (body?.confirmationName !== workspace.name) {
        return jsonResponse({ error: 'name_confirmation_mismatch' }, 400);
      }
      for (const member of state.members) {
        if (member.userId === state.user.id && member.role === 'Owner') {
          member.role = 'Editor';
        }
      }
      target.role = 'Owner';
      workspace.role = 'Editor';
      return jsonResponse({ workspace });
    }

    const workspaceMatch = /^\/api\/workspaces\/([^/]+)$/.exec(url.pathname);
    if (method === 'PATCH' && workspaceMatch) {
      if (!state.signedIn) {
        return jsonResponse({ error: 'unauthorized' }, 401);
      }
      const workspace = findWorkspace(decodeSegment(workspaceMatch[1]!));
      if (!workspace) {
        return jsonResponse({ error: 'workspace_not_found' }, 404);
      }
      if (workspace.role !== 'Owner') {
        return jsonResponse({ error: 'forbidden' }, 403);
      }
      if (!isValidWorkspaceName(body?.name)) {
        return jsonResponse({ error: 'invalid_request' }, 400);
      }
      workspace.name = body.name.trim();
      return jsonResponse({ workspace });
    }

    if (method === 'DELETE' && workspaceMatch) {
      if (!state.signedIn) {
        return jsonResponse({ error: 'unauthorized' }, 401);
      }
      const workspace = findWorkspace(decodeSegment(workspaceMatch[1]!));
      if (!workspace) {
        return jsonResponse({ error: 'workspace_not_found' }, 404);
      }
      if (workspace.role !== 'Owner') {
        return jsonResponse({ error: 'forbidden' }, 403);
      }
      state.workspaces = state.workspaces.filter((item) => item.id !== workspace.id);
      if (state.workspace?.id === workspace.id) {
        state.workspace = state.workspaces[0] ?? null;
      }
      return jsonResponse({ success: true });
    }

    if (method === 'GET' && url.pathname === '/api/health') {
      if (healthMode === 'network-error') {
        throw new Error('network down');
      }
      if (healthMode === 'error') {
        return jsonResponse({ status: 'error', database: 'down' }, 503);
      }
      return jsonResponse({ status: 'ok', database: 'up' });
    }

    const memberMatch = url.pathname.match(/^\/api\/workspaces\/([^/]+)\/members\/([^/]+)$/);
    if (memberMatch && (method === 'PATCH' || method === 'DELETE')) {
      if (!state.signedIn) {
        return authError();
      }
      if (!state.workspace || decodeSegment(memberMatch[1]!) !== state.workspace.id) {
        return forbiddenError();
      }
      if (state.workspace.role !== 'Owner') {
        return forbiddenError();
      }
      const memberId = decodeSegment(memberMatch[2]!);
      const target = state.members.find((member) => member.id === memberId);
      if (!target) {
        return jsonResponse(
          { error: 'member_not_found', message: 'Member was not found in this Workspace.' },
          404,
        );
      }
      if (method === 'PATCH') {
        const role = body?.role;
        if (role !== 'Editor' && role !== 'Viewer') {
          return validationError();
        }
        if (target.role === 'Owner') {
          return jsonResponse(
            {
              error: 'owner_role_locked',
              message: 'The Owner Role cannot be changed directly. Transfer ownership instead.',
            },
            400,
          );
        }
        target.role = role;
        return jsonResponse({ member: target });
      }
      if (target.role === 'Owner') {
        return jsonResponse(
          {
            error: 'owner_cannot_be_removed',
            message: 'The Owner cannot be removed from the Workspace.',
          },
          400,
        );
      }
      state.members = state.members.filter((member) => member.id !== memberId);
      return jsonResponse({ success: true });
    }

    const leaveMatch = url.pathname.match(/^\/api\/workspaces\/([^/]+)\/leave$/);
    if (leaveMatch && method === 'POST') {
      if (!state.signedIn) {
        return authError();
      }
      if (!state.workspace || decodeSegment(leaveMatch[1]!) !== state.workspace.id) {
        return forbiddenError();
      }
      const selfMember = state.members.find((member) => member.userId === state.user.id);
      if (!selfMember) {
        return forbiddenError();
      }
      if (selfMember.role === 'Owner') {
        return jsonResponse(
          {
            error: 'owner_cannot_leave',
            message: 'The sole Owner cannot leave the Workspace.',
          },
          400,
        );
      }
      activateWorkspace({
        ...stubWorkspace,
        id: 'workspace-personal',
        slug: `default-${state.user.id}`,
        role: 'Owner',
      });
      state.members = [
        {
          id: 'member-personal',
          userId: state.user.id,
          name: state.user.name,
          email: state.user.email,
          role: 'Owner',
        },
      ];
      state.invitations = [];
      return jsonResponse({ success: true });
    }

    const invitationsMatch = url.pathname.match(/^\/api\/workspaces\/([^/]+)\/invitations$/);
    if (invitationsMatch && (method === 'GET' || method === 'POST')) {
      if (!state.signedIn) {
        return authError();
      }
      if (!state.workspace || decodeSegment(invitationsMatch[1]!) !== state.workspace.id) {
        return forbiddenError();
      }
      if (state.workspace.role !== 'Owner') {
        return forbiddenError();
      }
      if (method === 'GET') {
        return jsonResponse({ invitations: state.invitations });
      }
      const role = body?.role;
      if (role !== 'Editor' && role !== 'Viewer') {
        return validationError();
      }
      state.generatedInvitationCount += 1;
      const invitation = {
        id: `inv-generated-${state.generatedInvitationCount}`,
        role: role as 'Editor' | 'Viewer',
        expiresAt: new Date(Date.now() + 7 * DAY_MS).toISOString(),
        createdAt: new Date().toISOString(),
        inviterName: state.user.name,
      };
      state.invitations = [invitation, ...state.invitations];
      return jsonResponse({ invitation }, 201);
    }

    const invitationMatch = url.pathname.match(
      /^\/api\/workspaces\/([^/]+)\/invitations\/([^/]+)$/,
    );
    if (invitationMatch && method === 'DELETE') {
      if (!state.signedIn) {
        return authError();
      }
      if (!state.workspace || decodeSegment(invitationMatch[1]!) !== state.workspace.id) {
        return forbiddenError();
      }
      if (state.workspace.role !== 'Owner') {
        return forbiddenError();
      }
      const invitationId = decodeSegment(invitationMatch[2]!);
      const exists = state.invitations.some((invitation) => invitation.id === invitationId);
      if (!exists) {
        return jsonResponse(
          { error: 'invitation_not_found', message: 'Invitation was not found.' },
          404,
        );
      }
      state.invitations = state.invitations.filter((invitation) => invitation.id !== invitationId);
      state.invitationDetails[invitationId] = { status: 'revoked' };
      return jsonResponse({ success: true });
    }

    const gatewaysMatch = url.pathname.match(/^\/api\/workspaces\/([^/]+)\/gateways$/);
    if (gatewaysMatch && (method === 'GET' || method === 'POST')) {
      if (!state.signedIn) {
        return authError();
      }
      const wsId = decodeSegment(gatewaysMatch[1]!);
      if (!state.workspace || wsId !== state.workspace.id) {
        return forbiddenError();
      }
      if (method === 'GET') {
        const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
        const status = url.searchParams.get('status') ?? 'all';
        const scoped = state.gateways.filter((g) => g.workspaceId === wsId);
        const filtered = scoped.filter((g) => {
          if (status === 'online' && !g.online) return false;
          if (status === 'offline' && g.online) return false;
          if (q && !g.name.toLowerCase().includes(q) && !g.mqttUsername.toLowerCase().includes(q)) {
            return false;
          }
          return true;
        });
        return jsonResponse({
          gateways: filtered,
          summary: {
            gatewayOnline: scoped.filter((g) => g.online).length,
            gatewayTotal: scoped.length,
            deviceTotal: scoped.reduce((sum, g) => sum + g.deviceCount, 0),
            tagTotal: state.tagTotal,
          },
        });
      }
      if (state.workspace.role === 'Viewer') {
        return forbiddenError();
      }
      state.gatewayCounter += 1;
      const gwId = `gw-stub-${state.gatewayCounter}`;
      const username = `gw_stub_${String(state.gatewayCounter).padStart(2, '0')}`;
      const password = `iot_sec_stub_password_${state.gatewayCounter}`;
      const now = new Date().toISOString();
      const topics = buildGatewayTopics(wsId, gwId);
      const gateway: GatewaySummary = {
        id: gwId,
        workspaceId: wsId,
        name: typeof body?.name === 'string' ? body.name.trim() : gwId,
        description: typeof body?.description === 'string' ? body.description.trim() || null : null,
        mqttUsername: username,
        mqttClientId: username,
        credentialState: 'active',
        aclSyncStatus: 'synced',
        isDemo: false,
        online: false,
        statusChangedAt: null,
        lastSeenAt: null,
        deviceCount: 0,
        createdAt: now,
        updatedAt: now,
        topics,
      };
      state.gateways.push(gateway);
      return jsonResponse(
        {
          gateway,
          credentials: {
            host: 'localhost',
            port: 1883,
            clientId: username,
            username,
            password,
            topics,
          },
        },
        201,
      );
    }

    const gatewayRotateMatch = url.pathname.match(
      /^\/api\/workspaces\/([^/]+)\/gateways\/([^/]+)\/rotate$/,
    );
    if (gatewayRotateMatch && method === 'POST') {
      if (!state.signedIn) {
        return authError();
      }
      const wsId = decodeSegment(gatewayRotateMatch[1]!);
      const gwId = decodeSegment(gatewayRotateMatch[2]!);
      if (!state.workspace || wsId !== state.workspace.id) {
        return forbiddenError();
      }
      if (state.workspace.role === 'Viewer') {
        return forbiddenError();
      }
      const target = state.gateways.find((g) => g.workspaceId === wsId && g.id === gwId);
      if (!target) {
        return jsonResponse({ error: 'gateway_not_found', message: 'Gateway 不存在' }, 404);
      }
      state.gatewayCounter += 1;
      const newPassword = `iot_sec_rotated_${state.gatewayCounter}`;
      target.credentialState = 'active';
      target.aclSyncStatus = 'synced';
      target.updatedAt = new Date().toISOString();
      return jsonResponse({
        gateway: target,
        credentials: {
          host: 'localhost',
          port: 1883,
          clientId: target.mqttClientId,
          username: target.mqttUsername,
          password: newPassword,
          topics: target.topics,
        },
      });
    }

    const gatewayItemMatch = url.pathname.match(/^\/api\/workspaces\/([^/]+)\/gateways\/([^/]+)$/);
    if (gatewayItemMatch && (method === 'GET' || method === 'PATCH' || method === 'DELETE')) {
      if (!state.signedIn) {
        return authError();
      }
      const wsId = decodeSegment(gatewayItemMatch[1]!);
      const gwId = decodeSegment(gatewayItemMatch[2]!);
      if (!state.workspace || wsId !== state.workspace.id) {
        return forbiddenError();
      }
      const target = state.gateways.find((g) => g.workspaceId === wsId && g.id === gwId);
      if (!target) {
        return jsonResponse({ error: 'gateway_not_found', message: 'Gateway 不存在' }, 404);
      }
      if (method === 'GET') {
        const scopedDevices = state.devices
          .filter((d) => d.workspaceId === wsId && d.gatewayId === gwId)
          .map((d) => {
            const devTags = state.tags.filter((t) => t.deviceId === d.id);
            return {
              ...d,
              tagCount: devTags.length || d.tagCount,
              writableTagCount:
                devTags.length > 0
                  ? devTags.filter((t) => t.accessMode === 'rw').length
                  : d.writableTagCount,
            };
          });
        const gwTags = state.tags.filter((t) => t.workspaceId === wsId && t.gatewayId === gwId);
        return jsonResponse({
          gateway: { ...target, deviceCount: scopedDevices.length || target.deviceCount },
          broker: { host: 'localhost', port: 1883 },
          aclRoleName: buildGatewayRoleName(wsId, gwId),
          samplePayload: buildSampleTelemetryPayload(
            gwTags.map((t) => ({ key: t.key, dataType: t.dataType, min: t.min, max: t.max })),
          ),
          devices: scopedDevices,
        });
      }
      if (state.workspace.role === 'Viewer') {
        return forbiddenError();
      }
      if (method === 'PATCH') {
        if (typeof body?.name === 'string') {
          target.name = body.name.trim();
        }
        if (body?.description === null || typeof body?.description === 'string') {
          target.description =
            typeof body.description === 'string' ? body.description.trim() || null : null;
        }
        target.updatedAt = new Date().toISOString();
        return jsonResponse({ gateway: target });
      }
      state.gateways = state.gateways.filter((g) => !(g.workspaceId === wsId && g.id === gwId));
      state.devices = state.devices.filter(
        (d) => !(d.workspaceId === wsId && d.gatewayId === gwId),
      );
      state.tags = state.tags.filter((t) => !(t.workspaceId === wsId && t.gatewayId === gwId));
      return jsonResponse({ success: true });
    }

    const devicesMatch = url.pathname.match(
      /^\/api\/workspaces\/([^/]+)\/gateways\/([^/]+)\/devices$/,
    );
    if (devicesMatch && (method === 'GET' || method === 'POST')) {
      if (!state.signedIn) {
        return authError();
      }
      const wsId = decodeSegment(devicesMatch[1]!);
      const gwId = decodeSegment(devicesMatch[2]!);
      if (!state.workspace || wsId !== state.workspace.id) {
        return forbiddenError();
      }
      const gw = state.gateways.find((g) => g.workspaceId === wsId && g.id === gwId);
      if (!gw) {
        return jsonResponse({ error: 'gateway_not_found', message: 'Gateway 不存在' }, 404);
      }
      if (method === 'GET') {
        const scopedDevices = state.devices.filter(
          (d) => d.workspaceId === wsId && d.gatewayId === gwId,
        );
        return jsonResponse({ devices: scopedDevices });
      }
      if (state.workspace.role === 'Viewer') {
        return forbiddenError();
      }
      const key = typeof body?.key === 'string' ? body.key.trim() : '';
      if (state.devices.some((d) => d.gatewayId === gwId && d.key === key)) {
        return jsonResponse(
          { error: 'duplicate_key', message: `当前 Gateway 下已存在 Key 为「${key}」的 Device` },
          409,
        );
      }
      state.deviceCounter += 1;
      const now = new Date().toISOString();
      const device: DeviceSummary = {
        id: `dev-stub-${state.deviceCounter}`,
        workspaceId: wsId,
        gatewayId: gwId,
        name: typeof body?.name === 'string' ? body.name.trim() : key,
        key,
        description: typeof body?.description === 'string' ? body.description.trim() || null : null,
        tagCount: 0,
        writableTagCount: 0,
        lastReportedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      state.devices.push(device);
      return jsonResponse({ device }, 201);
    }

    const deviceItemMatch = url.pathname.match(
      /^\/api\/workspaces\/([^/]+)\/gateways\/([^/]+)\/devices\/([^/]+)$/,
    );
    if (deviceItemMatch && (method === 'GET' || method === 'PATCH' || method === 'DELETE')) {
      if (!state.signedIn) {
        return authError();
      }
      const wsId = decodeSegment(deviceItemMatch[1]!);
      const gwId = decodeSegment(deviceItemMatch[2]!);
      const devId = decodeSegment(deviceItemMatch[3]!);
      if (!state.workspace || wsId !== state.workspace.id) {
        return forbiddenError();
      }
      const gw = state.gateways.find((g) => g.workspaceId === wsId && g.id === gwId);
      const dev = state.devices.find(
        (d) => d.workspaceId === wsId && d.gatewayId === gwId && d.id === devId,
      );
      if (!gw || !dev) {
        return jsonResponse({ error: 'device_not_found', message: 'Device 不存在' }, 404);
      }
      if (method === 'GET') {
        const devTags = state.tags.filter((t) => t.deviceId === dev.id);
        return jsonResponse({
          gateway: gw,
          device: {
            ...dev,
            tagCount: devTags.length,
            writableTagCount: devTags.filter((t) => t.accessMode === 'rw').length,
          },
          tags: devTags,
        });
      }
      if (state.workspace.role === 'Viewer') {
        return forbiddenError();
      }
      if (method === 'PATCH') {
        const nextKey = typeof body?.key === 'string' ? body.key.trim() : dev.key;
        if (
          state.devices.some((d) => d.gatewayId === gwId && d.id !== devId && d.key === nextKey)
        ) {
          return jsonResponse(
            {
              error: 'duplicate_key',
              message: `当前 Gateway 下已存在 Key 为「${nextKey}」的 Device`,
            },
            409,
          );
        }
        dev.key = nextKey;
        if (typeof body?.name === 'string') dev.name = body.name.trim();
        if (body?.description === null || typeof body?.description === 'string') {
          dev.description =
            typeof body.description === 'string' ? body.description.trim() || null : null;
        }
        dev.updatedAt = new Date().toISOString();
        return jsonResponse({ device: dev });
      }
      state.devices = state.devices.filter((d) => d.id !== devId);
      state.tags = state.tags.filter((t) => t.deviceId !== devId);
      return jsonResponse({ success: true });
    }

    const deviceCommandsMatch = url.pathname.match(
      /^\/api\/workspaces\/([^/]+)\/gateways\/([^/]+)\/devices\/([^/]+)\/commands$/,
    );
    if (deviceCommandsMatch && (method === 'GET' || method === 'POST')) {
      if (!state.signedIn) {
        return authError();
      }
      const wsId = decodeSegment(deviceCommandsMatch[1]!);
      const gwId = decodeSegment(deviceCommandsMatch[2]!);
      const devId = decodeSegment(deviceCommandsMatch[3]!);
      if (!state.workspace || wsId !== state.workspace.id) {
        return forbiddenError();
      }
      const dev = state.devices.find(
        (d) => d.workspaceId === wsId && d.gatewayId === gwId && d.id === devId,
      );
      if (!dev) {
        return jsonResponse({ error: 'device_not_found', message: 'Device 不存在' }, 404);
      }
      if (method === 'GET') {
        const scoped = state.commands.filter(
          (c) => c.workspaceId === wsId && c.gatewayId === gwId && c.deviceId === devId,
        );
        return jsonResponse({ commands: scoped });
      }
      if (state.workspace.role === 'Viewer') {
        return jsonResponse(
          { error: 'forbidden', message: 'Viewer 为只读角色，无权下发控制指令' },
          403,
        );
      }
      const tagId = typeof body?.tagId === 'string' ? body.tagId : '';
      const targetTag = state.tags.find(
        (t) =>
          t.workspaceId === wsId && t.gatewayId === gwId && t.deviceId === devId && t.id === tagId,
      );
      if (!targetTag) {
        return jsonResponse({ error: 'tag_not_found', message: 'Tag 不存在' }, 404);
      }
      if (targetTag.accessMode !== 'rw') {
        return jsonResponse({ error: 'tag_readonly', message: '只读点位不允许下发控制指令' }, 400);
      }
      const value = body?.value;
      if (targetTag.dataType === 'number') {
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          return jsonResponse(
            { error: 'invalid_value_type', message: '设定值类型不匹配，期望 number' },
            400,
          );
        }
        if (
          (targetTag.min !== null && value < targetTag.min) ||
          (targetTag.max !== null && value > targetTag.max)
        ) {
          const rangeLabel = `${targetTag.min ?? ''} ~ ${targetTag.max ?? ''}${targetTag.unit ? ` ${targetTag.unit}` : ''}`;
          return jsonResponse(
            { error: 'value_out_of_range', message: `超出允许范围（${rangeLabel}）` },
            400,
          );
        }
      } else if (targetTag.dataType === 'boolean' && typeof value !== 'boolean') {
        return jsonResponse(
          { error: 'invalid_value_type', message: '设定值类型不匹配，期望 boolean' },
          400,
        );
      } else if (targetTag.dataType === 'string' && typeof value !== 'string') {
        return jsonResponse(
          { error: 'invalid_value_type', message: '设定值类型不匹配，期望 string' },
          400,
        );
      }
      state.commandCounter += 1;
      const now = new Date().toISOString();
      const command: CommandSummary = {
        id: `cmd_stub_${state.commandCounter}`,
        workspaceId: wsId,
        gatewayId: gwId,
        deviceId: devId,
        tagId: targetTag.id,
        tagKey: targetTag.key,
        tagName: targetTag.name,
        tagDataType: targetTag.dataType,
        tagUnit: targetTag.unit,
        issuedByUserId: state.user.id,
        actorName: state.user.name,
        value: value as number | boolean | string,
        status: 'sent',
        errorReason: null,
        issuedAt: now,
        sentAt: now,
        completedAt: null,
      };
      state.commands = [command, ...state.commands];
      return jsonResponse({ command }, 201);
    }

    const deviceLatestMatch = url.pathname.match(
      /^\/api\/workspaces\/([^/]+)\/gateways\/([^/]+)\/devices\/([^/]+)\/telemetry\/latest$/,
    );
    if (deviceLatestMatch && method === 'GET') {
      if (!state.signedIn) {
        return authError();
      }
      const wsId = decodeSegment(deviceLatestMatch[1]!);
      const gwId = decodeSegment(deviceLatestMatch[2]!);
      const devId = decodeSegment(deviceLatestMatch[3]!);
      if (!state.workspace || wsId !== state.workspace.id) {
        return forbiddenError();
      }
      const gw = state.gateways.find((g) => g.workspaceId === wsId && g.id === gwId);
      const dev = state.devices.find(
        (d) => d.workspaceId === wsId && d.gatewayId === gwId && d.id === devId,
      );
      if (!gw || !dev) {
        return jsonResponse({ error: 'device_not_found', message: 'Device 不存在' }, 404);
      }
      const configured = state.latestTelemetry[devId];
      if (configured) {
        return jsonResponse(configured);
      }
      const devTags = state.tags.filter((t) => t.deviceId === devId);
      return jsonResponse({
        gatewayOnline: gw.online,
        gatewayLastSeenAt: gw.lastSeenAt,
        values: devTags.map((t) => ({
          tagId: t.id,
          key: t.key,
          value: null,
          quality: null,
          ts: null,
        })),
      });
    }

    const tagHistoryMatch = url.pathname.match(
      /^\/api\/workspaces\/([^/]+)\/gateways\/([^/]+)\/devices\/([^/]+)\/tags\/([^/]+)\/telemetry$/,
    );
    if (tagHistoryMatch && method === 'GET') {
      if (!state.signedIn) {
        return authError();
      }
      const wsId = decodeSegment(tagHistoryMatch[1]!);
      const gwId = decodeSegment(tagHistoryMatch[2]!);
      const devId = decodeSegment(tagHistoryMatch[3]!);
      const tagId = decodeSegment(tagHistoryMatch[4]!);
      if (!state.workspace || wsId !== state.workspace.id) {
        return forbiddenError();
      }
      const targetTag = state.tags.find(
        (t) =>
          t.workspaceId === wsId && t.gatewayId === gwId && t.deviceId === devId && t.id === tagId,
      );
      if (!targetTag) {
        return jsonResponse({ error: 'tag_not_found', message: 'Tag 不存在' }, 404);
      }
      const rawRange = url.searchParams.get('range') ?? '1h';
      if (rawRange !== '15m' && rawRange !== '1h' && rawRange !== '6h' && rawRange !== '24h') {
        return jsonResponse({ error: 'validation_error', message: '时间范围参数无效' }, 400);
      }
      const configured = state.telemetryHistory[tagId]?.[rawRange];
      if (configured) {
        return jsonResponse(configured);
      }
      const to = new Date();
      const from = new Date(to.getTime() - telemetryRangeToMs(rawRange));
      return jsonResponse({
        tagId: targetTag.id,
        key: targetTag.key,
        dataType: targetTag.dataType,
        unit: targetTag.unit,
        range: rawRange,
        from: from.toISOString(),
        to: to.toISOString(),
        stats: { count: 0, min: null, avg: null, max: null },
        samples: [],
      });
    }

    const tagsMatch = url.pathname.match(
      /^\/api\/workspaces\/([^/]+)\/gateways\/([^/]+)\/devices\/([^/]+)\/tags$/,
    );
    if (tagsMatch && (method === 'GET' || method === 'POST')) {
      if (!state.signedIn) {
        return authError();
      }
      const wsId = decodeSegment(tagsMatch[1]!);
      const gwId = decodeSegment(tagsMatch[2]!);
      const devId = decodeSegment(tagsMatch[3]!);
      if (!state.workspace || wsId !== state.workspace.id) {
        return forbiddenError();
      }
      const dev = state.devices.find(
        (d) => d.workspaceId === wsId && d.gatewayId === gwId && d.id === devId,
      );
      if (!dev) {
        return jsonResponse({ error: 'device_not_found', message: 'Device 不存在' }, 404);
      }
      if (method === 'GET') {
        return jsonResponse({ tags: state.tags.filter((t) => t.deviceId === devId) });
      }
      if (state.workspace.role === 'Viewer') {
        return forbiddenError();
      }
      const key = typeof body?.key === 'string' ? body.key.trim() : '';
      if (state.tags.some((t) => t.gatewayId === gwId && t.key === key)) {
        return jsonResponse(
          {
            error: 'duplicate_key',
            message: `当前 Gateway 遥测命名空间下已存在 Key 为「${key}」的 Tag`,
          },
          409,
        );
      }
      state.tagCounter += 1;
      const now = new Date().toISOString();
      const dataType = (body?.dataType as TagSummary['dataType']) ?? 'number';
      const tag: TagSummary = {
        id: `tag-stub-${state.tagCounter}`,
        workspaceId: wsId,
        gatewayId: gwId,
        deviceId: devId,
        key,
        name: typeof body?.name === 'string' ? body.name.trim() : key,
        dataType,
        accessMode: (body?.accessMode as TagSummary['accessMode']) ?? 'ro',
        unit: typeof body?.unit === 'string' ? body.unit.trim() || null : null,
        min: dataType === 'number' && typeof body?.min === 'number' ? body.min : null,
        max: dataType === 'number' && typeof body?.max === 'number' ? body.max : null,
        createdAt: now,
        updatedAt: now,
      };
      state.tags.push(tag);
      return jsonResponse({ tag }, 201);
    }

    const tagItemMatch = url.pathname.match(
      /^\/api\/workspaces\/([^/]+)\/gateways\/([^/]+)\/devices\/([^/]+)\/tags\/([^/]+)$/,
    );
    if (tagItemMatch && (method === 'PATCH' || method === 'DELETE')) {
      if (!state.signedIn) {
        return authError();
      }
      const wsId = decodeSegment(tagItemMatch[1]!);
      const gwId = decodeSegment(tagItemMatch[2]!);
      const devId = decodeSegment(tagItemMatch[3]!);
      const tagId = decodeSegment(tagItemMatch[4]!);
      if (!state.workspace || wsId !== state.workspace.id) {
        return forbiddenError();
      }
      const targetTag = state.tags.find(
        (t) =>
          t.workspaceId === wsId && t.gatewayId === gwId && t.deviceId === devId && t.id === tagId,
      );
      if (!targetTag) {
        return jsonResponse({ error: 'tag_not_found', message: 'Tag 不存在' }, 404);
      }
      if (state.workspace.role === 'Viewer') {
        return forbiddenError();
      }
      if (method === 'PATCH') {
        const nextKey = typeof body?.key === 'string' ? body.key.trim() : targetTag.key;
        if (state.tags.some((t) => t.gatewayId === gwId && t.id !== tagId && t.key === nextKey)) {
          return jsonResponse(
            {
              error: 'duplicate_key',
              message: `当前 Gateway 遥测命名空间下已存在 Key 为「${nextKey}」的 Tag`,
            },
            409,
          );
        }
        targetTag.key = nextKey;
        if (typeof body?.name === 'string') targetTag.name = body.name.trim();
        if (
          body?.dataType === 'number' ||
          body?.dataType === 'boolean' ||
          body?.dataType === 'string'
        ) {
          targetTag.dataType = body.dataType;
        }
        if (body?.accessMode === 'ro' || body?.accessMode === 'rw') {
          targetTag.accessMode = body.accessMode;
        }
        if (body?.unit === null || typeof body?.unit === 'string') {
          targetTag.unit = typeof body.unit === 'string' ? body.unit.trim() || null : null;
        }
        if (targetTag.dataType === 'number') {
          targetTag.min = typeof body?.min === 'number' ? body.min : null;
          targetTag.max = typeof body?.max === 'number' ? body.max : null;
        } else {
          targetTag.min = null;
          targetTag.max = null;
        }
        targetTag.updatedAt = new Date().toISOString();
        return jsonResponse({ tag: targetTag });
      }
      state.tags = state.tags.filter((t) => t.id !== tagId);
      return jsonResponse({ success: true });
    }

    const acceptMatch = url.pathname.match(/^\/api\/invitations\/([^/]+)\/accept$/);
    if (acceptMatch && method === 'POST') {
      if (!state.signedIn) {
        return authError();
      }
      const token = decodeSegment(acceptMatch[1]!);
      const outcome = findInvitationOutcome(token);
      const errorResponse = invitationError(outcome);
      if (errorResponse) {
        return errorResponse;
      }
      if (!outcome || outcome.status !== 'valid') {
        return invitationError(null)!;
      }
      const detail = buildInvitationDetail(token, outcome.invitation);
      const alreadyMember =
        detail.alreadyMember ||
        (state.workspace?.id === detail.workspace.id &&
          state.members.some((member) => member.userId === state.user.id));
      if (state.workspace?.id !== detail.workspace.id || !alreadyMember) {
        activateWorkspace({
          id: detail.workspace.id,
          name: detail.workspace.name,
          slug: `workspace-${detail.workspace.id}`,
          role: detail.role,
        });
        state.members = [
          {
            id: 'member-joined',
            userId: state.user.id,
            name: state.user.name,
            email: state.user.email,
            role: detail.role,
          },
        ];
        state.invitations = [];
      }
      return jsonResponse({ workspace: state.workspace, alreadyMember });
    }

    const tokenMatch = url.pathname.match(/^\/api\/invitations\/([^/]+)$/);
    if (tokenMatch && method === 'GET') {
      if (!state.signedIn) {
        return authError();
      }
      const token = decodeSegment(tokenMatch[1]!);
      const outcome = findInvitationOutcome(token);
      const errorResponse = invitationError(outcome);
      if (errorResponse) {
        return errorResponse;
      }
      if (!outcome || outcome.status !== 'valid') {
        return invitationError(null)!;
      }
      return jsonResponse({ invitation: buildInvitationDetail(token, outcome.invitation) });
    }

    return jsonResponse({ error: 'not_found' }, 404);
  });

  vi.stubGlobal('fetch', fetchMock);

  return { state, requests, fetchMock };
}

export function renderApp(options: ApiStubOptions & { route?: string } = {}) {
  installMatchMedia(false);
  const stub = installApiStub(options);
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  const view = render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[options.route ?? '/']}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );

  return { ...view, stub, queryClient };
}

export function requestsTo(
  requests: ApiRequestRecord[],
  method: string,
  path: string,
): ApiRequestRecord[] {
  return requests.filter((request) => request.method === method && request.path === path);
}
