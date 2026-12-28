import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { createDb, createPool } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';

const ORIGIN = 'http://localhost:3000';
const DEFAULT_PASSWORD = 'Passw0rd!';
const DAY_MS = 86_400_000;

function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomUUID()}@example.com`;
}

function getSessionCookie(response: Response): string {
  const cookies = response.headers.getSetCookie();
  const sessionCookie = cookies.find((cookie) => cookie.includes('session_token='));
  if (!sessionCookie) {
    throw new Error('Expected a session cookie in the response.');
  }
  const pair = sessionCookie.split(';', 1)[0];
  if (!pair) {
    throw new Error('Malformed session cookie.');
  }
  return pair;
}

describe('Members and Invitations API (real PostgreSQL)', () => {
  let pool: pg.Pool;
  let app: ReturnType<typeof createApp>;
  const createdUserIds: string[] = [];

  const request = (path: string, init?: RequestInit) => app.request(`${ORIGIN}${path}`, init);

  function jsonHeaders(cookie: string): Record<string, string> {
    return {
      cookie,
      origin: ORIGIN,
      'content-type': 'application/json',
    };
  }

  async function signedUpOwner(name: string, prefix: string) {
    const email = uniqueEmail(prefix);
    const response = await request('/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, email, password: DEFAULT_PASSWORD }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      user: { id: string; name: string; email: string };
    };
    createdUserIds.push(body.user.id);
    const workspaceResult = await pool.query<{ id: string; name: string; slug: string }>(
      'select id, name, slug from workspace where slug = $1',
      [`default-${body.user.id}`],
    );
    const workspace = workspaceResult.rows[0];
    if (!workspace) {
      throw new Error('Default workspace was not provisioned.');
    }
    return {
      email,
      user: body.user,
      workspace,
      cookie: getSessionCookie(response),
    };
  }

  async function addMember(workspaceId: string, userId: string, role: string): Promise<string> {
    const id = randomUUID();
    await pool.query(
      'insert into member (id, workspace_id, user_id, role) values ($1, $2, $3, $4)',
      [id, workspaceId, userId, role],
    );
    return id;
  }

  async function setActiveWorkspace(userId: string, workspaceId: string): Promise<void> {
    await pool.query('update session set active_workspace_id = $1 where user_id = $2', [
      workspaceId,
      userId,
    ]);
  }

  async function createInvitation(
    workspaceId: string,
    cookie: string,
    role: string,
  ): Promise<{
    response: Response;
    body: {
      invitation?: {
        id: string;
        role: string;
        expiresAt: string;
        createdAt: string;
        inviterName: string;
      };
      error?: string;
    };
  }> {
    const response = await request(`/api/workspaces/${workspaceId}/invitations`, {
      method: 'POST',
      headers: jsonHeaders(cookie),
      body: JSON.stringify({ role }),
    });
    return {
      response,
      body: (await response.json()) as {
        invitation?: {
          id: string;
          role: string;
          expiresAt: string;
          createdAt: string;
          inviterName: string;
        };
        error?: string;
      },
    };
  }

  beforeAll(async () => {
    await runMigrations();
    pool = createPool();
    app = createApp({ db: createDb(pool) });
  });

  afterAll(async () => {
    for (const userId of createdUserIds) {
      await pool.query(
        'delete from workspace where id in (select workspace_id from member where user_id = $1)',
        [userId],
      );
      await pool.query('delete from "user" where id = $1', [userId]);
    }
    await pool.end();
  });

  it('requires authentication and isolates Member lists per Workspace', async () => {
    const owner = await signedUpOwner('Owner A', 'members-list-a');
    const outsider = await signedUpOwner('Owner B', 'members-list-b');

    const unauthenticated = await request(`/api/workspaces/${owner.workspace.id}/members`);
    expect(unauthenticated.status).toBe(401);
    expect(await unauthenticated.json()).toMatchObject({ error: 'unauthorized' });

    const listed = await request(`/api/workspaces/${owner.workspace.id}/members`, {
      headers: { cookie: owner.cookie },
    });
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({
      members: [
        {
          id: expect.any(String),
          userId: owner.user.id,
          name: owner.user.name,
          email: owner.email,
          role: 'Owner',
        },
      ],
    });

    const forbidden = await request(`/api/workspaces/${owner.workspace.id}/members`, {
      headers: { cookie: outsider.cookie },
    });
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ error: 'forbidden' });
  });

  it('lists every Member and Role for any Member of the Workspace', async () => {
    const owner = await signedUpOwner('老张', 'members-roster');
    const editor = await signedUpOwner('李工', 'members-roster-editor');
    const viewer = await signedUpOwner('王总', 'members-roster-viewer');
    // Insert Viewer before Editor so the test verifies Role-priority sorting
    // (Owner -> Editor -> Viewer) independent of created_at order.
    await addMember(owner.workspace.id, viewer.user.id, 'Viewer');
    await addMember(owner.workspace.id, editor.user.id, 'Editor');

    const asOwner = await request(`/api/workspaces/${owner.workspace.id}/members`, {
      headers: { cookie: owner.cookie },
    });
    expect(asOwner.status).toBe(200);
    const ownerBody = (await asOwner.json()) as {
      members: Array<{ userId: string; role: string; name: string }>;
    };
    expect(ownerBody.members.map((member) => [member.userId, member.role, member.name])).toEqual([
      [owner.user.id, 'Owner', '老张'],
      [editor.user.id, 'Editor', '李工'],
      [viewer.user.id, 'Viewer', '王总'],
    ]);

    const asEditor = await request(`/api/workspaces/${owner.workspace.id}/members`, {
      headers: { cookie: editor.cookie },
    });
    expect(asEditor.status).toBe(200);
    expect(((await asEditor.json()) as { members: unknown[] }).members).toHaveLength(3);
  });

  it('lets the Owner switch another Member between Editor and Viewer while protecting the Owner Role', async () => {
    const owner = await signedUpOwner('老张', 'role-owner');
    const editor = await signedUpOwner('李工', 'role-editor');
    const editorMemberId = await addMember(owner.workspace.id, editor.user.id, 'Editor');

    const unauthenticatedPatch = await request(
      `/api/workspaces/${owner.workspace.id}/members/${editorMemberId}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', origin: ORIGIN },
        body: JSON.stringify({ role: 'InvalidRole' }),
      },
    );
    expect(unauthenticatedPatch.status).toBe(401);
    expect(await unauthenticatedPatch.json()).toMatchObject({ error: 'unauthorized' });

    const toViewer = await request(
      `/api/workspaces/${owner.workspace.id}/members/${editorMemberId}`,
      {
        method: 'PATCH',
        headers: jsonHeaders(owner.cookie),
        body: JSON.stringify({ role: 'Viewer' }),
      },
    );
    expect(toViewer.status).toBe(200);
    expect(await toViewer.json()).toMatchObject({
      member: { id: editorMemberId, userId: editor.user.id, role: 'Viewer' },
    });
    const storedViewer = await pool.query<{ role: string }>(
      'select role from member where id = $1',
      [editorMemberId],
    );
    expect(storedViewer.rows[0]?.role).toBe('Viewer');

    const toEditor = await request(
      `/api/workspaces/${owner.workspace.id}/members/${editorMemberId}`,
      {
        method: 'PATCH',
        headers: jsonHeaders(owner.cookie),
        body: JSON.stringify({ role: 'Editor' }),
      },
    );
    expect(toEditor.status).toBe(200);
    expect(await toEditor.json()).toMatchObject({ member: { id: editorMemberId, role: 'Editor' } });

    const toOwner = await request(
      `/api/workspaces/${owner.workspace.id}/members/${editorMemberId}`,
      {
        method: 'PATCH',
        headers: jsonHeaders(owner.cookie),
        body: JSON.stringify({ role: 'Owner' }),
      },
    );
    expect(toOwner.status).toBe(400);
    expect(await toOwner.json()).toMatchObject({ error: 'validation_error' });
    const storedAfterOwnerAttempt = await pool.query<{ role: string }>(
      'select role from member where id = $1',
      [editorMemberId],
    );
    expect(storedAfterOwnerAttempt.rows[0]?.role).toBe('Editor');

    const ownerMember = await pool.query<{ id: string }>(
      "select id from member where workspace_id = $1 and role = 'Owner'",
      [owner.workspace.id],
    );
    const demoteOwner = await request(
      `/api/workspaces/${owner.workspace.id}/members/${ownerMember.rows[0]!.id}`,
      {
        method: 'PATCH',
        headers: jsonHeaders(owner.cookie),
        body: JSON.stringify({ role: 'Editor' }),
      },
    );
    expect(demoteOwner.status).toBe(400);
    expect(await demoteOwner.json()).toMatchObject({ error: 'owner_role_locked' });

    const asNonOwner = await request(
      `/api/workspaces/${owner.workspace.id}/members/${ownerMember.rows[0]!.id}`,
      {
        method: 'PATCH',
        headers: jsonHeaders(editor.cookie),
        body: JSON.stringify({ role: 'Viewer' }),
      },
    );
    expect(asNonOwner.status).toBe(403);
    expect(await asNonOwner.json()).toMatchObject({ error: 'forbidden' });

    const missing = await request(`/api/workspaces/${owner.workspace.id}/members/${randomUUID()}`, {
      method: 'PATCH',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ role: 'Viewer' }),
    });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: 'member_not_found' });
  });

  it('lets the Owner remove a non-Owner Member, restores their active Workspace, and protects the Owner', async () => {
    const owner = await signedUpOwner('老张', 'remove-owner');
    const editor = await signedUpOwner('李工', 'remove-editor');
    const editorMemberId = await addMember(owner.workspace.id, editor.user.id, 'Editor');
    await setActiveWorkspace(editor.user.id, owner.workspace.id);

    const removed = await request(
      `/api/workspaces/${owner.workspace.id}/members/${editorMemberId}`,
      {
        method: 'DELETE',
        headers: { cookie: owner.cookie, origin: ORIGIN },
      },
    );
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ success: true });

    const memberRows = await pool.query('select id from member where id = $1', [editorMemberId]);
    expect(memberRows.rowCount).toBe(0);

    const removedAccess = await request(`/api/workspaces/${owner.workspace.id}/members`, {
      headers: { cookie: editor.cookie },
    });
    expect(removedAccess.status).toBe(403);

    const editorMe = await request('/api/me', { headers: { cookie: editor.cookie } });
    expect(editorMe.status).toBe(200);
    expect(await editorMe.json()).toMatchObject({
      workspace: { id: editor.workspace.id, role: 'Owner' },
    });

    const ownerMember = await pool.query<{ id: string }>(
      "select id from member where workspace_id = $1 and role = 'Owner'",
      [owner.workspace.id],
    );
    const removeOwner = await request(
      `/api/workspaces/${owner.workspace.id}/members/${ownerMember.rows[0]!.id}`,
      {
        method: 'DELETE',
        headers: { cookie: owner.cookie, origin: ORIGIN },
      },
    );
    expect(removeOwner.status).toBe(400);
    expect(await removeOwner.json()).toMatchObject({ error: 'owner_cannot_be_removed' });

    const viewer = await signedUpOwner('王总', 'remove-viewer');
    await addMember(owner.workspace.id, viewer.user.id, 'Viewer');
    const crossWorkspace = await request(
      `/api/workspaces/${owner.workspace.id}/members/${randomUUID()}`,
      {
        method: 'DELETE',
        headers: { cookie: owner.cookie, origin: ORIGIN },
      },
    );
    expect(crossWorkspace.status).toBe(404);

    const nonOwnerRemove = await request(
      `/api/workspaces/${owner.workspace.id}/members/${ownerMember.rows[0]!.id}`,
      {
        method: 'DELETE',
        headers: { cookie: viewer.cookie, origin: ORIGIN },
      },
    );
    expect(nonOwnerRemove.status).toBe(403);
  });

  it('lets a non-Owner Member leave a Workspace and blocks the Owner and outsiders', async () => {
    const owner = await signedUpOwner('老张', 'leave-owner');
    const editor = await signedUpOwner('李工', 'leave-editor');
    const outsider = await signedUpOwner('外部', 'leave-outsider');
    await addMember(owner.workspace.id, editor.user.id, 'Editor');
    await setActiveWorkspace(editor.user.id, owner.workspace.id);

    const left = await request(`/api/workspaces/${owner.workspace.id}/leave`, {
      method: 'POST',
      headers: { cookie: editor.cookie, origin: ORIGIN },
    });
    expect(left.status).toBe(200);
    expect(await left.json()).toEqual({ success: true });

    const membership = await pool.query(
      'select id from member where workspace_id = $1 and user_id = $2',
      [owner.workspace.id, editor.user.id],
    );
    expect(membership.rowCount).toBe(0);

    const editorMe = await request('/api/me', { headers: { cookie: editor.cookie } });
    expect(editorMe.status).toBe(200);
    expect(await editorMe.json()).toMatchObject({
      workspace: { id: editor.workspace.id, name: '默认 Workspace', role: 'Owner' },
    });

    const ownerLeave = await request(`/api/workspaces/${owner.workspace.id}/leave`, {
      method: 'POST',
      headers: { cookie: owner.cookie, origin: ORIGIN },
    });
    expect(ownerLeave.status).toBe(400);
    expect(await ownerLeave.json()).toMatchObject({ error: 'owner_cannot_leave' });

    const outsiderLeave = await request(`/api/workspaces/${owner.workspace.id}/leave`, {
      method: 'POST',
      headers: { cookie: outsider.cookie, origin: ORIGIN },
    });
    expect(outsiderLeave.status).toBe(403);
  });

  it('creates, lists and revokes time-limited Invitations for the Owner only', async () => {
    const owner = await signedUpOwner('老张', 'invite-owner');
    const editor = await signedUpOwner('李工', 'invite-editor');
    await addMember(owner.workspace.id, editor.user.id, 'Editor');

    const unauthenticatedInvite = await request(
      `/api/workspaces/${owner.workspace.id}/invitations`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN },
        body: JSON.stringify({ role: 'Owner' }),
      },
    );
    expect(unauthenticatedInvite.status).toBe(401);
    expect(await unauthenticatedInvite.json()).toMatchObject({ error: 'unauthorized' });

    const startedAt = Date.now();
    const created = await createInvitation(owner.workspace.id, owner.cookie, 'Editor');
    expect(created.response.status).toBe(201);
    const invitation = created.body.invitation!;
    expect(invitation).toMatchObject({ role: 'Editor', inviterName: '老张' });
    expect(invitation.id).toMatch(/^[A-Za-z0-9_-]{16,}$/);
    const expiresAtMs = Date.parse(invitation.expiresAt);
    expect(expiresAtMs - startedAt).toBeGreaterThan(6.9 * DAY_MS);
    expect(expiresAtMs - startedAt).toBeLessThan(7.1 * DAY_MS);

    const stored = await pool.query<{
      workspace_id: string;
      email: string;
      role: string;
      status: string;
      inviter_id: string;
    }>('select workspace_id, email, role, status, inviter_id from invitation where id = $1', [
      invitation.id,
    ]);
    expect(stored.rows[0]).toMatchObject({
      workspace_id: owner.workspace.id,
      role: 'Editor',
      status: 'pending',
      inviter_id: owner.user.id,
    });
    expect(stored.rows[0]?.email).toContain(invitation.id);

    const ownerRejected = await createInvitation(owner.workspace.id, owner.cookie, 'Owner');
    expect(ownerRejected.response.status).toBe(400);
    expect(ownerRejected.body).toMatchObject({ error: 'validation_error' });

    const viewerInvitation = await createInvitation(owner.workspace.id, owner.cookie, 'Viewer');
    expect(viewerInvitation.response.status).toBe(201);
    expect(viewerInvitation.body.invitation?.role).toBe('Viewer');

    const asNonOwnerCreate = await createInvitation(owner.workspace.id, editor.cookie, 'Viewer');
    expect(asNonOwnerCreate.response.status).toBe(403);
    const asNonOwnerList = await request(`/api/workspaces/${owner.workspace.id}/invitations`, {
      headers: { cookie: editor.cookie },
    });
    expect(asNonOwnerList.status).toBe(403);

    const listed = await request(`/api/workspaces/${owner.workspace.id}/invitations`, {
      headers: { cookie: owner.cookie },
    });
    expect(listed.status).toBe(200);
    const listedBody = (await listed.json()) as { invitations: Array<{ id: string }> };
    expect(listedBody.invitations.map((item) => item.id).sort()).toEqual(
      [invitation.id, viewerInvitation.body.invitation!.id].sort(),
    );

    await pool.query("update invitation set expires_at = now() - interval '1 day' where id = $1", [
      viewerInvitation.body.invitation!.id,
    ]);
    const afterExpiry = await request(`/api/workspaces/${owner.workspace.id}/invitations`, {
      headers: { cookie: owner.cookie },
    });
    expect(await afterExpiry.json()).toMatchObject({
      invitations: [{ id: invitation.id }],
    });

    const revoked = await request(
      `/api/workspaces/${owner.workspace.id}/invitations/${invitation.id}`,
      {
        method: 'DELETE',
        headers: { cookie: owner.cookie, origin: ORIGIN },
      },
    );
    expect(revoked.status).toBe(200);
    expect(await revoked.json()).toEqual({ success: true });
    const storedAfterRevoke = await pool.query<{ status: string }>(
      'select status from invitation where id = $1',
      [invitation.id],
    );
    expect(storedAfterRevoke.rows[0]?.status).toBe('revoked');

    const afterRevoke = await request(`/api/workspaces/${owner.workspace.id}/invitations`, {
      headers: { cookie: owner.cookie },
    });
    expect(await afterRevoke.json()).toEqual({ invitations: [] });

    const nonOwnerRevoke = await request(
      `/api/workspaces/${owner.workspace.id}/invitations/${invitation.id}`,
      {
        method: 'DELETE',
        headers: { cookie: editor.cookie, origin: ORIGIN },
      },
    );
    expect(nonOwnerRevoke.status).toBe(403);

    const outsider = await signedUpOwner('外部', 'invite-outsider');
    const crossWorkspaceRevoke = await request(
      `/api/workspaces/${outsider.workspace.id}/invitations/${invitation.id}`,
      {
        method: 'DELETE',
        headers: { cookie: outsider.cookie, origin: ORIGIN },
      },
    );
    expect(crossWorkspaceRevoke.status).toBe(404);
    const crossWorkspaceCreate = await createInvitation(
      outsider.workspace.id,
      owner.cookie,
      'Editor',
    );
    expect(crossWorkspaceCreate.response.status).toBe(403);
  });

  it('shows Invitation details and accepts a valid Invitation with the preset Role', async () => {
    const owner = await signedUpOwner('老张', 'accept-owner');
    const invitee = await signedUpOwner('受邀者', 'accept-invitee');
    const { body } = await createInvitation(owner.workspace.id, owner.cookie, 'Viewer');
    const token = body.invitation!.id;

    const unauthenticated = await request(`/api/invitations/${token}`);
    expect(unauthenticated.status).toBe(401);

    const unknown = await request(`/api/invitations/${randomUUID()}`, {
      headers: { cookie: invitee.cookie },
    });
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({ error: 'invitation_not_found' });

    const detail = await request(`/api/invitations/${token}`, {
      headers: { cookie: invitee.cookie },
    });
    expect(detail.status).toBe(200);
    expect(await detail.json()).toEqual({
      invitation: {
        id: token,
        workspace: { id: owner.workspace.id, name: owner.workspace.name },
        role: 'Viewer',
        inviter: { id: owner.user.id, name: '老张', email: owner.email },
        expiresAt: body.invitation!.expiresAt,
        createdAt: body.invitation!.createdAt,
        alreadyMember: false,
      },
    });

    const accepted = await request(`/api/invitations/${token}/accept`, {
      method: 'POST',
      headers: { cookie: invitee.cookie, origin: ORIGIN },
    });
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toEqual({
      workspace: {
        id: owner.workspace.id,
        name: owner.workspace.name,
        slug: owner.workspace.slug,
        role: 'Viewer',
      },
      alreadyMember: false,
    });

    const membership = await pool.query<{ role: string }>(
      'select role from member where workspace_id = $1 and user_id = $2',
      [owner.workspace.id, invitee.user.id],
    );
    expect(membership.rows).toEqual([{ role: 'Viewer' }]);

    const inviteeMe = await request('/api/me', { headers: { cookie: invitee.cookie } });
    expect(await inviteeMe.json()).toMatchObject({
      workspace: { id: owner.workspace.id, role: 'Viewer' },
    });

    const detailAfterAccept = await request(`/api/invitations/${token}`, {
      headers: { cookie: invitee.cookie },
    });
    expect(await detailAfterAccept.json()).toMatchObject({
      invitation: { alreadyMember: true },
    });

    const acceptedAgain = await request(`/api/invitations/${token}/accept`, {
      method: 'POST',
      headers: { cookie: invitee.cookie, origin: ORIGIN },
    });
    expect(acceptedAgain.status).toBe(200);
    expect(await acceptedAgain.json()).toMatchObject({ alreadyMember: true });
    const membershipCount = await pool.query<{ count: number }>(
      'select count(*)::int as count from member where workspace_id = $1 and user_id = $2',
      [owner.workspace.id, invitee.user.id],
    );
    expect(membershipCount.rows[0]?.count).toBe(1);

    const editorInvite = await createInvitation(owner.workspace.id, owner.cookie, 'Editor');
    const anotherInvitee = await signedUpOwner('编辑受邀者', 'accept-editor');
    const acceptedEditor = await request(
      `/api/invitations/${editorInvite.body.invitation!.id}/accept`,
      {
        method: 'POST',
        headers: { cookie: anotherInvitee.cookie, origin: ORIGIN },
      },
    );
    expect(acceptedEditor.status).toBe(200);
    expect(await acceptedEditor.json()).toMatchObject({
      workspace: { id: owner.workspace.id, role: 'Editor' },
      alreadyMember: false,
    });
  });

  it('rejects expired and revoked Invitations and reports their state clearly', async () => {
    const owner = await signedUpOwner('老张', 'invalid-owner');
    const invitee = await signedUpOwner('受邀者', 'invalid-invitee');

    const expiredInvite = await createInvitation(owner.workspace.id, owner.cookie, 'Editor');
    const expiredToken = expiredInvite.body.invitation!.id;
    await pool.query(
      "update invitation set expires_at = now() - interval '1 minute' where id = $1",
      [expiredToken],
    );

    const expiredDetail = await request(`/api/invitations/${expiredToken}`, {
      headers: { cookie: invitee.cookie },
    });
    expect(expiredDetail.status).toBe(410);
    expect(await expiredDetail.json()).toMatchObject({ error: 'invitation_expired' });

    const expiredAccept = await request(`/api/invitations/${expiredToken}/accept`, {
      method: 'POST',
      headers: { cookie: invitee.cookie, origin: ORIGIN },
    });
    expect(expiredAccept.status).toBe(410);
    expect(await expiredAccept.json()).toMatchObject({ error: 'invitation_expired' });

    const revokedInvite = await createInvitation(owner.workspace.id, owner.cookie, 'Viewer');
    const revokedToken = revokedInvite.body.invitation!.id;
    const revoke = await request(
      `/api/workspaces/${owner.workspace.id}/invitations/${revokedToken}`,
      {
        method: 'DELETE',
        headers: { cookie: owner.cookie, origin: ORIGIN },
      },
    );
    expect(revoke.status).toBe(200);

    const revokedDetail = await request(`/api/invitations/${revokedToken}`, {
      headers: { cookie: invitee.cookie },
    });
    expect(revokedDetail.status).toBe(410);
    expect(await revokedDetail.json()).toMatchObject({ error: 'invitation_revoked' });

    const revokedAccept = await request(`/api/invitations/${revokedToken}/accept`, {
      method: 'POST',
      headers: { cookie: invitee.cookie, origin: ORIGIN },
    });
    expect(revokedAccept.status).toBe(410);
    expect(await revokedAccept.json()).toMatchObject({ error: 'invitation_revoked' });

    const canceledInvite = await createInvitation(owner.workspace.id, owner.cookie, 'Editor');
    const canceledToken = canceledInvite.body.invitation!.id;
    await pool.query("update invitation set status = 'canceled' where id = $1", [canceledToken]);

    const canceledDetail = await request(`/api/invitations/${canceledToken}`, {
      headers: { cookie: invitee.cookie },
    });
    expect(canceledDetail.status).toBe(410);
    expect(await canceledDetail.json()).toMatchObject({ error: 'invitation_revoked' });

    const canceledAccept = await request(`/api/invitations/${canceledToken}/accept`, {
      method: 'POST',
      headers: { cookie: invitee.cookie, origin: ORIGIN },
    });
    expect(canceledAccept.status).toBe(410);
    expect(await canceledAccept.json()).toMatchObject({ error: 'invitation_revoked' });

    const membership = await pool.query(
      'select id from member where workspace_id = $1 and user_id = $2',
      [owner.workspace.id, invitee.user.id],
    );
    expect(membership.rowCount).toBe(0);
  });
});
