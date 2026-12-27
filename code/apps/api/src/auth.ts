import { runWithTransaction } from '@better-auth/core/context';
import { APIError } from '@better-auth/core/error';
import { DEFAULT_WORKSPACE_NAME, roles } from '@iot-scada/shared';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { organization } from 'better-auth/plugins';
import { createAccessControl } from 'better-auth/plugins/access';
import { defaultStatements } from 'better-auth/plugins/organization/access';
import { and, asc, eq } from 'drizzle-orm';
import type { Database } from './db/client';
import * as schema from './db/schema';
import { getAuthSecret, getAuthUrl } from './env';

// Domain Role identifiers are stored verbatim in Better Auth and PostgreSQL:
// Owner / Editor / Viewer. This replaces Better Auth's default
// owner/admin/member set so the database, API payloads and UI all share the
// same canonical vocabulary.
const memberRoles = new Set<string>(roles);
const invitableRoles = new Set<string>(['Editor', 'Viewer']);

function invalidRoleError(message: string): APIError {
  return new APIError('BAD_REQUEST', {
    code: 'INVALID_ROLE',
    message,
  });
}

function assertCanonicalRole(role: string): void {
  if (!memberRoles.has(role)) {
    throw invalidRoleError(`Role must be one of: ${roles.join(', ')}.`);
  }
}

function assertInvitableRole(role: string): void {
  if (!invitableRoles.has(role)) {
    throw invalidRoleError('Invitation role must be one of: Editor, Viewer.');
  }
}

function getTrustedOrigins(baseURL: string): string[] {
  const origins = new Set<string>([baseURL]);
  try {
    const url = new URL(baseURL);
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
      origins.add(`${url.protocol}//${url.hostname}:5173`);
      origins.add(`${url.protocol}//${url.hostname}:4173`);
    }
  } catch {
    // Better Auth validates the URL itself if it is malformed.
  }
  return [...origins];
}

function createOrganizationPlugin(db: Database) {
  const ac = createAccessControl(defaultStatements);
  const ownerRole = ac.newRole({
    organization: ['update', 'delete'],
    member: ['create', 'update', 'delete'],
    invitation: ['create', 'cancel'],
    team: ['create', 'update', 'delete'],
    ac: ['create', 'read', 'update', 'delete'],
  });
  const editorRole = ac.newRole({
    organization: [],
    member: [],
    invitation: [],
    team: [],
    ac: [],
  });
  const viewerRole = ac.newRole({
    organization: [],
    member: [],
    invitation: [],
    team: [],
    ac: [],
  });

  return organization({
    creatorRole: 'Owner',
    ac,
    roles: {
      Owner: ownerRole,
      Editor: editorRole,
      Viewer: viewerRole,
    },
    schema: {
      session: {
        fields: {
          activeOrganizationId: 'activeWorkspaceId',
        },
      },
      organization: {
        modelName: 'workspace',
      },
      member: {
        modelName: 'member',
        fields: {
          organizationId: 'workspaceId',
        },
      },
      invitation: {
        modelName: 'invitation',
        fields: {
          organizationId: 'workspaceId',
        },
      },
    },
    organizationHooks: {
      beforeAddMember: async ({ member }) => {
        assertCanonicalRole(member.role);
        if (member.role === 'Owner') {
          const existingOwner = await db
            .select({ id: schema.member.id })
            .from(schema.member)
            .where(
              and(
                eq(schema.member.workspaceId, member.organizationId),
                eq(schema.member.role, 'Owner'),
              ),
            )
            .limit(1);
          if (existingOwner.length > 0) {
            throw new APIError('BAD_REQUEST', {
              code: 'SINGLE_OWNER_VIOLATION',
              message: 'A Workspace can only have one Owner.',
            });
          }
        }
      },
      beforeUpdateMemberRole: async ({ newRole }) => {
        assertInvitableRole(newRole);
      },
      beforeCreateInvitation: async ({ invitation }) => {
        assertInvitableRole(invitation.role);
      },
    },
  });
}

export function createAuth(db: Database) {
  const baseURL = getAuthUrl();
  return betterAuth({
    baseURL,
    basePath: '/api/auth',
    secret: getAuthSecret(),
    trustedOrigins: getTrustedOrigins(baseURL),
    telemetry: { enabled: false },
    emailAndPassword: {
      enabled: true,
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            if (session.activeOrganizationId) {
              return;
            }
            const [membership] = await db
              .select({ workspaceId: schema.member.workspaceId })
              .from(schema.member)
              .where(eq(schema.member.userId, session.userId))
              .orderBy(asc(schema.member.createdAt))
              .limit(1);
            if (!membership) {
              return;
            }
            return {
              data: {
                activeOrganizationId: membership.workspaceId,
              },
            };
          },
        },
      },
    },
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema,
      transaction: true,
    }),
    plugins: [createOrganizationPlugin(db)],
  });
}

export type Auth = ReturnType<typeof createAuth>;

export interface SignUpEmailInput {
  name: string;
  email: string;
  password: string;
  image?: string;
  callbackURL?: string;
  rememberMe?: boolean;
}

export interface SignUpResult {
  headers: Headers;
  response: {
    token: string | null;
    user: {
      id: string;
      name: string;
      email: string;
      [key: string]: unknown;
    };
  };
  status: number;
}

interface AuthApiResult<T> {
  headers?: Headers;
  response: T;
  status?: number;
}

/**
 * Creates the User, credential account, session, default Workspace and sole
 * Owner membership in one database transaction. Every sign-up path funnels
 * through this function so a User can never exist without their default
 * Workspace.
 */
export async function signUpWithDefaultWorkspace(
  auth: Auth,
  input: SignUpEmailInput,
  request?: Request,
): Promise<SignUpResult> {
  const context = await auth.$context;
  return runWithTransaction(context.adapter, async () => {
    const signUpResult = (await auth.api.signUpEmail({
      body: input,
      request,
      headers: request?.headers,
      asResponse: false,
      returnHeaders: true,
      returnStatus: true,
    })) as AuthApiResult<SignUpResult['response']>;

    const user = signUpResult.response.user;
    const sessionToken = signUpResult.response.token;
    if (!sessionToken) {
      throw new APIError('INTERNAL_SERVER_ERROR', {
        code: 'SESSION_NOT_CREATED',
        message: 'Unable to create a session for the new User.',
      });
    }

    const workspace = (await auth.api.createOrganization({
      body: {
        name: DEFAULT_WORKSPACE_NAME,
        slug: `default-${user.id}`,
        userId: user.id,
      },
      asResponse: false,
    })) as { id: string };

    await context.internalAdapter.updateSession(sessionToken, {
      activeOrganizationId: workspace.id,
    });

    return {
      headers: signUpResult.headers ?? new Headers(),
      response: signUpResult.response,
      status: signUpResult.status ?? 200,
    };
  });
}
