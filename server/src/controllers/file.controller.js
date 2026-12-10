const { z } = require('zod');
const { createFileSchema, updateFileSchema } = require('../validators/file.schema');
const fileService = require('../services/file.service');
const fileStorage = require('../utils/fileStorage');
const AppError = require('../utils/AppError');
const auditService = require('../services/audit.service');
const notificationService = require('../services/notification.service');

async function list(req, res, next) {
  try {
    const kind = req.query.kind
      ? z.enum(['MATERIAL', 'TASK']).safeParse(req.query.kind)
      : null;
    if (kind && !kind.success) throw new AppError('Choose a valid file type.', 400);
    const files = await fileService.listFiles(req.user, kind?.data);
    res.json({ data: { files }, error: null });
  } catch (error) {
    next(error);
  }
}

async function create(req, res, next) {
  try {
    const parsed = createFileSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const file = await fileService.createFile(parsed.data, req.file, req.user);
    res.status(201).json({ data: { file }, error: null });

    auditService.record({
      actor: req.user,
      action: 'FILE_UPLOADED',
      entityType: 'LearningFile',
      entityId: file.id,
      summary: `${req.user.name} uploaded "${file.title}" (${file.kind.toLowerCase()}).`,
    }).catch(() => {});
    if (file.kind === 'MATERIAL') {
      notificationService.studentsForFileScope({ classId: file.classId, sectionId: file.sectionId })
        .then((studentIds) => notificationService.notify(studentIds, {
          type: 'MATERIAL_NEW',
          title: `New study material: ${file.title}`,
          body: file.description ? String(file.description).slice(0, 140) : 'A new study material was shared with you.',
          link: '/app/files',
        }))
        .catch(() => {});
    }
    if (file.kind === 'TASK') {
      notificationService.studentsForFileScope({ classId: file.classId, sectionId: file.sectionId })
        .then((studentIds) => notificationService.notify(studentIds, {
          type: 'TASK_NEW',
          title: `New task: ${file.title}`,
          body: file.dueAt ? `Due ${new Date(file.dueAt).toLocaleString()}` : 'No due date set.',
          link: `/app/tasks/${file.id}`,
          dueAt: file.dueAt || null,
        }))
        .catch(() => {});
    }
  } catch (error) {
    next(error);
  }
}

async function download(req, res, next) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError('Invalid file ID.', 400);
    const file = await fileService.findFileVisibleToUser(id.data, req.user);
    if (!file.storageKey) throw new AppError('This post has no attachment.', 404);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Length', String(file.sizeBytes));
    res.attachment(file.originalName);
    const stream = fileStorage.open(file.storageKey);
    stream.on('error', (error) => {
      if (res.headersSent) {
        res.destroy(error);
        return;
      }
      next(error);
    });
    stream.pipe(res);
  } catch (error) {
    next(error);
  }
}

async function update(req, res, next) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError('Invalid file ID.', 400);
    // A request that only swaps the attachment has no text fields; that is still a valid change.
    const body = req.file && !Object.keys(req.body || {}).length ? { removeAttachment: false } : req.body;
    const parsed = updateFileSchema.safeParse(body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const file = await fileService.updateFile(id.data, parsed.data, req.file, req.user);
    res.json({ data: { file }, error: null });
    auditService.record({
      actor: req.user,
      action: 'FILE_UPDATED',
      entityType: 'LearningFile',
      entityId: file.id,
      summary: `${req.user.name} updated "${file.title}".`,
    }).catch(() => {});
  } catch (error) {
    next(error);
  }
}

async function duplicate(req, res, next) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError('Invalid file ID.', 400);
    const file = await fileService.duplicateFile(id.data, req.user);
    res.status(201).json({ data: { file }, error: null });
    auditService.record({
      actor: req.user,
      action: 'FILE_UPLOADED',
      entityType: 'LearningFile',
      entityId: file.id,
      summary: `${req.user.name} duplicated a ${file.kind.toLowerCase()} as "${file.title}".`,
    }).catch(() => {});
  } catch (error) {
    next(error);
  }
}

async function getOne(req, res, next) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError('Invalid file ID.', 400);
    const { storageKey: _storageKey, ...file } = await fileService.findFileVisibleToUser(id.data, req.user);
    res.json({ data: { file }, error: null });
  } catch (error) {
    next(error);
  }
}

async function remove(req, res, next) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError('Invalid file ID.', 400);
    await fileService.deleteFile(id.data, req.user);
    res.json({ data: { message: 'File deleted.' }, error: null });
    auditService.record({
      actor: req.user,
      action: 'FILE_DELETED',
      entityType: 'LearningFile',
      entityId: id.data,
      summary: `${req.user.name} deleted a file.`,
    }).catch(() => {});
  } catch (error) {
    next(error);
  }
}

module.exports = { list, create, getOne, download, update, duplicate, remove };