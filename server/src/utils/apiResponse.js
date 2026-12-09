/**
 * One place that builds the `{ data, error }` envelope every SmartEDU endpoint returns,
 * so controllers stop hand-writing `res.json({ data: {...}, error: null })`.
 */
function ok(res, data, status = 200) {
  return res.status(status).json({ data, error: null });
}

function created(res, data) {
  return ok(res, data, 201);
}

function fail(res, message, status = 400) {
  return res.status(status).json({ data: null, error: { message } });
}

module.exports = { ok, created, fail };
