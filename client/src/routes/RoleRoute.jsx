import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';
import { useCan } from '../hooks/useCan.js';

/**
 * Wrap nested routes that need a permission check beyond "is signed in"
 * (use ProtectedRoute for that part first). Two ways to guard a route,
 * usable together or separately:
 *
 *   <Route element={<RoleRoute module="USERS" />}>        view by default
 *   <Route element={<RoleRoute module="FILES" action="canWrite" />}>
 *   <Route element={<RoleRoute roles={['ADMIN']} />}>      role allow-list
 *
 * Redirects back to /app when the check fails, matching the behavior
 * the per-route checks in App.jsx used before this was extracted.
 */
export default function RoleRoute({ module, action = 'canView', roles }) {
  const { user } = useAuth();
  const permitted = useCan(module, action);

  const moduleOk = !module || permitted;
  const roleOk = !roles || roles.includes(user?.role);

  if (moduleOk && roleOk) return <Outlet />;
  return <Navigate to="/app" replace />;
}
