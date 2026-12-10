const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const controller = require('../controllers/timetable.controller');

const router = Router();
router.use(authenticate);

// Reading: everyone with TIMETABLE view (the service scopes students to their own section).
router.get('/periods', authorize('TIMETABLE', 'view'), controller.periods);
router.get('/me', authorize('TIMETABLE', 'view'), controller.mine);
router.get('/section/:sectionId', authorize('TIMETABLE', 'view'), controller.section);

// Editing lessons and arranging cover: write. The bell schedule itself: modify.
router.put('/periods', authorize('TIMETABLE', 'modify'), controller.savePeriods);
router.put('/section/:sectionId', authorize('TIMETABLE', 'write'), controller.saveSection);
router.get('/available-teachers', authorize('TIMETABLE', 'modify'), controller.available);
router.get('/substitutions', authorize('TIMETABLE', 'modify'), controller.substitutions);
router.post('/substitutions', authorize('TIMETABLE', 'modify'), controller.createSubstitution);
router.delete('/substitutions/:id', authorize('TIMETABLE', 'modify'), controller.deleteSubstitution);
router.get('/uncovered', authorize('TIMETABLE', 'modify'), controller.uncovered);

// Staff leave
router.get('/leaves', authorize('LEAVE', 'view'), controller.leaves);
router.post('/leaves', authorize('LEAVE', 'write'), controller.applyLeave);
router.patch('/leaves/:id/decision', authorize('LEAVE', 'modify'), controller.decideLeave);
router.post('/leaves/:id/cancel', authorize('LEAVE', 'write'), controller.cancelLeave);

module.exports = router;
