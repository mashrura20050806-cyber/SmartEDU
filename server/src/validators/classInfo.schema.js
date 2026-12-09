const { z } = require('zod');

const text = z.string().trim().max(4000, 'Keep each field under 4000 characters.');

/** Every field is optional so a class teacher can save one box at a time; an empty string clears it. */
const updateClassInfoSchema = z.object({
  routine: text.optional(),
  syllabus: text.optional(),
  examNotes: text.optional(),
  remarks: text.optional(),
}).strict().refine((input) => Object.keys(input).length > 0, {
  message: 'Provide at least one field to update.',
});

const sectionIdParamSchema = z.object({ sectionId: z.string().uuid('Invalid section ID.') });

const studentIdParamSchema = z.object({ studentId: z.string().uuid('Invalid student ID.') });

const progressQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(100).optional(),
  sort: z.enum(['roll', 'name', 'average', 'attendance']).default('roll'),
});

module.exports = { updateClassInfoSchema, sectionIdParamSchema, studentIdParamSchema, progressQuerySchema };
