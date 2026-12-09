const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const controller = require('../controllers/attendance.controller');

const router = Router();
router.use(authenticate);

// Students
router.get('/me', authorize('ATTENDANCE', 'view'), controller.mine);

// Taking attendance (teachers, scoped to their sections in the service)
router.get('/sections', authorize('ATTENDANCE', 'view'), controller.sections);
router.get('/section/:sectionId', authorize('ATTENDANCE', 'view'), controller.sheet);
router.put('/section/:sectionId', authorize('ATTENDANCE', 'write'), controller.mark);
router.get('/section/:sectionId/report', authorize('ATTENDANCE', 'view'), controller.report);

// Staff (a teacher's own check-in/out; leadership manages everyone)
router.get('/staff/me', authorize('ATTENDANCE', 'view'), controller.staffMine);
// Checking yourself in is not "taking attendance", so it needs only view access (assistants have view, not write).
// The service still refuses students.
router.post('/staff/check-in', authorize('ATTENDANCE', 'view'), controller.checkIn);
router.post('/staff/check-out', authorize('ATTENDANCE', 'view'), controller.checkOut);
router.get('/staff/report', authorize('ATTENDANCE', 'view'), controller.staffReport);
router.get('/staff', authorize('ATTENDANCE', 'view'), controller.staffSheet);
router.put('/staff', authorize('ATTENDANCE', 'modify'), controller.markStaff);

module.exports = router;
