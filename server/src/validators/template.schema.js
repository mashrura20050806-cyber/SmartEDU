const { z } = require('zod');

const createTemplateSchema = z.object({
  title: z.string().trim().min(1, 'Title is required.').max(160),
  description: z.string().trim().max(4000).optional().nullable(),
  points: z.number().min(0).max(1000).optional().nullable(),
  topic: z.string().trim().max(80).optional().nullable(),
  allowLate: z.boolean().optional(),
  durationDays: z.number().int().min(1).max(365).optional().nullable(),
}).strict();

const updateTemplateSchema = z.object({
  title: z.string().trim().min(1, 'Title is required.').max(160).optional(),
  description: z.string().trim().max(4000).optional().nullable(),
  points: z.number().min(0).max(1000).optional().nullable(),
  topic: z.string().trim().max(80).optional().nullable(),
  allowLate: z.boolean().optional(),
  durationDays: z.number().int().min(1).max(365).optional().nullable(),
}).strict().refine((input) => Object.keys(input).length > 0, { message: 'Provide at least one field to update.' });

const applyTemplateSchema = z.object({
  classId: z.string().uuid().optional().nullable(),
  sectionId: z.string().uuid().optional().nullable(),
}).strict();

module.exports = { createTemplateSchema, updateTemplateSchema, applyTemplateSchema };
