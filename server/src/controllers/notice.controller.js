const { z } = require('zod');
const { createNoticeSchema, updateNoticeSchema, markReadSchema } = require('../validators/notice.schema');
const noticeService = require('../services/notice.service');
const AppError = require('../utils/AppError');
const auditService = require('../services/audit.service');
const notificationService = require('../services/notification.service');
const fileStorage = require('../utils/fileStorage');

const noticeId = (req) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) throw new AppError('Invalid notice ID.', 400);
  return id.data;
};

async function list(req, res, next) {
  try {
    const notices = await noticeService.listNotices(req.user);
    res.json({ data: { notices }, error: null });
  } catch (error) {
    next(error);
  }
}

async function create(req, res, next) {
  try {
    const parsed = createNoticeSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const notice = await noticeService.createNotice(parsed.data, req.user);
    res.status(201).json({ data: { notice }, error: null });

    auditService.record({
      actor: req.user,
      action: 'NOTICE_CREATED',
      entityType: 'Notice',
      entityId: notice.id,
      summary: `${req.user.name} published "${notice.title}".`,
    }).catch(() => {});
    notificationService.usersForNotice(notice)
      .then((userIds) => notificationService.notify(
        userIds.filter((userId) => userId !== req.user.id),
        { type: 'NOTICE', title: 'New notice', body: notice.title, link: `/app/notices?notice=${notice.id}` },
      ))
      .catch(() => {});
  } catch (error) {
    next(error);
  }
}

async function update(req, res, next) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError('Invalid notice ID.', 400);
    const parsed = updateNoticeSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const notice = await noticeService.updateNotice(id.data, parsed.data, req.user);
    res.json({ data: { notice }, error: null });
    auditService.record({
      actor: req.user,
      action: 'NOTICE_UPDATED',
      entityType: 'Notice',
      entityId: notice.id,
      summary: `${req.user.name} updated "${notice.title}".`,
    }).catch(() => {});
  } catch (error) {
    next(error);
  }
}

async function remove(req, res, next) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError('Invalid notice ID.', 400);
    const notice = await noticeService.deleteNotice(id.data, req.user);
    res.json({ data: { deleted: true }, error: null });
    auditService.record({
      actor: req.user,
      action: 'NOTICE_DELETED',
      entityType: 'Notice',
      entityId: notice.id,
      summary: `${req.user.name} deleted "${notice.title}".`,
    }).catch(() => {});
  } catch (error) {
    next(error);
  }
}

async function markRead(req, res, next) {
  try {
    const parsed = markReadSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    res.json({ data: await noticeService.markRead(parsed.data.ids, req.user), error: null });
  } catch (error) {
    next(error);
  }
}

async function readers(req, res, next) {
  try {
    res.json({ data: await noticeService.getReaders(noticeId(req), req.user), error: null });
  } catch (error) {
    next(error);
  }
}

async function attach(req, res, next) {
  try {
    const notice = await noticeService.setAttachment(noticeId(req), req.file, req.user);
    res.json({ data: { notice }, error: null });
  } catch (error) {
    next(error);
  }
}

async function detach(req, res, next) {
  try {
    const notice = await noticeService.removeAttachment(noticeId(req), req.user);
    res.json({ data: { notice }, error: null });
  } catch (error) {
    next(error);
  }
}

async function download(req, res, next) {
  try {
    const file = await noticeService.getAttachment(noticeId(req), req.user);
    res.setHeader('Content-Type', file.attachmentMime);
    res.setHeader('Content-Length', String(file.attachmentSize));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.attachment(file.attachmentName);
    const stream = fileStorage.open(file.attachmentKey);
    stream.on('error', (error) => {
      if (res.headersSent) { res.destroy(error); return; }
      next(error);
    });
    stream.pipe(res);
  } catch (error) {
    next(error);
  }
}

module.exports = { list, create, update, remove, markRead, readers, attach, detach, download };
