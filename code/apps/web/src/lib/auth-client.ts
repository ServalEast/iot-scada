import { createAuthClient } from 'better-auth/react';

const apiBaseUrl = import.meta.env.VITE_API_URL || undefined;

export const authClient = createAuthClient({
  baseURL: apiBaseUrl,
  fetchOptions: {
    // Resolve the global fetch lazily so test harnesses can stub it.
    customFetchImpl: (input, init) => globalThis.fetch(input, init),
  },
});
