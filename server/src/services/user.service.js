const { createHmac, randomBytes } = require('node:crypto');
const CodeFactory = require('../core/factories/CodeFactory');
const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const { env } = require('../config/env');
const AppError = require('../utils/AppError');
const { hashPassword } = require('../utils/hash');
const { outranks, redactContact } = require('../utils/privacy');
const auditService = require('./audit.service');
const notificationService = require('./notification.service');
const scopeService = require('./scope.service');

const { importRowSchema } = require('../validators/user.schema');

const SAFE_USER_FIELDS = {
  id: true,
  name: true,
  email: true,
  institutionalId: true,
  role: true,
  status: true,
  phone: true,
  createdAt: true,
};

const db = () => DatabaseConnection.getInstance().getClient();

function digestCode(code) {
  return createHmac('sha256', env.JWT_SECRET).update(code).digest('hex');
}

async function codeDigestExists(codeDigest) {
  const [user, reservation] = await Promise.all([
    db().user.findUnique({ where: { loginCodeDigest: codeDigest }, select: { id: true } }),
    db().codeReservation.findUnique({ where: { codeDigest }, select: { id: true } }),
  ]);
  return Boolean(user || reservation);
}

async function createUser(input, actor) {
  if (actor && !outranks(actor.role, input.role)) {
    throw new AppError('You cannot create an account with a higher role than your own.', 403);
  }
  const passwordHash = await hashPassword(input.password);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const generatedCode = CodeFactory.create(input.role).generate();
    const loginCodeDigest = digestCode(generatedCode);
    if (await codeDigestExists(loginCodeDigest)) continue;
    try {
      const user = await db().user.create({
        data: {
          name: input.name,
          email: input.email,
          institutionalId: input.institutionalId,
          passwordHash,
          loginCodeHash: await hashPassword(generatedCode),
          loginCodeDigest,
          role: input.role,
          status: input.status,
          phone: input.phone || null,
          ...(input.role === 'STUDENT' && input.sectionId
            ? {
              sectionId: input.sectionId,
              rollNumber: input.rollNumber || null,
              guardianPhone: input.guardianPhone || null,
              guardianEmail: input.guardianEmail || null,
            }
            : {}),
        },
        select: SAFE_USER_FIELDS,
      });
      return { user, generatedCode };
    } catch (error) {
      if (error.code !== 'P2002') throw error;
      const existing = await db().user.findFirst({
        where: { OR: [{ email: input.email }, { institutionalId: input.institutionalId }] },
        select: { id: true },
      });
      if (existing) throw new AppError('An account with that email or school ID already exists.', 409);
    }
  }
  throw new AppError('Could not generate a unique login code. Please try again.', 503);
}

/** Best-effort audit + notification side effects for a status/role change. Never throws. */
function announceAccountChange(actor, before, user, { roleChanged, statusChanged }) {
  if (statusChanged) {
    const action = user.status === 'ACTIVE' && before.status === 'PENDING' ? 'USER_APPROVED' : 'USER_STATUS_CHANGED';
    auditService.record({
      actor,
      action,
      entityType: 'User',
      entityId: user.id,
      summary: `${actor?.name || 'Someone'} set ${user.name}'s account to ${user.status}.`,
    }).catch(() => {});
    notificationService.notify(user.id, {
      type: 'ACCOUNT_STATUS',
      title: user.status === 'ACTIVE' ? 'Your account was approved' : `Your account status is now ${user.status}`,
      body: user.status === 'ACTIVE' ? 'You can now sign in.' : 'Contact an administrator if you have questions.',
      link: '/login',
    }).catch(() => {});
  }
  if (roleChanged) {
    auditService.record({
      actor,
      action: 'USER_ROLE_CHANGED',
      entityType: 'User',
      entityId: user.id,
      summary: `${actor?.name || 'Someone'} changed ${user.name}'s role from ${before.role} to ${user.role}.`,
    }).catch(() => {});
  }
}

const LEADERSHIP = ['ADMIN', 'PRINCIPAL'];

/**
 * Leadership accounts are protected from each other: an administrator cannot demote or suspend another
 * administrator, nor a principal another principal. People can still manage their own profile.
 */
function assertCanManage(actorRole, actorId, targetId, targetRole) {
  if (!actorRole) return;
  if (!outranks(actorRole, targetRole)) {
    throw new AppError('You cannot change an account with a higher role than your own.', 403);
  }
  if (actorId !== targetId && actorRole === targetRole && LEADERSHIP.includes(targetRole)) {
    throw new AppError(`You cannot change another ${targetRole.toLowerCase()}'s account.`, 403);
  }
}

/** The school must always keep at least one active administrator. */
async function assertAnotherAdmin(excludingId) {
  const others = await db().user.count({ where: { role: 'ADMIN', status: 'ACTIVE', id: { not: excludingId } } });
  if (others < 1) throw new AppError('The school must keep at least one active administrator.', 400);
}

/** Principals and admins can approve, reject or suspend a registration without full USERS access. */
async function setApprovalStatus(id, status, actor) {
  const currentUser = await db().user.findUnique({ where: { id }, select: { role: true, status: true, name: true } });
  if (!currentUser) throw new AppError('User not found.', 404);
  assertCanManage(actor.role, actor.id, id, currentUser.role);
  if (currentUser.role === 'ADMIN' && currentUser.status === 'ACTIVE' && status !== 'ACTIVE') {
    if (id === actor.id) throw new AppError('You cannot remove your own active administrator access.', 400);
    await assertAnotherAdmin(id);
  }
  const user = await db().user.update({ where: { id }, data: { status }, select: SAFE_USER_FIELDS });
  announceAccountChange(actor, currentUser, user, { statusChanged: currentUser.status !== status });
  return { user };
}

async function updateUser(id, changes, actingUserId, actorRole, actor) {
  const currentUser = await db().user.findUnique({
    where: { id },
    select: { role: true, status: true, name: true },
  });
  if (!currentUser) throw new AppError('User not found.', 404);
  assertCanManage(actorRole, actingUserId, id, currentUser.role);
  if (actorRole && changes.role && !outranks(actorRole, changes.role)) {
    throw new AppError('You cannot change an account with a higher role than your own.', 403);
  }
  if (
    id === actingUserId
    && currentUser.role === 'ADMIN'
    && ((changes.role && changes.role !== 'ADMIN') || (changes.status && changes.status !== 'ACTIVE'))
  ) {
    throw new AppError('You cannot remove your own active administrator access.', 400);
  }
  if (
    currentUser.role === 'ADMIN' && currentUser.status === 'ACTIVE'
    && ((changes.role && changes.role !== 'ADMIN') || (changes.status && changes.status !== 'ACTIVE'))
  ) {
    await assertAnotherAdmin(id);
  }

  const { password, role, ...profile } = changes;
  const update = { ...profile };
  if (password) {
    update.passwordHash = await hashPassword(password);
    update.tokenVersion = { increment: 1 };
    update.failedLogins = 0;
    update.lockedUntil = null;
  }

  let generatedCode;
  if (role) {
    update.role = role;
    if (currentUser.role !== role) {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const candidate = CodeFactory.create(role).generate();
        const candidateDigest = digestCode(candidate);
        if (await codeDigestExists(candidateDigest)) continue;
        generatedCode = candidate;
        update.loginCodeHash = await hashPassword(candidate);
        update.loginCodeDigest = candidateDigest;
        break;
      }
      if (!generatedCode) throw new AppError('Could not generate a unique login code. Please try again.', 503);
    }
  }

  try {
    const user = await db().user.update({
      where: { id },
      data: update,
      select: SAFE_USER_FIELDS,
    });
    announceAccountChange(actor, currentUser, user, {
      roleChanged: Boolean(role) && currentUser.role !== role,
      statusChanged: Boolean(changes.status) && currentUser.status !== changes.status,
    });
    return { user, ...(generatedCode ? { generatedCode } : {}) };
  } catch (error) {
    if (error.code === 'P2002') {
      throw new AppError('An account with that email or school ID already exists.', 409);
    }
    if (error.code === 'P2025') throw new AppError('User not found.', 404);
    throw error;
  }
}

async function listUsers(viewer) {
  // Students only ever get their own record back, never a directory of classmates or staff.
  if (viewer?.role === 'STUDENT') {
    return db().user.findMany({ where: { id: viewer.id }, select: SAFE_USER_FIELDS });
  }
  // Staff directory for everyone with USERS access, but students only where the viewer has a reason to see them:
  // teachers get the students of the sections they teach, assistants get none.
  let where = {};
  if (viewer?.role === 'ASSISTANT') {
    where = { role: { not: 'STUDENT' } };
  } else if (viewer && scopeService.isTeaching(viewer)) {
    const sections = await scopeService.listAccessibleSections(viewer);
    where = {
      OR: [
        { role: { not: 'STUDENT' } },
        { role: 'STUDENT', sectionId: { in: sections.map((section) => section.id) } },
      ],
    };
  }
  const users = await db().user.findMany({
    where,
    orderBy: [{ name: 'asc' }, { createdAt: 'desc' }],
    select: SAFE_USER_FIELDS,
  });
  return viewer ? users.map((user) => redactContact(viewer, user)) : users;
}

const MAX_IMPORT_ROWS = 300;

/**
 * Bulk account creation from a spreadsheet. Each row is checked and created on its own, so one bad row does not
 * stop the rest. Students are placed by class name + academic year + section name. Every account gets a random
 * temporary password, returned ONCE so the administrator can hand it out; nothing is stored in readable form.
 */
async function importUsers(rows, actor) {
  if (!actor || actor.role !== 'ADMIN') throw new AppError('Only an administrator can import accounts.', 403);
  if (!Array.isArray(rows) || !rows.length) throw new AppError('The file has no rows.', 400);
  if (rows.length > MAX_IMPORT_ROWS) throw new AppError(`Import at most ${MAX_IMPORT_ROWS} accounts at a time.`, 400);

  const sections = await db().section.findMany({ select: { id: true, name: true, schoolClass: { select: { name: true, academicYear: true } } } });
  const sectionKey = (className, academicYear, sectionName) => [className, academicYear, sectionName].map((part) => String(part || '').trim().toLowerCase()).join('|');
  const sectionIds = new Map(sections.map((section) => [sectionKey(section.schoolClass.name, section.schoolClass.academicYear, section.name), section.id]));

  const created = [];
  const failed = [];
  const seen = new Set();
  for (const [index, row] of rows.entries()) {
    const line = index + 2; // line 1 of the file is the header
    try {
      const parsed = importRowSchema.safeParse(row);
      if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
      const input = parsed.data;
      if (seen.has(input.email) || seen.has(`id:${input.institutionalId}`)) throw new AppError('This email or school ID appears twice in the file.', 400);
      seen.add(input.email);
      seen.add(`id:${input.institutionalId}`);
      if (input.role === 'ADMIN' || input.role === 'PRINCIPAL') throw new AppError('Administrator and principal accounts are created one at a time.', 400);
      if (input.role === 'STUDENT') {
        const sectionId = sectionIds.get(sectionKey(input.className, input.academicYear, input.sectionName));
        if (!sectionId) throw new AppError('Students need a class, academic year and section that exist.', 400);
        input.sectionId = sectionId;
      }
      const temporaryPassword = randomBytes(9).toString('base64url');
      const { user, generatedCode } = await createUser({ ...input, password: temporaryPassword, status: 'ACTIVE' }, actor);
      created.push({ line, name: user.name, email: user.email, institutionalId: user.institutionalId, role: user.role, temporaryPassword, loginCode: generatedCode });
    } catch (error) {
      failed.push({ line, email: row?.email || '', error: error.message });
    }
  }
  auditService.record({
    actor, action: 'USERS_IMPORTED', entityType: 'User',
    summary: `${actor.name} imported accounts: ${created.length} created, ${failed.length} skipped.`,
  }).catch(() => {});
  return { created, failed };
}

module.exports = { listUsers, createUser, updateUser, setApprovalStatus, importUsers, MAX_IMPORT_ROWS };
