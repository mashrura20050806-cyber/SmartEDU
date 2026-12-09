import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';

/**
 * Wrap any set of nested routes that require a signed-in user.
 * Renders the matched child route via <Outlet/> when authenticated,
 * otherwise redirects to /login and remembers where the user was headed.
 */
export default function ProtectedRoute() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'authenticated') return <Outlet />;
  return <Navigate to="/login" replace state={{ from: location }} />;
}
