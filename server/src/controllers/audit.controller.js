const { z } = require('zod');
const auditService = require('../services/audit.service');
const AppError = require('../utils/AppError');

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use dates in YYYY-MM-DD form.');
// An unknown filter value used to reach Prisma and come back as a 500; it is a plain 400 now.
const querySchema = z.object({
  take: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().uuid().optional(),
  action: z.enum(auditService.AUDIT_ACTIONS).optional(),
  entityType: z.string().trim().max(50).optional(),
  actorId: z.string().uuid().optional(),
  search: z.string().trim().max(100).optional(),
  from: day.optional(),
  to: day.optional(),
}).refine((query) => !query.from || !query.to || query.from <= query.to, {
  message: 'The start date must be on or before the end date.',
});

async function list(req, res, next) {
  try {
    // Empty strings from a cleared filter box mean "no filter".
    const cleaned = Object.fromEntries(Object.entries(req.query).filter(([, value]) => value !== ''));
    const parsed = querySchema.safeParse(cleaned);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const { logs, nextCursor } = await auditService.listAuditLogs(parsed.data);
    res.json({ data: { logs, nextCursor }, error: null });
  } catch (error) {
    next(error);
  }
}

module.exports = { list };
