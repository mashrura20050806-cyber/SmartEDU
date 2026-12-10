const classInfoService = require('../services/classInfo.service');
const scope = require('../services/scope.service');
const { ok } = require('../utils/apiResponse');
const { parsePagination } = require('../utils/pagination');

async function sections(req, res, next) {
  try {
    ok(res, { sections: await scope.listAccessibleSections(req.user) });
  } catch (error) { next(error); }
}

async function mine(req, res, next) {
  try {
    ok(res, await classInfoService.getMyOverview(req.user));
  } catch (error) { next(error); }
}

async function overview(req, res, next) {
  try {
    ok(res, await classInfoService.getOverview(req.user, req.params.sectionId));
  } catch (error) { next(error); }
}

async function update(req, res, next) {
  try {
    ok(res, { info: await classInfoService.updateInfo(req.user, req.params.sectionId, req.body) });
  } catch (error) { next(error); }
}

async function progress(req, res, next) {
  try {
    const { page, limit } = parsePagination(req.query);
    ok(res, await classInfoService.getProgress(req.user, req.params.sectionId, {
      search: req.query.search, sort: req.query.sort, page, limit,
    }));
  } catch (error) { next(error); }
}

module.exports = { sections, mine, overview, update, progress };
