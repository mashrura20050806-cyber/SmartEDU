const permissionRepository = require('../../repositories/permission.repository');
const { ACTION_FIELDS } = require('../../config/modules');

const DEFAULT_TTL_MS = 30 * 1000;

/**
 * Singleton read-through cache of the role/module permission matrix.
 *
 * `authorize()` still asks the database on every request so a permission change by an
 * administrator is enforced immediately. Code that needs to ask many questions in one go
 * (for example, building a dashboard) uses this registry instead of issuing one query per
 * module. permission.service calls `invalidate(role)` whenever the matrix changes.
 */
class PermissionRegistry {
  static instance;

  constructor(ttlMs = DEFAULT_TTL_MS) {
    if (PermissionRegistry.instance) throw new Error('Use PermissionRegistry.getInstance().');
    this.ttlMs = ttlMs;
    this.cache = new Map(); // role -> { loadedAt, matrix }
  }

  static getInstance() {
    if (!PermissionRegistry.instance) PermissionRegistry.instance = new PermissionRegistry();
    return PermissionRegistry.instance;
  }

  /** `{ MODULE: { canView, canWrite, canModify } }` for one role. */
  async getMatrix(role) {
    const hit = this.cache.get(role);
    if (hit && Date.now() - hit.loadedAt < this.ttlMs) return hit.matrix;
    const rows = await permissionRepository.findByRole(role);
    const matrix = Object.fromEntries(rows.map(({ module, ...actions }) => [module, actions]));
    this.cache.set(role, { loadedAt: Date.now(), matrix });
    return matrix;
  }

  /** True when `role` may perform `action` ('view' | 'write' | 'modify') on `module`. */
  async can(role, module, action = 'view') {
    const field = ACTION_FIELDS[action];
    if (!field) throw new Error(`Unknown permission action: ${action}`);
    const matrix = await this.getMatrix(role);
    return matrix[module]?.[field] === true;
  }

  invalidate(role) {
    if (role) this.cache.delete(role);
    else this.cache.clear();
  }
}

module.exports = PermissionRegistry;
