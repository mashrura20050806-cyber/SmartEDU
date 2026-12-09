const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const controller = require('../controllers/class.controller');

const router = Router();

router.use(authenticate);
// Assistants only read the list, to pick an audience for the notices and tasks they post.
router.get('/', authorize.orRole('CLASSES', 'view', ['ASSISTANT']), controller.list);
router.post('/', authorize('CLASSES', 'write'), controller.create);
router.post('/standard-setup', authorize('CLASSES', 'write'), controller.standardSetup);
router.patch('/:id', authorize('CLASSES', 'modify'), controller.update);
router.post('/:id/archive', authorize('CLASSES', 'modify'), controller.archive);

module.exports = router;