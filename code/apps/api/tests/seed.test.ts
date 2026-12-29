import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { createAuth, type Auth } from '../src/auth';
import { createDb, createPool, type Database } from '../src/db/client';
import { verifyMqttPassword } from '../src/broker/credentials';
import { runMigrations } from '../src/db/migrate';
import { getDemoGatewayPassword } from '../src/env';
import {
  DEMO_PASSWORD,
  DEMO_USERS,
  DEMO_WORKSPACE_NAME,
  DEMO_WORKSPACE_SLUG,
  seedDemoData,
} from '../src/seed';

const ORIGIN = 'http://localhost:3000';
const DEMO_EMAILS = DEMO_USERS.map((user) => user.email);

const WORKSPACE_COLUMNS = ['id', 'name', 'slug', 'logo', 'metadata', 'created_at'] as const;
const USER_COLUMNS = [
  'id',
  'name',
  'email',
  'email_verified',
  'image',
  'created_at',
  'updated_at',
] as const;
const ACCOUNT_COLUMNS = [
  'id',
  'account_id',
  'provider_id',
  'user_id',
  'access_token',
  'refresh_token',
  'id_token',
  'access_token_expires_at',
  'refresh_token_expires_at',
  'scope',
  'password',
  'created_at',
  'updated_at',
] as const;
const SESSION_COLUMNS = [
  'id',
  'expires_at',
  'token',
  'created_at',
  'updated_at',
  'ip_address',
  'user_agent',
  'user_id',
  'active_workspace_id',
] as const;
const MEMBER_COLUMNS = ['id', 'workspace_id', 'user_id', 'role', 'created_at'] as const;
const INVITATION_COLUMNS = [
  'id',
  'workspace_id',
  'email',
  'role',
  'status',
  'inviter_id',
  'expires_at',
  'created_at',
] as const;
const GATEWAY_COLUMNS = [
  'id',
  'workspace_id',
  'name',
  'description',
  'mqtt_username',
  'mqtt_client_id',
  'credential_state',
  'credential_hash',
  'acl_sync_status',
  'is_demo',
  'online',
  'last_seen_at',
  'created_at',
  'updated_at',
] as const;
const DEVICE_COLUMNS = [
  'id',
  'workspace_id',
  'gateway_id',
  'name',
  'key',
  'description',
  'created_at',
  'updated_at',
] as const;
const TAG_COLUMNS = [
  'id',
  'workspace_id',
  'gateway_id',
  'device_id',
  'key',
  'name',
  'data_type',
  'access_mode',
  'unit',
  'min',
  'max',
  'created_at',
  'updated_at',
] as const;

type Row = Record<string, unknown>;

interface SeedTestSnapshot {
  demoWorkspaceIds: string[];
  demoUserIds: string[];
  workspaces: Row[];
  users: Row[];
  accounts: Row[];
  sessions: Row[];
  members: Row[];
  invitations: Row[];
  gateways: Row[];
  devices: Row[];
  tags: Row[];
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

describe('Demo seed (real PostgreSQL)', () => {
  let pool: pg.Pool;
  let db: Database;
  let auth: Auth;
  let app: ReturnType<typeof createApp>;
  let initialSnapshot: SeedTestSnapshot | undefined;
  const createdUserIds = new Set<string>();
  const createdWorkspaceIds = new Set<string>();

  const request = (path: string, init?: RequestInit) => app.request(`${ORIGIN}${path}`, init);

  function placeholders(count: number): string {
    return Array.from({ length: count }, (_, index) => `$${index + 1}`).join(', ');
  }

  async function insertRow(table: string, columns: readonly string[], row: Row): Promise<void> {
    const quotedColumns = columns.map((column) => `"${column}"`).join(', ');
    await pool.query(
      `insert into ${table} (${quotedColumns}) values (${placeholders(columns.length)})`,
      columns.map((column) => row[column]),
    );
  }

  async function upsertWorkspaceRow(row: Row): Promise<void> {
    const quotedColumns = WORKSPACE_COLUMNS.map((column) => `"${column}"`).join(', ');
    const updates = WORKSPACE_COLUMNS.filter((column) => column !== 'id')
      .map((column) => `"${column}" = excluded."${column}"`)
      .join(', ');
    await pool.query(
      `insert into workspace (${quotedColumns}) values (${placeholders(WORKSPACE_COLUMNS.length)})
        on conflict ("id") do update set ${updates}`,
      WORKSPACE_COLUMNS.map((column) => row[column]),
    );
  }

  function columnList(columns: readonly string[]): string {
    return columns.map((column) => `"${column}"`).join(', ');
  }

  async function captureSeedTestSnapshot(): Promise<SeedTestSnapshot> {
    const demoWorkspaces = await pool.query<{ id: string }>(
      'select id from workspace where slug = $1',
      [DEMO_WORKSPACE_SLUG],
    );
    const demoWorkspaceIds = demoWorkspaces.rows.map((row) => row.id);

    const demoUsers = await pool.query<{ id: string }>(
      'select id from "user" where lower(email) = any($1::text[])',
      [DEMO_EMAILS],
    );
    const demoUserIds = demoUsers.rows.map((row) => row.id);

    const demoMemberWorkspaces = await pool.query<{ workspace_id: string }>(
      'select distinct workspace_id from member where user_id = any($1::text[])',
      [demoUserIds],
    );
    const affectedWorkspaceIds = [
      ...new Set([
        ...demoWorkspaceIds,
        ...demoMemberWorkspaces.rows.map((row) => row.workspace_id),
      ]),
    ];

    const [workspaces, users, accounts, sessions, members, invitations, gateways, devices, tags] =
      await Promise.all([
        pool.query(
          `select ${columnList(WORKSPACE_COLUMNS)} from workspace where id = any($1::text[])`,
          [affectedWorkspaceIds],
        ),
        pool.query(`select ${columnList(USER_COLUMNS)} from "user" where id = any($1::text[])`, [
          demoUserIds,
        ]),
        pool.query(
          `select ${columnList(ACCOUNT_COLUMNS)} from account where user_id = any($1::text[])`,
          [demoUserIds],
        ),
        pool.query(
          `select ${columnList(SESSION_COLUMNS)} from session
            where user_id = any($1::text[]) or active_workspace_id = any($2::text[])`,
          [demoUserIds, affectedWorkspaceIds],
        ),
        pool.query(
          `select ${columnList(MEMBER_COLUMNS)} from member
            where workspace_id = any($1::text[]) or user_id = any($2::text[])`,
          [affectedWorkspaceIds, demoUserIds],
        ),
        pool.query(
          `select ${columnList(INVITATION_COLUMNS)} from invitation
            where workspace_id = any($1::text[])
              or inviter_id = any($2::text[])
              or lower(email) = any($3::text[])`,
          [affectedWorkspaceIds, demoUserIds, DEMO_EMAILS],
        ),
        pool.query(
          `select ${columnList(GATEWAY_COLUMNS)} from gateway
            where workspace_id = any($1::text[])`,
          [affectedWorkspaceIds],
        ),
        pool.query(
          `select ${columnList(DEVICE_COLUMNS)} from device
            where workspace_id = any($1::text[])`,
          [affectedWorkspaceIds],
        ),
        pool.query(
          `select ${columnList(TAG_COLUMNS)} from tag
            where workspace_id = any($1::text[])`,
          [affectedWorkspaceIds],
        ),
      ]);

    return {
      demoWorkspaceIds,
      demoUserIds,
      workspaces: workspaces.rows as Row[],
      users: users.rows as Row[],
      accounts: accounts.rows as Row[],
      sessions: sessions.rows as Row[],
      members: members.rows as Row[],
      invitations: invitations.rows as Row[],
      gateways: gateways.rows as Row[],
      devices: devices.rows as Row[],
      tags: tags.rows as Row[],
    };
  }

  /**
   * Removes demo-related and test-created rows without touching non-demo rows,
   * preparing a deterministic clean state before the suite and before restoring
   * the verbatim snapshot captured in `beforeAll`.
   */
  async function clearSeedTestData(snapshot: SeedTestSnapshot): Promise<void> {
    if (createdWorkspaceIds.size > 0) {
      await pool.query('delete from workspace where id = any($1::text[])', [
        [...createdWorkspaceIds],
      ]);
      createdWorkspaceIds.clear();
    }
    if (createdUserIds.size > 0) {
      await pool.query('delete from "user" where id = any($1::text[])', [[...createdUserIds]]);
      createdUserIds.clear();
    }

    await pool.query('delete from workspace where slug = $1 or id = any($2::text[])', [
      DEMO_WORKSPACE_SLUG,
      snapshot.demoWorkspaceIds,
    ]);
    await pool.query(
      'delete from "user" where lower(email) = any($1::text[]) or id = any($2::text[])',
      [DEMO_EMAILS, snapshot.demoUserIds],
    );

    await pool.query('delete from invitation where id = any($1::text[])', [
      snapshot.invitations.map((row) => row.id as string),
    ]);
    await pool.query('delete from member where id = any($1::text[])', [
      snapshot.members.map((row) => row.id as string),
    ]);
    await pool.query('delete from session where id = any($1::text[])', [
      snapshot.sessions.map((row) => row.id as string),
    ]);
    await pool.query('delete from account where id = any($1::text[])', [
      snapshot.accounts.map((row) => row.id as string),
    ]);
  }

  async function restoreSeedTestSnapshot(snapshot: SeedTestSnapshot): Promise<void> {
    for (const row of snapshot.workspaces) {
      await upsertWorkspaceRow(row);
    }
    for (const row of snapshot.users) {
      await insertRow('"user"', USER_COLUMNS, row);
    }
    for (const row of snapshot.accounts) {
      await insertRow('account', ACCOUNT_COLUMNS, row);
    }
    for (const row of snapshot.members) {
      await insertRow('member', MEMBER_COLUMNS, row);
    }
    for (const row of snapshot.invitations) {
      await insertRow('invitation', INVITATION_COLUMNS, row);
    }
    for (const row of snapshot.sessions) {
      await insertRow('session', SESSION_COLUMNS, row);
    }
    for (const row of snapshot.gateways) {
      await insertRow('gateway', GATEWAY_COLUMNS, row);
    }
    for (const row of snapshot.devices) {
      await insertRow('device', DEVICE_COLUMNS, row);
    }
    for (const row of snapshot.tags) {
      await insertRow('tag', TAG_COLUMNS, row);
    }
  }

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

  async function countDemoSessions(): Promise<number> {
    const result = await pool.query<{ count: number }>(
      `select count(*)::int as count
        from session
        where user_id in (select id from "user" where lower(email) = any($1::text[]))`,
      [DEMO_EMAILS],
    );
    return result.rows[0]!.count;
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

  beforeAll(async () => {
    await runMigrations();
    pool = createPool();
    db = createDb(pool);
    auth = createAuth(db);
    app = createApp({ db, auth });

    initialSnapshot = await captureSeedTestSnapshot();
    await clearSeedTestData(initialSnapshot);
  });

  afterAll(async () => {
    if (initialSnapshot) {
      await clearSeedTestData(initialSnapshot);
      await restoreSeedTestSnapshot(initialSnapshot);
    }
    await pool.end();
  });

  it('seeds 城东污水处理站 with exactly Owner, Editor and Viewer demo Members and is idempotent on repeat runs', async () => {
    expect(await countDemoSessions()).toBe(0);

    await seedDemoData({ db, auth });
    expect(await countDemoSessions()).toBe(0);
    const firstCounts = await demoCounts();
    const firstMembers = await demoMembershipSnapshot();

    await seedDemoData({ db, auth });
    await seedDemoData({ db, auth });

    expect(await countDemoSessions()).toBe(0);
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

  it('enforces the single-Owner invariant when a non-demo Member or a swapped demo Member holds Owner', async () => {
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
    const ownerId = userIdByEmail.get('owner@example.com')!;
    const editorId = userIdByEmail.get('editor@example.com')!;

    const tempUserId = `user-${randomUUID()}`;
    const tempEmail = `owner-conflict-${randomUUID()}@example.com`;
    await pool.query('insert into "user" (id, name, email) values ($1, $2, $3)', [
      tempUserId,
      '临时 Owner',
      tempEmail,
    ]);
    createdUserIds.add(tempUserId);

    try {
      await pool.query('update member set role = $1 where workspace_id = $2 and user_id = $3', [
        'Editor',
        workspaceId,
        ownerId,
      ]);
      await pool.query(
        'insert into member (id, workspace_id, user_id, role) values ($1, $2, $3, $4)',
        [`member-${randomUUID()}`, workspaceId, tempUserId, 'Owner'],
      );

      await seedDemoData({ db, auth });
      await seedDemoData({ db, auth });

      const tempMember = await pool.query<{ role: string }>(
        'select role from member where workspace_id = $1 and user_id = $2',
        [workspaceId, tempUserId],
      );
      expect(tempMember.rows).toEqual([{ role: 'Editor' }]);
      const demoRoles = await pool.query<{ email: string; role: string }>(
        `select u.email, m.role
          from member m
          join "user" u on u.id = m.user_id
          where m.workspace_id = $1 and u.email = any($2::text[])
          order by u.email`,
        [workspaceId, DEMO_EMAILS],
      );
      expect(demoRoles.rows).toEqual([
        { email: 'editor@example.com', role: 'Editor' },
        { email: 'owner@example.com', role: 'Owner' },
        { email: 'viewer@example.com', role: 'Viewer' },
      ]);
      const ownerCount = await pool.query<{ count: number }>(
        'select count(*)::int as count from member where workspace_id = $1 and role = $2',
        [workspaceId, 'Owner'],
      );
      expect(ownerCount.rows[0]?.count).toBe(1);
    } finally {
      await pool.query('delete from member where workspace_id = $1 and user_id = $2', [
        workspaceId,
        tempUserId,
      ]);
      await pool.query('delete from "user" where id = $1', [tempUserId]);
      createdUserIds.delete(tempUserId);
    }

    // Swap demo Ownership: Editor becomes Owner while the seeded Owner is demoted.
    await pool.query('update member set role = $1 where workspace_id = $2 and user_id = $3', [
      'Editor',
      workspaceId,
      ownerId,
    ]);
    await pool.query('update member set role = $1 where workspace_id = $2 and user_id = $3', [
      'Owner',
      workspaceId,
      editorId,
    ]);
    await seedDemoData({ db, auth });

    expect(await demoMembershipSnapshot()).toEqual([
      { email: 'editor@example.com', name: '李工', role: 'Editor' },
      { email: 'owner@example.com', name: '周站长', role: 'Owner' },
      { email: 'viewer@example.com', name: '王工', role: 'Viewer' },
    ]);
    expect((await demoCounts()).owners).toBe(1);

    const { response, cookie } = await signIn('owner@example.com', DEMO_PASSWORD);
    expect(response.status).toBe(200);
    const me = await request('/api/me', { headers: { cookie: cookie! } });
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({
      workspace: { name: DEMO_WORKSPACE_NAME, slug: DEMO_WORKSPACE_SLUG, role: 'Owner' },
    });
  });

  it('keeps the sample Workspace active when a demo User already belongs to other Workspaces', async () => {
    await seedDemoData({ db, auth });

    const ownerResult = await pool.query<{ id: string }>('select id from "user" where email = $1', [
      'owner@example.com',
    ]);
    const ownerId = ownerResult.rows[0]!.id;
    const extraWorkspaceId = `workspace-extra-test-${randomUUID()}`;
    const extraMemberId = `member-extra-test-${randomUUID()}`;
    const extraSlug = `extra-test-${randomUUID()}`;
    createdWorkspaceIds.add(extraWorkspaceId);

    await pool.query('insert into workspace (id, name, slug) values ($1, $2, $3)', [
      extraWorkspaceId,
      '其他空间',
      extraSlug,
    ]);
    await pool.query(
      'insert into member (id, workspace_id, user_id, role) values ($1, $2, $3, $4)',
      [extraMemberId, extraWorkspaceId, ownerId, 'Owner'],
    );
    // Make the extra membership older than the sample one to simulate a User who
    // signed up before the demo Workspace was seeded.
    await pool.query("update member set created_at = now() - interval '1 day' where id = $1", [
      extraMemberId,
    ]);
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

    await pool.query('delete from workspace where id = $1', [extraWorkspaceId]);
    createdWorkspaceIds.delete(extraWorkspaceId);
  });

  it('idempotently provisions the demo Gateway, 3 Devices, and 12 typed Tags for 城东污水处理站', async () => {
    await seedDemoData({ db, auth });
    await seedDemoData({ db, auth });

    const wsResult = await pool.query<{ id: string }>('select id from workspace where slug = $1', [
      DEMO_WORKSPACE_SLUG,
    ]);
    const workspaceId = wsResult.rows[0]!.id;

    const gwRows = await pool.query<{
      id: string;
      name: string;
      mqtt_username: string;
      mqtt_client_id: string;
      credential_state: string;
      credential_hash: string | null;
      is_demo: boolean;
    }>(
      `select id, name, mqtt_username, mqtt_client_id, credential_state, credential_hash, is_demo
        from gateway where workspace_id = $1`,
      [workspaceId],
    );
    expect(gwRows.rows).toHaveLength(1);
    const gw = gwRows.rows[0]!;
    expect(gw.id).toBe('gw_cd_main_01');
    expect(gw.mqtt_username).toBe('gw_cd_main_01');
    expect(gw.mqtt_client_id).toBe('gw_cd_main_01');
    expect(gw.is_demo).toBe(true);
    expect(gw.credential_state).toBe('active');
    expect(gw.credential_hash).toBeTruthy();
    expect(verifyMqttPassword(getDemoGatewayPassword(), gw.credential_hash!)).toBe(true);

    const deviceRows = await pool.query<{ id: string; key: string; name: string }>(
      'select id, key, name from device where gateway_id = $1 order by key',
      [gw.id],
    );
    expect(deviceRows.rows.map((d) => ({ key: d.key, name: d.name }))).toEqual([
      { key: 'aeration_basin', name: '生化曝气池' },
      { key: 'effluent_monitor', name: '出水监测口' },
      { key: 'inlet_pump_house', name: '进水提升泵房' },
    ]);

    const tagRows = await pool.query<{
      device_key: string;
      key: string;
      data_type: string;
      access_mode: string;
      unit: string | null;
      min: number | null;
      max: number | null;
    }>(
      `select d.key as device_key, t.key, t.data_type, t.access_mode, t.unit, t.min, t.max
        from tag t
        join device d on d.id = t.device_id
        where t.gateway_id = $1
        order by d.key, t.key`,
      [gw.id],
    );
    expect(tagRows.rows).toHaveLength(12);

    const countByDevice = tagRows.rows.reduce<Record<string, number>>((acc, row) => {
      acc[row.device_key] = (acc[row.device_key] ?? 0) + 1;
      return acc;
    }, {});
    expect(countByDevice).toEqual({
      inlet_pump_house: 4,
      aeration_basin: 5,
      effluent_monitor: 3,
    });

    const tagByKey = new Map(tagRows.rows.map((row) => [row.key, row]));
    expect(tagByKey.get('inlet_pump_run')).toMatchObject({
      device_key: 'inlet_pump_house',
      data_type: 'boolean',
      access_mode: 'rw',
    });
    expect(tagByKey.get('inlet_flow')).toMatchObject({
      device_key: 'inlet_pump_house',
      data_type: 'number',
      access_mode: 'ro',
      unit: 'm³/h',
    });
    expect(tagByKey.get('do_level')).toMatchObject({
      device_key: 'aeration_basin',
      data_type: 'number',
      access_mode: 'ro',
      unit: 'mg/L',
    });
    expect(tagByKey.get('water_temp')).toMatchObject({
      device_key: 'aeration_basin',
      data_type: 'number',
      access_mode: 'ro',
      unit: '°C',
    });
    expect(tagByKey.get('ph_value')).toMatchObject({
      device_key: 'aeration_basin',
      data_type: 'number',
      access_mode: 'ro',
    });
    expect(tagByKey.get('blower_run')).toMatchObject({
      device_key: 'aeration_basin',
      data_type: 'boolean',
      access_mode: 'rw',
    });
    expect(tagByKey.get('blower_freq')).toMatchObject({
      device_key: 'aeration_basin',
      data_type: 'number',
      access_mode: 'rw',
      unit: 'Hz',
      min: 0,
      max: 50,
    });
    const effluentTags = tagRows.rows.filter((row) => row.device_key === 'effluent_monitor');
    expect(effluentTags.every((row) => row.access_mode === 'ro')).toBe(true);
  });

  it('repairs missing or drifted demo Gateway, Devices, and Tags without duplicates', async () => {
    await seedDemoData({ db, auth });

    await pool.query(
      `update gateway set name = '被破坏的网关', is_demo = false, credential_hash = 'invalid', credential_state = 'needs_rotation'
        where id = 'gw_cd_main_01'`,
    );
    await pool.query(
      `update device set name = '被破坏设备' where gateway_id = 'gw_cd_main_01' and key = 'aeration_basin'`,
    );
    await pool.query(
      `update tag set access_mode = 'ro', max = 10 where gateway_id = 'gw_cd_main_01' and key = 'blower_freq'`,
    );
    await pool.query(`delete from tag where gateway_id = 'gw_cd_main_01' and key = 'do_level'`);
    await pool.query(
      `delete from device where gateway_id = 'gw_cd_main_01' and key = 'effluent_monitor'`,
    );

    await seedDemoData({ db, auth });
    await seedDemoData({ db, auth });

    const counts = await pool.query<{ gateways: number; devices: number; tags: number }>(
      `select
        (select count(*)::int from gateway where id = 'gw_cd_main_01') as gateways,
        (select count(*)::int from device where gateway_id = 'gw_cd_main_01') as devices,
        (select count(*)::int from tag where gateway_id = 'gw_cd_main_01') as tags`,
    );
    expect(counts.rows[0]).toEqual({ gateways: 1, devices: 3, tags: 12 });

    const gw = await pool.query<{
      name: string;
      is_demo: boolean;
      credential_state: string;
      credential_hash: string;
    }>('select name, is_demo, credential_state, credential_hash from gateway where id = $1', [
      'gw_cd_main_01',
    ]);
    expect(gw.rows[0]?.is_demo).toBe(true);
    expect(gw.rows[0]?.credential_state).toBe('active');
    expect(gw.rows[0]?.name).not.toBe('被破坏的网关');
    expect(verifyMqttPassword(getDemoGatewayPassword(), gw.rows[0]!.credential_hash)).toBe(true);

    const aeration = await pool.query<{ name: string }>(
      `select name from device where gateway_id = 'gw_cd_main_01' and key = 'aeration_basin'`,
    );
    expect(aeration.rows[0]?.name).toBe('生化曝气池');

    const freq = await pool.query<{ access_mode: string; min: number; max: number }>(
      `select access_mode, min, max from tag where gateway_id = 'gw_cd_main_01' and key = 'blower_freq'`,
    );
    expect(freq.rows[0]).toEqual({ access_mode: 'rw', min: 0, max: 50 });
  });
});
