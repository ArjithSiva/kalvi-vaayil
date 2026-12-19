import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Skeleton } from './Skeleton.js';
import { useAuth } from '../lib/authContext.js';
import { shouldForcePasswordChange } from '../lib/slice1.js';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div style={{ padding: '1.5rem' }}>
        <Skeleton rows={5} />
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
  }
  if (shouldForcePasswordChange(user, location.pathname)) {
    return <Navigate to="/change-password" replace />;
  }
  return <>{children}</>;
}
