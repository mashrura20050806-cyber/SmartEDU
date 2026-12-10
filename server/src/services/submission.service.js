const { randomUUID } = require('node:crypto');
const path = require('node:path');
const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const AppError = require('../utils/AppError');
const fileStorage = require('../utils/fileStorage');
const fileService = require('./file.service');
const auditService = require('./audit.service');
const notificationService = require('./notification.service');

const db = () => DatabaseConnection.getInstance().getClient();

const SUBMISSION_DETAILS = {
  id: true,
  fileId: true,
  studentId: true,
  originalName: true,
  mimeType: true,
  sizeBytes: true,
  note: true,
  textResponse: true,
  status: true,
  grade: true,
  feedback: true,
  submittedAt: true,
  gradedById: true,
  gradedAt: true,
  createdAt: true,
  updatedAt: true,
  student: { select: { id: true, name: true, rollNumber: true } },
  gradedBy: { select: { id: true, name: true } },
};

/** The students a task was given to: its section, else its class, else every student who is in a section. */
const taskAudience = (task) => (task.sectionId
  ? { sectionId: task.sectionId }
  : task.classId ? { section: { classId: task.classId } } : { sectionId: { not: null } });

/**
 * "Your work" on a task. A student can attach a file and/or type an answer, then either
 * save it as a draft or turn it in. Turned-in work can be unsubmitted until it is graded.
 */
async function submitTask(fileId, input, uploadedFile, user) {
  if (user.role !== 'STUDENT') throw new AppError('Only students can submit tasks.', 403);
  const task = await fileService.findFileVisibleToUser(fileId, user);
  if (task.kind !== 'TASK') throw new AppError('This file is not a task.', 400);
  if (uploadedFile) fileService.assertValidUpload(uploadedFile);

  const existing = await db().taskSubmission.findUnique({ where: { fileId_studentId: { fileId, studentId: user.id } } });
  if (existing?.status === 'GRADED') {
    throw new AppError('This task has already been graded and can no longer be changed.', 400);
  }

  const turnIn = input.turnIn !== false;
  // Work the teacher sent back for changes is a fresh request from the teacher: it can be turned in again after the
  // due date even when the task refuses late work, and it is not counted as late.
  const returnedForChanges = existing?.status === 'RETURNED';
  const isLate = !returnedForChanges && Boolean(task.dueAt && new Date() > new Date(task.dueAt));
  if (turnIn && isLate && !task.allowLate) {
    throw new AppError('The due date has passed and this task no longer accepts late work.', 400);
  }

  const textResponse = input.textResponse === undefined ? existing?.textResponse ?? null : (input.textResponse || null);
  const keepFile = existing?.storageKey && !uploadedFile && !input.removeAttachment;
  if (turnIn && !uploadedFile && !keepFile && !textResponse) {
    throw new AppError('Add a file or write an answer before turning in.', 400);
  }

  let storageKey = null;
  let fileFields = { originalName: null, storageKey: null, mimeType: null, sizeBytes: null };
  if (uploadedFile) {
    storageKey = `${randomUUID()}.${fileService.EXTENSION_BY_MIME[uploadedFile.mimetype]}`;
    await fileStorage.save(storageKey, uploadedFile.buffer);
    fileFields = {
      originalName: path.basename(uploadedFile.originalname).replace(/[\r\n"]/g, '_').slice(0, 255),
      storageKey,
      mimeType: uploadedFile.mimetype,
      sizeBytes: uploadedFile.size,
    };
  } else if (keepFile) {
    fileFields = {
      originalName: existing.originalName, storageKey: existing.storageKey, mimeType: existing.mimeType, sizeBytes: existing.sizeBytes,
    };
  }

  const data = {
    fileId,
    studentId: user.id,
    ...fileFields,
    note: input.note === undefined ? existing?.note ?? null : (input.note || null),
    textResponse,
    status: turnIn ? (isLate ? 'LATE' : 'SUBMITTED') : 'DRAFT',
    submittedAt: new Date(),
    grade: null,
    feedback: null,
    gradedById: null,
    gradedAt: null,
  };

  let submission;
  try {
    submission = existing
      ? await db().taskSubmission.update({ where: { id: existing.id }, data, select: SUBMISSION_DETAILS })
      : await db().taskSubmission.create({ data, select: SUBMISSION_DETAILS });
  } catch (error) {
    if (storageKey) await fileStorage.remove(storageKey).catch(() => {});
    throw error;
  }
  // The previous attachment is only removed once the new row is safely stored (and only if it was replaced).
  if (existing?.storageKey && existing.storageKey !== fileFields.storageKey) {
    await fileStorage.remove(existing.storageKey).catch(() => {});
  }

  if (turnIn) {
    const wasTurnedIn = existing && existing.status !== 'DRAFT';
    auditService.record({
      actor: user,
      action: 'SUBMISSION_CREATED',
      entityType: 'TaskSubmission',
      entityId: submission.id,
      summary: `${user.name} ${wasTurnedIn ? 'resubmitted' : 'turned in'} "${task.title}"${isLate ? ' (late)' : ''}.`,
    }).catch(() => {});
    notificationService.notify(task.uploaderId, {
      type: 'TASK_SUBMITTED',
      title: `${user.name} turned in "${task.title}"`,
      body: isLate ? 'Turned in after the due date.' : 'Ready to review.',
      link: `/app/files/${fileId}/submissions`,
    }).catch(() => {});
  }

  return submission;
}

/** Takes turned-in work back to a draft, so the student can change it. Not possible once graded. */
async function unsubmitTask(fileId, user) {
  if (user.role !== 'STUDENT') throw new AppError('Only students can unsubmit tasks.', 403);
  const task = await fileService.findFileVisibleToUser(fileId, user);
  const existing = await db().taskSubmission.findUnique({ where: { fileId_studentId: { fileId, studentId: user.id } } });
  if (!existing) throw new AppError('You have not turned in this task.', 404);
  if (existing.status === 'GRADED') throw new AppError('Graded work cannot be unsubmitted.', 400);
  // Taking work back after the deadline of a task that refuses late work would leave the student unable to turn it in again.
  if (task.dueAt && new Date() > new Date(task.dueAt) && !task.allowLate) {
    throw new AppError('The due date has passed and this task no longer accepts late work, so it cannot be unsubmitted.', 400);
  }
  return db().taskSubmission.update({ where: { id: existing.id }, data: { status: 'DRAFT' }, select: SUBMISSION_DETAILS });
}

/** The uploader (or an admin/principal) reviewing every submission for one task, with the full roster. */
async function listSubmissionsForTask(fileId, user) {
  const task = await fileService.findFileVisibleToUser(fileId, user);
  if (task.kind !== 'TASK') throw new AppError('This file is not a task.', 400);
  if (!await fileService.canReview(task, user)) {
    throw new AppError('You can only review submissions for tasks you assigned.', 403);
  }
  const { storageKey: _storageKey, ...publicTask } = task;
  const [submissions, roster] = await Promise.all([
    db().taskSubmission.findMany({
      where: { fileId, status: { not: 'DRAFT' } },
      select: SUBMISSION_DETAILS,
      orderBy: [{ submittedAt: 'desc' }],
    }),
    db().user.findMany({
      where: { role: 'STUDENT', status: 'ACTIVE', ...taskAudience(task) },
      select: { id: true, name: true, rollNumber: true },
      orderBy: [{ rollNumber: 'asc' }, { name: 'asc' }],
    }),
  ]);
  return { task: publicTask, submissions, roster };
}

/** A student checking their own status on one task. */
async function getMySubmission(fileId, user) {
  await fileService.findFileVisibleToUser(fileId, user);
  return db().taskSubmission.findUnique({
    where: { fileId_studentId: { fileId, studentId: user.id } },
    select: SUBMISSION_DETAILS,
  });
}

/** Everything a student has ever submitted, newest first - powers "My tasks". */
async function listMySubmissions(user) {
  return db().taskSubmission.findMany({
    where: { studentId: user.id },
    select: {
      ...SUBMISSION_DETAILS,
      file: { select: { id: true, title: true, dueAt: true, kind: true } },
    },
    orderBy: [{ submittedAt: 'desc' }],
  });
}

async function findSubmissionOwnedOrGradable(id, user) {
  const submission = await db().taskSubmission.findUnique({
    where: { id },
    include: { file: { select: { id: true, title: true, uploaderId: true, sectionId: true, dueAt: true, points: true } } },
  });
  if (!submission) throw new AppError('Submission not found.', 404);
  const canSee = submission.studentId === user.id || await fileService.canReview(submission.file, user);
  if (!canSee) throw new AppError('Submission not found.', 404);
  return submission;
}

async function downloadSubmission(id, user) {
  const submission = await findSubmissionOwnedOrGradable(id, user);
  if (!submission.storageKey) throw new AppError('This submission has no attached file.', 404);
  return submission;
}

async function gradeSubmission(id, changes, user) {
  const submission = await findSubmissionOwnedOrGradable(id, user);
  if (!await fileService.canReview(submission.file, user)) {
    throw new AppError('You can only grade submissions for tasks you assigned.', 403);
  }
  if (submission.status === 'DRAFT') throw new AppError('This work has not been turned in yet.', 400);
  if (changes.grade != null && submission.file.points != null && changes.grade > submission.file.points) {
    throw new AppError(`The grade cannot be higher than the task's ${submission.file.points} points.`, 400);
  }
  const data = { ...changes, status: changes.status || 'GRADED', gradedById: user.id, gradedAt: new Date() };
  const updated = await db().taskSubmission.update({ where: { id }, data, select: SUBMISSION_DETAILS });

  auditService.record({
    actor: user,
    action: 'SUBMISSION_GRADED',
    entityType: 'TaskSubmission',
    entityId: id,
    summary: `${user.name} graded "${submission.file.title}" for ${updated.student.name}.`,
    metadata: { grade: updated.grade, status: updated.status },
  }).catch(() => {});
  notificationService.notify(submission.studentId, {
    type: 'TASK_GRADED',
    title: `"${submission.file.title}" was graded`,
    body: updated.grade != null ? `Score: ${updated.grade}` : (updated.feedback || 'Feedback is ready.'),
    link: `/app/tasks/${submission.fileId}`,
  }).catch(() => {});

  return updated;
}

async function canCommentOn(submission, user) {
  return submission.studentId === user.id || fileService.canReview(submission.file, user);
}

/** A private thread on one submission, visible only to the student and the task's grader. */
async function listComments(submissionId, user) {
  const submission = await findSubmissionOwnedOrGradable(submissionId, user);
  if (!await canCommentOn(submission, user)) throw new AppError('You cannot view this thread.', 403);
  return db().submissionComment.findMany({
    where: { submissionId },
    select: { id: true, body: true, createdAt: true, author: { select: { id: true, name: true, role: true } } },
    orderBy: [{ createdAt: 'asc' }],
  });
}

async function addComment(submissionId, body, user) {
  const submission = await findSubmissionOwnedOrGradable(submissionId, user);
  if (!await canCommentOn(submission, user)) throw new AppError('You cannot comment on this submission.', 403);
  const comment = await db().submissionComment.create({
    data: { submissionId, authorId: user.id, body },
    select: { id: true, body: true, createdAt: true, author: { select: { id: true, name: true, role: true } } },
  });
  // A student's comment goes to everyone who can grade the work (the uploader and the section's class teacher);
  // a teacher's comment goes to the student.
  let recipients = [submission.studentId];
  if (submission.studentId === user.id) {
    const student = await db().user.findUnique({ where: { id: user.id }, select: { section: { select: { classTeacherId: true } } } });
    const classTeacherId = submission.file.sectionId && student?.section?.classTeacherId;
    recipients = [submission.file.uploaderId, ...(classTeacherId ? [classTeacherId] : [])];
  }
  notificationService.notify(recipients.filter((id) => id !== user.id), {
    type: 'SUBMISSION_COMMENT',
    title: `New comment on "${submission.file.title}"`,
    body: body.length > 140 ? `${body.slice(0, 140)}…` : body,
    link: user.role === 'STUDENT' ? `/app/files/${submission.fileId}/submissions` : `/app/tasks/${submission.fileId}`,
  }).catch(() => {});
  return comment;
}

/** Grade several submissions for one task at once, e.g. "everyone who didn't turn it in gets a zero". */
async function bulkGrade(fileId, { submissionIds = [], grade, feedback, status, gradeMissing = false }, user) {
  const task = await fileService.findFileVisibleToUser(fileId, user);
  if (!await fileService.canReview(task, user)) {
    throw new AppError('You can only grade submissions for tasks you assigned.', 403);
  }
  if (grade != null && task.points != null && grade > task.points) {
    throw new AppError(`The grade cannot be higher than the task's ${task.points} points.`, 400);
  }
  const finalStatus = status || 'GRADED';
  // Work out exactly which rows are touched (this task, turned in) so that only those students are told.
  const eligible = await db().taskSubmission.findMany({
    where: { id: { in: submissionIds }, fileId, status: { not: 'DRAFT' } },
    select: { id: true, studentId: true },
  });
  const now = new Date();
  const result = eligible.length
    ? await db().taskSubmission.updateMany({
      where: { id: { in: eligible.map((row) => row.id) } },
      data: {
        ...(grade !== undefined ? { grade } : {}),
        ...(feedback !== undefined ? { feedback } : {}),
        status: finalStatus,
        gradedById: user.id,
        gradedAt: now,
      },
    })
    : { count: 0 };

  // "Everyone who didn't turn it in gets a zero": students in the task's audience with no turned-in work.
  let missingStudentIds = [];
  if (gradeMissing) {
    const missingGrade = grade ?? 0;
    if (task.points != null && missingGrade > task.points) {
      throw new AppError(`The grade cannot be higher than the task's ${task.points} points.`, 400);
    }
    const roster = await db().user.findMany({
      where: { role: 'STUDENT', status: 'ACTIVE', ...taskAudience(task) },
      select: { id: true },
    });
    const existing = await db().taskSubmission.findMany({
      where: { fileId, studentId: { in: roster.map((row) => row.id) } },
      select: { id: true, studentId: true, status: true },
    });
    const turnedIn = new Set(existing.filter((row) => row.status !== 'DRAFT').map((row) => row.studentId));
    const draftOf = new Map(existing.filter((row) => row.status === 'DRAFT').map((row) => [row.studentId, row.id]));
    missingStudentIds = roster.map((row) => row.id).filter((id) => !turnedIn.has(id));
    const fields = {
      grade: missingGrade, feedback: feedback ?? 'Not turned in.', status: 'GRADED', gradedById: user.id, gradedAt: now,
    };
    await db().$transaction(missingStudentIds.map((studentId) => (draftOf.has(studentId)
      ? db().taskSubmission.update({ where: { id: draftOf.get(studentId) }, data: fields })
      : db().taskSubmission.create({ data: { fileId, studentId, ...fields } }))));
  }

  const total = result.count + missingStudentIds.length;
  auditService.record({
    actor: user,
    action: 'SUBMISSION_GRADED',
    entityType: 'LearningFile',
    entityId: fileId,
    summary: `${user.name} bulk-graded ${total} submission(s) for "${task.title}".`,
    metadata: { grade, status: finalStatus, gradedMissing: missingStudentIds.length },
  }).catch(() => {});
  if (eligible.length) {
    notificationService.notify(eligible.map((row) => row.studentId), {
      type: 'TASK_GRADED',
      title: finalStatus === 'RETURNED' ? `"${task.title}" needs changes` : `"${task.title}" was graded`,
      body: grade != null ? `Score: ${grade}` : 'Feedback is ready.',
      link: `/app/tasks/${fileId}`,
    }).catch(() => {});
  }
  if (missingStudentIds.length) {
    notificationService.notify(missingStudentIds, {
      type: 'TASK_GRADED',
      title: `"${task.title}" was marked as not turned in`,
      body: `Score: ${grade ?? 0}`,
      link: `/app/tasks/${fileId}`,
    }).catch(() => {});
  }
  return { count: total, gradedMissing: missingStudentIds.length };
}

module.exports = {
  submitTask,
  unsubmitTask,
  listSubmissionsForTask,
  getMySubmission,
  listMySubmissions,
  downloadSubmission,
  gradeSubmission,
  listComments,
  addComment,
  bulkGrade,
};
