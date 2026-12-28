import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { Role } from '@iot-scada/shared';
import { and, eq, ne, sql } from 'drizzle-orm';
import { createAuth, type Auth } from './auth';
import { createDb, createPool, type Database } from './db/client';
import * as schema from './db/schema';
import { loadEnv } from './env';

export const DEMO_WORKSPACE_NAME = '城东污水处理站';
export const DEMO_WORKSPACE_SLUG = 'chengdong-wastewater-station';
export const DEMO_PASSWORD = 'DemoPass123!';

export interface DemoUserDefinition {
  readonly name: string;
  readonly email: string;
  readonly role: Role;
}

export const DEMO_USERS = [
  { name: '周站长', email: 'owner@example.com', role: 'Owner' },
  { name: '李工', email: 'editor@example.com', role: 'Editor' },
  { name: '王工', email: 'viewer@example.com', role: 'Viewer' },
] as const satisfies readonly DemoUserDefinition[];

export interface SeedDemoDataDeps {
  db: Database;
  auth: Auth;
}

export interface SeededDemoUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface SeedDemoDataResult {
  workspace: {
    id: string;
    name: string;
    slug: string;
  };
  users: SeededDemoUser[];
}

async function ensureDemoWorkspace(db: Database): Promise<SeedDemoDataResult['workspace']> {
  const [existing] = await db
    .select({
      id: schema.workspace.id,
      name: schema.workspace.name,
      slug: schema.workspace.slug,
    })
    .from(schema.workspace)
    .where(eq(schema.workspace.slug, DEMO_WORKSPACE_SLUG))
    .limit(1);

  if (!existing) {
    const [inserted] = await db
      .insert(schema.workspace)
      .values({
        id: `workspace-${randomUUID()}`,
        name: DEMO_WORKSPACE_NAME,
        slug: DEMO_WORKSPACE_SLUG,
      })
      .onConflictDoNothing()
      .returning({
        id: schema.workspace.id,
        name: schema.workspace.name,
        slug: schema.workspace.slug,
      });
    if (inserted) {
      return inserted;
    }
  }

  const [workspace] = await db
    .select({
      id: schema.workspace.id,
      name: schema.workspace.name,
      slug: schema.workspace.slug,
    })
    .from(schema.workspace)
    .where(eq(schema.workspace.slug, DEMO_WORKSPACE_SLUG))
    .limit(1);
  if (!workspace) {
    throw new Error(`Unable to provision the demo Workspace "${DEMO_WORKSPACE_NAME}".`);
  }
  if (workspace.name !== DEMO_WORKSPACE_NAME) {
    await db
      .update(schema.workspace)
      .set({ name: DEMO_WORKSPACE_NAME })
      .where(eq(schema.workspace.id, workspace.id));
    return { ...workspace, name: DEMO_WORKSPACE_NAME };
  }
  return workspace;
}

type AuthContext = Awaited<Auth['$context']>;

async function verifyPassword(
  context: AuthContext,
  hash: string,
  password: string,
): Promise<boolean> {
  try {
    return await context.password.verify({ hash, password });
  } catch {
    return false;
  }
}

/**
 * Uses Better Auth 1.7.32's non-public `AuthContext` internals
 * (`internalAdapter.findCredentialAccount/linkAccount/updatePassword` and
 * `password.hash/verify`) to repair credential accounts; Better Auth 1.7.32
 * exposes no public API for updating an existing credential account during
 * seeding. Sign-in through the real auth route is covered by
 * `tests/seed.test.ts`; re-verify this coupling when upgrading Better Auth.
 */
async function ensureDemoUser(
  db: Database,
  auth: Auth,
  context: AuthContext,
  definition: DemoUserDefinition,
): Promise<SeededDemoUser> {
  const [existing] = await db
    .select({
      id: schema.user.id,
      name: schema.user.name,
      email: schema.user.email,
    })
    .from(schema.user)
    .where(sql`lower(${schema.user.email}) = ${definition.email}`)
    .limit(1);

  let user: { id: string; name: string; email: string };
  if (!existing) {
    const signUp = await auth.api.signUpEmail({
      body: {
        name: definition.name,
        email: definition.email,
        password: DEMO_PASSWORD,
      },
    });
    if (signUp.token) {
      await db.delete(schema.session).where(eq(schema.session.token, signUp.token));
    }
    user = {
      id: signUp.user.id,
      name: signUp.user.name,
      email: signUp.user.email,
    };
  } else {
    user = existing;
    if (user.name !== definition.name || user.email !== definition.email) {
      await context.internalAdapter.updateUser(user.id, {
        name: definition.name,
        email: definition.email,
      });
      user = { ...user, name: definition.name, email: definition.email };
    }
  }

  const credentialAccount = await context.internalAdapter.findCredentialAccount(user.id);
  if (!credentialAccount) {
    const passwordHash = await context.password.hash(DEMO_PASSWORD);
    await context.internalAdapter.linkAccount({
      userId: user.id,
      providerId: 'credential',
      accountId: user.id,
      password: passwordHash,
    });
  } else if (
    !credentialAccount.password ||
    !(await verifyPassword(context, credentialAccount.password, DEMO_PASSWORD))
  ) {
    const passwordHash = await context.password.hash(DEMO_PASSWORD);
    await context.internalAdapter.updatePassword(user.id, passwordHash);
  }

  return {
    id: user.id,
    name: definition.name,
    email: definition.email,
    role: definition.role,
  };
}

async function ensureDemoMembership(
  db: Database,
  workspaceId: string,
  user: SeededDemoUser,
): Promise<void> {
  const [existing] = await db
    .select({
      id: schema.member.id,
      role: schema.member.role,
      createdAt: schema.member.createdAt,
    })
    .from(schema.member)
    .where(and(eq(schema.member.workspaceId, workspaceId), eq(schema.member.userId, user.id)))
    .limit(1);

  let membershipId: string;
  let membershipCreatedAt: Date;
  if (!existing) {
    membershipId = `member-${randomUUID()}`;
    const [inserted] = await db
      .insert(schema.member)
      .values({
        id: membershipId,
        workspaceId,
        userId: user.id,
        role: user.role,
      })
      .returning({ createdAt: schema.member.createdAt });
    membershipCreatedAt = inserted?.createdAt ?? new Date();
  } else {
    membershipId = existing.id;
    membershipCreatedAt = existing.createdAt;
    if (existing.role !== user.role) {
      await db
        .update(schema.member)
        .set({ role: user.role })
        .where(eq(schema.member.id, existing.id));
    }
  }

  // Better Auth selects the earliest Membership as the active Workspace on
  // sign-in. Keep the demo Workspace membership strictly oldest so demo Users
  // always land in 城东污水处理站 even if they belong to other Workspaces.
  const [earliestOther] = await db
    .select({ createdAt: sql<Date | string | null>`min(${schema.member.createdAt})` })
    .from(schema.member)
    .where(and(eq(schema.member.userId, user.id), ne(schema.member.workspaceId, workspaceId)));
  if (earliestOther?.createdAt) {
    const earliestOtherDate = new Date(earliestOther.createdAt);
    if (membershipCreatedAt.getTime() >= earliestOtherDate.getTime()) {
      await db
        .update(schema.member)
        .set({ createdAt: new Date(earliestOtherDate.getTime() - 1000) })
        .where(eq(schema.member.id, membershipId));
    }
  }
}

/**
 * Idempotently provisions the `城东污水处理站` demo Workspace together with the
 * Owner, Editor, and Viewer demo Users and their Memberships. Re-running
 * repairs missing or drifted demo records without creating duplicates.
 */
export async function seedDemoData({ db, auth }: SeedDemoDataDeps): Promise<SeedDemoDataResult> {
  const context = await auth.$context;
  const workspace = await ensureDemoWorkspace(db);
  const users: SeededDemoUser[] = [];

  for (const definition of DEMO_USERS) {
    users.push(await ensureDemoUser(db, auth, context, definition));
  }

  const owner = users.find((user) => user.role === 'Owner');
  if (!owner) {
    throw new Error('Demo seed must define an Owner.');
  }

  // Keep the single-Owner invariant intact when repairing a Workspace that was
  // previously owned by a different User.
  await db
    .update(schema.member)
    .set({ role: 'Editor' })
    .where(
      and(
        eq(schema.member.workspaceId, workspace.id),
        eq(schema.member.role, 'Owner'),
        ne(schema.member.userId, owner.id),
      ),
    );

  for (const user of users) {
    await ensureDemoMembership(db, workspace.id, user);
  }

  return { workspace, users };
}

async function main(): Promise<void> {
  loadEnv();
  const pool = createPool();
  try {
    const db = createDb(pool);
    const auth = createAuth(db);
    const result = await seedDemoData({ db, auth });
    console.log(
      `Seeded demo Workspace "${result.workspace.name}" (${result.workspace.slug}) with ${result.users.length} demo Users:`,
    );
    for (const user of result.users) {
      console.log(`  - ${user.role}: ${user.email} / ${DEMO_PASSWORD} (${user.name})`);
    }
  } finally {
    await pool.end();
  }
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((error: unknown) => {
    console.error('Database seed failed.', error);
    process.exitCode = 1;
  });
}
