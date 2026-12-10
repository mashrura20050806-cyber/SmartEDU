const auditService = require('../services/audit.service');
const { z } = require('zod');
const { createClassSchema, updateClassSchema } = require('../validators/class.schema');
const { academicYear } = require('../validators/academicYear');
const classService = require('../services/class.service');
const AppError = require('../utils/AppError');

async function list(req, res, next) {
  try {
    const classes = await classService.listClasses(req.user, { includeArchived: req.query.archived === 'true' });
    res.json({ data: { classes }, error: null });
  } catch (error) {
    next(error);
  }
}

async function archive(req, res, next) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    const body = z.object({ archived: z.boolean() }).strict().safeParse(req.body);
    if (!id.success || !body.success) throw new AppError('Say whether to archive or restore this class.', 400);
    const schoolClass = await classService.setArchived(id.data, body.data.archived, req.user);
    res.json({ data: { schoolClass }, error: null });
  } catch (error) {
    next(error);
  }
}

async function create(req, res, next) {
  try {
    const parsed = createClassSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const schoolClass = await classService.createClass(parsed.data);
    auditService.record({ actor: req.user, action: 'CLASS_CHANGED', entityType: 'Class', entityId: schoolClass?.id, summary: `${req.user.name} created class${schoolClass?.name ? ` "${schoolClass.name}"` : ''}.` }).catch(() => {});
    res.status(201).json({ data: { schoolClass }, error: null });
  } catch (error) {
    next(error);
  }
}

async function update(req, res, next) {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError('Invalid class ID.', 400);
    const parsed = updateClassSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const schoolClass = await classService.updateClass(id.data, parsed.data);
    auditService.record({ actor: req.user, action: 'CLASS_CHANGED', entityType: 'Class', entityId: schoolClass?.id, summary: `${req.user.name} changed class${schoolClass?.name ? ` "${schoolClass.name}"` : ''}.` }).catch(() => {});
    res.json({ data: { schoolClass }, error: null });
  } catch (error) {
    next(error);
  }
}

async function standardSetup(req, res, next) {
  try {
    const parsed = z.object({
      academicYear,
    }).strict().safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const classes = await classService.setupStandardClasses(parsed.data.academicYear);
    res.status(201).json({ data: { classes }, error: null });
  } catch (error) {
    next(error);
  }
}

module.exports = { list, create, update, standardSetup, archive };
