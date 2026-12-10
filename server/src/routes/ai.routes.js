const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const { aiLimiter, aiDailyLimiter } = require('../middleware/rateLimit');
const AppError = require('../utils/AppError');
const service = require('../services/ai.service');
const schemas = require('../validators/ai.schema');

const router = Router();
router.use(authenticate);

const run = (schema, fn) => async (req, res, next) => {
  try {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    res.json({ data: await fn(req.user, parsed.data), error: null });
  } catch (error) {
    next(error);
  }
};

router.get('/status', authorize('AI', 'view'), (_req, res) => res.json({ data: service.status(), error: null }));
router.post('/chat', authorize('AI', 'view'), aiLimiter, aiDailyLimiter, run(schemas.chatSchema, service.chat));
// Generators are "write": a school can let students chat without giving them drafting tools.
router.post('/task-draft', authorize('AI', 'write'), aiLimiter, aiDailyLimiter, run(schemas.taskDraftSchema, service.draftTask));
router.post('/notice-draft', authorize('AI', 'write'), aiLimiter, aiDailyLimiter, run(schemas.noticeDraftSchema, service.draftNotice));
router.post('/improve', authorize('AI', 'write'), aiLimiter, aiDailyLimiter, run(schemas.improveSchema, service.improveText));
router.post('/feedback', authorize('AI', 'write'), aiLimiter, aiDailyLimiter, run(schemas.feedbackSchema, service.suggestFeedback));
// Read-only like /chat: it only reorders destinations the user can already see, never reveals new ones.
router.post('/search', authorize('AI', 'view'), aiLimiter, aiDailyLimiter, run(schemas.searchSchema, service.searchRank));

module.exports = router;
