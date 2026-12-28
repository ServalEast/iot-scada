import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

describe('Profile API (real PostgreSQL)', () => {
  let pool: pg.Pool;
  let app: ReturnType<typeof createApp>;
  const createdUserIds: string[] = [];

  const request = (path: string, init?: RequestInit) => app.request(`${ORIGIN}${path}`, init);

  async function signUp(payload: { name: string; email: string; password: string }) {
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

  function patchMe(cookie: string, body: unknown) {
    return request('/api/me', {
      method: 'PATCH',
      headers: { cookie, origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  function postPassword(cookie: string, body: unknown) {
    return request('/api/me/password', {
      method: 'POST',
      headers: { cookie, origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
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

  it('returns 401 for profile and password endpoints without an authenticated session', async () => {
    const patchResponse = await request('/api/me', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '新昵称' }),
    });
    expect(patchResponse.status).toBe(401);
    expect(await patchResponse.json()).toEqual({ error: 'unauthorized' });

    const passwordResponse = await request('/api/me/password', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        currentPassword: DEFAULT_PASSWORD,
        newPassword: 'NewPassw0rd!',
      }),
    });
    expect(passwordResponse.status).toBe(401);
    expect(await passwordResponse.json()).toEqual({ error: 'unauthorized' });
  });

  it('updates the display name, persists it, and returns the refreshed /api/me payload', async () => {
    const owner = await signedUpOwner('老张', 'profile-name');

    const response = await patchMe(owner.cookie, { name: '张工程师' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      user: { id: owner.user.id, name: '张工程师', email: owner.email },
      workspace: {
        id: owner.workspace.id,
        name: '默认 Workspace',
        slug: owner.workspace.slug,
        role: 'Owner',
      },
    });

    const userRow = await pool.query<{ name: string; email: string }>(
      'select name, email from "user" where id = $1',
      [owner.user.id],
    );
    expect(userRow.rows).toEqual([{ name: '张工程师', email: owner.email }]);

    const meResponse = await request('/api/me', { headers: { cookie: owner.cookie } });
    expect(meResponse.status).toBe(200);
    const meBody = (await meResponse.json()) as {
      user: { id: string; name: string; email: string };
    };
    expect(meBody.user).toEqual({ id: owner.user.id, name: '张工程师', email: owner.email });
  });

  it('validates the display name and keeps the email read-only', async () => {
    const owner = await signedUpOwner('校验用户', 'profile-validate');

    const emptyResponse = await patchMe(owner.cookie, { name: '   ' });
    expect(emptyResponse.status).toBe(400);
    expect(await emptyResponse.json()).toEqual({
      error: 'validation_error',
      message: '请输入昵称',
    });

    const malformedResponse = await request('/api/me', {
      method: 'PATCH',
      headers: { cookie: owner.cookie, origin: ORIGIN, 'content-type': 'application/json' },
      body: '{not-json',
    });
    expect(malformedResponse.status).toBe(400);
    expect(await malformedResponse.json()).toEqual({ error: 'invalid_json' });

    const emailAttempt = await patchMe(owner.cookie, {
      name: '只改昵称',
      email: 'attacker@example.com',
    });
    expect(emailAttempt.status).toBe(200);
    const emailBody = (await emailAttempt.json()) as {
      user: { name: string; email: string };
    };
    expect(emailBody.user).toMatchObject({ name: '只改昵称', email: owner.email });

    const userRow = await pool.query<{ name: string; email: string }>(
      'select name, email from "user" where id = $1',
      [owner.user.id],
    );
    expect(userRow.rows).toEqual([{ name: '只改昵称', email: owner.email }]);
  });

  it('rejects password changes with a wrong current password or invalid new password', async () => {
    const owner = await signedUpOwner('密码校验', 'password-validate');
    const passwordBefore = await pool.query<{ password: string }>(
      'select password from account where user_id = $1 and provider_id = $2',
      [owner.user.id, 'credential'],
    );

    const wrongCurrent = await postPassword(owner.cookie, {
      currentPassword: 'WrongPass1!',
      newPassword: 'NewPassw0rd!',
    });
    expect(wrongCurrent.status).toBe(400);
    expect(await wrongCurrent.json()).toEqual({
      error: 'invalid_current_password',
      message: '当前密码不正确',
    });

    const tooShort = await postPassword(owner.cookie, {
      currentPassword: DEFAULT_PASSWORD,
      newPassword: 'short',
    });
    expect(tooShort.status).toBe(400);
    expect(await tooShort.json()).toEqual({
      error: 'validation_error',
      message: '新密码至少需要 8 位',
    });

    const missingCurrent = await postPassword(owner.cookie, {
      newPassword: 'NewPassw0rd!',
    });
    expect(missingCurrent.status).toBe(400);
    expect(await missingCurrent.json()).toEqual({
      error: 'validation_error',
      message: '请输入当前密码',
    });

    const malformed = await request('/api/me/password', {
      method: 'POST',
      headers: { cookie: owner.cookie, origin: ORIGIN, 'content-type': 'application/json' },
      body: '{not-json',
    });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({ error: 'invalid_json' });

    const passwordAfter = await pool.query<{ password: string }>(
      'select password from account where user_id = $1 and provider_id = $2',
      [owner.user.id, 'credential'],
    );
    expect(passwordAfter.rows).toEqual(passwordBefore.rows);

    const oldSignIn = await request('/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: owner.email, password: DEFAULT_PASSWORD }),
    });
    expect(oldSignIn.status).toBe(200);
  });

  it('changes the password and allows signing in with the new password while rejecting the old one', async () => {
    const owner = await signedUpOwner('改密成功', 'password-change');
    const newPassword = 'NewPassw0rd!';

    const change = await postPassword(owner.cookie, {
      currentPassword: DEFAULT_PASSWORD,
      newPassword,
    });
    expect(change.status).toBe(200);
    expect(await change.json()).toEqual({ status: true });

    const meResponse = await request('/api/me', { headers: { cookie: owner.cookie } });
    expect(meResponse.status).toBe(200);

    const oldSignIn = await request('/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: owner.email, password: DEFAULT_PASSWORD }),
    });
    expect(oldSignIn.status).toBe(401);

    const newSignIn = await request('/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: owner.email, password: newPassword }),
    });
    expect(newSignIn.status).toBe(200);
  });
});
