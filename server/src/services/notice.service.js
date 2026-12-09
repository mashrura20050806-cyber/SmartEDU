const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const AppError = require('../utils/AppError');
const fileStorage = require('../utils/fileStorage');
const fileService = require('./file.service');
const notificationService = require('./notification.service');

const db = () => DatabaseConnection.getInstance().getClient();
// Never expose the storage key to clients: attachments are fetched through /notices/:id/attachment.
const NOTICE_DETAILS = {
  id: true,
  title: true,
  body: true,
  scope: true,
  recipientRoles: true,
  classId: true,
  sectionId: true,
  studentId: true,
  authorId: true,
  pinned: true,
  expiresAt: true,
  attachmentName: true,
  attachmentMime: true,
  attachmentSize: true,
  createdAt: true,
  updatedAt: true,
  author: { select: { id: true, name: true, role: true } },
  schoolClass: { select: { id: true, name: true, academicYear: true } },
  section: { select: { id: true, name: true } },
  student: { select: { id: true, name: true, institutionalId: true } },
};

function roleTarget(user) {
  return {
    OR: [
      { recipientRoles: { isEmpty: true } },
      { recipientRoles: { has: user.role } },
    ],
  };
}

const LEADERSHIP = ['ADMIN', 'PRINCIPAL'];

/**
 * Who sees which notices.
 *  - admin / principal: everything
 *  - student: school-wide notices plus those for their class, section, or themselves
 *  - assistant: school-wide notices and the ones they posted themselves (school, class or section)
 *  - teacher / class teacher: school-wide notices, notices they wrote themselves, class/section notices
 *    posted by the administration for classes they teach, and (as class teacher) anything addressed to
 *    the section or students they are in charge of. Notices written by *other teachers* for their own
 *    students are never shown to a teacher who does not own that section.
 */
async function noticeVisibility(user) {
  if (LEADERSHIP.includes(user.role)) return {};
  if (user.role === 'STUDENT') {
    const account = await db().user.findUnique({
      where: { id: user.id },
      select: { sectionId: true, section: { select: { classId: true } } },
    });
    return {
      AND: [
        roleTarget(user),
        {
          OR: [
            { scope: 'SCHOOL' },
            ...(account?.section ? [
              { scope: 'CLASS', classId: account.section.classId },
              { scope: 'SECTION', sectionId: account.sectionId },
              { scope: 'STUDENT', studentId: user.id },
            ] : [{ scope: 'STUDENT', studentId: user.id }]),
          ],
        },
      ],
    };
  }
  if (user.role === 'TEACHER' || user.role === 'CLASS_TEACHER') {
    const [assignments, inCharge] = await Promise.all([
      db().teacherAssignment.findMany({ where: { teacherId: user.id }, select: { classId: true, sectionId: true } }),
      db().section.findMany({ where: { classTeacherId: user.id }, select: { id: true } }),
    ]);
    // Assistants post on behalf of the administration, so their class and section notices reach the teachers too.
    const fromLeadership = { author: { role: { in: [...LEADERSHIP, 'ASSISTANT'] } } };
    const ownSectionIds = inCharge.map((section) => section.id);
    return {
      OR: [
        // Always see (and be able to edit) what you wrote, whoever it was addressed to.
        { authorId: user.id },
        {
          AND: [
            roleTarget(user),
            {
              OR: [
                { scope: 'SCHOOL' },
                ...assignments.map(({ classId }) => ({ scope: 'CLASS', classId, ...fromLeadership })),
                ...assignments.flatMap(({ classId, sectionId }) => (
                  sectionId
                    ? [{ scope: 'SECTION', sectionId, ...fromLeadership }]
                    : [{ scope: 'SECTION', section: { classId }, ...fromLeadership }]
                )),
                ...(ownSectionIds.length ? [
                  { scope: 'SECTION', sectionId: { in: ownSectionIds } },
                  { scope: 'STUDENT', student: { sectionId: { in: ownSectionIds } } },
                ] : []),
              ],
            },
          ],
        },
      ],
    };
  }
  // Assistants (and anyone else) see school-wide notices, plus whatever they posted themselves - which may
  // now be addressed to a class or a section.
  return { OR: [{ authorId: user.id }, { AND: [roleTarget(user), { scope: 'SCHOOL' }] }] };
}

const TEACHING = ['TEACHER', 'CLASS_TEACHER'];
const SCHOOL_WIDE_AUTHORS = ['ADMIN', 'PRINCIPAL', 'ASSISTANT'];

/**
 * May this teacher address `classId` (the whole class when no section is given) or one of its sections?
 * Yes with a matching assignment, or - for a single section - as that section's class teacher.
 */
async function teacherMayPost(author, classId, sectionId) {
  const assignment = await db().teacherAssignment.findFirst({
    where: {
      teacherId: author.id,
      classId,
      ...(sectionId ? { OR: [{ sectionId: null }, { sectionId }] } : { sectionId: null }),
    },
    select: { id: true },
  });
  if (assignment) return true;
  if (!sectionId) return false;
  const own = await db().section.findFirst({ where: { id: sectionId, classId, classTeacherId: author.id }, select: { id: true } });
  return Boolean(own);
}

async function validateScope(input, author) {
  const scope = input.scope;
  const { classId, sectionId, studentId } = input;
  const validShape = (
    (scope === 'SCHOOL' && !classId && !sectionId && !studentId)
    || (scope === 'CLASS' && classId && !sectionId && !studentId)
    || (scope === 'SECTION' && classId && sectionId && !studentId)
    || (scope === 'STUDENT' && classId && studentId && !sectionId)
  );
  if (!validShape) throw new AppError('Choose a valid notice audience.', 400);

  // Teachers write to the classes they teach; only the administration (and office assistants) address the whole school.
  if (scope === 'SCHOOL' && !SCHOOL_WIDE_AUTHORS.includes(author.role)) {
    throw new AppError('Only the administration can post school-wide notices.', 403);
  }
  // Assistants may address the whole school, a class or a single section, but not an individual student:
  // they have no access to class rosters.
  if (scope === 'STUDENT' && author.role === 'ASSISTANT') {
    throw new AppError('Assistants can post notices to the school, a class or a section, but not to individual students.', 403);
  }

  if (classId) {
    const schoolClass = await db().schoolClass.findUnique({ where: { id: classId }, select: { id: true } });
    if (!schoolClass) throw new AppError('Choose an existing class.', 400);
  }
  if (sectionId) {
    const section = await db().section.findUnique({ where: { id: sectionId }, select: { classId: true } });
    if (!section || section.classId !== classId) throw new AppError('Choose a section in the selected class.', 400);
  }
  if (studentId) {
    const student = await db().user.findUnique({
      where: { id: studentId },
      select: { role: true, sectionId: true, section: { select: { classId: true } } },
    });
    if (!student || student.role !== 'STUDENT' || student.section?.classId !== classId) {
      throw new AppError('Choose a student assigned to the selected class.', 400);
    }
    if (TEACHING.includes(author.role) && !await teacherMayPost(author, classId, student.sectionId)) {
      throw new AppError('You can only post student notices for your assigned sections.', 403);
    }
    return;
  }
  if (classId && TEACHING.includes(author.role) && !await teacherMayPost(author, classId, sectionId)) {
    throw new AppError('You can only post class notices for your assigned classes.', 403);
  }
}

const isLeader = (user) => LEADERSHIP.includes(user.role);

/** Visibility plus expiry: an expired notice is hidden from its audience, but its author and leadership still see it. */
async function visibleWhere(user) {
  const visibility = await noticeVisibility(user);
  if (isLeader(user)) return visibility;
  return {
    AND: [
      visibility,
      { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }, { authorId: user.id }] },
    ],
  };
}

function present(notice, user) {
  const { reads = [], _count, ...rest } = notice;
  const mine = rest.authorId === user.id;
  return {
    ...rest,
    hasAttachment: Boolean(rest.attachmentName),
    expired: Boolean(rest.expiresAt && new Date(rest.expiresAt) <= new Date()),
    // Authors see their own notices as read; everyone else gets a personal read marker.
    readAt: mine ? rest.createdAt : (reads[0]?.readAt ?? null),
    // Only people who can see who read it get the count.
    readCount: mine || isLeader(user) ? _count?.reads ?? 0 : undefined,
  };
}

async function listNotices(user) {
  const rows = await db().notice.findMany({
    where: await visibleWhere(user),
    select: {
      ...NOTICE_DETAILS,
      reads: { where: { userId: user.id }, select: { readAt: true } },
      _count: { select: { reads: true } },
    },
    orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
  });
  return rows.map((row) => present(row, user));
}

/** Record that `user` has seen these notices (only ones they are allowed to see; their own are skipped). */
async function markRead(ids, user) {
  const unique = [...new Set(ids)].slice(0, 100);
  if (!unique.length) return { marked: 0 };
  const visible = await db().notice.findMany({
    where: { AND: [{ id: { in: unique } }, await visibleWhere(user), { authorId: { not: user.id } }] },
    select: { id: true },
  });
  if (!visible.length) return { marked: 0 };
  const result = await db().noticeRead.createMany({
    data: visible.map((notice) => ({ noticeId: notice.id, userId: user.id })),
    skipDuplicates: true,
  });
  return { marked: result.count };
}

/** Who has (and has not) read a notice. Only for its author and leadership. */
async function getReaders(id, user) {
  const notice = await db().notice.findUnique({
    where: { id },
    select: { id: true, authorId: true, scope: true, recipientRoles: true, classId: true, sectionId: true, studentId: true, author: { select: { id: true, role: true } } },
  });
  if (!notice) throw new AppError('Notice not found.', 404);
  if (!isLeader(user) && notice.authorId !== user.id) throw new AppError('Only the author or an administrator can see who read a notice.', 403);
  const [audienceIds, reads] = await Promise.all([
    notificationService.usersForNotice(notice),
    db().noticeRead.findMany({
      where: { noticeId: id },
      select: { readAt: true, user: { select: { id: true, name: true, role: true } } },
      orderBy: { readAt: 'asc' },
    }),
  ]);
  const readerIds = new Set(reads.map((row) => row.user.id));
  const pendingIds = [...new Set(audienceIds)].filter((userId) => userId !== notice.authorId && !readerIds.has(userId));
  const pending = pendingIds.length
    ? await db().user.findMany({ where: { id: { in: pendingIds.slice(0, 500) } }, select: { id: true, name: true, role: true }, orderBy: { name: 'asc' } })
    : [];
  return {
    audience: readerIds.size + pendingIds.length,
    readCount: readerIds.size,
    readers: reads.map((row) => ({ ...row.user, readAt: row.readAt })),
    pending,
  };
}

async function loadOwnNotice(id, user) {
  const notice = await db().notice.findUnique({ where: { id }, select: { id: true, authorId: true, attachmentKey: true } });
  if (!notice) throw new AppError('Notice not found.', 404);
  if (!isLeader(user) && notice.authorId !== user.id) throw new AppError('You can only change notices you created.', 403);
  return notice;
}

async function setAttachment(id, file, user) {
  if (!file) throw new AppError('Choose a PDF or image to attach.', 400);
  const notice = await loadOwnNotice(id, user);
  fileService.assertValidUpload(file);
  const key = `notice-${randomUUID()}.${fileService.EXTENSION_BY_MIME[file.mimetype]}`;
  await fileStorage.save(key, file.buffer);
  try {
    const updated = await db().notice.update({
      where: { id },
      data: {
        attachmentKey: key,
        attachmentName: path.basename(file.originalname).replace(/[\r\n"]/g, '_').slice(0, 255),
        attachmentMime: file.mimetype,
        attachmentSize: file.size,
      },
      select: NOTICE_DETAILS,
    });
    if (notice.attachmentKey) await fileStorage.remove(notice.attachmentKey).catch(() => {});
    return updated;
  } catch (error) {
    await fileStorage.remove(key).catch(() => {});
    throw error;
  }
}

async function removeAttachment(id, user) {
  const notice = await loadOwnNotice(id, user);
  if (!notice.attachmentKey) return db().notice.findUnique({ where: { id }, select: NOTICE_DETAILS });
  const updated = await db().notice.update({
    where: { id },
    data: { attachmentKey: null, attachmentName: null, attachmentMime: null, attachmentSize: null },
    select: NOTICE_DETAILS,
    orderBy: [{ createdAt: 'desc' }],
  });
  await fileStorage.remove(notice.attachmentKey).catch(() => {});
  return updated;
}

/** The stored attachment, if this user may see the notice. */
async function getAttachment(id, user) {
  const notice = await db().notice.findFirst({
    where: { AND: [{ id }, await visibleWhere(user)] },
    select: { attachmentKey: true, attachmentName: true, attachmentMime: true, attachmentSize: true },
  });
  if (!notice) throw new AppError('Notice not found.', 404);
  if (!notice.attachmentKey) throw new AppError('This notice has no attachment.', 404);
  return notice;
}

function parseExpiry(value, { allowPast = false } = {}) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const date = new Date(value);
  if (!allowPast && date <= new Date()) throw new AppError('The expiry must be in the future.', 400);
  return date;
}

async function createNotice(input, author) {
  await validateScope(input, author);
  const expiresAt = parseExpiry(input.expiresAt);
  return db().notice.create({
    data: { ...input, ...(expiresAt !== undefined ? { expiresAt } : {}), authorId: author.id },
    select: NOTICE_DETAILS,
  });
}

async function updateNotice(id, changes, user) {
  const current = await db().notice.findUnique({ where: { id } });
  if (!current) throw new AppError('Notice not found.', 404);
  if (!['ADMIN', 'PRINCIPAL'].includes(user.role) && current.authorId !== user.id) {
    throw new AppError('You can only modify notices you created.', 403);
  }
  // Changing the audience replaces it outright: ids left over from the old audience must not survive.
  const audience = changes.scope
    ? { classId: null, sectionId: null, studentId: null, ...Object.fromEntries(['classId', 'sectionId', 'studentId'].filter((key) => changes[key] !== undefined).map((key) => [key, changes[key]])) }
    : {};
  const data = { ...changes, ...audience };
  // Moving the expiry to a time that is still in the past is allowed only to clear it; a new expiry must be ahead.
  if (changes.expiresAt !== undefined) data.expiresAt = parseExpiry(changes.expiresAt);
  // Fixing a typo must not depend on still being assigned to the class: only re-check the audience when it changes.
  const audienceChanged = ['scope', 'classId', 'sectionId', 'studentId'].some((key) => (
    Object.hasOwn(data, key) && (data[key] ?? null) !== (current[key] ?? null)
  ));
  if (audienceChanged) await validateScope({ ...current, ...data }, user);
  return db().notice.update({ where: { id }, data, select: NOTICE_DETAILS });
}

async function deleteNotice(id, user) {
  const current = await db().notice.findUnique({ where: { id }, select: { id: true, title: true, authorId: true } });
  if (!current) throw new AppError('Notice not found.', 404);
  if (!['ADMIN', 'PRINCIPAL'].includes(user.role) && current.authorId !== user.id) {
    throw new AppError('You can only delete notices you created.', 403);
  }
  const stored = await db().notice.findUnique({ where: { id }, select: { attachmentKey: true } });
  await db().notice.delete({ where: { id } });
  if (stored?.attachmentKey) await fileStorage.remove(stored.attachmentKey).catch(() => {});
  return current;
}

module.exports = {
  listNotices, createNotice, updateNotice, deleteNotice, noticeVisibility, visibleWhere,
  markRead, getReaders, setAttachment, removeAttachment, getAttachment,
};
