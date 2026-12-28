import {
  changePasswordSchema,
  roleSchema,
  updateProfileSchema,
  type ChangePasswordResponse,
  type MeResponse,
} from '@iot-scada/shared';
import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Auth } from '../auth';
import type { Database } from '../db/client';
import * as schema from '../db/schema';

export interface MeRouteDependencies {
  db: Database;
  auth: Auth;
}

interface ApiErrorLike {
  statusCode: number;
  body?: unknown;
  headers?: Headers | Record<string, string>;
}

function isApiErrorLike(error: unknown): error is ApiErrorLike {
  return (
    typeof error === 'object' &&
    error !== null &&
    'statusCode' in error &&
    typeof (error as { statusCode?: unknown }).statusCode === 'number' &&
    'body' in error
  );
}

function getApiErrorCode(error: ApiErrorLike): string | undefined {
  const body = error.body;
  if (body && typeof body === 'object' && 'code' in body) {
    const code = (body as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function jsonWithHeaders(body: unknown, status: number, sourceHeaders?: Headers): Response {
  const headers = new Headers();
  if (sourceHeaders) {
    for (const cookie of sourceHeaders.getSetCookie()) {
      headers.append('set-cookie', cookie);
    }
  }
  if (!headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  return new Response(JSON.stringify(body), { status, headers });
}

async function readJsonBody(
  request: Request,
): Promise<{ ok: true; data: unknown } | { ok: false }> {
  try {
    return { ok: true, data: await request.json() };
  } catch {
    return { ok: false };
  }
}

export function createMeRoutes({ db, auth }: MeRouteDependencies) {
  return new Hono()
    .patch('/', async (c) => {
      const session = await auth.api.getSession({ headers: c.req.raw.headers });
      if (!session) {
        return c.json({ error: 'unauthorized' }, 401);
      }

      const parsedBody = await readJsonBody(c.req.raw);
      if (!parsedBody.ok) {
        return c.json({ error: 'invalid_json' }, 400);
      }

      const parsed = updateProfileSchema.safeParse(parsedBody.data);
      if (!parsed.success) {
        return c.json(
          {
            error: 'validation_error',
            message: parsed.error.issues[0]?.message ?? '请求参数无效',
          },
          400,
        );
      }

      try {
        const updateResult = await auth.api.updateUser({
          body: { name: parsed.data.name },
          headers: c.req.raw.headers,
          returnHeaders: true,
        });

        const updatedSession = await auth.api.getSession({ headers: c.req.raw.headers });
        const activeWorkspaceId =
          updatedSession?.session.activeOrganizationId ?? session.session.activeOrganizationId;
        if (!activeWorkspaceId) {
          return c.json({ error: 'workspace_not_found' }, 404);
        }

        const [row] = await db
          .select({
            workspaceId: schema.workspace.id,
            workspaceName: schema.workspace.name,
            workspaceSlug: schema.workspace.slug,
            role: schema.member.role,
          })
          .from(schema.member)
          .innerJoin(schema.workspace, eq(schema.member.workspaceId, schema.workspace.id))
          .where(
            and(
              eq(schema.member.workspaceId, activeWorkspaceId),
              eq(schema.member.userId, session.user.id),
            ),
          )
          .limit(1);

        if (!row) {
          return c.json({ error: 'workspace_not_found' }, 404);
        }

        const user = updatedSession?.user ?? session.user;
        const body: MeResponse = {
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
          },
          workspace: {
            id: row.workspaceId,
            name: row.workspaceName,
            slug: row.workspaceSlug,
            role: roleSchema.parse(row.role),
          },
        };
        return jsonWithHeaders(body, 200, updateResult.headers);
      } catch (error) {
        if (isApiErrorLike(error)) {
          return c.json(
            {
              error: 'profile_update_failed',
              message: '资料保存失败，请稍后重试',
            },
            400,
          );
        }
        console.error('Profile update failed.', error);
        return c.json({ error: 'internal_server_error' }, 500);
      }
    })
    .post('/password', async (c) => {
      const session = await auth.api.getSession({ headers: c.req.raw.headers });
      if (!session) {
        return c.json({ error: 'unauthorized' }, 401);
      }

      const parsedBody = await readJsonBody(c.req.raw);
      if (!parsedBody.ok) {
        return c.json({ error: 'invalid_json' }, 400);
      }

      const parsed = changePasswordSchema.safeParse(parsedBody.data);
      if (!parsed.success) {
        return c.json(
          {
            error: 'validation_error',
            message: parsed.error.issues[0]?.message ?? '请求参数无效',
          },
          400,
        );
      }

      try {
        await auth.api.changePassword({
          body: {
            currentPassword: parsed.data.currentPassword,
            newPassword: parsed.data.newPassword,
            revokeOtherSessions: false,
          },
          headers: c.req.raw.headers,
        });

        const body: ChangePasswordResponse = { status: true };
        return c.json(body, 200);
      } catch (error) {
        if (isApiErrorLike(error)) {
          const code = getApiErrorCode(error);
          if (code === 'INVALID_PASSWORD') {
            return c.json(
              {
                error: 'invalid_current_password',
                message: '当前密码不正确',
              },
              400,
            );
          }
          if (code === 'PASSWORD_TOO_SHORT') {
            return c.json(
              {
                error: 'validation_error',
                message: '新密码至少需要 8 位',
              },
              400,
            );
          }
          return c.json(
            {
              error: 'password_change_failed',
              message: '密码修改失败，请稍后重试',
            },
            400,
          );
        }
        console.error('Password change failed.', error);
        return c.json({ error: 'internal_server_error' }, 500);
      }
    });
}
