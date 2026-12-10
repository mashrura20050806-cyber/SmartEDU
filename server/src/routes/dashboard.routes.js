const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const controller = require('../controllers/dashboard.controller');

const router = Router();

router.use(authenticate);
router.get('/', authorize('DASHBOARD', 'view'), controller.get);

module.exports = router;
