const { z } = require('zod');
const { createTemplateSchema, updateTemplateSchema, applyTemplateSchema } = require('../validators/template.schema');
const templateService = require('../services/template.service');
const AppError = require('../utils/AppError');

const uuid = (value, message) => {
  const result = z.string().uuid().safeParse(value);
  if (!result.success) throw new AppError(message, 400);
  return result.data;
};

async function list(req, res, next) {
  try {
    const templates = await templateService.listTemplates(req.user, { all: req.query.all === 'true' });
    res.json({ data: { templates }, error: null });
  } catch (error) {
    next(error);
  }
}

async function create(req, res, next) {
  try {
    const parsed = createTemplateSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const template = await templateService.createTemplate(parsed.data, req.user);
    res.status(201).json({ data: { template }, error: null });
  } catch (error) {
    next(error);
  }
}

async function update(req, res, next) {
  try {
    const id = uuid(req.params.id, 'Invalid template ID.');
    const parsed = updateTemplateSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const template = await templateService.updateTemplate(id, parsed.data, req.user);
    res.json({ data: { template }, error: null });
  } catch (error) {
    next(error);
  }
}

async function remove(req, res, next) {
  try {
    const id = uuid(req.params.id, 'Invalid template ID.');
    await templateService.deleteTemplate(id, req.user);
    res.json({ data: { message: 'Template deleted.' }, error: null });
  } catch (error) {
    next(error);
  }
}

async function apply(req, res, next) {
  try {
    const id = uuid(req.params.id, 'Invalid template ID.');
    const parsed = applyTemplateSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400);
    const file = await templateService.applyTemplate(id, parsed.data, req.user);
    res.status(201).json({ data: { file }, error: null });
  } catch (error) {
    next(error);
  }
}

module.exports = { list, create, update, remove, apply };
