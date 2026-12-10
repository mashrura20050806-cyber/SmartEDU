const dashboardService = require('../services/dashboard.service');
const { ok } = require('../utils/apiResponse');

async function get(req, res, next) {
  try {
    ok(res, { dashboard: await dashboardService.getDashboard(req.user) });
  } catch (error) {
    next(error);
  }
}

module.exports = { get };
