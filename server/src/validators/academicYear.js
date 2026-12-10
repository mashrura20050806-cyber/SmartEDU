const { z } = require('zod');

/**
 * "2026", "2026-2027" and "2026-27" all mean a year the school can recognise, but they would otherwise create
 * duplicate classes. Short forms are stored as "2026-2027".
 */
const academicYear = z.string().trim()
  .regex(/^\d{4}(-\d{2}|-\d{4})?$/, 'Use a year like 2026 or 2026-2027.')
  .transform((value) => {
    const short = /^(\d{4})-(\d{2})$/.exec(value);
    return short ? `${short[1]}-${short[1].slice(0, 2)}${short[2]}` : value;
  })
  .refine((value) => {
    const range = /^(\d{4})-(\d{4})$/.exec(value);
    return !range || Number(range[2]) === Number(range[1]) + 1;
  }, 'The second year must follow the first (for example 2026-2027).');

module.exports = { academicYear };
