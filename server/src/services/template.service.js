const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const AppError = require('../utils/AppError');
const fileService = require('./file.service');
const { todayString, addDays, endOfSchoolDay } = require('../utils/dates');

const db = () => DatabaseConnection.getInstance().getClient();

const TEMPLATE_DETAILS = {
  id: true, title: true, description: true, points: true, topic: true, allowLate: true, durationDays: true, createdAt: true,
};

/** Your own templates. An administrator can ask for everyone's (`all`), which also names the owner. */
async function listTemplates(user, { all = false } = {}) {
  const everyone = all && user.role === 'ADMIN';
  return db().taskTemplate.findMany({
    where: everyone ? {} : { creatorId: user.id },
    select: everyone ? { ...TEMPLATE_DETAILS, creator: { select: { id: true, name: true } } } : TEMPLATE_DETAILS,
    orderBy: [{ createdAt: 'desc' }],
  });
}

async function updateTemplate(id, changes, user) {
  const template = await db().taskTemplate.findUnique({ where: { id }, select: { id: true, creatorId: true } });
  if (!template) throw new AppError('Template not found.', 404);
  if (template.creatorId !== user.id && user.role !== 'ADMIN') throw new AppError('You can only change your own templates.', 403);
  const data = {};
  for (const field of ['title', 'points', 'allowLate', 'durationDays']) if (changes[field] !== undefined) data[field] = changes[field];
  for (const field of ['description', 'topic']) if (changes[field] !== undefined) data[field] = changes[field] || null;
  return db().taskTemplate.update({ where: { id }, data, select: TEMPLATE_DETAILS });
}

async function createTemplate(input, user) {
  return db().taskTemplate.create({
    data: {
      creatorId: user.id,
      title: input.title,
      description: input.description || null,
      points: input.points ?? null,
      topic: input.topic || null,
      allowLate: input.allowLate ?? true,
      durationDays: input.durationDays ?? null,
    },
    select: TEMPLATE_DETAILS,
  });
}

async function deleteTemplate(id, user) {
  const template = await db().taskTemplate.findUnique({ where: { id } });
  if (!template) throw new AppError('Template not found.', 404);
  if (template.creatorId !== user.id && user.role !== 'ADMIN') throw new AppError('You can only remove your own templates.', 403);
  await db().taskTemplate.delete({ where: { id } });
}

/** Creates a brand-new task from a saved template, for a specific class/section, with a fresh due date. */
async function applyTemplate(id, { classId, sectionId }, user) {
  const template = await db().taskTemplate.findUnique({ where: { id } });
  if (!template) throw new AppError('Template not found.', 404);
  if (template.creatorId !== user.id && user.role !== 'ADMIN') throw new AppError('You can only use your own templates.', 403);
  const dueAt = template.durationDays
    ? endOfSchoolDay(addDays(todayString(), template.durationDays)).toISOString()
    : null;
  return fileService.createFile({
    title: template.title,
    description: template.description,
    kind: 'TASK',
    points: template.points,
    topic: template.topic,
    allowLate: template.allowLate,
    dueAt,
    classId: classId || null,
    sectionId: sectionId || null,
  }, null, user);
}

module.exports = { listTemplates, createTemplate, updateTemplate, deleteTemplate, applyTemplate };
