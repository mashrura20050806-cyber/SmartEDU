const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const controller = require('../controllers/classInfo.controller');
const { updateClassInfoSchema, sectionIdParamSchema, progressQuerySchema } = require('../validators/classInfo.schema');

const router = Router();

router.use(authenticate);
// Reading is part of the CLASSES module; who may edit a given section is decided in the service
// (the section's class teacher, the principal and the administrator).
router.get('/sections', authorize('CLASSES', 'view'), controller.sections);
router.get('/me', authorize('CLASSES', 'view'), controller.mine);
router.get('/sections/:sectionId', authorize('CLASSES', 'view'), validate(sectionIdParamSchema, 'params'), controller.overview);
router.put('/sections/:sectionId', authorize('CLASSES', 'view'), validate(sectionIdParamSchema, 'params'), validate(updateClassInfoSchema), controller.update);
router.get('/sections/:sectionId/progress', authorize('MARKS', 'view'), validate(sectionIdParamSchema, 'params'), validate(progressQuerySchema, 'query'), controller.progress);

module.exports = router;
