import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import App from '@/app';
import { ThemeProvider } from '@/components/theme-provider';
import { installMatchMedia } from '@/test/match-media';

export type HealthMode = 'ok' | 'error' | 'network-error';

export interface StubUser {
  id: string;
  name: string;
  email: string;
}

export interface StubWorkspace {
  id: string;
  name: string;
  slug: string;
  role: 'Owner' | 'Editor' | 'Viewer';
}

export interface ApiRequestRecord {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

export interface ApiStubOptions {
  signedIn?: boolean;
  health?: HealthMode;
}

export const stubUser: StubUser = {
  id: 'user-1',
  name: '林工',
  email: 'owner@example.com',
};

export const stubWorkspace: StubWorkspace = {
  id: 'workspace-1',
  name: '默认 Workspace',
  slug: 'default-user-1',
  role: 'Owner',
};

export const STUB_PASSWORD = 'Passw0rd!';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function readRequestBody(input: RequestInfo | URL, init?: RequestInit): string | null {
  if (typeof init?.body === 'string') {
    return init.body;
  }
  if (input instanceof Request && init?.body === undefined) {
    return null;
  }
  return null;
}

async function readRequestJson(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Record<string, unknown> | null> {
  const direct = readRequestBody(input, init);
  if (direct) {
    return JSON.parse(direct) as Record<string, unknown>;
  }
  if (input instanceof Request && init?.body === undefined) {
    const text = await input.clone().text();
    return text ? (JSON.parse(text) as Record<string, unknown>) : null;
  }
  return null;
}

export function installApiStub(options: ApiStubOptions = {}) {
  const healthMode = options.health ?? 'ok';
  const state = {
    signedIn: options.signedIn ?? false,
    user: { ...stubUser },
    workspace: { ...stubWorkspace },
    password: STUB_PASSWORD,
  };
  const requests: ApiRequestRecord[] = [];

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(rawUrl, 'http://localhost');
    const method = (
      init?.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    const body = await readRequestJson(input, init);
    requests.push({ method, path: url.pathname, body });

    if (method === 'GET' && url.pathname === '/api/auth/get-session') {
      if (!state.signedIn) {
        return jsonResponse(null);
      }
      return jsonResponse({
        user: state.user,
        session: {
          id: 'session-1',
          userId: state.user.id,
          token: 'session-token',
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          activeOrganizationId: state.workspace.id,
        },
      });
    }

    if (method === 'POST' && url.pathname === '/api/auth/sign-in/email') {
      const email = typeof body?.email === 'string' ? body.email : '';
      const password = typeof body?.password === 'string' ? body.password : '';
      if (email === stubUser.email && password === STUB_PASSWORD) {
        state.signedIn = true;
        return jsonResponse({ token: 'session-token', user: state.user });
      }
      return jsonResponse(
        { message: 'Invalid email or password', code: 'INVALID_EMAIL_OR_PASSWORD' },
        401,
      );
    }

    if (method === 'POST' && url.pathname === '/api/auth/sign-up/email') {
      const email = typeof body?.email === 'string' ? body.email : '';
      if (email === 'existing@example.com') {
        return jsonResponse(
          {
            message: 'User already exists. Use another email.',
            code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL',
          },
          422,
        );
      }
      state.signedIn = true;
      state.user = {
        ...stubUser,
        name: typeof body?.name === 'string' ? body.name : stubUser.name,
        email,
      };
      return jsonResponse({ token: 'session-token', user: state.user });
    }

    if (method === 'POST' && url.pathname === '/api/auth/sign-out') {
      state.signedIn = false;
      return jsonResponse({ success: true });
    }

    if (method === 'GET' && url.pathname === '/api/me') {
      if (!state.signedIn) {
        return jsonResponse({ error: 'unauthorized' }, 401);
      }
      return jsonResponse({ user: state.user, workspace: state.workspace });
    }

    if (method === 'PATCH' && url.pathname === '/api/me') {
      if (!state.signedIn) {
        return jsonResponse({ error: 'unauthorized' }, 401);
      }
      const name = typeof body?.name === 'string' ? body.name.trim() : '';
      if (!name) {
        return jsonResponse({ error: 'validation_error', message: '请输入昵称' }, 400);
      }
      state.user = { ...state.user, name };
      return jsonResponse({ user: state.user, workspace: state.workspace });
    }

    if (method === 'POST' && url.pathname === '/api/me/password') {
      if (!state.signedIn) {
        return jsonResponse({ error: 'unauthorized' }, 401);
      }
      const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
      const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
      if (currentPassword !== state.password) {
        return jsonResponse({ error: 'invalid_current_password', message: '当前密码不正确' }, 400);
      }
      if (newPassword.length < 8) {
        return jsonResponse({ error: 'validation_error', message: '新密码至少需要 8 位' }, 400);
      }
      state.password = newPassword;
      return jsonResponse({ status: true });
    }

    if (method === 'GET' && url.pathname === '/api/health') {
      if (healthMode === 'network-error') {
        throw new Error('network down');
      }
      if (healthMode === 'error') {
        return jsonResponse({ status: 'error', database: 'down' }, 503);
      }
      return jsonResponse({ status: 'ok', database: 'up' });
    }

    return jsonResponse({ error: 'not_found' }, 404);
  });

  vi.stubGlobal('fetch', fetchMock);

  return { state, requests, fetchMock };
}

export function renderApp(options: ApiStubOptions & { route?: string } = {}) {
  installMatchMedia(false);
  const stub = installApiStub(options);
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  const view = render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[options.route ?? '/']}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );

  return { ...view, stub, queryClient };
}

export function requestsTo(
  requests: ApiRequestRecord[],
  method: string,
  path: string,
): ApiRequestRecord[] {
  return requests.filter((request) => request.method === method && request.path === path);
}
