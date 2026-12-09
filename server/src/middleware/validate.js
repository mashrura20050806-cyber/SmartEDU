const AppError = require('../utils/AppError');

/**
 * Express middleware that validates `req[source]` against a zod schema.
 * On success the parsed (trimmed, defaulted) value replaces the original, so controllers
 * can trust it. On failure the first issue becomes a 400 in the standard error envelope.
 */
function validate(schema, source = 'body') {
  return function validateRequest(req, _res, next) {
    const parsed = schema.safeParse(req[source]);
    if (!parsed.success) {
      return next(new AppError(parsed.error.issues[0]?.message || 'The request is not valid.', 400));
    }
    req[source] = parsed.data;
    return next();
  };
}

module.exports = validate;
