const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const controller = require('../controllers/template.controller');

const router = Router();

router.use(authenticate);
router.get('/', authorize('FILES', 'write'), controller.list);
router.post('/', authorize('FILES', 'write'), controller.create);
router.patch('/:id', authorize('FILES', 'write'), controller.update);
router.delete('/:id', authorize('FILES', 'write'), controller.remove);
router.post('/:id/apply', authorize('FILES', 'write'), controller.apply);

module.exports = router;
