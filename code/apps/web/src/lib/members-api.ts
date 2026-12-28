import {
  acceptInvitationResponseSchema,
  createInvitationSchema,
  invitationDetailResponseSchema,
  invitationResponseSchema,
  invitationsResponseSchema,
  memberResponseSchema,
  membersResponseSchema,
  successResponseSchema,
  updateMemberRoleSchema,
  type AcceptInvitationResponse,
  type CreateInvitationInput,
  type InvitationDetail,
  type InvitationSummary,
  type MemberSummary,
  type UpdateMemberRoleInput,
} from '@iot-scada/shared';
import { apiClient } from './api';

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
  }
}

async function throwApiError(response: Response): Promise<never> {
  let code = 'request_failed';
  let message = `Request failed (${response.status}).`;
  try {
    const data = (await response.json()) as { error?: unknown; message?: unknown };
    if (typeof data.error === 'string') {
      code = data.error;
    }
    if (typeof data.message === 'string') {
      message = data.message;
    }
  } catch {
    // Keep the fallback message when the response body is not JSON.
  }
  throw new ApiRequestError(response.status, code, message);
}

export async function fetchMembers(workspaceId: string): Promise<MemberSummary[]> {
  const response = await apiClient.api.workspaces[':id'].members.$get({
    param: { id: workspaceId },
  });
  if (!response.ok) {
    await throwApiError(response);
  }
  const parsed = membersResponseSchema.parse(await response.json());
  return parsed.members;
}

export async function updateMemberRole(
  workspaceId: string,
  memberId: string,
  input: UpdateMemberRoleInput,
): Promise<MemberSummary> {
  const body = updateMemberRoleSchema.parse(input);
  const response = await apiClient.api.workspaces[':id'].members[':memberId'].$patch({
    param: { id: workspaceId, memberId },
    json: body,
  });
  if (!response.ok) {
    await throwApiError(response);
  }
  return memberResponseSchema.parse(await response.json()).member;
}

export async function removeMember(workspaceId: string, memberId: string): Promise<void> {
  const response = await apiClient.api.workspaces[':id'].members[':memberId'].$delete({
    param: { id: workspaceId, memberId },
  });
  if (!response.ok) {
    await throwApiError(response);
  }
  successResponseSchema.parse(await response.json());
}

export async function leaveWorkspace(workspaceId: string): Promise<void> {
  const response = await apiClient.api.workspaces[':id'].leave.$post({
    param: { id: workspaceId },
  });
  if (!response.ok) {
    await throwApiError(response);
  }
  successResponseSchema.parse(await response.json());
}

export async function fetchInvitations(workspaceId: string): Promise<InvitationSummary[]> {
  const response = await apiClient.api.workspaces[':id'].invitations.$get({
    param: { id: workspaceId },
  });
  if (!response.ok) {
    await throwApiError(response);
  }
  const parsed = invitationsResponseSchema.parse(await response.json());
  return parsed.invitations;
}

export async function createInvitation(
  workspaceId: string,
  input: CreateInvitationInput,
): Promise<InvitationSummary> {
  const body = createInvitationSchema.parse(input);
  const response = await apiClient.api.workspaces[':id'].invitations.$post({
    param: { id: workspaceId },
    json: body,
  });
  if (!response.ok) {
    await throwApiError(response);
  }
  return invitationResponseSchema.parse(await response.json()).invitation;
}

export async function revokeInvitation(workspaceId: string, invitationId: string): Promise<void> {
  const response = await apiClient.api.workspaces[':id'].invitations[':invitationId'].$delete({
    param: { id: workspaceId, invitationId },
  });
  if (!response.ok) {
    await throwApiError(response);
  }
  successResponseSchema.parse(await response.json());
}

export async function fetchInvitationDetail(token: string): Promise<InvitationDetail> {
  const response = await apiClient.api.invitations[':token'].$get({
    param: { token },
  });
  if (!response.ok) {
    await throwApiError(response);
  }
  return invitationDetailResponseSchema.parse(await response.json()).invitation;
}

export async function acceptInvitation(token: string): Promise<AcceptInvitationResponse> {
  const response = await apiClient.api.invitations[':token'].accept.$post({
    param: { token },
  });
  if (!response.ok) {
    await throwApiError(response);
  }
  return acceptInvitationResponseSchema.parse(await response.json());
}

export function getMemberActionErrorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    switch (error.code) {
      case 'owner_role_locked':
        return 'Owner 的 Role 不可直接变更，请前往「空间设置」发起所有权转让。';
      case 'owner_cannot_be_removed':
        return '不可移出 Workspace 的 Owner。';
      case 'owner_cannot_leave':
        return '唯一 Owner 不能退出 Workspace。';
      case 'forbidden':
        return '你没有权限执行此操作。';
      case 'validation_error':
        return '请求参数无效，请重试。';
      case 'unauthorized':
        return '登录状态已失效，请重新登录。';
      default:
        return '操作失败，请稍后重试。';
    }
  }
  return '操作失败，请稍后重试。';
}

export function getInvitationErrorMessage(code: string): string {
  switch (code) {
    case 'invitation_expired':
      return '邀请链接已过期';
    case 'invitation_revoked':
      return '邀请链接已被撤销';
    case 'invitation_not_found':
      return '邀请链接无效';
    default:
      return '邀请链接无效';
  }
}
