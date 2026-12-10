const { z } = require('zod');

// Multipart forms send everything as strings, so empty strings mean "not set".
const blank = (value) => (value === '' ? null : value);
const optionalText = (max) => z.preprocess(blank, z.string().trim().max(max).nullable().optional());
const optionalUuid = z.preprocess(blank, z.string().uuid().nullable().optional());
const optionalDate = z.preprocess(blank, z.string().datetime().nullable().optional());
const optionalPoints = z.preprocess(
  (value) => (value === undefined ? undefined : value === '' || value === null ? null : Number(value)),
  z.number().min(0).max(1000).nullable().optional(),
);
const bool = z.preprocess((value) => (value === 'true' ? true : value === 'false' ? false : value), z.boolean().optional());

const createFileSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: optionalText(4000),
  kind: z.enum(['MATERIAL', 'TASK']),
  classId: optionalUuid,
  sectionId: optionalUuid,
  dueAt: optionalDate,
  points: optionalPoints,
  topic: optionalText(80),
  allowLate: bool,
}).strict().refine(
  (input) => !input.sectionId || Boolean(input.classId),
  'A section-specific file must include its class.',
).refine(
  (input) => input.kind !== 'TASK' || Boolean(input.dueAt),
  'Tasks require a due date.',
);

const updateFileSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  description: optionalText(4000),
  dueAt: optionalDate,
  points: optionalPoints,
  topic: optionalText(80),
  allowLate: bool,
  removeAttachment: bool,
}).strict().refine((input) => Object.keys(input).length > 0, {
  message: 'Provide at least one field to update.',
});

module.exports = { createFileSchema, updateFileSchema };
