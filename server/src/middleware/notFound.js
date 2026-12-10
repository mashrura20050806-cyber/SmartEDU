const { fail } = require('../utils/apiResponse');

/** Last stop before the error handler: any unmatched API route answers with the standard envelope. */
function notFound(req, res) {
  return fail(res, `No such endpoint: ${req.method} ${req.originalUrl.split('?')[0]}`, 404);
}

module.exports = notFound;
