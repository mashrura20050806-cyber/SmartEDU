const service = require('../services/rollover.service');
const AppError = require('../utils/AppError');
const { yearsSchema, applySchema } = require('../validators/rollover.schema');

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
  years: handle((req) => service.listYears(req.user)),
  preview: handle((req) => service.previewRollover(req.user, parse(yearsSchema, req.query))),
  prepare: handle((req) => service.prepareYear(req.user, parse(yearsSchema, req.body)), 201),
  apply: handle((req) => service.applyRollover(req.user, parse(applySchema, req.body))),
};
