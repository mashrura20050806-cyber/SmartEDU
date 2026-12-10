import { useAuth } from '../../hooks/useAuth.js';
import { useCan } from '../../hooks/useCan.js';

/**
 * Renders its children only when the signed-in user holds the permission (and, optionally, one of
 * the given roles). Use `fallback` to show something else. This hides UI only; the API enforces access.
 */
export default function PermissionGate({
  module, action = 'canView', roles, not = false, fallback = null, children,
}) {
  const { user } = useAuth();
  const allowedByPermission = useCan(module, action);
  const allowedByRole = !roles || roles.includes(user?.role);
  const allowed = (module ? allowedByPermission : true) && allowedByRole;
  return (not ? !allowed : allowed) ? children : fallback;
}
