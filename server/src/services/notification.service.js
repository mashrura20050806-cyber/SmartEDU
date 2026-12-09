const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const Logger = require('../core/singletons/Logger');
const AppError = require('../utils/AppError');
const hub = require('./notificationHub');

const db = () => DatabaseConnection.getInstance().getClient();

const NOTIFICATION_DETAILS = {
  id: true,
  type: true,
  priority: true,
  title: true,
  body: true,
  link: true,
  dueAt: true,
  isRead: true,
  createdAt: true,
};

/**
 * Fire-and-forget: send the same notification to one or many users, then push it live to any open tab.
 *
 * `priority: 'HIGH'` marks something that needs attention now (the client plays the urgent chime).
 * `dedupeKey` makes a recurring job idempotent: a (user, dedupeKey) pair is only ever written once.
 * `dueAt` is the deadline of the task or exam the notification is about; the client colours a priority dot from it.
 * Returns the notifications that were actually created.
 */
async function notify(userIds, {
  type = 'GENERAL', title, body = null, link = null, priority = 'NORMAL', dedupeKey = null, dueAt = null,
}) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean))];
  if (!ids.length || !title) return [];
  try {
    const created = await db().notification.createManyAndReturn({
      data: ids.map((userId) => ({
        userId, type, title, body, link, priority, dedupeKey, dueAt,
      })),
      skipDuplicates: true,
      select: { ...NOTIFICATION_DETAILS, userId: true },
    });
    for (const { userId, ...notification } of created) hub.publish(userId, 'notification', notification);
    return created;
  } catch (error) {
    Logger.getInstance().error('Notification write failed', { error: error.message, type });
    return [];
  }
}

/**
 * Newest first. Pass the `nextBefore` of the previous page as `before` to load older ones; it is null on the last page.
 */
async function listForUser(userId, { unreadOnly = false, take = 50, before } = {}) {
  const limit = Math.min(Math.max(Number(take) || 50, 1), 100);
  let cursor;
  if (before) {
    cursor = new Date(before);
    if (Number.isNaN(cursor.getTime())) throw new AppError('Invalid page marker.', 400);
  }
  const rows = await db().notification.findMany({
    where: { userId, ...(unreadOnly ? { isRead: false } : {}), ...(cursor ? { createdAt: { lt: cursor } } : {}) },
    select: NOTIFICATION_DETAILS,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
  });
  const notifications = rows.slice(0, limit);
  return { notifications, nextBefore: rows.length > limit ? notifications[notifications.length - 1].createdAt.toISOString() : null };
}

async function remove(id, userId) {
  const result = await db().notification.deleteMany({ where: { id, userId } });
  if (!result.count) throw new AppError('Notification not found.', 404);
}

/** Removes everything the person has already read. */
async function clearRead(userId) {
  const result = await db().notification.deleteMany({ where: { userId, isRead: true } });
  return { removed: result.count };
}

const READ_RETENTION_DAYS = 60;
const ANY_RETENTION_DAYS = 180;

/** Housekeeping: read notifications go after 60 days, anything after 180, so school-wide notices do not pile up forever. */
async function purgeOld(now = new Date()) {
  const day = 24 * 60 * 60 * 1000;
  const read = await db().notification.deleteMany({ where: { isRead: true, createdAt: { lt: new Date(now.getTime() - READ_RETENTION_DAYS * day) } } });
  const any = await db().notification.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - ANY_RETENTION_DAYS * day) } } });
  return { removed: read.count + any.count };
}

async function unreadCount(userId) {
  return db().notification.count({ where: { userId, isRead: false } });
}

/** Tells every other open tab of this user what changed, so the badge and list never disagree. */
async function broadcastReadState(userId, read) {
  hub.publish(userId, 'sync', { unread: await unreadCount(userId), read });
}

async function markRead(id, userId) {
  const result = await db().notification.updateMany({ where: { id, userId }, data: { isRead: true } });
  if (!result.count) throw new AppError('Notification not found.', 404);
  await broadcastReadState(userId, [id]);
}

async function markAllRead(userId) {
  await db().notification.updateMany({ where: { userId, isRead: false }, data: { isRead: true } });
  await broadcastReadState(userId, 'all');
}

/** All active ADMIN/PRINCIPAL accounts - the audience for leadership-only alerts. */
async function leadershipAudience() {
  const users = await db().user.findMany({
    where: { role: { in: ['ADMIN', 'PRINCIPAL'] }, status: 'ACTIVE' },
    select: { id: true },
  });
  return users.map((user) => user.id);
}

/**
 * Resolves which active user ids a just-created/updated Notice is relevant to,
 * mirroring notice.service.js's own visibility rules closely enough to drive
 * notifications (students in scope, plus staff teaching that class/section).
 */
async function usersForNotice(notice) {
  const client = db();
  const roles = notice.recipientRoles || [];
  const wants = (role) => roles.length === 0 || roles.includes(role);

  if (notice.scope === 'SCHOOL') {
    const users = await client.user.findMany({
      where: { status: 'ACTIVE', ...(roles.length ? { role: { in: roles } } : {}) },
      select: { id: true },
    });
    return users.map((user) => user.id);
  }

  const fromLeadership = ['ADMIN', 'PRINCIPAL', 'ASSISTANT'].includes(notice.author?.role);

  if (notice.scope === 'STUDENT') {
    const student = notice.studentId && wants('STUDENT')
      ? await client.user.findUnique({ where: { id: notice.studentId }, select: { id: true, section: { select: { classTeacherId: true } } } })
      : null;
    const classTeacherId = student?.section?.classTeacherId;
    const classTeacher = classTeacherId && wants('CLASS_TEACHER') ? [classTeacherId] : [];
    return student ? [student.id, ...classTeacher] : [];
  }

  // CLASS or SECTION: students in that class/section, the class teacher of the section(s), and - only when
  // the administration wrote it - the other teachers assigned there. A teacher's notice for their own
  // students is not shown to (or announced to) other teachers.
  const studentIds = wants('STUDENT')
    ? (await client.user.findMany({
      where: {
        status: 'ACTIVE',
        role: 'STUDENT',
        section: notice.scope === 'SECTION' ? { id: notice.sectionId } : { classId: notice.classId },
      },
      select: { id: true },
    })).map((user) => user.id)
    : [];

  const [assignments, sections] = await Promise.all([
    fromLeadership
      ? client.teacherAssignment.findMany({
        where: {
          classId: notice.classId,
          ...(notice.scope === 'SECTION' ? { OR: [{ sectionId: null }, { sectionId: notice.sectionId }] } : {}),
        },
        select: { teacherId: true },
      })
      : [],
    // Class teachers only hear about notices for their own section (every section of the class when
    // the administration writes a CLASS notice).
    client.section.findMany({
      where: notice.scope === 'SECTION' ? { id: notice.sectionId } : { classId: notice.classId },
      select: { classTeacherId: true },
    }),
  ]);
  const classTeacherIds = notice.scope === 'SECTION' || fromLeadership ? sections.map((row) => row.classTeacherId) : [];
  const staffIds = [...assignments.map((row) => row.teacherId), ...classTeacherIds].filter(Boolean);
  const staff = staffIds.length
    ? await client.user.findMany({
      where: { id: { in: staffIds }, status: 'ACTIVE', role: { in: ['TEACHER', 'CLASS_TEACHER'] } },
      select: { id: true, role: true },
    })
    : [];
  const wantedStaffIds = staff.filter((user) => wants(user.role)).map((user) => user.id);

  return [...new Set([...studentIds, ...wantedStaffIds])];
}

/**
 * Resolves which active students should hear about a learning file (new tasks, due-soon reminders).
 * Pass `excludeSubmittedFor` (a task id) to leave out students who have already turned that task in.
 */
async function studentsForFileScope({ classId, sectionId, excludeSubmittedFor = null }) {
  const notTurnedIn = excludeSubmittedFor
    ? { taskSubmissions: { none: { fileId: excludeSubmittedFor, status: { in: ['SUBMITTED', 'LATE', 'GRADED'] } } } }
    : {};
  const scope = !classId ? {} : { section: sectionId ? { id: sectionId } : { classId } };
  return (await db().user.findMany({
    where: {
      status: 'ACTIVE', role: 'STUDENT', ...scope, ...notTurnedIn,
    },
    select: { id: true },
  })).map((user) => user.id);
}

module.exports = {
  notify, listForUser, unreadCount, markRead, markAllRead, leadershipAudience, usersForNotice, studentsForFileScope,
  remove, clearRead, purgeOld, READ_RETENTION_DAYS, ANY_RETENTION_DAYS,
};
