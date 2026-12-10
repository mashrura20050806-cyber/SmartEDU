const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const controller = require('../controllers/audit.controller');

const router = Router();

router.use(authenticate);
router.get('/', authorize('AUDIT', 'view'), controller.list);

module.exports = router;
