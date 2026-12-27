import { useQuery } from '@tanstack/react-query';
import { authClient } from './auth-client';

export const sessionQueryKey = ['auth', 'session'] as const;

export async function fetchSession() {
  const result = await authClient.getSession();
  if (result.error) {
    if (result.error.status === 401) {
      return null;
    }
    throw result.error;
  }
  return result.data ?? null;
}

export function useAuthSession() {
  return useQuery({
    queryKey: sessionQueryKey,
    queryFn: fetchSession,
  });
}
