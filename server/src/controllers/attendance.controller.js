const { z } = require('zod');
const service = require('../services/attendance.service');
const AppError = require('../utils/AppError');
const { sheetQuerySchema, markSectionSchema, markStaffSchema, rangeQuerySchema, dateQuerySchema } = require('../validators/attendance.schema');

const parse = (schema, value) => {
  const result = schema.safeParse(value);
  if (!result.success) throw new AppError(result.error.issues[0].message, 400);
  return result.data;
};
const sectionId = (req) => parse(z.string().uuid('Invalid section ID.'), req.params.sectionId);

// One tiny wrapper so every handler returns { data, error } and forwards failures to the error handler.
const handle = (fn, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json({ data: await fn(req), error: null });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  sections: handle(async (req) => ({ sections: await service.sectionsForUser(req.user) })),
  sheet: handle((req) => {
    const query = parse(sheetQuerySchema, req.query);
    return service.getSectionSheet(req.user, sectionId(req), query.date, query.period);
  }),
  mark: handle((req) => service.markSection(req.user, sectionId(req), parse(markSectionSchema, req.body))),
  report: handle((req) => service.getSectionReport(req.user, sectionId(req), parse(rangeQuerySchema, req.query))),
  mine: handle((req) => service.getMyAttendance(req.user, parse(rangeQuerySchema, req.query))),
  staffMine: handle((req) => service.getMyStaffAttendance(req.user, parse(rangeQuerySchema, req.query))),
  checkIn: handle(async (req) => ({ record: await service.checkIn(req.user) }), 201),
  checkOut: handle(async (req) => ({ record: await service.checkOut(req.user) })),
  staffSheet: handle((req) => service.getStaffSheet(req.user, parse(dateQuerySchema, req.query).date)),
  markStaff: handle((req) => service.markStaff(req.user, parse(markStaffSchema, req.body))),
  staffReport: handle((req) => service.getStaffReport(req.user, parse(rangeQuerySchema, req.query))),
};
