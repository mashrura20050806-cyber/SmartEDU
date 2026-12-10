const { z } = require('zod');
const { createUserSchema, updateUserSchema, approvalStatusSchema, importSchema } = require('../validators/user.schema');
const userService = require('../services/user.service');
const AppError = require('../utils/AppError');
const auditService = require('../services/audit.service');

async function list(req, res, next) {
  try {
    const users = await userService.listUsers(req.user);
    res.json({ data: { users }, error: null });
  } catch (error) {
    next(error);
  }
}

async function create(req, res, next) {
  try {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const data = await userService.createUser(parsed.data, req.user);
    res.status(201).json({ data, error: null });
    auditService.record({
      actor: req.user,
      action: 'USER_CREATED',
      entityType: 'User',
      entityId: data.user.id,
      summary: `${req.user.name} created a ${String(data.user.role).toLowerCase().replaceAll('_', ' ')} account for ${data.user.name}.`,
    }).catch(() => {});
  } catch (error) {
    next(error);
  }
}

async function importAccounts(req, res, next) {
  try {
    const parsed = importSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    res.status(201).json({ data: await userService.importUsers(parsed.data.rows, req.user), error: null });
  } catch (error) {
    next(error);
  }
}

async function update(req, res, next) {
  try {
    const idResult = z.string().uuid().safeParse(req.params.id);
    if (!idResult.success) throw new AppError('Invalid user ID.', 400);
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const data = await userService.updateUser(idResult.data, parsed.data, req.user.id, req.user.role, req.user);
    res.json({ data, error: null });
    // Role and status changes are logged by the service itself; this covers everything else on the profile.
    const profileFields = Object.keys(parsed.data).filter((field) => !['role', 'status'].includes(field));
    if (profileFields.length) {
      auditService.record({
        actor: req.user,
        action: 'USER_UPDATED',
        entityType: 'User',
        entityId: data.user.id,
        // Field names only - never the values (a password must not end up in the log).
        summary: `${req.user.name} updated ${data.user.name}'s account (${profileFields.map((field) => (field === 'password' ? 'password reset' : field)).join(', ')}).`,
      }).catch(() => {});
    }
  } catch (error) {
    next(error);
  }
}

async function setApprovalStatus(req, res, next) {
  try {
    const idResult = z.string().uuid().safeParse(req.params.id);
    if (!idResult.success) throw new AppError('Invalid user ID.', 400);
    const parsed = approvalStatusSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const data = await userService.setApprovalStatus(idResult.data, parsed.data.status, req.user);
    res.json({ data, error: null });
  } catch (error) {
    next(error);
  }
}

module.exports = { list, create, update, setApprovalStatus, importAccounts };
