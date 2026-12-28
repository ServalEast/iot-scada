import { randomBytes, randomUUID } from 'node:crypto';
import {
  createInvitationSchema,
  INVITATION_TTL_DAYS,
  invitableRoleSchema,
  roleSchema,
  updateMemberRoleSchema,
  type ApiErrorBody,
  type InvitationDetail,
  type MemberSummary,
  type WorkspaceSummary,
} from '@iot-scada/shared';
import { and, asc, eq, gt, ne, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { validator } from 'hono/validator';
import type { Auth } from '../auth';
import type { Database } from '../db/client';
import * as schema from '../db/schema';

const DAY_MS = 86_400_000;

export interface MemberRouteDependencies {
  db: Database;
  auth: Auth;
}

type ErrorStatus = 400 | 401 | 403 | 404 | 410 | 500;

function errorBody(error: string, message: string): ApiErrorBody {
  return { error, message };
}

function jsonError(c: Context, status: ErrorStatus, error: string, message: string) {
  return c.json(errorBody(error, message), status);
}

function unauthenticated(c: Context) {
  return jsonError(c, 401, 'unauthorized', 'Authentication is required.');
}

function forbidden(c: Context) {
  return jsonError(c, 403, 'forbidden', 'You do not have permission to perform this action.');
}

function validationError(c: Context, message: string) {
  return jsonError(c, 400, 'validation_error', message);
}

export function createMembersRoutes({ db, auth }: MemberRouteDependencies) {
  const getSession = async (c: Context) => auth.api.getSession({ headers: c.req.raw.headers });

  const requireOwner = async (c: Context, workspaceId: string, userId: string) => {
    const [membership] = await db
      .select({ role: schema.member.role })
      .from(schema.member)
      .where(and(eq(schema.member.workspaceId, workspaceId), eq(schema.member.userId, userId)))
      .limit(1);
    if (!membership) {
      return { ok: false as const, response: forbidden(c) };
    }
    if (membership.role !== 'Owner') {
      return { ok: false as const, response: forbidden(c) };
    }
    return { ok: true as const };
  };

  return new Hono()
    .get('/workspaces/:id/members', async (c) => {
      const session = await getSession(c);
      if (!session) {
        return unauthenticated(c);
      }
      const workspaceId = c.req.param('id');
      const [membership] = await db
        .select({ id: schema.member.id })
        .from(schema.member)
        .where(
          and(
            eq(schema.member.workspaceId, workspaceId),
            eq(schema.member.userId, session.user.id),
          ),
        )
        .limit(1);
      if (!membership) {
        return forbidden(c);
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

      const members: MemberSummary[] = rows.map((row) => ({
        id: row.id,
        userId: row.userId,
        name: row.name,
        email: row.email,
        role: roleSchema.parse(row.role),
      }));
      return c.json({ members }, 200);
    })
    .patch(
      '/workspaces/:id/members/:memberId',
      validator('json', (value, c) => {
        const parsed = updateMemberRoleSchema.safeParse(value);
        if (!parsed.success) {
          return validationError(
            c,
            parsed.error.issues[0]?.message ?? 'Role must be Editor or Viewer.',
          );
        }
        return parsed.data;
      }),
      async (c) => {
        const session = await getSession(c);
        if (!session) {
          return unauthenticated(c);
        }
        const workspaceId = c.req.param('id');
        const ownerCheck = await requireOwner(c, workspaceId, session.user.id);
        if (!ownerCheck.ok) {
          return ownerCheck.response;
        }
        const parsed = c.req.valid('json');

        const [target] = await db
          .select({
            id: schema.member.id,
            userId: schema.member.userId,
            name: schema.user.name,
            email: schema.user.email,
            role: schema.member.role,
          })
          .from(schema.member)
          .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
          .where(
            and(
              eq(schema.member.id, c.req.param('memberId')),
              eq(schema.member.workspaceId, workspaceId),
            ),
          )
          .limit(1);
        if (!target) {
          return jsonError(c, 404, 'member_not_found', 'Member was not found in this Workspace.');
        }
        if (target.role === 'Owner') {
          return jsonError(
            c,
            400,
            'owner_role_locked',
            'The Owner Role cannot be changed directly. Transfer ownership instead.',
          );
        }

        await db
          .update(schema.member)
          .set({ role: parsed.role })
          .where(eq(schema.member.id, target.id));

        const member: MemberSummary = {
          id: target.id,
          userId: target.userId,
          name: target.name,
          email: target.email,
          role: parsed.role,
        };
        return c.json({ member }, 200);
      },
    )
    .delete('/workspaces/:id/members/:memberId', async (c) => {
      const session = await getSession(c);
      if (!session) {
        return unauthenticated(c);
      }
      const workspaceId = c.req.param('id');
      const ownerCheck = await requireOwner(c, workspaceId, session.user.id);
      if (!ownerCheck.ok) {
        return ownerCheck.response;
      }

      const [target] = await db
        .select({
          id: schema.member.id,
          userId: schema.member.userId,
          role: schema.member.role,
        })
        .from(schema.member)
        .where(
          and(
            eq(schema.member.id, c.req.param('memberId')),
            eq(schema.member.workspaceId, workspaceId),
          ),
        )
        .limit(1);
      if (!target) {
        return jsonError(c, 404, 'member_not_found', 'Member was not found in this Workspace.');
      }
      if (target.role === 'Owner') {
        return jsonError(
          c,
          400,
          'owner_cannot_be_removed',
          'The Owner cannot be removed from the Workspace.',
        );
      }

      await db.transaction(async (tx) => {
        await tx.delete(schema.member).where(eq(schema.member.id, target.id));
        const [nextMembership] = await tx
          .select({ workspaceId: schema.member.workspaceId })
          .from(schema.member)
          .where(
            and(
              eq(schema.member.userId, target.userId),
              ne(schema.member.workspaceId, workspaceId),
            ),
          )
          .orderBy(asc(schema.member.createdAt), asc(schema.member.id))
          .limit(1);
        await tx
          .update(schema.session)
          .set({
            activeWorkspaceId: nextMembership?.workspaceId ?? null,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(schema.session.userId, target.userId),
              eq(schema.session.activeWorkspaceId, workspaceId),
            ),
          );
      });

      return c.json({ success: true as const }, 200);
    })
    .post('/workspaces/:id/leave', async (c) => {
      const session = await getSession(c);
      if (!session) {
        return unauthenticated(c);
      }
      const workspaceId = c.req.param('id');
      const [membership] = await db
        .select({ id: schema.member.id, role: schema.member.role })
        .from(schema.member)
        .where(
          and(
            eq(schema.member.workspaceId, workspaceId),
            eq(schema.member.userId, session.user.id),
          ),
        )
        .limit(1);
      if (!membership) {
        return forbidden(c);
      }
      if (membership.role === 'Owner') {
        return jsonError(
          c,
          400,
          'owner_cannot_leave',
          'The sole Owner cannot leave the Workspace.',
        );
      }

      await db.transaction(async (tx) => {
        await tx.delete(schema.member).where(eq(schema.member.id, membership.id));
        const [nextMembership] = await tx
          .select({ workspaceId: schema.member.workspaceId })
          .from(schema.member)
          .where(
            and(
              eq(schema.member.userId, session.user.id),
              ne(schema.member.workspaceId, workspaceId),
            ),
          )
          .orderBy(asc(schema.member.createdAt), asc(schema.member.id))
          .limit(1);
        await tx
          .update(schema.session)
          .set({
            activeWorkspaceId: nextMembership?.workspaceId ?? null,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(schema.session.userId, session.user.id),
              eq(schema.session.activeWorkspaceId, workspaceId),
            ),
          );
      });

      return c.json({ success: true as const }, 200);
    })
    .get('/workspaces/:id/invitations', async (c) => {
      const session = await getSession(c);
      if (!session) {
        return unauthenticated(c);
      }
      const workspaceId = c.req.param('id');
      const ownerCheck = await requireOwner(c, workspaceId, session.user.id);
      if (!ownerCheck.ok) {
        return ownerCheck.response;
      }

      const rows = await db
        .select({
          id: schema.invitation.id,
          role: schema.invitation.role,
          expiresAt: schema.invitation.expiresAt,
          createdAt: schema.invitation.createdAt,
          inviterName: schema.user.name,
        })
        .from(schema.invitation)
        .innerJoin(schema.user, eq(schema.invitation.inviterId, schema.user.id))
        .where(
          and(
            eq(schema.invitation.workspaceId, workspaceId),
            eq(schema.invitation.status, 'pending'),
            gt(schema.invitation.expiresAt, sql`now()`),
          ),
        )
        .orderBy(sql`${schema.invitation.createdAt} desc`, sql`${schema.invitation.id} desc`);

      const invitations = rows.map((row) => ({
        id: row.id,
        role: invitableRoleSchema.parse(row.role),
        expiresAt: row.expiresAt.toISOString(),
        createdAt: row.createdAt.toISOString(),
        inviterName: row.inviterName,
      }));
      return c.json({ invitations }, 200);
    })
    .post(
      '/workspaces/:id/invitations',
      validator('json', (value, c) => {
        const parsed = createInvitationSchema.safeParse(value);
        if (!parsed.success) {
          return validationError(
            c,
            parsed.error.issues[0]?.message ?? 'Invitation Role must be Editor or Viewer.',
          );
        }
        return parsed.data;
      }),
      async (c) => {
        const session = await getSession(c);
        if (!session) {
          return unauthenticated(c);
        }
        const workspaceId = c.req.param('id');
        const ownerCheck = await requireOwner(c, workspaceId, session.user.id);
        if (!ownerCheck.ok) {
          return ownerCheck.response;
        }
        const parsed = c.req.valid('json');

        const token = randomBytes(24).toString('base64url');
        const now = new Date();
        const expiresAt = new Date(now.getTime() + INVITATION_TTL_DAYS * DAY_MS);
        const email = `invite-${token}@invites.iot-scada.invalid`;
        await db.insert(schema.invitation).values({
          id: token,
          workspaceId,
          email,
          role: parsed.role,
          status: 'pending',
          inviterId: session.user.id,
          expiresAt,
          createdAt: now,
        });

        return c.json(
          {
            invitation: {
              id: token,
              role: parsed.role,
              expiresAt: expiresAt.toISOString(),
              createdAt: now.toISOString(),
              inviterName: session.user.name,
            },
          },
          201,
        );
      },
    )
    .delete('/workspaces/:id/invitations/:invitationId', async (c) => {
      const session = await getSession(c);
      if (!session) {
        return unauthenticated(c);
      }
      const workspaceId = c.req.param('id');
      const ownerCheck = await requireOwner(c, workspaceId, session.user.id);
      if (!ownerCheck.ok) {
        return ownerCheck.response;
      }

      const [target] = await db
        .select({ id: schema.invitation.id })
        .from(schema.invitation)
        .where(
          and(
            eq(schema.invitation.id, c.req.param('invitationId')),
            eq(schema.invitation.workspaceId, workspaceId),
          ),
        )
        .limit(1);
      if (!target) {
        return jsonError(c, 404, 'invitation_not_found', 'Invitation was not found.');
      }

      await db
        .update(schema.invitation)
        .set({ status: 'revoked' })
        .where(eq(schema.invitation.id, target.id));

      return c.json({ success: true as const }, 200);
    })
    .get('/invitations/:token', async (c) => {
      const session = await getSession(c);
      if (!session) {
        return unauthenticated(c);
      }
      const token = c.req.param('token');
      const [row] = await db
        .select({
          id: schema.invitation.id,
          role: schema.invitation.role,
          status: schema.invitation.status,
          expiresAt: schema.invitation.expiresAt,
          createdAt: schema.invitation.createdAt,
          workspaceId: schema.workspace.id,
          workspaceName: schema.workspace.name,
          inviterId: schema.user.id,
          inviterName: schema.user.name,
          inviterEmail: schema.user.email,
        })
        .from(schema.invitation)
        .innerJoin(schema.workspace, eq(schema.invitation.workspaceId, schema.workspace.id))
        .innerJoin(schema.user, eq(schema.invitation.inviterId, schema.user.id))
        .where(eq(schema.invitation.id, token))
        .limit(1);
      if (!row) {
        return jsonError(c, 404, 'invitation_not_found', 'Invitation was not found.');
      }
      if (row.status === 'revoked') {
        return jsonError(c, 410, 'invitation_revoked', 'This Invitation has been revoked.');
      }
      if (row.expiresAt.getTime() <= Date.now()) {
        return jsonError(c, 410, 'invitation_expired', 'This Invitation has expired.');
      }

      const [membership] = await db
        .select({ id: schema.member.id })
        .from(schema.member)
        .where(
          and(
            eq(schema.member.workspaceId, row.workspaceId),
            eq(schema.member.userId, session.user.id),
          ),
        )
        .limit(1);

      const invitation: InvitationDetail = {
        id: row.id,
        workspace: { id: row.workspaceId, name: row.workspaceName },
        role: invitableRoleSchema.parse(row.role),
        inviter: {
          id: row.inviterId,
          name: row.inviterName,
          email: row.inviterEmail,
        },
        expiresAt: row.expiresAt.toISOString(),
        createdAt: row.createdAt.toISOString(),
        alreadyMember: Boolean(membership),
      };
      return c.json({ invitation }, 200);
    })
    .post('/invitations/:token/accept', async (c) => {
      const session = await getSession(c);
      if (!session) {
        return unauthenticated(c);
      }
      const token = c.req.param('token');

      const result = await db.transaction(async (tx) => {
        const [invitation] = await tx
          .select({
            id: schema.invitation.id,
            workspaceId: schema.invitation.workspaceId,
            role: schema.invitation.role,
            status: schema.invitation.status,
            expiresAt: schema.invitation.expiresAt,
          })
          .from(schema.invitation)
          .where(eq(schema.invitation.id, token))
          .limit(1);
        if (!invitation) {
          return {
            ok: false as const,
            status: 404 as const,
            error: 'invitation_not_found',
            message: 'Invitation was not found.',
          };
        }
        if (invitation.status === 'revoked') {
          return {
            ok: false as const,
            status: 410 as const,
            error: 'invitation_revoked',
            message: 'This Invitation has been revoked.',
          };
        }
        if (invitation.expiresAt.getTime() <= Date.now()) {
          return {
            ok: false as const,
            status: 410 as const,
            error: 'invitation_expired',
            message: 'This Invitation has expired.',
          };
        }

        const [workspaceRow] = await tx
          .select({
            id: schema.workspace.id,
            name: schema.workspace.name,
            slug: schema.workspace.slug,
          })
          .from(schema.workspace)
          .where(eq(schema.workspace.id, invitation.workspaceId))
          .limit(1);
        if (!workspaceRow) {
          return {
            ok: false as const,
            status: 404 as const,
            error: 'invitation_not_found',
            message: 'Invitation was not found.',
          };
        }

        const [existingMembership] = await tx
          .select({ id: schema.member.id, role: schema.member.role })
          .from(schema.member)
          .where(
            and(
              eq(schema.member.workspaceId, invitation.workspaceId),
              eq(schema.member.userId, session.user.id),
            ),
          )
          .limit(1);

        let role = existingMembership?.role;
        let alreadyMember = Boolean(existingMembership);
        if (!existingMembership) {
          const inserted = await tx
            .insert(schema.member)
            .values({
              id: randomUUID(),
              workspaceId: invitation.workspaceId,
              userId: session.user.id,
              role: invitableRoleSchema.parse(invitation.role),
            })
            .onConflictDoNothing({
              target: [schema.member.workspaceId, schema.member.userId],
            })
            .returning({ id: schema.member.id, role: schema.member.role });
          if (inserted[0]) {
            role = inserted[0].role;
          } else {
            const [concurrentMembership] = await tx
              .select({ role: schema.member.role })
              .from(schema.member)
              .where(
                and(
                  eq(schema.member.workspaceId, invitation.workspaceId),
                  eq(schema.member.userId, session.user.id),
                ),
              )
              .limit(1);
            role = concurrentMembership?.role;
            alreadyMember = true;
          }
        }
        if (!role) {
          return {
            ok: false as const,
            status: 500 as const,
            error: 'membership_failed',
            message: 'Unable to create the Workspace membership.',
          };
        }

        await tx
          .update(schema.session)
          .set({ activeWorkspaceId: invitation.workspaceId, updatedAt: new Date() })
          .where(eq(schema.session.id, session.session.id));

        const workspaceSummary: WorkspaceSummary = {
          id: workspaceRow.id,
          name: workspaceRow.name,
          slug: workspaceRow.slug,
          role: roleSchema.parse(role),
        };
        return { ok: true as const, workspace: workspaceSummary, alreadyMember };
      });

      if (!result.ok) {
        return jsonError(c, result.status, result.error, result.message);
      }
      return c.json({ workspace: result.workspace, alreadyMember: result.alreadyMember }, 200);
    });
}
