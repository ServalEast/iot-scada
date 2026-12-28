import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuthSession } from '@/lib/auth';
import { AuthLoading } from './auth-loading';

export function RequireAuth({ children }: { children: ReactNode }) {
  const location = useLocation();
  const session = useAuthSession();

  if (session.isPending) {
    return <AuthLoading />;
  }

  if (!session.data) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return <>{children}</>;
}
