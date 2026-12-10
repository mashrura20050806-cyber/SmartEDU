const { z } = require('zod');

const bool = z.preprocess((value) => (value === 'true' ? true : value === 'false' ? false : value), z.boolean().optional());

// Multipart fields arrive as strings; `turnIn=false` saves a draft without handing the work in.
const submitTaskSchema = z.object({
  note: z.preprocess((value) => (value === '' ? null : value), z.string().trim().max(1000).optional().nullable()),
  textResponse: z.preprocess((value) => (value === '' ? null : value), z.string().trim().max(20000).optional().nullable()),
  turnIn: bool,
  removeAttachment: bool,
}).strict();

const gradeSubmissionSchema = z.object({
  grade: z.number().min(0).max(1000).nullable().optional(),
  feedback: z.string().trim().max(1000).nullable().optional(),
  status: z.enum(['GRADED', 'RETURNED']).optional(),
}).strict().refine((input) => Object.keys(input).length > 0, {
  message: 'Provide at least one field to update.',
});

const commentSchema = z.object({
  body: z.string().trim().min(1, 'Write something first.').max(1000),
}).strict();

const bulkGradeSchema = z.object({
  submissionIds: z.array(z.string().uuid()).max(200).default([]),
  grade: z.number().min(0).max(1000).nullable().optional(),
  feedback: z.string().trim().max(1000).nullable().optional(),
  status: z.enum(['GRADED', 'RETURNED']).optional(),
  // Also give a grade (default 0) to every student in the task's audience who has not turned anything in.
  gradeMissing: z.boolean().optional(),
}).strict().refine((input) => input.submissionIds.length > 0 || input.gradeMissing, {
  message: 'Select at least one submission.',
});

module.exports = { submitTaskSchema, gradeSubmissionSchema, commentSchema, bulkGradeSchema };
