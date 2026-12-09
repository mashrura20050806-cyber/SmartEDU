const { z } = require('zod');

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the YYYY-MM-DD date format.').refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Enter a real calendar date.');

const status = z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']);
const remark = z.string().trim().max(200).nullable().optional();

// 0 = whole-day register, 1-12 = a single teaching period.
const period = z.number().int().min(0).max(12).default(0);

const markSectionSchema = z.object({
  date: dateString,
  period,
  records: z.array(z.object({ studentId: z.string().uuid(), status, remark }).strict()).min(1).max(300),
}).strict();

const markStaffSchema = z.object({
  date: dateString,
  records: z.array(z.object({ userId: z.string().uuid(), status, remark }).strict()).min(1).max(300),
}).strict();

const rangeQuerySchema = z.object({
  from: dateString.optional(),
  to: dateString.optional(),
}).passthrough();

const dateQuerySchema = z.object({ date: dateString.optional() }).passthrough();
const sheetQuerySchema = z.object({
  date: dateString.optional(),
  period: z.coerce.number().int().min(0).max(12).default(0),
}).passthrough();

module.exports = { dateString, sheetQuerySchema, markSectionSchema, markStaffSchema, rangeQuerySchema, dateQuerySchema };
