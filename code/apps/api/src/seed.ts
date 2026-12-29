import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { Role } from '@iot-scada/shared';
import { and, eq, ne, sql } from 'drizzle-orm';
import { createAuth, type Auth } from './auth';
import { hashMqttPassword, verifyMqttPassword } from './broker/credentials';
import { createDb, createPool, type Database } from './db/client';
import * as schema from './db/schema';
import { DEMO_DEVICES, DEMO_GATEWAY, DEMO_TAGS } from './demo-topology';
import { getDemoGatewayPassword, loadEnv } from './env';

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
  demoGatewayPassword?: string;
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
  gateway: {
    id: string;
    name: string;
    mqttUsername: string;
    deviceCount: number;
    tagCount: number;
  };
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

async function ensureDemoGateway(
  db: Database,
  workspaceId: string,
  demoGatewayPassword: string,
): Promise<SeedDemoDataResult['gateway']> {
  const [existingGateway] = await db
    .select({
      id: schema.gateway.id,
      workspaceId: schema.gateway.workspaceId,
      name: schema.gateway.name,
      description: schema.gateway.description,
      mqttUsername: schema.gateway.mqttUsername,
      mqttClientId: schema.gateway.mqttClientId,
      credentialState: schema.gateway.credentialState,
      credentialHash: schema.gateway.credentialHash,
      aclSyncStatus: schema.gateway.aclSyncStatus,
      isDemo: schema.gateway.isDemo,
    })
    .from(schema.gateway)
    .where(eq(schema.gateway.id, DEMO_GATEWAY.id))
    .limit(1);

  const now = new Date();
  if (!existingGateway) {
    await db
      .insert(schema.gateway)
      .values({
        id: DEMO_GATEWAY.id,
        workspaceId,
        name: DEMO_GATEWAY.name,
        description: DEMO_GATEWAY.description,
        mqttUsername: DEMO_GATEWAY.mqttUsername,
        mqttClientId: DEMO_GATEWAY.mqttClientId,
        credentialState: 'active',
        credentialHash: hashMqttPassword(demoGatewayPassword),
        aclSyncStatus: 'pending',
        isDemo: true,
        online: false,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();
  } else {
    const hashValid =
      existingGateway.credentialHash !== null &&
      verifyMqttPassword(demoGatewayPassword, existingGateway.credentialHash);
    const needsUpdate =
      existingGateway.workspaceId !== workspaceId ||
      existingGateway.name !== DEMO_GATEWAY.name ||
      existingGateway.description !== DEMO_GATEWAY.description ||
      existingGateway.mqttUsername !== DEMO_GATEWAY.mqttUsername ||
      existingGateway.mqttClientId !== DEMO_GATEWAY.mqttClientId ||
      existingGateway.credentialState !== 'active' ||
      !existingGateway.isDemo ||
      !hashValid;

    if (needsUpdate) {
      await db
        .update(schema.gateway)
        .set({
          workspaceId,
          name: DEMO_GATEWAY.name,
          description: DEMO_GATEWAY.description,
          mqttUsername: DEMO_GATEWAY.mqttUsername,
          mqttClientId: DEMO_GATEWAY.mqttClientId,
          credentialState: 'active',
          credentialHash: hashValid
            ? existingGateway.credentialHash
            : hashMqttPassword(demoGatewayPassword),
          aclSyncStatus:
            !hashValid || existingGateway.workspaceId !== workspaceId
              ? 'pending'
              : existingGateway.aclSyncStatus,
          isDemo: true,
          updatedAt: now,
        })
        .where(eq(schema.gateway.id, DEMO_GATEWAY.id));
    }
  }

  const deviceIdByKey = new Map<string, string>();
  for (const def of DEMO_DEVICES) {
    const [existingDevice] = await db
      .select({
        id: schema.device.id,
        workspaceId: schema.device.workspaceId,
        gatewayId: schema.device.gatewayId,
        name: schema.device.name,
        key: schema.device.key,
        description: schema.device.description,
      })
      .from(schema.device)
      .where(and(eq(schema.device.gatewayId, DEMO_GATEWAY.id), eq(schema.device.key, def.key)))
      .limit(1);

    if (!existingDevice) {
      await db
        .insert(schema.device)
        .values({
          id: def.id,
          workspaceId,
          gatewayId: DEMO_GATEWAY.id,
          key: def.key,
          name: def.name,
          description: def.description,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
      const [inserted] = await db
        .select({ id: schema.device.id })
        .from(schema.device)
        .where(and(eq(schema.device.gatewayId, DEMO_GATEWAY.id), eq(schema.device.key, def.key)))
        .limit(1);
      deviceIdByKey.set(def.key, inserted?.id ?? def.id);
    } else {
      if (
        existingDevice.workspaceId !== workspaceId ||
        existingDevice.name !== def.name ||
        existingDevice.description !== def.description
      ) {
        await db
          .update(schema.device)
          .set({
            workspaceId,
            name: def.name,
            description: def.description,
            updatedAt: now,
          })
          .where(eq(schema.device.id, existingDevice.id));
      }
      deviceIdByKey.set(def.key, existingDevice.id);
    }
  }

  for (const def of DEMO_TAGS) {
    const deviceId = deviceIdByKey.get(def.deviceKey);
    if (!deviceId) {
      throw new Error(`Missing demo Device for key "${def.deviceKey}".`);
    }

    const [existingTag] = await db
      .select({
        id: schema.tag.id,
        workspaceId: schema.tag.workspaceId,
        gatewayId: schema.tag.gatewayId,
        deviceId: schema.tag.deviceId,
        name: schema.tag.name,
        dataType: schema.tag.dataType,
        accessMode: schema.tag.accessMode,
        unit: schema.tag.unit,
        min: schema.tag.min,
        max: schema.tag.max,
      })
      .from(schema.tag)
      .where(and(eq(schema.tag.gatewayId, DEMO_GATEWAY.id), eq(schema.tag.key, def.key)))
      .limit(1);

    if (!existingTag) {
      await db
        .insert(schema.tag)
        .values({
          id: def.id,
          workspaceId,
          gatewayId: DEMO_GATEWAY.id,
          deviceId,
          key: def.key,
          name: def.name,
          dataType: def.dataType,
          accessMode: def.accessMode,
          unit: def.unit,
          min: def.min,
          max: def.max,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
    } else if (
      existingTag.workspaceId !== workspaceId ||
      existingTag.deviceId !== deviceId ||
      existingTag.name !== def.name ||
      existingTag.dataType !== def.dataType ||
      existingTag.accessMode !== def.accessMode ||
      existingTag.unit !== def.unit ||
      existingTag.min !== def.min ||
      existingTag.max !== def.max
    ) {
      await db
        .update(schema.tag)
        .set({
          workspaceId,
          deviceId,
          name: def.name,
          dataType: def.dataType,
          accessMode: def.accessMode,
          unit: def.unit,
          min: def.min,
          max: def.max,
          updatedAt: now,
        })
        .where(eq(schema.tag.id, existingTag.id));
    }
  }

  return {
    id: DEMO_GATEWAY.id,
    name: DEMO_GATEWAY.name,
    mqttUsername: DEMO_GATEWAY.mqttUsername,
    deviceCount: DEMO_DEVICES.length,
    tagCount: DEMO_TAGS.length,
  };
}

/**
 * Idempotently provisions the `城东污水处理站` demo Workspace together with the
 * Owner, Editor, and Viewer demo Users, their Memberships, and the demo Gateway
 * topology (1 Gateway, 3 Devices, 12 Tags). Re-running repairs missing or
 * drifted demo records without creating duplicates.
 */
export async function seedDemoData({
  db,
  auth,
  demoGatewayPassword,
}: SeedDemoDataDeps): Promise<SeedDemoDataResult> {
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

  const gateway = await ensureDemoGateway(
    db,
    workspace.id,
    demoGatewayPassword ?? getDemoGatewayPassword(),
  );

  return { workspace, users, gateway };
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
    console.log(
      `Seeded demo Gateway "${result.gateway.name}" (${result.gateway.mqttUsername}) with ${result.gateway.deviceCount} Devices and ${result.gateway.tagCount} Tags.`,
    );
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
