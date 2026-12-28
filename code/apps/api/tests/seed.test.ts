import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { createAuth, type Auth } from '../src/auth';
import { createDb, createPool, type Database } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import {
  DEMO_PASSWORD,
  DEMO_USERS,
  DEMO_WORKSPACE_NAME,
  DEMO_WORKSPACE_SLUG,
  seedDemoData,
} from '../src/seed';

const ORIGIN = 'http://localhost:3000';
const DEMO_EMAILS = DEMO_USERS.map((user) => user.email);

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

describe('Demo seed (real PostgreSQL)', () => {
  let pool: pg.Pool;
  let db: Database;
  let auth: Auth;
  let app: ReturnType<typeof createApp>;
  let hadDemoData = false;

  const request = (path: string, init?: RequestInit) => app.request(`${ORIGIN}${path}`, init);

  async function demoCounts() {
    const result = await pool.query<{
      workspaces: number;
      users: number;
      accounts: number;
      members: number;
      owners: number;
    }>(
      `select
        (select count(*)::int from workspace where slug = $1) as workspaces,
        (select count(*)::int from "user" where email = any($2::text[])) as users,
        (select count(*)::int from account a join "user" u on u.id = a.user_id
          where u.email = any($2::text[]) and a.provider_id = 'credential') as accounts,
        (select count(*)::int from member m join workspace w on w.id = m.workspace_id
          where w.slug = $1) as members,
        (select count(*)::int from member m join workspace w on w.id = m.workspace_id
          where w.slug = $1 and m.role = 'Owner') as owners`,
      [DEMO_WORKSPACE_SLUG, DEMO_EMAILS],
    );
    return result.rows[0]!;
  }

  async function demoMembershipSnapshot() {
    const result = await pool.query<{ email: string; name: string; role: string }>(
      `select u.email, u.name, m.role
        from member m
        join workspace w on w.id = m.workspace_id
        join "user" u on u.id = m.user_id
        where w.slug = $1
        order by u.email`,
      [DEMO_WORKSPACE_SLUG],
    );
    return result.rows;
  }

  async function signIn(email: string, password: string) {
    const response = await request('/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    return {
      response,
      cookie: response.status === 200 ? getSessionCookie(response) : null,
    };
  }

  async function deleteDemoData() {
    await pool.query('delete from workspace where slug = any($1::text[])', [
      [DEMO_WORKSPACE_SLUG, 'extra-test'],
    ]);
    await pool.query('delete from "user" where email = any($1::text[])', [DEMO_EMAILS]);
  }

  beforeAll(async () => {
    await runMigrations();
    pool = createPool();
    db = createDb(pool);
    auth = createAuth(db);
    app = createApp({ db, auth });

    const existing = await pool.query<{ count: number }>(
      `select count(*)::int as count from (
        select 1 from workspace where slug = $1
        union all
        select 1 from "user" where email = any($2::text[])
      ) existing`,
      [DEMO_WORKSPACE_SLUG, DEMO_EMAILS],
    );
    hadDemoData = (existing.rows[0]?.count ?? 0) > 0;
  });

  afterAll(async () => {
    await deleteDemoData();
    if (hadDemoData) {
      // Restore a previously seeded developer database to its canonical demo state.
      const restoreDb = createDb(pool);
      const restoreAuth = createAuth(restoreDb);
      await seedDemoData({ db: restoreDb, auth: restoreAuth });
    }
    await pool.end();
  });

  it('seeds 城东污水处理站 with exactly Owner, Editor and Viewer demo Members and is idempotent on repeat runs', async () => {
    await seedDemoData({ db, auth });
    const firstCounts = await demoCounts();
    const firstMembers = await demoMembershipSnapshot();

    await seedDemoData({ db, auth });
    await seedDemoData({ db, auth });

    expect(await demoCounts()).toEqual(firstCounts);
    expect(await demoMembershipSnapshot()).toEqual(firstMembers);
    expect(firstCounts).toEqual({
      workspaces: 1,
      users: 3,
      accounts: 3,
      members: 3,
      owners: 1,
    });

    const workspace = await pool.query<{ name: string; slug: string }>(
      'select name, slug from workspace where slug = $1',
      [DEMO_WORKSPACE_SLUG],
    );
    expect(workspace.rows).toEqual([{ name: DEMO_WORKSPACE_NAME, slug: DEMO_WORKSPACE_SLUG }]);
    expect(firstMembers).toEqual([
      { email: 'editor@example.com', name: '李工', role: 'Editor' },
      { email: 'owner@example.com', name: '周站长', role: 'Owner' },
      { email: 'viewer@example.com', name: '王工', role: 'Viewer' },
    ]);

    const accountsPerUser = await pool.query<{ email: string; accounts: number }>(
      `select u.email, count(a.id)::int as accounts
        from "user" u
        left join account a on a.user_id = u.id and a.provider_id = 'credential'
        where u.email = any($1::text[])
        group by u.email
        order by u.email`,
      [DEMO_EMAILS],
    );
    expect(accountsPerUser.rows).toEqual([
      { email: 'editor@example.com', accounts: 1 },
      { email: 'owner@example.com', accounts: 1 },
      { email: 'viewer@example.com', accounts: 1 },
    ]);
  });

  it('lets all seeded demo Users sign in through Better Auth and exposes their expected Role on the sample Workspace', async () => {
    await seedDemoData({ db, auth });

    for (const demo of DEMO_USERS) {
      const { response, cookie } = await signIn(demo.email, DEMO_PASSWORD);
      expect(response.status, demo.email).toBe(200);
      expect(cookie).toBeTruthy();

      const me = await request('/api/me', { headers: { cookie: cookie! } });
      expect(me.status, demo.email).toBe(200);
      expect(await me.json()).toMatchObject({
        user: { email: demo.email, name: demo.name },
        workspace: {
          name: DEMO_WORKSPACE_NAME,
          slug: DEMO_WORKSPACE_SLUG,
          role: demo.role,
        },
      });

      const list = await request('/api/workspaces', { headers: { cookie: cookie! } });
      expect(list.status).toBe(200);
      const body = (await list.json()) as {
        workspaces: Array<{ id: string; name: string; role: string }>;
      };
      expect(body.workspaces).toEqual([
        expect.objectContaining({ name: DEMO_WORKSPACE_NAME, role: demo.role }),
      ]);

      const workspaceId = body.workspaces[0]!.id;
      const rename = await request(`/api/workspaces/${workspaceId}`, {
        method: 'PATCH',
        headers: { cookie: cookie!, origin: ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({ name: DEMO_WORKSPACE_NAME }),
      });
      expect(rename.status, demo.email).toBe(demo.role === 'Owner' ? 200 : 403);
    }
  });

  it('repairs partially seeded demo data without creating duplicates', async () => {
    await seedDemoData({ db, auth });

    const workspaceResult = await pool.query<{ id: string }>(
      'select id from workspace where slug = $1',
      [DEMO_WORKSPACE_SLUG],
    );
    const workspaceId = workspaceResult.rows[0]!.id;
    const users = await pool.query<{ id: string; email: string }>(
      'select id, email from "user" where email = any($1::text[])',
      [DEMO_EMAILS],
    );
    const userIdByEmail = new Map(users.rows.map((row) => [row.email, row.id]));

    await pool.query('update workspace set name = $1 where id = $2', ['被破坏的空间', workspaceId]);
    await pool.query('update member set role = $1 where workspace_id = $2 and user_id = $3', [
      'Viewer',
      workspaceId,
      userIdByEmail.get('owner@example.com'),
    ]);
    await pool.query('update member set role = $1 where workspace_id = $2 and user_id = $3', [
      'Viewer',
      workspaceId,
      userIdByEmail.get('editor@example.com'),
    ]);
    await pool.query('update account set password = $1 where user_id = $2', [
      'not-a-valid-password-hash',
      userIdByEmail.get('owner@example.com'),
    ]);
    await pool.query('delete from account where user_id = $1', [
      userIdByEmail.get('viewer@example.com'),
    ]);

    await seedDemoData({ db, auth });
    await seedDemoData({ db, auth });

    expect(await demoCounts()).toEqual({
      workspaces: 1,
      users: 3,
      accounts: 3,
      members: 3,
      owners: 1,
    });
    const workspace = await pool.query<{ name: string }>(
      'select name from workspace where slug = $1',
      [DEMO_WORKSPACE_SLUG],
    );
    expect(workspace.rows).toEqual([{ name: DEMO_WORKSPACE_NAME }]);
    expect(await demoMembershipSnapshot()).toEqual([
      { email: 'editor@example.com', name: '李工', role: 'Editor' },
      { email: 'owner@example.com', name: '周站长', role: 'Owner' },
      { email: 'viewer@example.com', name: '王工', role: 'Viewer' },
    ]);

    for (const demo of DEMO_USERS) {
      const { response } = await signIn(demo.email, DEMO_PASSWORD);
      expect(response.status, demo.email).toBe(200);
    }
  });

  it('keeps the sample Workspace active when a demo User already belongs to other Workspaces', async () => {
    await seedDemoData({ db, auth });

    const ownerResult = await pool.query<{ id: string }>('select id from "user" where email = $1', [
      'owner@example.com',
    ]);
    const ownerId = ownerResult.rows[0]!.id;
    await pool.query(
      "insert into workspace (id, name, slug) values ('workspace-extra-test', '其他空间', 'extra-test')",
    );
    await pool.query(
      "insert into member (id, workspace_id, user_id, role) values ('member-extra-test', 'workspace-extra-test', $1, 'Owner')",
      [ownerId],
    );
    // Make the extra membership older than the sample one to simulate a User who
    // signed up before the demo Workspace was seeded.
    await pool.query(
      "update member set created_at = now() - interval '1 day' where id = 'member-extra-test'",
    );
    await pool.query(
      'update member set created_at = now() where workspace_id = (select id from workspace where slug = $1) and user_id = $2',
      [DEMO_WORKSPACE_SLUG, ownerId],
    );

    await seedDemoData({ db, auth });

    const { response, cookie } = await signIn('owner@example.com', DEMO_PASSWORD);
    expect(response.status).toBe(200);
    const me = await request('/api/me', { headers: { cookie: cookie! } });
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({
      workspace: { name: DEMO_WORKSPACE_NAME, slug: DEMO_WORKSPACE_SLUG, role: 'Owner' },
    });

    await pool.query("delete from workspace where id = 'workspace-extra-test'");
  });
});
