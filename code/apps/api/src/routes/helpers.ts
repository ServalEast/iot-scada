import { and, eq } from 'drizzle-orm';
import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { validator } from 'hono/validator';
import type { z } from 'zod';
import type { Auth } from '../auth';
import type { Database } from '../db/client';
import * as schema from '../db/schema';

export type AppSession = NonNullable<Awaited<ReturnType<Auth['api']['getSession']>>>;

export type SessionEnv = {
  Variables: {
    session: AppSession;
  };
};

export function createRequireSession(auth: Auth) {
  return createMiddleware<SessionEnv>(async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) {
      return c.json({ error: 'unauthorized', message: '登录状态已失效，请重新登录' }, 401);
    }
    c.set('session', session);
    await next();
  });
}

export function jsonBody<T extends z.ZodType>(zodSchema: T) {
  return validator('json', (value, c) => {
    const parsed = zodSchema.safeParse(value);
    if (!parsed.success) {
      return c.json(
        {
          error: 'validation_error',
          message: parsed.error.issues[0]?.message ?? '输入内容无效，请检查后重试',
        },
        400,
      );
    }
    return parsed.data as z.infer<T>;
  });
}

export async function resolveMembership(
  db: Database,
  workspaceId: string,
  userId: string,
): Promise<{ kind: 'ok'; role: string } | { kind: 'workspace_not_found' } | { kind: 'forbidden' }> {
  const [ws] = await db
    .select({ id: schema.workspace.id })
    .from(schema.workspace)
    .where(eq(schema.workspace.id, workspaceId))
    .limit(1);
  if (!ws) {
    return { kind: 'workspace_not_found' };
  }

  const [membership] = await db
    .select({ role: schema.member.role })
    .from(schema.member)
    .where(and(eq(schema.member.workspaceId, workspaceId), eq(schema.member.userId, userId)))
    .limit(1);
  if (!membership) {
    return { kind: 'forbidden' };
  }

  return { kind: 'ok', role: membership.role };
}

export function membershipError(c: Context, kind: 'workspace_not_found' | 'forbidden') {
  return kind === 'workspace_not_found'
    ? c.json({ error: 'workspace_not_found', message: 'Workspace 不存在或已被删除' }, 404)
    : c.json({ error: 'forbidden', message: '无权访问此 Workspace' }, 403);
}
