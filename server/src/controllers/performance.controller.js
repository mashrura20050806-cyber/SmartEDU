const marksService = require('../services/marks.service');
const scope = require('../services/scope.service');
const { ok } = require('../utils/apiResponse');

async function mine(req, res, next) {
  try {
    const performance = await marksService.getMyPerformance(req.user, req.query);
    ok(res, { performance });
  } catch (error) {
    next(error);
  }
}

/** A student's graph for staff: allowed only for students inside the viewer's scope. */
async function forStudent(req, res, next) {
  try {
    const student = await scope.assertStudentAccess(req.user, req.params.studentId);
    const performance = await marksService.getMyPerformance({ id: student.id }, req.query);
    ok(res, { student, performance });
  } catch (error) {
    next(error);
  }
}

module.exports = { mine, forStudent };
