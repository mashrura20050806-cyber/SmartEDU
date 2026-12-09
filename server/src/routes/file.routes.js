const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const { uploadSingle } = require('../middleware/upload');
const controller = require('../controllers/file.controller');
const submissionController = require('../controllers/submission.controller');

const router = Router();

router.use(authenticate);
router.get('/', authorize('FILES', 'view'), controller.list);
router.post('/', authorize('FILES', 'write'), uploadSingle('file'), controller.create);
router.get('/:id', authorize('FILES', 'view'), controller.getOne);
router.get('/:id/download', authorize('FILES', 'view'), controller.download);
router.patch('/:id', authorize('FILES', 'modify'), uploadSingle('file'), controller.update);
router.post('/:id/duplicate', authorize('FILES', 'modify'), controller.duplicate);
router.delete('/:id', authorize('FILES', 'modify'), controller.remove);

// Task submissions are nested under the task's own file resource.
router.post('/:fileId/submissions', authorize('SUBMISSIONS', 'write'), uploadSingle('file'), submissionController.submit);
router.get('/:fileId/submissions', authorize('SUBMISSIONS', 'view'), submissionController.listForTask);
router.post('/:fileId/submissions/unsubmit', authorize('SUBMISSIONS', 'write'), submissionController.unsubmit);
router.get('/:fileId/submissions/mine', authorize('SUBMISSIONS', 'view'), submissionController.mine);
router.patch('/:fileId/submissions/bulk-grade', authorize('SUBMISSIONS', 'modify'), submissionController.bulkGrade);

module.exports = router;