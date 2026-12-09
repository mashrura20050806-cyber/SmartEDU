const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const controller = require('../controllers/rollover.controller');

const router = Router();

// Year-end changes every student's class, so it needs modify access on CLASSES (administrator by default);
// the service additionally insists on the ADMIN role.
router.use(authenticate);
router.get('/years', authorize('CLASSES', 'modify'), controller.years);
router.get('/preview', authorize('CLASSES', 'modify'), controller.preview);
router.post('/prepare', authorize('CLASSES', 'modify'), controller.prepare);
router.post('/apply', authorize('CLASSES', 'modify'), controller.apply);

module.exports = router;
