const { z } = require('zod');

const { academicYear } = require('./academicYear');

// The year being closed is whatever is stored (older data may use another spelling); the new year is normalised.
const year = z.string().trim().min(1).max(20);

const yearsSchema = z.object({ fromYear: year, toYear: academicYear }).strict();

const applySchema = z.object({
  fromYear: year,
  toYear: academicYear,
  decisions: z.array(z.object({
    studentId: z.string().uuid(),
    action: z.enum(['PROMOTED', 'REPEATED', 'GRADUATED', 'HELD']),
  }).strict()).max(5000).default([]),
}).strict();

module.exports = { yearsSchema, applySchema };
