const { z } = require('zod');
const { ROLES } = require('../config/roles');

const email = z.string().trim().email().max(254).transform((value) => value.toLowerCase());
const userFields = {
  name: z.string().trim().min(2).max(100),
  email,
  institutionalId: z.string().trim().min(1).max(50),
  role: z.enum(ROLES),
  status: z.enum(['PENDING', 'ACTIVE', 'INACTIVE']),
  phone: z.string().trim().max(30).nullable().optional(),
};

const createUserSchema = z.object({
  ...userFields,
  password: z.string().min(8).max(128),
});

const updateUserSchema = z.object({
  name: userFields.name.optional(),
  email: userFields.email.optional(),
  institutionalId: userFields.institutionalId.optional(),
  role: userFields.role.optional(),
  status: userFields.status.optional(),
  phone: userFields.phone,
  guardianPhone: z.string().trim().max(30).nullable().optional(),
  guardianEmail: z.string().trim().email().max(254).transform((value) => value.toLowerCase()).nullable().optional(),
  password: z.string().min(8).max(128).optional(),
}).strict().refine((input) => Object.keys(input).length > 0, {
  message: 'Provide at least one field to update.',
});

const approvalStatusSchema = z.object({
  status: z.enum(['PENDING', 'ACTIVE', 'INACTIVE']),
}).strict();

/** One spreadsheet row. Blank cells arrive as empty strings, which are treated as "not given". */
const blank = (schema) => z.preprocess((value) => (value === '' || value === null ? undefined : value), schema.optional());
const importRowSchema = z.object({
  name: userFields.name,
  email,
  institutionalId: userFields.institutionalId,
  role: z.preprocess((value) => String(value || '').trim().toUpperCase().replace(/\s+/g, '_'), z.enum(ROLES)),
  phone: blank(z.string().trim().max(30)),
  className: blank(z.string().trim().max(80)),
  academicYear: blank(z.string().trim().max(20)),
  sectionName: blank(z.string().trim().max(50)),
  rollNumber: blank(z.string().trim().max(30)),
  guardianPhone: blank(z.string().trim().max(30)),
  guardianEmail: blank(z.string().trim().email().max(254).transform((value) => value.toLowerCase())),
}).strict();

const importSchema = z.object({ rows: z.array(z.record(z.any())).min(1).max(300) }).strict();

module.exports = {
  importRowSchema, importSchema, createUserSchema, updateUserSchema, approvalStatusSchema };
