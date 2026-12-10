const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const controller = require('../controllers/submission.controller');

const router = Router();

router.use(authenticate);
router.get('/mine', authorize('SUBMISSIONS', 'view'), controller.myAll);
router.get('/:id/download', authorize('SUBMISSIONS', 'view'), controller.download);
router.patch('/:id', authorize('SUBMISSIONS', 'modify'), controller.grade);
router.get('/:id/comments', authorize('SUBMISSIONS', 'view'), controller.listComments);
router.post('/:id/comments', authorize('SUBMISSIONS', 'view'), controller.addComment);

module.exports = router;
