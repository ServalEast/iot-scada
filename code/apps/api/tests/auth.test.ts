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

describe('Auth API (real PostgreSQL)', () => {
  let pool: pg.Pool;
  let app: ReturnType<typeof createApp>;
  const createdUserIds: string[] = [];

  const request = (path: string, init?: RequestInit) => app.request(`${ORIGIN}${path}`, init);

  async function signUp(payload: {
    name: string;
    email: string;
    password: string;
  }): Promise<Response> {
    return request('/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  async function signedUpOwner(name: string, prefix: string) {
    const email = uniqueEmail(prefix);
    const response = await signUp({ name, email, password: DEFAULT_PASSWORD });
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

  it('returns 401 for GET /api/me without an authenticated session', async () => {
    const response = await request('/api/me');

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'unauthorized' });
  });

  it('signs up a User and atomically provisions a default Workspace with the User as sole Owner', async () => {
    const email = uniqueEmail('signup');
    const response = await signUp({ name: '林工', email, password: DEFAULT_PASSWORD });

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      user: { id: string; name: string; email: string };
    };
    createdUserIds.push(body.user.id);
    expect(body.user).toMatchObject({ name: '林工', email });
    const cookie = getSessionCookie(response);

    const userRow = await pool.query<{ id: string; name: string; email: string }>(
      'select id, name, email from "user" where id = $1',
      [body.user.id],
    );
    expect(userRow.rows).toEqual([{ id: body.user.id, name: '林工', email }]);

    const workspaceRow = await pool.query<{ id: string; name: string; slug: string }>(
      'select id, name, slug from workspace where slug = $1',
      [`default-${body.user.id}`],
    );
    expect(workspaceRow.rows).toHaveLength(1);
    const workspace = workspaceRow.rows[0]!;
    expect(workspace.name).toBe('默认 Workspace');

    const members = await pool.query<{ role: string; user_id: string; workspace_id: string }>(
      'select role, user_id, workspace_id from member where workspace_id = $1',
      [workspace.id],
    );
    expect(members.rows).toEqual([
      { role: 'Owner', user_id: body.user.id, workspace_id: workspace.id },
    ]);

    const sessions = await pool.query<{ active_workspace_id: string | null }>(
      'select active_workspace_id from session where user_id = $1',
      [body.user.id],
    );
    expect(sessions.rows).toHaveLength(1);
    expect(sessions.rows[0]?.active_workspace_id).toBe(workspace.id);

    const meResponse = await request('/api/me', { headers: { cookie } });
    expect(meResponse.status).toBe(200);
    expect(await meResponse.json()).toEqual({
      user: { id: body.user.id, name: '林工', email },
      workspace: {
        id: workspace.id,
        name: '默认 Workspace',
        slug: `default-${body.user.id}`,
        role: 'Owner',
      },
    });
  });

  it('rejects duplicate emails cleanly without creating extra Users, Workspaces or Members', async () => {
    const email = uniqueEmail('duplicate');
    const first = await signUp({ name: '重复测试', email, password: DEFAULT_PASSWORD });
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as { user: { id: string } };
    createdUserIds.push(firstBody.user.id);

    const countBefore = await pool.query<{ users: number; workspaces: number; members: number }>(
      `select
        (select count(*)::int from "user") as users,
        (select count(*)::int from workspace) as workspaces,
        (select count(*)::int from member) as members`,
    );

    const duplicate = await signUp({
      name: '另一个名字',
      email,
      password: DEFAULT_PASSWORD,
    });
    expect(duplicate.status).toBe(422);
    const duplicateBody = (await duplicate.json()) as { message?: string; code?: string };
    expect(duplicateBody.message).toBeTruthy();
    expect(duplicateBody.code).toBe('USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL');

    const caseVariant = await signUp({
      name: '大小写变体',
      email: email.toUpperCase(),
      password: DEFAULT_PASSWORD,
    });
    expect(caseVariant.status).toBe(422);

    const countAfter = await pool.query<{ users: number; workspaces: number; members: number }>(
      `select
        (select count(*)::int from "user") as users,
        (select count(*)::int from workspace) as workspaces,
        (select count(*)::int from member) as members`,
    );
    expect(countAfter.rows[0]).toEqual(countBefore.rows[0]);
  });

  it('signs in with email and password, keeps a persistent session, and signs out cleanly', async () => {
    const owner = await signedUpOwner('登录测试', 'login');

    const signOut = await request('/api/auth/sign-out', {
      method: 'POST',
      headers: {
        cookie: owner.cookie,
        origin: ORIGIN,
        'content-type': 'application/json',
      },
      body: '{}',
    });
    expect(signOut.status).toBe(200);

    const meAfterSignOut = await request('/api/me', { headers: { cookie: owner.cookie } });
    expect(meAfterSignOut.status).toBe(401);

    const wrongPassword = await request('/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: owner.email, password: 'WrongPass1!' }),
    });
    expect(wrongPassword.status).toBe(401);

    const signIn = await request('/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: owner.email, password: DEFAULT_PASSWORD }),
    });
    expect(signIn.status).toBe(200);
    const signInBody = (await signIn.json()) as { user: { email: string } };
    expect(signInBody.user.email).toBe(owner.email);
    const newCookie = getSessionCookie(signIn);

    const sessionResponse = await request('/api/auth/get-session', {
      headers: { cookie: newCookie },
    });
    expect(sessionResponse.status).toBe(200);
    const sessionBody = (await sessionResponse.json()) as {
      user: { email: string };
      session: { userId: string };
    };
    expect(sessionBody.user.email).toBe(owner.email);

    const meResponse = await request('/api/me', { headers: { cookie: newCookie } });
    expect(meResponse.status).toBe(200);
    expect(await meResponse.json()).toEqual({
      user: { id: owner.user.id, name: owner.user.name, email: owner.email },
      workspace: {
        id: owner.workspace.id,
        name: '默认 Workspace',
        slug: owner.workspace.slug,
        role: 'Owner',
      },
    });

    const meAgain = await request('/api/me', { headers: { cookie: newCookie } });
    expect(meAgain.status).toBe(200);
  });

  it('exposes only Owner/Editor/Viewer roles through the organization plugin', async () => {
    const owner = await signedUpOwner('角色测试', 'roles');

    const inviteAsAdmin = await request('/api/auth/organization/invite-member', {
      method: 'POST',
      headers: {
        cookie: owner.cookie,
        origin: ORIGIN,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        email: uniqueEmail('admin-invite'),
        role: 'admin',
        organizationId: owner.workspace.id,
      }),
    });
    expect(inviteAsAdmin.status).toBe(400);

    const inviteAsMember = await request('/api/auth/organization/invite-member', {
      method: 'POST',
      headers: {
        cookie: owner.cookie,
        origin: ORIGIN,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        email: uniqueEmail('member-invite'),
        role: 'member',
        organizationId: owner.workspace.id,
      }),
    });
    expect(inviteAsMember.status).toBe(400);

    const inviteAsOwner = await request('/api/auth/organization/invite-member', {
      method: 'POST',
      headers: {
        cookie: owner.cookie,
        origin: ORIGIN,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        email: uniqueEmail('owner-invite'),
        role: 'owner',
        organizationId: owner.workspace.id,
      }),
    });
    expect(inviteAsOwner.status).toBe(400);

    const inviteeEmail = uniqueEmail('editor-invite');
    const inviteAsEditor = await request('/api/auth/organization/invite-member', {
      method: 'POST',
      headers: {
        cookie: owner.cookie,
        origin: ORIGIN,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        email: inviteeEmail,
        role: 'Editor',
        organizationId: owner.workspace.id,
      }),
    });
    expect(inviteAsEditor.status).toBe(200);
    const invitation = (await inviteAsEditor.json()) as {
      role: string;
      email: string;
      organizationId: string;
    };
    expect(invitation).toMatchObject({
      role: 'Editor',
      email: inviteeEmail,
      organizationId: owner.workspace.id,
    });

    const stored = await pool.query<{ role: string }>(
      'select role from invitation where workspace_id = $1',
      [owner.workspace.id],
    );
    expect(stored.rows).toEqual([{ role: 'Editor' }]);
  });

  it('rolls back the entire sign-up when default Workspace provisioning fails', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const email = uniqueEmail('atomic');

    await pool.query(`
      create or replace function fail_workspace_insert() returns trigger as $$
      begin
        raise exception 'forced workspace failure';
      end;
      $$ language plpgsql;
    `);
    await pool.query(
      'create trigger test_fail_workspace_insert before insert on workspace for each row execute function fail_workspace_insert()',
    );

    try {
      const response = await signUp({ name: '原子性', email, password: DEFAULT_PASSWORD });
      expect(response.status).toBe(500);

      const users = await pool.query('select id from "user" where email = $1', [email]);
      expect(users.rowCount).toBe(0);
      const accounts = await pool.query(
        'select a.id from account a join "user" u on u.id = a.user_id where u.email = $1',
        [email],
      );
      expect(accounts.rowCount).toBe(0);
      const sessions = await pool.query(
        'select s.id from session s join "user" u on u.id = s.user_id where u.email = $1',
        [email],
      );
      expect(sessions.rowCount).toBe(0);
      const members = await pool.query(
        'select m.id from member m join "user" u on u.id = m.user_id where u.email = $1',
        [email],
      );
      expect(members.rowCount).toBe(0);
    } finally {
      await pool.query('drop trigger if exists test_fail_workspace_insert on workspace');
      await pool.query('drop function if exists fail_workspace_insert()');
      consoleErrorSpy.mockRestore();
    }
  });
});
