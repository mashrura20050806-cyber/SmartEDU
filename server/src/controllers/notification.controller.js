const { z } = require('zod');
const notificationService = require('../services/notification.service');
const AppError = require('../utils/AppError');
const hub = require('../services/notificationHub');

async function list(req, res, next) {
  try {
    const unreadOnly = req.query.unread === 'true';
    const page = await notificationService.listForUser(req.user.id, { unreadOnly, take: req.query.take, before: req.query.before });
    res.json({ data: page, error: null });
  } catch (error) {
    next(error);
  }
}

async function unreadCount(req, res, next) {
  try {
    const count = await notificationService.unreadCount(req.user.id);
    res.json({ data: { count }, error: null });
  } catch (error) {
    next(error);
  }
}

async function markRead(req, res, next) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError('Invalid notification ID.', 400);
    await notificationService.markRead(id.data, req.user.id);
    res.json({ data: { message: 'Notification marked as read.' }, error: null });
  } catch (error) {
    next(error);
  }
}

async function markAllRead(req, res, next) {
  try {
    await notificationService.markAllRead(req.user.id);
    res.json({ data: { message: 'All notifications marked as read.' }, error: null });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /notifications/stream - a Server-Sent Events connection that stays open for as long as the tab does.
 * The browser's EventSource reconnects by itself (after `retry`), and every (re)connect starts with a
 * `ready` frame carrying the current unread count so the client can catch up on anything it missed.
 */
async function stream(req, res, next) {
  try {
    const userId = req.user.id;
    const count = await notificationService.unreadCount(userId);

    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // stop nginx-style proxies from buffering the stream
    });
    req.socket.setTimeout(0);
    req.socket.setNoDelay(true);
    res.flushHeaders();
    res.write('retry: 4000\n\n');
    hub.NotificationHub.frame(res, 'ready', { unread: count });

    const unsubscribe = hub.subscribe(userId, res);
    req.on('close', unsubscribe);
  } catch (error) {
    next(error);
  }
}

async function remove(req, res, next) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError('Invalid notification ID.', 400);
    await notificationService.remove(id.data, req.user.id);
    res.json({ data: { message: 'Notification removed.' }, error: null });
  } catch (error) {
    next(error);
  }
}

async function clearRead(req, res, next) {
  try {
    res.json({ data: await notificationService.clearRead(req.user.id), error: null });
  } catch (error) {
    next(error);
  }
}

module.exports = { list, unreadCount, markRead, markAllRead, stream, remove, clearRead };
