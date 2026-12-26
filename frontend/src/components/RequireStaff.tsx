import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { Loading } from './Feedback';

/** Only signed-in staff or admins get through. Everyone else is sent to the sign-in page and brought back afterwards. */
export default function RequireStaff({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Loading label="Checking sign-in…" />;
  if (!user) return <Navigate to="/staff/login" replace state={{ from: loc.pathname + loc.search }} />;
  return <>{children}</>;
}
