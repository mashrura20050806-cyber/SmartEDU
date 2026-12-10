const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const controller = require('../controllers/marks.controller');

const router = Router();

router.use(authenticate);
router.get('/terms/me', authorize('MARKS', 'view'), controller.myTermMarks);
router.get('/me', authorize('MARKS', 'view'), controller.mine);
// Totals per subject: a student's own, and (administration only, checked in the service) every student's.
router.get('/summary/me', authorize('MARKS', 'view'), controller.subjectSummaryMine);
router.get('/summary', authorize('MARKS', 'view'), controller.subjectSummary);
router.get('/report-card/section/:sectionId', authorize('MARKS', 'view'), controller.sectionReportCards);
router.get('/report-card/:studentId', authorize('MARKS', 'view'), controller.reportCard);
router.get('/struggling', authorize('MARKS', 'view'), controller.strugglingStudents);
router.get('/exams', authorize('MARKS', 'view'), controller.listExams);
router.post('/exams', authorize('MARKS', 'write'), controller.createExam);
router.get('/exams/:examId/marks', authorize('MARKS', 'view'), controller.getExamMarks);
router.post('/exams/:examId/marks', authorize('MARKS', 'write'), controller.createMark);
router.patch('/exams/:examId', authorize('MARKS', 'write'), controller.updateExam);
router.delete('/exams/:examId', authorize('MARKS', 'write'), controller.deleteExam);
router.put('/exams/:examId/marks', authorize('MARKS', 'write'), controller.saveExamMarks);
// A teacher can correct or remove a mark in a class and subject they are assigned to; the service checks that scope.
router.patch('/:markId', authorize('MARKS', 'write'), controller.updateMark);
router.delete('/:markId', authorize('MARKS', 'write'), controller.deleteMark);

module.exports = router;