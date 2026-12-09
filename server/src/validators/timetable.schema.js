const { z } = require('zod');

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time like 08:30.');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-11-30.');

const periodsSchema = z.object({
  periods: z.array(z.object({
    number: z.number().int().min(1).max(12),
    label: z.string().trim().max(40).optional().nullable(),
    startTime: time,
    endTime: time,
    isBreak: z.boolean().default(false),
  }).strict()).min(1, 'Add at least one period.').max(12),
}).strict();

const sectionTimetableSchema = z.object({
  entries: z.array(z.object({
    dayOfWeek: z.number().int().min(0).max(6),
    periodNumber: z.number().int().min(1).max(12),
    subjectId: z.string().uuid().nullable().optional(),
    teacherId: z.string().uuid().nullable().optional(),
    room: z.string().trim().max(40).nullable().optional(),
  }).strict()).max(7 * 12),
}).strict();

const weekQuerySchema = z.object({ date: day.optional() });
const rangeQuerySchema = z.object({ from: day.optional(), to: day.optional() });
const availableQuerySchema = z.object({ date: day, period: z.coerce.number().int().min(1).max(12) });

const substitutionSchema = z.object({
  entryId: z.string().uuid(),
  date: day,
  cancelled: z.boolean().default(false),
  substituteId: z.string().uuid().nullable().optional(),
  note: z.string().trim().max(200).nullable().optional(),
}).strict();

const leaveSchema = z.object({
  fromDate: day,
  toDate: day,
  reason: z.string().trim().min(3, 'Give a short reason.').max(300),
}).strict();

const leaveDecisionSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED']),
  note: z.string().trim().max(300).nullable().optional(),
}).strict();

module.exports = {
  periodsSchema, sectionTimetableSchema, weekQuerySchema, rangeQuerySchema, availableQuerySchema,
  substitutionSchema, leaveSchema, leaveDecisionSchema,
};
