import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { createDb, createPool } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';

const ORIGIN = 'http://localhost:3000';
const DEFAULT_PASSWORD = 'Passw0rd!';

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

function jsonHeaders(cookie: string): Record<string, string> {
  return {
    cookie,
    origin: ORIGIN,
    'content-type': 'application/json',
  };
}

describe('Workspaces API (real PostgreSQL)', () => {
  let pool: pg.Pool;
  let app: ReturnType<typeof createApp>;
  const createdUserIds: string[] = [];

  const request = (path: string, init?: RequestInit) => app.request(`${ORIGIN}${path}`, init);

  async function signUp(name: string, prefix: string) {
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

  async function addMember(
    workspaceId: string,
    userId: string,
    role: 'Owner' | 'Editor' | 'Viewer',
  ): Promise<string> {
    const id = `member-${randomUUID()}`;
    await pool.query(
      'insert into member (id, workspace_id, user_id, role) values ($1, $2, $3, $4)',
      [id, workspaceId, userId, role],
    );
    return id;
  }

  async function createWorkspace(cookie: string, name: string) {
    const response = await request('/api/workspaces', {
      method: 'POST',
      headers: jsonHeaders(cookie),
      body: JSON.stringify({ name }),
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      workspace: { id: string; name: string; slug: string; role: string };
    };
    return body.workspace;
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

  it('returns 401 { error: "unauthorized" } for every workspace endpoint without a session', async () => {
    const requests: Array<[string, string, unknown?]> = [
      ['GET', '/api/workspaces'],
      ['POST', '/api/workspaces', { name: '未登录空间' }],
      ['GET', '/api/workspaces/workspace-id/members'],
      ['POST', '/api/workspaces/workspace-id/activate'],
      ['PATCH', '/api/workspaces/workspace-id', { name: '新名称' }],
      [
        'POST',
        '/api/workspaces/workspace-id/transfer',
        { newOwnerMemberId: 'member-id', confirmationName: '空间' },
      ],
      ['DELETE', '/api/workspaces/workspace-id'],
    ];

    for (const [method, path, body] of requests) {
      const response = await request(path, {
        method,
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      expect(response.status, `${method} ${path}`).toBe(401);
      expect(await response.json()).toEqual({ error: 'unauthorized' });
    }
  });

  it('lists only the Workspaces a User is a Member of with their Role, and enforces member isolation', async () => {
    const owner = await signUp('林工', 'list-owner');
    const other = await signUp('王工', 'list-other');
    const workspace = await createWorkspace(owner.cookie, '城东污水处理站');
    const otherMemberId = await addMember(workspace.id, other.user.id, 'Editor');

    const ownerList = await request('/api/workspaces', { headers: { cookie: owner.cookie } });
    expect(ownerList.status).toBe(200);
    const ownerBody = (await ownerList.json()) as {
      workspaces: Array<{ id: string; name: string; role: string }>;
    };
    expect(ownerBody.workspaces).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: owner.workspace.id, role: 'Owner' }),
        { id: workspace.id, name: '城东污水处理站', slug: workspace.slug, role: 'Owner' },
      ]),
    );
    expect(ownerBody.workspaces.find((item) => item.id === other.workspace.id)).toBeUndefined();

    const otherList = await request('/api/workspaces', { headers: { cookie: other.cookie } });
    expect(otherList.status).toBe(200);
    const otherBody = (await otherList.json()) as {
      workspaces: Array<{ id: string; name: string; role: string }>;
    };
    expect(otherBody.workspaces).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: other.workspace.id, role: 'Owner' }),
        { id: workspace.id, name: '城东污水处理站', slug: workspace.slug, role: 'Editor' },
      ]),
    );
    expect(otherBody.workspaces.find((item) => item.id === owner.workspace.id)).toBeUndefined();

    const membersResponse = await request(`/api/workspaces/${workspace.id}/members`, {
      headers: { cookie: owner.cookie },
    });
    expect(membersResponse.status).toBe(200);
    const membersBody = (await membersResponse.json()) as {
      members: Array<{ id: string; userId: string; name: string; email: string; role: string }>;
    };
    expect(membersBody.members).toEqual(
      expect.arrayContaining([
        {
          id: expect.any(String),
          userId: owner.user.id,
          name: '林工',
          email: owner.email,
          role: 'Owner',
        },
        {
          id: otherMemberId,
          userId: other.user.id,
          name: '王工',
          email: other.email,
          role: 'Editor',
        },
      ]),
    );

    const foreignMembers = await request(`/api/workspaces/${workspace.id}/members`, {
      headers: { cookie: (await signUp('外人', 'list-outsider')).cookie },
    });
    expect(foreignMembers.status).toBe(403);
    expect(await foreignMembers.json()).toEqual({ error: 'forbidden' });
  });

  it('creates a Workspace where the User becomes sole Owner and auto-switches to it', async () => {
    const owner = await signUp('林工', 'create');

    const invalidEmpty = await request('/api/workspaces', {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ name: '   ' }),
    });
    expect(invalidEmpty.status).toBe(400);
    expect(await invalidEmpty.json()).toEqual({ error: 'invalid_request' });

    const invalidLong = await request('/api/workspaces', {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ name: '空'.repeat(51) }),
    });
    expect(invalidLong.status).toBe(400);
    expect(await invalidLong.json()).toEqual({ error: 'invalid_request' });

    const response = await request('/api/workspaces', {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ name: '  城东污水处理站  ' }),
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      workspace: { id: string; name: string; slug: string; role: string };
    };
    expect(body.workspace.name).toBe('城东污水处理站');
    expect(body.workspace.role).toBe('Owner');
    expect(body.workspace.slug).toBeTruthy();

    const members = await pool.query<{ role: string; user_id: string }>(
      'select role, user_id from member where workspace_id = $1',
      [body.workspace.id],
    );
    expect(members.rows).toEqual([{ role: 'Owner', user_id: owner.user.id }]);

    const sessions = await pool.query<{ active_workspace_id: string | null }>(
      'select active_workspace_id from session where user_id = $1',
      [owner.user.id],
    );
    expect(sessions.rows).toEqual([{ active_workspace_id: body.workspace.id }]);

    const me = await request('/api/me', { headers: { cookie: owner.cookie } });
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({
      user: { id: owner.user.id, name: '林工', email: owner.email },
      workspace: {
        id: body.workspace.id,
        name: '城东污水处理站',
        slug: body.workspace.slug,
        role: 'Owner',
      },
    });

    const list = await request('/api/workspaces', { headers: { cookie: owner.cookie } });
    const listBody = (await list.json()) as { workspaces: Array<{ id: string }> };
    expect(listBody.workspaces.map((item) => item.id)).toEqual(
      expect.arrayContaining([owner.workspace.id, body.workspace.id]),
    );
  });

  it('switches the active Workspace and reflects it in /api/me while rejecting foreign Workspaces', async () => {
    const owner = await signUp('林工', 'activate');
    const outsider = await signUp('外部用户', 'activate-outsider');
    const created = await createWorkspace(owner.cookie, '二车间');

    const activateDefault = await request(`/api/workspaces/${owner.workspace.id}/activate`, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
    });
    expect(activateDefault.status).toBe(200);
    expect(await activateDefault.json()).toEqual({
      workspace: {
        id: owner.workspace.id,
        name: '默认 Workspace',
        slug: owner.workspace.slug,
        role: 'Owner',
      },
    });

    const meAfterDefault = await request('/api/me', { headers: { cookie: owner.cookie } });
    expect(await meAfterDefault.json()).toMatchObject({
      workspace: { id: owner.workspace.id, name: '默认 Workspace', role: 'Owner' },
    });

    const activateCreated = await request(`/api/workspaces/${created.id}/activate`, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
    });
    expect(activateCreated.status).toBe(200);
    expect((await activateCreated.json()) as { workspace: { id: string } }).toMatchObject({
      workspace: { id: created.id, name: '二车间', role: 'Owner' },
    });

    const sessionRow = await pool.query<{ active_workspace_id: string | null }>(
      'select active_workspace_id from session where user_id = $1',
      [owner.user.id],
    );
    expect(sessionRow.rows).toEqual([{ active_workspace_id: created.id }]);

    const foreign = await request(`/api/workspaces/${created.id}/activate`, {
      method: 'POST',
      headers: jsonHeaders(outsider.cookie),
    });
    expect(foreign.status).toBe(403);
    expect(await foreign.json()).toEqual({ error: 'forbidden' });

    const missing = await request(`/api/workspaces/${randomUUID()}/activate`, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
    });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'workspace_not_found' });

    const meStillCreated = await request('/api/me', { headers: { cookie: owner.cookie } });
    expect(await meStillCreated.json()).toMatchObject({
      workspace: { id: created.id, name: '二车间' },
    });
  });

  it('renames a Workspace for Owners only and validates the name', async () => {
    const owner = await signUp('林工', 'rename-owner');
    const editor = await signUp('李工', 'rename-editor');
    const viewer = await signUp('王总', 'rename-viewer');
    const outsider = await signUp('外部用户', 'rename-outsider');
    const created = await createWorkspace(owner.cookie, '旧名称');
    await addMember(created.id, editor.user.id, 'Editor');
    await addMember(created.id, viewer.user.id, 'Viewer');

    const renamed = await request(`/api/workspaces/${created.id}`, {
      method: 'PATCH',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ name: '  城东污水处理站  ' }),
    });
    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toEqual({
      workspace: {
        id: created.id,
        name: '城东污水处理站',
        slug: created.slug,
        role: 'Owner',
      },
    });

    const me = await request('/api/me', { headers: { cookie: owner.cookie } });
    expect(await me.json()).toMatchObject({
      workspace: { id: created.id, name: '城东污水处理站', role: 'Owner' },
    });

    const stored = await pool.query<{ name: string }>('select name from workspace where id = $1', [
      created.id,
    ]);
    expect(stored.rows).toEqual([{ name: '城东污水处理站' }]);

    const empty = await request(`/api/workspaces/${created.id}`, {
      method: 'PATCH',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ name: '   ' }),
    });
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({ error: 'invalid_request' });

    const tooLong = await request(`/api/workspaces/${created.id}`, {
      method: 'PATCH',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ name: '长'.repeat(51) }),
    });
    expect(tooLong.status).toBe(400);
    expect(await tooLong.json()).toEqual({ error: 'invalid_request' });

    for (const actor of [editor, viewer, outsider]) {
      const response = await request(`/api/workspaces/${created.id}`, {
        method: 'PATCH',
        headers: jsonHeaders(actor.cookie),
        body: JSON.stringify({ name: '越权修改' }),
      });
      expect(response.status, actor.email).toBe(403);
      expect(await response.json()).toEqual({ error: 'forbidden' });
    }

    const editorInvalidBody = await request(`/api/workspaces/${created.id}`, {
      method: 'PATCH',
      headers: jsonHeaders(editor.cookie),
      body: JSON.stringify({ name: '   ' }),
    });
    expect(editorInvalidBody.status).toBe(403);
    expect(await editorInvalidBody.json()).toEqual({ error: 'forbidden' });

    const missing = await request(`/api/workspaces/${randomUUID()}`, {
      method: 'PATCH',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({ name: '不存在' }),
    });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'workspace_not_found' });
  });

  it('transfers ownership atomically with exact name confirmation and a single Owner invariant', async () => {
    const owner = await signUp('老张', 'transfer-owner');
    const editor = await signUp('李工', 'transfer-editor');
    const viewer = await signUp('王总', 'transfer-viewer');
    const outsider = await signUp('外部用户', 'transfer-outsider');
    const created = await createWorkspace(owner.cookie, '城东污水处理站');
    const editorMemberId = await addMember(created.id, editor.user.id, 'Editor');
    const viewerMemberId = await addMember(created.id, viewer.user.id, 'Viewer');
    const ownerRow = await pool.query<{ id: string }>(
      'select id from member where workspace_id = $1 and user_id = $2',
      [created.id, owner.user.id],
    );
    const ownerMemberId = ownerRow.rows[0]!.id;

    const mismatch = await request(`/api/workspaces/${created.id}/transfer`, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({
        newOwnerMemberId: editorMemberId,
        confirmationName: '错误的空间名称',
      }),
    });
    expect(mismatch.status).toBe(400);
    expect(await mismatch.json()).toEqual({ error: 'name_confirmation_mismatch' });

    const transferToSelf = await request(`/api/workspaces/${created.id}/transfer`, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({
        newOwnerMemberId: ownerMemberId,
        confirmationName: '城东污水处理站',
      }),
    });
    expect(transferToSelf.status).toBe(400);
    expect(await transferToSelf.json()).toEqual({ error: 'cannot_transfer_to_self' });

    const unknownMember = await request(`/api/workspaces/${created.id}/transfer`, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({
        newOwnerMemberId: `member-${randomUUID()}`,
        confirmationName: '城东污水处理站',
      }),
    });
    expect(unknownMember.status).toBe(404);
    expect(await unknownMember.json()).toEqual({ error: 'member_not_found' });

    const foreignMember = await request(`/api/workspaces/${created.id}/transfer`, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({
        newOwnerMemberId: viewerMemberId,
        confirmationName: '错误的空间名称',
      }),
    });
    expect(foreignMember.status).toBe(400);

    for (const actor of [editor, viewer, outsider]) {
      const response = await request(`/api/workspaces/${created.id}/transfer`, {
        method: 'POST',
        headers: jsonHeaders(actor.cookie),
        body: JSON.stringify({
          newOwnerMemberId: editorMemberId,
          confirmationName: '城东污水处理站',
        }),
      });
      expect(response.status, actor.email).toBe(403);
      expect(await response.json()).toEqual({ error: 'forbidden' });
    }

    const editorInvalidBody = await request(`/api/workspaces/${created.id}/transfer`, {
      method: 'POST',
      headers: jsonHeaders(editor.cookie),
      body: JSON.stringify({}),
    });
    expect(editorInvalidBody.status).toBe(403);
    expect(await editorInvalidBody.json()).toEqual({ error: 'forbidden' });

    const beforeRoles = await pool.query<{ user_id: string; role: string }>(
      'select user_id, role from member where workspace_id = $1 order by user_id',
      [created.id],
    );
    expect(beforeRoles.rows).toEqual(
      expect.arrayContaining([
        { user_id: owner.user.id, role: 'Owner' },
        { user_id: editor.user.id, role: 'Editor' },
        { user_id: viewer.user.id, role: 'Viewer' },
      ]),
    );

    const transfer = await request(`/api/workspaces/${created.id}/transfer`, {
      method: 'POST',
      headers: jsonHeaders(owner.cookie),
      body: JSON.stringify({
        newOwnerMemberId: editorMemberId,
        confirmationName: '城东污水处理站',
      }),
    });
    expect(transfer.status).toBe(200);
    expect(await transfer.json()).toEqual({
      workspace: {
        id: created.id,
        name: '城东污水处理站',
        slug: created.slug,
        role: 'Editor',
      },
    });

    const afterRoles = await pool.query<{ user_id: string; role: string }>(
      'select user_id, role from member where workspace_id = $1',
      [created.id],
    );
    expect(afterRoles.rows).toEqual(
      expect.arrayContaining([
        { user_id: owner.user.id, role: 'Editor' },
        { user_id: editor.user.id, role: 'Owner' },
        { user_id: viewer.user.id, role: 'Viewer' },
      ]),
    );
    expect(afterRoles.rows.filter((row) => row.role === 'Owner')).toHaveLength(1);

    const meAfterTransfer = await request('/api/me', { headers: { cookie: owner.cookie } });
    expect(await meAfterTransfer.json()).toMatchObject({
      workspace: { id: created.id, role: 'Editor' },
    });

    const activateByNewOwner = await request(`/api/workspaces/${created.id}/activate`, {
      method: 'POST',
      headers: jsonHeaders(editor.cookie),
    });
    expect(activateByNewOwner.status).toBe(200);
    const newOwnerMe = await request('/api/me', { headers: { cookie: editor.cookie } });
    expect(await newOwnerMe.json()).toMatchObject({
      workspace: { id: created.id, role: 'Owner' },
    });

    await expect(
      pool.query("update member set role = 'Owner' where id = $1", [viewerMemberId]),
    ).rejects.toThrow();
  });

  it('rolls back the entire ownership transfer when promotion fails atomically', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const owner = await signUp('原子性 Owner', 'transfer-rollback-owner');
    const editor = await signUp('原子性目标', 'transfer-rollback-editor');
    const created = await createWorkspace(owner.cookie, '原子性测试空间');
    const editorMemberId = await addMember(created.id, editor.user.id, 'Editor');

    await pool.query(`
      create or replace function test_fail_owner_promotion() returns trigger as $$
      begin
        if new.role = 'Owner' and new.workspace_id = TG_ARGV[0] then
          raise exception 'forced owner promotion failure';
        end if;
        return new;
      end;
      $$ language plpgsql;
    `);
    await pool.query(
      `create trigger test_fail_owner_promotion before update on member for each row execute function test_fail_owner_promotion('${created.id}')`,
    );

    try {
      const response = await request(`/api/workspaces/${created.id}/transfer`, {
        method: 'POST',
        headers: jsonHeaders(owner.cookie),
        body: JSON.stringify({
          newOwnerMemberId: editorMemberId,
          confirmationName: '原子性测试空间',
        }),
      });
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: 'internal_server_error' });

      const roles = await pool.query<{ user_id: string; role: string }>(
        'select user_id, role from member where workspace_id = $1',
        [created.id],
      );
      expect(roles.rows).toEqual(
        expect.arrayContaining([
          { user_id: owner.user.id, role: 'Owner' },
          { user_id: editor.user.id, role: 'Editor' },
        ]),
      );
      expect(roles.rows.filter((row) => row.role === 'Owner')).toHaveLength(1);
    } finally {
      await pool.query('drop trigger if exists test_fail_owner_promotion on member');
      await pool.query('drop function if exists test_fail_owner_promotion()');
      consoleErrorSpy.mockRestore();
    }
  });

  it('deletes a Workspace for Owners, cascades memberships/invitations, and reassigns affected sessions', async () => {
    const owner = await signUp('删除 Owner', 'delete-owner');
    const editor = await signUp('删除 Editor', 'delete-editor');
    const viewer = await signUp('删除 Viewer', 'delete-viewer');
    const outsider = await signUp('删除外人', 'delete-outsider');
    const created = await createWorkspace(owner.cookie, '待删除站点');
    await addMember(created.id, editor.user.id, 'Editor');
    await addMember(created.id, viewer.user.id, 'Viewer');
    const invitationId = `invitation-${randomUUID()}`;
    await pool.query(
      `insert into invitation (id, workspace_id, email, role, status, inviter_id, expires_at)
       values ($1, $2, $3, 'Editor', 'pending', $4, now() + interval '7 days')`,
      [invitationId, created.id, uniqueEmail('delete-invitee'), owner.user.id],
    );

    await request(`/api/workspaces/${created.id}/activate`, {
      method: 'POST',
      headers: jsonHeaders(editor.cookie),
    });
    const editorActiveBefore = await pool.query<{ active_workspace_id: string | null }>(
      'select active_workspace_id from session where user_id = $1',
      [editor.user.id],
    );
    expect(editorActiveBefore.rows).toEqual([{ active_workspace_id: created.id }]);

    for (const actor of [editor, viewer, outsider]) {
      const response = await request(`/api/workspaces/${created.id}`, {
        method: 'DELETE',
        headers: { cookie: actor.cookie },
      });
      expect(response.status, actor.email).toBe(403);
      expect(await response.json()).toEqual({ error: 'forbidden' });
    }

    const deleted = await request(`/api/workspaces/${created.id}`, {
      method: 'DELETE',
      headers: { cookie: owner.cookie },
    });
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ success: true });

    expect(
      (await pool.query('select id from workspace where id = $1', [created.id])).rowCount,
    ).toBe(0);
    expect(
      (await pool.query('select id from member where workspace_id = $1', [created.id])).rowCount,
    ).toBe(0);
    expect(
      (await pool.query('select id from invitation where workspace_id = $1', [created.id]))
        .rowCount,
    ).toBe(0);

    const ownerSession = await pool.query<{ active_workspace_id: string | null }>(
      'select active_workspace_id from session where user_id = $1',
      [owner.user.id],
    );
    expect(ownerSession.rows).toEqual([{ active_workspace_id: owner.workspace.id }]);
    const ownerMe = await request('/api/me', { headers: { cookie: owner.cookie } });
    expect(await ownerMe.json()).toMatchObject({
      workspace: { id: owner.workspace.id, name: '默认 Workspace', role: 'Owner' },
    });

    const editorSession = await pool.query<{ active_workspace_id: string | null }>(
      'select active_workspace_id from session where user_id = $1',
      [editor.user.id],
    );
    expect(editorSession.rows).toEqual([{ active_workspace_id: editor.workspace.id }]);
    const editorMe = await request('/api/me', { headers: { cookie: editor.cookie } });
    expect(await editorMe.json()).toMatchObject({
      workspace: { id: editor.workspace.id, role: 'Owner' },
    });

    const missing = await request(`/api/workspaces/${created.id}`, {
      method: 'DELETE',
      headers: { cookie: owner.cookie },
    });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'workspace_not_found' });
  });

  it('clears the active Workspace when an Owner deletes their only Workspace', async () => {
    const owner = await signUp('唯一空间 Owner', 'delete-last');

    const deleted = await request(`/api/workspaces/${owner.workspace.id}`, {
      method: 'DELETE',
      headers: { cookie: owner.cookie },
    });
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ success: true });

    const session = await pool.query<{ active_workspace_id: string | null }>(
      'select active_workspace_id from session where user_id = $1',
      [owner.user.id],
    );
    expect(session.rows).toEqual([{ active_workspace_id: null }]);

    const me = await request('/api/me', { headers: { cookie: owner.cookie } });
    expect(me.status).toBe(404);
    expect(await me.json()).toEqual({ error: 'workspace_not_found' });
  });
});
