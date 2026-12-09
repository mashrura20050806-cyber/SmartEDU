const auditRepository = require('../repositories/audit.repository');
const Logger = require('../core/singletons/Logger');
const AppError = require('../utils/AppError');

/** Every value of the AuditAction enum in prisma/schema.prisma (a unit test keeps the two in step). */
const AUDIT_ACTIONS = [
  'NOTICE_CREATED',
  'NOTICE_DELETED',
  'NOTICE_UPDATED',
  'FILE_UPLOADED',
  'FILE_UPDATED',
  'FILE_DELETED',
  'USER_REGISTERED',
  'USER_APPROVED',
  'USER_STATUS_CHANGED',
  'USER_ROLE_CHANGED',
  'USER_CREATED',
  'USER_UPDATED',
  'SUBMISSION_CREATED',
  'SUBMISSION_GRADED',
  'PERMISSION_UPDATED',
  'ATTENDANCE_MARKED',
  'STAFF_ATTENDANCE_MARKED',
  'CLASS_INFO_UPDATED',
  'YEAR_PREPARED',
  'YEAR_ROLLOVER',
  'EXAM_CREATED',
  'MARK_RECORDED',
  'MARK_UPDATED',
  'EXAM_UPDATED',
  'EXAM_DELETED',
  'MARKS_CHANGED',
  'TERM_MARKS_SAVED',
  'PASSWORD_CHANGED',
  'PASSWORD_RESET',
  'CLASS_CHANGED',
  'SUBJECT_CHANGED',
  'ASSIGNMENT_CHANGED',
  'TIMETABLE_CHANGED',
  'SUBSTITUTION_CHANGED',
  'LEAVE_DECIDED',
  'USERS_IMPORTED',
];

/**
 * Writes one entry to the audit trail. This must never be allowed to break
 * the request that triggered it, so failures are logged and swallowed
 * rather than thrown - audit logging is a best-effort side effect.
 */
async function record({ actor, action, entityType, entityId, summary, metadata }) {
  try {
    await auditRepository.create({
      actorId: actor?.id || null,
      actorName: actor?.name || 'System',
      actorRole: actor?.role || null,
      action,
      entityType,
      entityId: entityId != null ? String(entityId) : null,
      summary,
      metadata: metadata ?? undefined,
    });
  } catch (error) {
    Logger.getInstance().error('Audit log write failed', { error: error.message, action, entityType, entityId });
  }
}

/**
 * The instant a calendar day (YYYY-MM-DD) starts or ends in the school's time zone, so "from 5 March" means
 * 5 March at the school and not 5 March in UTC.
 */
function schoolDayBoundary(day, { end = false, timeZone } = {}) {
  // Loaded lazily so importing this service never requires the full server configuration.
  const zone = timeZone || require('../config/env').env.SCHOOL_TIMEZONE;
  const guess = new Date(`${day}T${end ? '23:59:59.999' : '00:00:00.000'}Z`);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(guess);
  const part = (type) => Number(parts.find((item) => item.type === type).value);
  const shown = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
  const offset = shown - Math.floor(guess.getTime() / 1000) * 1000;
  return new Date(guess.getTime() - offset);
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Filters are validated here as well as in the controller, so a bad value is always a 400, never a database error. */
async function listAuditLogs({
  take = 50, cursor, action, entityType, actorId, search, from, to,
} = {}) {
  if (action && !AUDIT_ACTIONS.includes(action)) throw new AppError('Unknown audit action.', 400);
  if (actorId && !/^[0-9a-f-]{36}$/i.test(actorId)) throw new AppError('Invalid actor.', 400);
  for (const [label, value] of [['From', from], ['To', to]]) {
    if (value && (!DAY_PATTERN.test(value) || Number.isNaN(new Date(`${value}T00:00:00Z`).getTime()))) {
      throw new AppError(`${label} is not a valid date.`, 400);
    }
  }
  const limit = Math.min(Math.max(Number(take) || 50, 1), 200);
  const rows = await auditRepository.findMany({
    take: limit,
    cursor,
    action,
    entityType,
    actorId,
    search: search?.trim() || undefined,
    from: from ? schoolDayBoundary(from) : undefined,
    to: to ? schoolDayBoundary(to, { end: true }) : undefined,
  });
  const hasMore = rows.length > limit;
  const logs = hasMore ? rows.slice(0, limit) : rows;
  return { logs, nextCursor: hasMore ? logs[logs.length - 1].id : null };
}

/** Wraps a service function so each successful call leaves an audit entry. A failed audit write never fails the call. */
function audited(fn, { action, entityType, actorAt = 'last', summary }) {
  return async function auditedCall(...args) {
    const result = await fn(...args);
    const actor = actorAt === 'first' ? args[0] : args[args.length - 1];
    record({
      actor,
      action,
      entityType,
      entityId: result?.id ?? result?.exam?.id ?? null,
      summary: summary(args, result, actor),
    }).catch(() => {});
    return result;
  };
}

module.exports = { record, listAuditLogs, schoolDayBoundary, audited, AUDIT_ACTIONS, ACTIONS: AUDIT_ACTIONS };
