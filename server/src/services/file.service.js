const { randomUUID } = require('node:crypto');
const path = require('node:path');
const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const AppError = require('../utils/AppError');
const fileStorage = require('../utils/fileStorage');
const fileRepository = require('../repositories/file.repository');

const db = () => DatabaseConnection.getInstance().getClient();
const EXTENSION_BY_MIME = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function hasValidSignature(file) {
  const buffer = file.buffer;
  if (file.mimetype === 'application/pdf') return buffer.subarray(0, 5).toString() === '%PDF-';
  if (file.mimetype === 'image/jpeg') return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (file.mimetype === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (file.mimetype === 'image/webp') {
    return buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP';
  }
  return false;
}

async function validateScope(input, user) {
  // Like notices: teachers must pick a class they teach; only the administration (and office assistants) can address everyone.
  if (['TEACHER', 'CLASS_TEACHER'].includes(user.role) && !input.classId) {
    throw new AppError('Choose a class: teachers can only share with the classes they teach.', 403);
  }
  if (input.classId) {
    const schoolClass = await db().schoolClass.findUnique({ where: { id: input.classId }, select: { id: true } });
    if (!schoolClass) throw new AppError('Choose an existing class.', 400);
  }
  if (input.sectionId) {
    const section = await db().section.findUnique({ where: { id: input.sectionId }, select: { classId: true } });
    if (!section || section.classId !== input.classId) {
      throw new AppError('Choose a section in the selected class.', 400);
    }
  }
  if (['TEACHER', 'CLASS_TEACHER'].includes(user.role) && input.classId) {
    const assignment = await db().teacherAssignment.findFirst({
      where: {
        teacherId: user.id,
        classId: input.classId,
        OR: [{ sectionId: null }, ...(input.sectionId ? [{ sectionId: input.sectionId }] : [])],
      },
      select: { id: true },
    }) || await db().section.findFirst({
      // A class teacher may also share with the section they are in charge of.
      where: {
        classTeacherId: user.id,
        classId: input.classId,
        ...(input.sectionId ? { id: input.sectionId } : {}),
      },
      select: { id: true },
    });
    if (!assignment) throw new AppError('You can only upload materials for your assigned classes.', 403);
  }
}

async function visibleWhere(user) {
  if (['ADMIN', 'PRINCIPAL'].includes(user.role)) return {};
  // Assistants see school-wide files and their own uploads, not every class's materials and tasks.
  if (user.role === 'ASSISTANT') return { OR: [{ classId: null }, { uploaderId: user.id }] };
  if (user.role === 'STUDENT') {
    const account = await db().user.findUnique({
      where: { id: user.id },
      select: { sectionId: true, section: { select: { classId: true } } },
    });
    if (!account?.section) return { classId: null };
    return {
      OR: [
        { classId: null },
        { classId: account.section.classId, OR: [{ sectionId: null }, { sectionId: account.sectionId }] },
      ],
    };
  }
  if (user.role === 'TEACHER' || user.role === 'CLASS_TEACHER') {
    const [teaching, inCharge] = await Promise.all([
      db().teacherAssignment.findMany({
        where: { teacherId: user.id },
        select: { classId: true, sectionId: true },
      }),
      // Sections this person is class teacher of count even without a separate assignment row.
      db().section.findMany({ where: { classTeacherId: user.id }, select: { classId: true, id: true } }),
    ]);
    const assignments = [...teaching, ...inCharge.map(({ classId, id }) => ({ classId, sectionId: id }))];
    // Study materials are shared with every teacher of the class. Tasks are not: a teacher sees the tasks
    // they set themselves, plus the tasks given to a section they are class teacher of.
    return {
      OR: [
        { uploaderId: user.id },
        ...(inCharge.length ? [{ kind: 'TASK', sectionId: { in: inCharge.map(({ id }) => id) } }] : []),
        {
          kind: 'MATERIAL',
          OR: [
            { classId: null },
            ...assignments.map(({ classId, sectionId }) => ({
              classId,
              OR: [{ sectionId: null }, ...(sectionId ? [{ sectionId }] : [])],
            })),
          ],
        },
      ],
    };
  }
  return { classId: null };
}

/**
 * May `user` review and grade this task? The teacher who set it, the administration, and the class teacher
 * of the section the task was given to. `inChargeSectionIds` is that person's list from inChargeSections().
 */
const canReviewTask = (task, user, inChargeSectionIds = []) => task.uploaderId === user.id
  || ['ADMIN', 'PRINCIPAL'].includes(user.role)
  || Boolean(task.sectionId && inChargeSectionIds.includes(task.sectionId));

/** Ids of the sections this teacher is class teacher of (empty for everyone else). */
async function inChargeSections(user) {
  if (!['TEACHER', 'CLASS_TEACHER'].includes(user.role)) return [];
  const sections = await db().section.findMany({ where: { classTeacherId: user.id }, select: { id: true } });
  return sections.map((section) => section.id);
}

/** Async convenience for services that review a single task. */
async function canReview(task, user) {
  if (canReviewTask(task, user)) return true;
  return canReviewTask(task, user, await inChargeSections(user));
}

/** Adds `stats` (assigned / turned in / graded) to each task the viewer is allowed to review. */
async function attachTaskStats(files, user) {
  const inCharge = await inChargeSections(user);
  const reviewable = files.filter((file) => file.kind === 'TASK' && canReviewTask(file, user, inCharge));
  if (!reviewable.length) return files;

  const [grouped, students] = await Promise.all([
    db().taskSubmission.groupBy({
      by: ['fileId', 'status'],
      where: { fileId: { in: reviewable.map((file) => file.id) } },
      _count: { _all: true },
    }),
    // Head-counts per section (one row per section), instead of loading every student in the school.
    Promise.all([
      db().user.groupBy({
        by: ['sectionId'],
        where: { role: 'STUDENT', status: 'ACTIVE', sectionId: { not: null } },
        _count: { _all: true },
      }),
      db().section.findMany({ select: { id: true, classId: true } }),
    ]),
  ]);
  const [sectionCounts, sectionRows] = students;
  const classOfSection = new Map(sectionRows.map((row) => [row.id, row.classId]));
  const statsByFile = new Map();
  for (const row of grouped) {
    const stats = statsByFile.get(row.fileId) || { turnedIn: 0, graded: 0, drafts: 0, waiting: 0 };
    if (row.status === 'DRAFT') stats.drafts += row._count._all;
    else stats.turnedIn += row._count._all;
    if (row.status === 'GRADED') stats.graded += row._count._all;
    if (['SUBMITTED', 'LATE'].includes(row.status)) stats.waiting += row._count._all;
    statsByFile.set(row.fileId, stats);
  }
  const assignedFor = (file) => sectionCounts.reduce((total, row) => {
    if (file.classId) {
      if (classOfSection.get(row.sectionId) !== file.classId) return total;
      if (file.sectionId && row.sectionId !== file.sectionId) return total;
    }
    return total + row._count._all;
  }, 0);

  return files.map((file) => (reviewable.includes(file)
    ? { ...file, stats: { assigned: assignedFor(file), turnedIn: 0, graded: 0, drafts: 0, waiting: 0, ...statsByFile.get(file.id) } }
    : file));
}

async function listFiles(user, kind) {
  const files = await fileRepository.findMany({
    ...(kind ? { kind } : {}),
    ...await visibleWhere(user),
  });
  return attachTaskStats(files, user);
}

function assertValidUpload(file) {
  if (!EXTENSION_BY_MIME[file.mimetype] || !hasValidSignature(file)) {
    throw new AppError('The file contents do not match a supported PDF or image type.', 400);
  }
}

async function createFile(input, file, user) {
  // Study materials are the file itself; a task can be just instructions.
  if (!file && input.kind === 'MATERIAL') throw new AppError('Choose a PDF or image file to upload.', 400);
  if (file) assertValidUpload(file);
  await validateScope(input, user);
  const storageKey = file ? `${randomUUID()}.${EXTENSION_BY_MIME[file.mimetype]}` : null;
  const originalName = file ? path.basename(file.originalname).replace(/[\r\n"]/g, '_').slice(0, 255) : null;
  if (storageKey) await fileStorage.save(storageKey, file.buffer);
  try {
    return await fileRepository.create({
        title: input.title,
        description: input.description || null,
        kind: input.kind,
        originalName,
        storageKey,
        mimeType: file?.mimetype || null,
        sizeBytes: file?.size ?? null,
        dueAt: input.dueAt ? new Date(input.dueAt) : null,
        points: input.kind === 'TASK' ? (input.points ?? null) : null,
        topic: input.topic || null,
        allowLate: input.kind === 'TASK' ? (input.allowLate ?? true) : true,
        classId: input.classId || null,
        sectionId: input.sectionId || null,
        uploaderId: user.id,
    });
  } catch (error) {
    if (storageKey) await fileStorage.remove(storageKey).catch(() => {});
    if (error.code === 'P2003') throw new AppError('The selected class or section no longer exists.', 400);
    throw error;
  }
}

async function findFileVisibleToUser(id, user) {
  const file = await fileRepository.findFirstVisible(id, await visibleWhere(user));
  if (!file) throw new AppError('File not found.', 404);
  return file;
}

async function canModify(file, user) {
  if (user.role === 'ADMIN' || file.uploaderId === user.id) return;
  throw new AppError('You can only modify files you uploaded.', 403);
}

async function updateFile(id, changes, newFile, user) {
  const existing = await fileRepository.findRaw(id);
  if (!existing) throw new AppError('File not found.', 404);
  await canModify(existing, user);
  if (existing.kind === 'TASK' && Object.hasOwn(changes, 'dueAt') && !changes.dueAt) {
    throw new AppError('Tasks must have a due date.', 400);
  }
  const { removeAttachment, ...fields } = changes;
  const data = { ...fields };
  if (Object.hasOwn(data, 'dueAt')) data.dueAt = data.dueAt ? new Date(data.dueAt) : null;
  if (existing.kind !== 'TASK') delete data.points;
  Object.keys(data).forEach((key) => { if (data[key] === undefined) delete data[key]; });

  let newKey = null;
  if (newFile) {
    assertValidUpload(newFile);
    newKey = `${randomUUID()}.${EXTENSION_BY_MIME[newFile.mimetype]}`;
    await fileStorage.save(newKey, newFile.buffer);
    Object.assign(data, {
      storageKey: newKey,
      originalName: path.basename(newFile.originalname).replace(/[\r\n"]/g, '_').slice(0, 255),
      mimeType: newFile.mimetype,
      sizeBytes: newFile.size,
    });
  } else if (removeAttachment) {
    if (existing.kind === 'MATERIAL') throw new AppError('Study materials need a file. Upload a replacement instead.', 400);
    Object.assign(data, { storageKey: null, originalName: null, mimeType: null, sizeBytes: null });
  }
  if (!Object.keys(data).length) return fileRepository.findDetails(id);

  let updated;
  try {
    updated = await fileRepository.update(id, data);
  } catch (error) {
    if (newKey) await fileStorage.remove(newKey);
    throw error;
  }
  if ((newFile || removeAttachment) && existing.storageKey) await fileStorage.remove(existing.storageKey);
  return updated;
}

/** "Reuse post": copies a task or material (including its attachment) so it can be reassigned. */
async function duplicateFile(id, user) {
  const source = await fileRepository.findRaw(id);
  if (!source) throw new AppError('File not found.', 404);
  await canModify(source, user);
  let storageKey = null;
  if (source.storageKey) {
    storageKey = `${randomUUID()}.${path.extname(source.storageKey).slice(1)}`;
    await fileStorage.copy(source.storageKey, storageKey);
  }
  try {
    return await fileRepository.create({
        title: `${source.title} (copy)`.slice(0, 160),
        description: source.description,
        kind: source.kind,
        originalName: source.originalName,
        storageKey,
        mimeType: source.mimeType,
        sizeBytes: source.sizeBytes,
        dueAt: source.kind === 'TASK' ? new Date(Date.now() + 7 * 86400000) : null,
        points: source.points,
        topic: source.topic,
        allowLate: source.allowLate,
        classId: source.classId,
        sectionId: source.sectionId,
        uploaderId: user.id,
    });
  } catch (error) {
    if (storageKey) await fileStorage.remove(storageKey);
    throw error;
  }
}

async function deleteFile(id, user) {
  const existing = await fileRepository.findRaw(id);
  if (!existing) throw new AppError('File not found.', 404);
  await canModify(existing, user);
  const submissions = await fileRepository.submissionStorageKeys(id);
  await fileRepository.remove(id);
  // Remove stored bytes only after the rows are gone, so a failed delete never orphans a database record.
  await Promise.all([existing.storageKey, ...submissions.map((row) => row.storageKey)]
    .filter(Boolean)
    .map((key) => fileStorage.remove(key).catch(() => {})));
}

module.exports = {
  listFiles, createFile, findFileVisibleToUser, updateFile, duplicateFile, deleteFile, hasValidSignature,
  assertValidUpload, canReviewTask, canReview, inChargeSections, visibleWhere, EXTENSION_BY_MIME,
};