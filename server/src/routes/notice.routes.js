const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const { uploadSingle } = require('../middleware/upload');
const controller = require('../controllers/notice.controller');

const router = Router();

router.use(authenticate);
router.get('/', authorize('NOTICE', 'view'), controller.list);
router.post('/', authorize('NOTICE', 'write'), controller.create);
router.post('/read', authorize('NOTICE', 'view'), controller.markRead);
router.get('/:id/readers', authorize('NOTICE', 'view'), controller.readers);
router.get('/:id/attachment', authorize('NOTICE', 'view'), controller.download);
router.put('/:id/attachment', authorize('NOTICE', 'write'), uploadSingle('file'), controller.attach);
router.delete('/:id/attachment', authorize('NOTICE', 'write'), controller.detach);
router.patch('/:id', authorize('NOTICE', 'modify'), controller.update);
// Authors may remove their own notices (checked in the service); leadership may remove any.
router.delete('/:id', authorize('NOTICE', 'write'), controller.remove);

module.exports = router;