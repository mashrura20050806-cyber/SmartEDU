const service = require('../services/timetable.service');
const leaveService = require('../services/leave.service');
const AppError = require('../utils/AppError');
const schemas = require('../validators/timetable.schema');

const parse = (schema, value) => {
  const result = schema.safeParse(value);
  if (!result.success) throw new AppError(result.error.issues[0].message, 400);
  return result.data;
};

const handle = (fn, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json({ data: await fn(req), error: null });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  periods: handle(() => service.getPeriods().then((periods) => ({ periods }))),
  savePeriods: handle((req) => service.savePeriods(req.user, parse(schemas.periodsSchema, req.body))),
  mine: handle((req) => service.getMyWeek(req.user, parse(schemas.weekQuerySchema, req.query).date)),
  section: handle((req) => service.getSectionWeek(req.user, req.params.sectionId, parse(schemas.weekQuerySchema, req.query).date)),
  saveSection: handle((req) => service.saveSectionTimetable(req.user, req.params.sectionId, parse(schemas.sectionTimetableSchema, req.body))),
  available: handle((req) => service.availableTeachers(req.user, parse(schemas.availableQuerySchema, req.query)).then((teachers) => ({ teachers }))),
  substitutions: handle((req) => service.listSubstitutions(req.user, parse(schemas.rangeQuerySchema, req.query))),
  createSubstitution: handle((req) => service.createSubstitution(req.user, parse(schemas.substitutionSchema, req.body)), 201),
  deleteSubstitution: handle((req) => service.deleteSubstitution(req.user, req.params.id)),
  uncovered: handle((req) => service.listUncovered(req.user, parse(schemas.rangeQuerySchema, req.query))),

  leaves: handle((req) => leaveService.listLeaves(req.user, { status: ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'].includes(req.query.status) ? req.query.status : undefined })),
  applyLeave: handle((req) => leaveService.applyForLeave(req.user, parse(schemas.leaveSchema, req.body)), 201),
  decideLeave: handle((req) => leaveService.decideLeave(req.user, req.params.id, parse(schemas.leaveDecisionSchema, req.body))),
  cancelLeave: handle((req) => leaveService.cancelLeave(req.user, req.params.id)),
};
