const AppError = require('../utils/AppError');
const { MODULES } = require('../config/modules');
const { ROLES } = require('../config/roles');
const permissionRepository = require('../repositories/permission.repository');
const PermissionRegistry = require('../core/singletons/PermissionRegistry');

async function listPermissions() {
  const records = await permissionRepository.findAll();
  const saved = new Map(records.map((record) => [`${record.role}:${record.module}`, record]));

  return ROLES.flatMap((role) => MODULES.map((module) => (
    saved.get(`${role}:${module}`)
    || { role, module, canView: false, canWrite: false, canModify: false }
  )));
}

async function getRolePermissions(role) {
  const rows = await permissionRepository.findByRole(role);
  return Object.fromEntries(rows.map(({ module, ...actions }) => [module, actions]));
}

async function updatePermission(role, module, changes) {
  if (!ROLES.includes(role) || !MODULES.includes(module)) {
    throw new AppError('Choose a valid role and feature.', 400);
  }

  const saved = await permissionRepository.upsert(role, module, changes);
  // Anything cached for this role (dashboards, for example) must see the change immediately.
  PermissionRegistry.getInstance().invalidate(role);
  return saved;
}

module.exports = { listPermissions, getRolePermissions, updatePermission };
