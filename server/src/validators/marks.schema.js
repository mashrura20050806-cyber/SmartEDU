const { z } = require('zod');

const EXAM_CATEGORIES = ['QUIZ', 'CLASS_TEST', 'EXAM', 'PROJECT'];

const createExamSchema = z.object({
  title: z.string().trim().min(1).max(120),
  category: z.enum(EXAM_CATEGORIES).optional(),
  classId: z.string().uuid(),
  subjectId: z.string().uuid(),
  maxMarks: z.number().finite().positive().max(100),
  examDate: z.string().datetime(),
}).strict();

const createMarkSchema = z.object({
  studentId: z.string().uuid(),
  score: z.number().finite().min(0),
  comment: z.string().trim().max(500).optional().nullable(),
}).strict();

const updateMarkSchema = z.object({
  score: z.number().finite().min(0).optional(),
  comment: z.string().trim().max(500).optional().nullable(),
}).strict().refine((input) => Object.keys(input).length > 0, {
  message: 'Provide at least one field to update.',
});

const updateExamSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  category: z.enum(EXAM_CATEGORIES).optional(),
  maxMarks: z.number().finite().positive().max(100).optional(),
  examDate: z.string().datetime().optional(),
}).strict().refine((input) => Object.keys(input).length > 0, {
  message: 'Provide at least one field to update.',
});

/** Bulk entry: one row per student. A null/empty score means "leave this student alone". */
const bulkMarksSchema = z.object({
  marks: z.array(z.object({
    studentId: z.string().uuid(),
    score: z.number().finite().min(0).nullable(),
    comment: z.string().trim().max(500).optional().nullable(),
  }).strict()).min(1, 'Enter at least one mark.').max(500).refine(
    (rows) => new Set(rows.map((row) => row.studentId)).size === rows.length,
    'A student can only be listed once.',
  ),
}).strict();

/** ?category=QUIZ&subject=Mathematics on the performance endpoints. TERM means the MT1 / HY / MT2 term marks. */
const performanceQuerySchema = z.object({
  category: z.enum([...EXAM_CATEGORIES, 'TERM']).optional(),
  subject: z.string().trim().min(1).max(100).optional(),
});

module.exports = {
  EXAM_CATEGORIES, performanceQuerySchema,
  createExamSchema, createMarkSchema, updateMarkSchema, updateExamSchema, bulkMarksSchema,
};
