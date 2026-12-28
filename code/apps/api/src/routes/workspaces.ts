import { randomUUID } from 'node:crypto';
import {
  createWorkspaceSchema,
  roleSchema,
  transferWorkspaceOwnershipSchema,
  updateWorkspaceSchema,
  type DeleteWorkspaceResponse,
  type WorkspaceListResponse,
  type WorkspaceMembersResponse,
  type WorkspaceResponse,
  type WorkspaceSummary,
} from '@iot-scada/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { validator } from 'hono/validator';
import type { z } from 'zod';
import type { Auth } from '../auth';
import type { Database } from '../db/client';
import * as schema from '../db/schema';

export interface WorkspaceRouteDependencies {
  db: Database;
  auth: Auth;
}

type AppSession = NonNullable<Awaited<ReturnType<Auth['api']['getSession']>>>;

type WorkspaceEnv = {
  Variables: {
    session: AppSession;
  };
};

interface ResolvedMembership {
  workspace: {
    id: string;
    name: string;
    slug: string;
  };
  role: string;
}

async function resolveMembership(
  db: Database,
  workspaceId: string,
  userId: string,
): Promise<
  | { kind: 'ok'; membership: ResolvedMembership }
  | { kind: 'workspace_not_found' }
  | { kind: 'forbidden' }
> {
  const [workspaceRow] = await db
    .select({
      id: schema.workspace.id,
      name: schema.workspace.name,
      slug: schema.workspace.slug,
    })
    .from(schema.workspace)
    .where(eq(schema.workspace.id, workspaceId))
    .limit(1);
  if (!workspaceRow) {
    return { kind: 'workspace_not_found' };
  }

  const [membershipRow] = await db
    .select({ role: schema.member.role })
    .from(schema.member)
    .where(and(eq(schema.member.workspaceId, workspaceId), eq(schema.member.userId, userId)))
    .limit(1);
  if (!membershipRow) {
    return { kind: 'forbidden' };
  }

  return {
    kind: 'ok',
    membership: { workspace: workspaceRow, role: membershipRow.role },
  };
}

function toWorkspaceSummary(
  workspace: ResolvedMembership['workspace'],
  role: string,
): WorkspaceSummary {
  return {
    id: workspace.id,
    name: workspace.name,
    slug: workspace.slug,
    role: roleSchema.parse(role),
  };
}

function jsonBody<T extends z.ZodType>(schema: T) {
  return validator('json', (value, c) => {
    const parsed = schema.safeParse(value);
    if (!parsed.success) {
      return c.json({ error: 'invalid_request' }, 400);
    }
    return parsed.data as z.infer<T>;
  });
}

export function createWorkspaceRoutes({ db, auth }: WorkspaceRouteDependencies) {
  const requireSession = createMiddleware<WorkspaceEnv>(async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) {
      return c.json({ error: 'unauthorized' }, 401);
    }
    c.set('session', session);
    await next();
  });

  const requireOwner = createMiddleware<WorkspaceEnv>(async (c, next) => {
    const session = c.get('session');
    const workspaceId = c.req.param('id');
    if (!workspaceId) {
      return c.json({ error: 'workspace_not_found' }, 404);
    }
    const resolved = await resolveMembership(db, workspaceId, session.user.id);
    if (resolved.kind === 'workspace_not_found') {
      return c.json({ error: 'workspace_not_found' }, 404);
    }
    if (resolved.kind === 'forbidden' || resolved.membership.role !== 'Owner') {
      return c.json({ error: 'forbidden' }, 403);
    }
    await next();
  });

  return new Hono<WorkspaceEnv>()
    .use('*', requireSession)
    .get('/', async (c) => {
      const session = c.get('session');

      const rows = await db
        .select({
          id: schema.workspace.id,
          name: schema.workspace.name,
          slug: schema.workspace.slug,
          role: schema.member.role,
        })
        .from(schema.member)
        .innerJoin(schema.workspace, eq(schema.member.workspaceId, schema.workspace.id))
        .where(eq(schema.member.userId, session.user.id))
        .orderBy(asc(schema.member.createdAt), asc(schema.workspace.createdAt));

      const body: WorkspaceListResponse = {
        workspaces: rows.map((row) => ({
          id: row.id,
          name: row.name,
          slug: row.slug,
          role: roleSchema.parse(row.role),
        })),
      };
      return c.json(body, 200);
    })
    .post('/', jsonBody(createWorkspaceSchema), async (c) => {
      const session = c.get('session');
      const input = c.req.valid('json');

      const workspaceId = `workspace-${randomUUID()}`;
      const memberId = `member-${randomUUID()}`;
      const slug = `workspace-${randomUUID()}`;

      try {
        await db.transaction(async (tx) => {
          await tx.insert(schema.workspace).values({
            id: workspaceId,
            name: input.name,
            slug,
          });
          await tx.insert(schema.member).values({
            id: memberId,
            workspaceId,
            userId: session.user.id,
            role: 'Owner',
          });
          await tx
            .update(schema.session)
            .set({ activeWorkspaceId: workspaceId })
            .where(eq(schema.session.id, session.session.id));
        });
      } catch (error) {
        console.error('Failed to create Workspace.', error);
        return c.json({ error: 'internal_server_error' }, 500);
      }

      const body: WorkspaceResponse = {
        workspace: {
          id: workspaceId,
          name: input.name,
          slug,
          role: 'Owner',
        },
      };
      return c.json(body, 201);
    })
    .get('/:id/members', async (c) => {
      const session = c.get('session');
      const workspaceId = c.req.param('id');
      const resolved = await resolveMembership(db, workspaceId, session.user.id);
      if (resolved.kind !== 'ok') {
        return resolved.kind === 'workspace_not_found'
          ? c.json({ error: 'workspace_not_found' }, 404)
          : c.json({ error: 'forbidden' }, 403);
      }

      const rows = await db
        .select({
          id: schema.member.id,
          userId: schema.member.userId,
          name: schema.user.name,
          email: schema.user.email,
          role: schema.member.role,
        })
        .from(schema.member)
        .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
        .where(eq(schema.member.workspaceId, workspaceId))
        .orderBy(
          sql`case when ${schema.member.role} = 'Owner' then 0 when ${schema.member.role} = 'Editor' then 1 else 2 end`,
          asc(schema.member.createdAt),
          asc(schema.member.id),
        );

      const body: WorkspaceMembersResponse = {
        members: rows.map((row) => ({
          id: row.id,
          userId: row.userId,
          name: row.name,
          email: row.email,
          role: roleSchema.parse(row.role),
        })),
      };
      return c.json(body, 200);
    })
    .post('/:id/activate', async (c) => {
      const session = c.get('session');
      const workspaceId = c.req.param('id');
      const resolved = await resolveMembership(db, workspaceId, session.user.id);
      if (resolved.kind !== 'ok') {
        return resolved.kind === 'workspace_not_found'
          ? c.json({ error: 'workspace_not_found' }, 404)
          : c.json({ error: 'forbidden' }, 403);
      }

      await db
        .update(schema.session)
        .set({ activeWorkspaceId: workspaceId })
        .where(eq(schema.session.id, session.session.id));

      const body: WorkspaceResponse = {
        workspace: toWorkspaceSummary(resolved.membership.workspace, resolved.membership.role),
      };
      return c.json(body, 200);
    })
    .patch('/:id', requireOwner, jsonBody(updateWorkspaceSchema), async (c) => {
      const workspaceId = c.req.param('id');
      const input = c.req.valid('json');
      const [updated] = await db
        .update(schema.workspace)
        .set({ name: input.name })
        .where(eq(schema.workspace.id, workspaceId))
        .returning({
          id: schema.workspace.id,
          name: schema.workspace.name,
          slug: schema.workspace.slug,
        });
      if (!updated) {
        return c.json({ error: 'workspace_not_found' }, 404);
      }

      const body: WorkspaceResponse = {
        workspace: {
          id: updated.id,
          name: updated.name,
          slug: updated.slug,
          role: 'Owner',
        },
      };
      return c.json(body, 200);
    })
    .post('/:id/transfer', requireOwner, jsonBody(transferWorkspaceOwnershipSchema), async (c) => {
      const session = c.get('session');
      const workspaceId = c.req.param('id');
      const input = c.req.valid('json');

      try {
        const outcome = await db.transaction(async (tx) => {
          const [lockedWorkspace] = await tx
            .select({
              id: schema.workspace.id,
              name: schema.workspace.name,
              slug: schema.workspace.slug,
            })
            .from(schema.workspace)
            .where(eq(schema.workspace.id, workspaceId))
            .for('update');
          if (!lockedWorkspace) {
            return { kind: 'workspace_not_found' } as const;
          }

          const [actorMember] = await tx
            .select({ id: schema.member.id, role: schema.member.role })
            .from(schema.member)
            .where(
              and(
                eq(schema.member.workspaceId, workspaceId),
                eq(schema.member.userId, session.user.id),
              ),
            )
            .for('update');
          if (!actorMember || actorMember.role !== 'Owner') {
            return { kind: 'forbidden' } as const;
          }

          const [targetMember] = await tx
            .select({
              id: schema.member.id,
              userId: schema.member.userId,
              role: schema.member.role,
            })
            .from(schema.member)
            .where(
              and(
                eq(schema.member.id, input.newOwnerMemberId),
                eq(schema.member.workspaceId, workspaceId),
              ),
            )
            .for('update');
          if (!targetMember) {
            return { kind: 'member_not_found' } as const;
          }
          if (targetMember.userId === session.user.id) {
            return { kind: 'cannot_transfer_to_self' } as const;
          }
          if (targetMember.role === 'Owner') {
            return { kind: 'already_owner' } as const;
          }
          if (input.confirmationName !== lockedWorkspace.name) {
            return { kind: 'name_confirmation_mismatch' } as const;
          }

          // Demote the current Owner first so the partial unique index
          // (one Owner per Workspace) is never violated mid-transaction.
          await tx
            .update(schema.member)
            .set({ role: 'Editor' })
            .where(eq(schema.member.id, actorMember.id));
          await tx
            .update(schema.member)
            .set({ role: 'Owner' })
            .where(eq(schema.member.id, targetMember.id));

          return { kind: 'ok', workspace: lockedWorkspace } as const;
        });

        switch (outcome.kind) {
          case 'workspace_not_found':
            return c.json({ error: 'workspace_not_found' }, 404);
          case 'forbidden':
            return c.json({ error: 'forbidden' }, 403);
          case 'member_not_found':
            return c.json({ error: 'member_not_found' }, 404);
          case 'cannot_transfer_to_self':
            return c.json({ error: 'cannot_transfer_to_self' }, 400);
          case 'already_owner':
            return c.json({ error: 'already_owner' }, 400);
          case 'name_confirmation_mismatch':
            return c.json({ error: 'name_confirmation_mismatch' }, 400);
          case 'ok': {
            const body: WorkspaceResponse = {
              workspace: {
                id: outcome.workspace.id,
                name: outcome.workspace.name,
                slug: outcome.workspace.slug,
                role: 'Editor',
              },
            };
            return c.json(body, 200);
          }
        }
      } catch (error) {
        console.error('Failed to transfer Workspace ownership.', error);
        return c.json({ error: 'internal_server_error' }, 500);
      }
    })
    .delete('/:id', requireOwner, async (c) => {
      const session = c.get('session');
      const workspaceId = c.req.param('id');

      try {
        const outcome = await db.transaction(async (tx) => {
          const [lockedWorkspace] = await tx
            .select({ id: schema.workspace.id })
            .from(schema.workspace)
            .where(eq(schema.workspace.id, workspaceId))
            .for('update');
          if (!lockedWorkspace) {
            return { kind: 'workspace_not_found' } as const;
          }

          const [actorMember] = await tx
            .select({ role: schema.member.role })
            .from(schema.member)
            .where(
              and(
                eq(schema.member.workspaceId, workspaceId),
                eq(schema.member.userId, session.user.id),
              ),
            )
            .for('update');
          if (!actorMember || actorMember.role !== 'Owner') {
            return { kind: 'forbidden' } as const;
          }

          const affectedSessions = await tx
            .select({ id: schema.session.id, userId: schema.session.userId })
            .from(schema.session)
            .where(eq(schema.session.activeWorkspaceId, workspaceId));

          await tx.delete(schema.workspace).where(eq(schema.workspace.id, workspaceId));

          for (const affected of affectedSessions) {
            const [nextMembership] = await tx
              .select({ workspaceId: schema.member.workspaceId })
              .from(schema.member)
              .where(eq(schema.member.userId, affected.userId))
              .orderBy(asc(schema.member.createdAt), asc(schema.member.id))
              .limit(1);
            await tx
              .update(schema.session)
              .set({ activeWorkspaceId: nextMembership?.workspaceId ?? null })
              .where(eq(schema.session.id, affected.id));
          }

          return { kind: 'ok' } as const;
        });

        if (outcome.kind === 'workspace_not_found') {
          return c.json({ error: 'workspace_not_found' }, 404);
        }
        if (outcome.kind === 'forbidden') {
          return c.json({ error: 'forbidden' }, 403);
        }

        const body: DeleteWorkspaceResponse = { success: true };
        return c.json(body, 200);
      } catch (error) {
        console.error('Failed to delete Workspace.', error);
        return c.json({ error: 'internal_server_error' }, 500);
      }
    });
}
