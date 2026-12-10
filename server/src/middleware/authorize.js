const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const AppError = require('../utils/AppError');
const { MODULES, ACTION_FIELDS } = require('../config/modules');

function authorize(module, action) {
  if (!MODULES.includes(module) || !Object.hasOwn(ACTION_FIELDS, action)) {
    throw new Error(`Unknown permission ${module}.${action}.`);
  }

  return async function checkPermission(req, _res, next) {
    try {
      if (!req.user) throw new AppError('Authentication required.', 401);

      const permission = await DatabaseConnection.getInstance().getClient().permission.findUnique({
        where: { role_module: { role: req.user.role, module } },
        select: { [ACTION_FIELDS[action]]: true },
      });

      if (!permission?.[ACTION_FIELDS[action]]) {
        throw new AppError('You do not have permission to perform this action.', 403);
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}

// A lighter-weight guard for routes that are gated purely by role rather than
// by the per-module permission matrix (e.g. the registration approval endpoint,
// which Principals can use even though they don't hold full USERS "modify").
function requireRole(roles) {
  return function checkRole(req, _res, next) {
    if (!req.user) return next(new AppError('Authentication required.', 401));
    if (!roles.includes(req.user.role)) {
      return next(new AppError('You do not have permission to perform this action.', 403));
    }
    return next();
  };
}

/**
 * Like authorize(), but the listed roles are let through even when the permission matrix says no.
 * Used for read-only lookups (e.g. the class and section pickers) that a role needs in order to use
 * a feature it already has, without handing it the whole module.
 */
function authorizeOrRole(module, action, roles) {
  const check = authorize(module, action);
  return function checkPermissionOrRole(req, res, next) {
    if (req.user && roles.includes(req.user.role)) return next();
    return check(req, res, next);
  };
}

authorize.requireRole = requireRole;
authorize.orRole = authorizeOrRole;
module.exports = authorize;