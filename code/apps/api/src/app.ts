import { roleSchema, type HealthResponse, type MeResponse } from '@iot-scada/shared';
import { and, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { createAuth, signUpWithDefaultWorkspace, type Auth, type SignUpEmailInput } from './auth';
import { registerCommandAckListener, type CommandLogger } from './broker/command-service';
import { reconcileBrokerGateways } from './broker/dynsec-sync';
import {
  registerTelemetryIngestion,
  type TelemetryIngestionLogger,
} from './broker/telemetry-ingestion';
import type { MqttBroker } from './broker/types';
import type { Database } from './db/client';
import * as schema from './db/schema';
import { getDemoGatewayPassword, getMosquittoConfig, type MqttPublicEndpoint } from './env';
import { createCommandRoutes } from './routes/commands';
import { createDeviceRoutes } from './routes/devices';
import { createGatewayRoutes, type GatewayStatsProvider } from './routes/gateways';
import { createMembersRoutes } from './routes/members';
import { createMeRoutes } from './routes/me';
import { createTelemetryRoutes } from './routes/telemetry';
import { createWorkspaceRoutes } from './routes/workspaces';

export interface AppDependencies {
  db: Database;
  auth?: Auth;
  broker?: MqttBroker;
  mqttEndpoint?: MqttPublicEndpoint;
  gatewayStatsProvider?: GatewayStatsProvider;
  demoGatewayPassword?: string;
  telemetryLogger?: TelemetryIngestionLogger;
  commandLogger?: CommandLogger;
  commandTimeoutMs?: number;
  commandSweepIntervalMs?: number;
  commandNow?: () => Date;
  signal?: AbortSignal;
}

function copyResponseHeaders(source?: Headers): Headers {
  const headers = new Headers();
  if (!source) {
    return headers;
  }
  for (const cookie of source.getSetCookie()) {
    headers.append('set-cookie', cookie);
  }
  for (const [key, value] of source.entries()) {
    const normalizedKey = key.toLowerCase();
    if (
      normalizedKey === 'set-cookie' ||
      normalizedKey === 'content-length' ||
      normalizedKey === 'transfer-encoding'
    ) {
      continue;
    }
    headers.set(key, value);
  }
  return headers;
}

function toJsonResponse(body: unknown, status: number, sourceHeaders?: Headers): Response {
  const headers = copyResponseHeaders(sourceHeaders);
  if (!headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  return new Response(JSON.stringify(body ?? null), { status, headers });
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

export function createApp({
  db,
  auth: providedAuth,
  broker,
  mqttEndpoint,
  gatewayStatsProvider,
  demoGatewayPassword,
  telemetryLogger,
  commandLogger,
  commandTimeoutMs,
  commandSweepIntervalMs,
  commandNow,
  signal,
}: AppDependencies) {
  const auth = providedAuth ?? createAuth(db);

  if (broker) {
    const removeDynSecConnect = broker.onConnect(async () => {
      try {
        await reconcileBrokerGateways({
          db,
          broker,
          demoPassword: demoGatewayPassword ?? getDemoGatewayPassword(),
          adminUsername: getMosquittoConfig().username,
        });
      } catch (error) {
        console.error('Failed to reconcile Mosquitto Dynamic Security on connect.', error);
      }
    });

    const disposeIngestion = registerTelemetryIngestion({
      db,
      broker,
      logger: telemetryLogger,
    });

    const disposeCommands = registerCommandAckListener({
      db,
      broker,
      logger: commandLogger,
      now: commandNow,
      timeoutMs: commandTimeoutMs,
      sweepIntervalMs: commandSweepIntervalMs,
    });

    if (signal) {
      const cleanup = () => {
        removeDynSecConnect();
        disposeIngestion();
        disposeCommands();
      };
      if (signal.aborted) {
        cleanup();
      } else {
        signal.addEventListener('abort', cleanup, { once: true });
      }
    }
  }

  return new Hono()
    .basePath('/api')
    .get('/health', async (c) => {
      try {
        await db.execute(sql`select 1`);
        const body: HealthResponse = { status: 'ok', database: 'up' };
        return c.json(body, 200);
      } catch (error) {
        console.error('Database health check failed.', error);
        const body: HealthResponse = { status: 'error', database: 'down' };
        return c.json(body, 503);
      }
    })
    .post('/auth/sign-up/email', async (c) => {
      let payload: unknown;
      try {
        payload = await c.req.json();
      } catch {
        return c.json({ message: 'Invalid JSON body.', code: 'INVALID_JSON' }, 400);
      }

      try {
        const result = await signUpWithDefaultWorkspace(
          auth,
          payload as SignUpEmailInput,
          c.req.raw,
        );
        return toJsonResponse(result.response, result.status, result.headers);
      } catch (error) {
        if (isApiErrorLike(error)) {
          const headers = new Headers(error.headers);
          return toJsonResponse(
            error.body ?? { message: 'Request failed.' },
            error.statusCode,
            headers,
          );
        }
        console.error('Sign-up failed.', error);
        return c.json({ error: 'internal_server_error' }, 500);
      }
    })
    .on(['GET', 'POST'], '/auth/*', (c) => auth.handler(c.req.raw))
    .get('/me', async (c) => {
      const session = await auth.api.getSession({
        headers: c.req.raw.headers,
      });
      if (!session) {
        return c.json({ error: 'unauthorized' }, 401);
      }

      const activeWorkspaceId = session.session.activeOrganizationId;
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

      const body: MeResponse = {
        user: {
          id: session.user.id,
          name: session.user.name,
          email: session.user.email,
        },
        workspace: {
          id: row.workspaceId,
          name: row.workspaceName,
          slug: row.workspaceSlug,
          role: roleSchema.parse(row.role),
        },
      };
      return c.json(body, 200);
    })
    .route('/workspaces', createWorkspaceRoutes({ db, auth }))
    .route('/me', createMeRoutes({ db, auth }))
    .route(
      '/',
      createGatewayRoutes({
        db,
        auth,
        broker,
        mqttEndpoint,
        statsProvider: gatewayStatsProvider,
      }),
    )
    .route('/', createDeviceRoutes({ db, auth }))
    .route('/', createTelemetryRoutes({ db, auth }))
    .route(
      '/',
      createCommandRoutes({
        db,
        auth,
        broker,
        now: commandNow,
        timeoutMs: commandTimeoutMs,
      }),
    )
    .route('/', createMembersRoutes({ db, auth }));
}

export type AppType = ReturnType<typeof createApp>;
