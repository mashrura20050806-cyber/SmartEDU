const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const controller = require('../controllers/performance.controller');
const { studentIdParamSchema } = require('../validators/classInfo.schema');
const { performanceQuerySchema } = require('../validators/marks.schema');

const router = Router();

router.use(authenticate);
router.get('/me', authorize('MARKS', 'view'), validate(performanceQuerySchema, 'query'), controller.mine);
router.get('/students/:studentId', authorize('MARKS', 'view'), validate(studentIdParamSchema, 'params'), validate(performanceQuerySchema, 'query'), controller.forStudent);

module.exports = router;
