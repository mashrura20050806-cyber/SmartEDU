const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const controller = require('../controllers/notification.controller');

const router = Router();

router.use(authenticate);
router.get('/', authorize('NOTIFICATIONS', 'view'), controller.list);
router.get('/stream', authorize('NOTIFICATIONS', 'view'), controller.stream);
router.get('/unread-count', authorize('NOTIFICATIONS', 'view'), controller.unreadCount);
router.patch('/:id/read', authorize('NOTIFICATIONS', 'modify'), controller.markRead);
router.post('/read-all', authorize('NOTIFICATIONS', 'modify'), controller.markAllRead);
router.delete('/read', authorize('NOTIFICATIONS', 'modify'), controller.clearRead);
router.delete('/:id', authorize('NOTIFICATIONS', 'modify'), controller.remove);

module.exports = router;
