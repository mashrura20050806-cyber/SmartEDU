const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const AppError = require('../utils/AppError');
const notificationService = require('./notification.service');
const auditService = require('./audit.service');
const { todayString, parseDay, toDay, addDays } = require('../utils/dates');

const db = () => DatabaseConnection.getInstance().getClient();
const MAX_LEAVE_DAYS = 60;
const isLeader = (user) => ['ADMIN', 'PRINCIPAL'].includes(user.role);

const LEAVE_DETAILS = {
  id: true,
  fromDate: true,
  toDate: true,
  reason: true,
  status: true,
  decidedAt: true,
  decisionNote: true,
  createdAt: true,
  user: { select: { id: true, name: true, role: true } },
  decidedBy: { select: { id: true, name: true } },
};

const present = (row) => ({ ...row, fromDate: toDay(row.fromDate), toDate: toDay(row.toDate) });

/** Staff ask for whole days off. Students do not use this. */
async function applyForLeave(user, { fromDate, toDate, reason }) {
  if (user.role === 'STUDENT') throw new AppError('Leave requests are for staff.', 403);
  const from = parseDay(fromDate, 'From date');
  const to = parseDay(toDate, 'To date');
  if (to < from) throw new AppError('The last day cannot be before the first day.', 400);
  if (fromDate < todayString()) throw new AppError('Leave cannot start on a day that has passed.', 400);
  if ((to - from) / 86400000 + 1 > MAX_LEAVE_DAYS) throw new AppError(`Leave can cover at most ${MAX_LEAVE_DAYS} days at a time.`, 400);

  const overlapping = await db().staffLeave.count({
    where: { userId: user.id, status: { in: ['PENDING', 'APPROVED'] }, fromDate: { lte: to }, toDate: { gte: from } },
  });
  if (overlapping) throw new AppError('You already have leave requested or approved for some of those days.', 409);

  const leave = await db().staffLeave.create({
    data: { userId: user.id, fromDate: from, toDate: to, reason },
    select: LEAVE_DETAILS,
  });
  const leaders = await db().user.findMany({ where: { role: { in: ['ADMIN', 'PRINCIPAL'] }, status: 'ACTIVE' }, select: { id: true } });
  notificationService.notify(leaders.map((leader) => leader.id), {
    type: 'LEAVE',
    title: `${user.name} requested leave`,
    body: `${fromDate} to ${toDate}: ${reason}`,
    link: '/app/leave',
  }).catch(() => {});
  return { leave: present(leave) };
}

/** Leadership sees everyone's requests (optionally filtered); everyone else sees only their own. */
async function listLeaves(user, { status } = {}) {
  if (user.role === 'STUDENT') throw new AppError('Leave requests are for staff.', 403);
  const rows = await db().staffLeave.findMany({
    where: { ...(isLeader(user) ? {} : { userId: user.id }), ...(status ? { status } : {}) },
    select: LEAVE_DETAILS,
    orderBy: [{ fromDate: 'desc' }],
    take: 200,
  });
  return { leaves: rows.map(present) };
}

async function decideLeave(user, id, { status, note }) {
  const leave = await db().staffLeave.findUnique({ where: { id }, select: { id: true, userId: true, status: true, fromDate: true, toDate: true } });
  if (!leave) throw new AppError('Leave request not found.', 404);
  if (leave.status !== 'PENDING') throw new AppError('This request has already been decided.', 409);
  if (leave.userId === user.id) throw new AppError('You cannot decide your own leave request.', 403);

  const saved = await db().staffLeave.update({
    where: { id },
    data: { status, decidedById: user.id, decidedAt: new Date(), decisionNote: note || null },
    select: LEAVE_DETAILS,
  });
  const range = `${toDay(leave.fromDate)} to ${toDay(leave.toDate)}`;
  notificationService.notify(leave.userId, {
    type: 'LEAVE',
    title: `Your leave was ${status === 'APPROVED' ? 'approved' : 'declined'}`,
    body: `${range}${note ? `: ${note}` : ''}`,
    link: '/app/leave',
  }).catch(() => {});
  auditService.record({
    actor: user, action: 'LEAVE_DECIDED', entityType: 'StaffLeave', entityId: id,
    summary: `${user.name} ${status === 'APPROVED' ? 'approved' : 'declined'} leave (${range}).`,
  }).catch(() => {});
  return { leave: present(saved) };
}

/** The applicant can withdraw a request that is pending, or approved leave that has not finished. */
async function cancelLeave(user, id) {
  const leave = await db().staffLeave.findUnique({ where: { id }, select: { id: true, userId: true, status: true, toDate: true } });
  if (!leave || leave.userId !== user.id) throw new AppError('Leave request not found.', 404);
  if (!['PENDING', 'APPROVED'].includes(leave.status)) throw new AppError('This request cannot be cancelled.', 409);
  if (toDay(leave.toDate) < todayString()) throw new AppError('This leave has already finished.', 409);
  const saved = await db().staffLeave.update({ where: { id }, data: { status: 'CANCELLED' }, select: LEAVE_DETAILS });
  return { leave: present(saved) };
}

module.exports = { applyForLeave, listLeaves, decideLeave, cancelLeave, addDays };
