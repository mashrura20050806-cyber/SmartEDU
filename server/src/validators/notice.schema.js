const { z } = require('zod');
const { ROLES } = require('../config/roles');

const createNoticeSchema = z.object({
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(10000),
  scope: z.enum(['SCHOOL', 'CLASS', 'SECTION', 'STUDENT']),
  recipientRoles: z.array(z.enum(ROLES)).max(ROLES.length).default([]),
  classId: z.string().uuid().nullable().optional(),
  sectionId: z.string().uuid().nullable().optional(),
  studentId: z.string().uuid().nullable().optional(),
  pinned: z.boolean().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
}).strict().refine((input) => (
  (input.scope === 'SCHOOL' && !input.classId && !input.sectionId && !input.studentId)
  || (input.scope === 'CLASS' && input.classId && !input.sectionId && !input.studentId)
  || (input.scope === 'SECTION' && input.classId && input.sectionId && !input.studentId)
  || (input.scope === 'STUDENT' && input.classId && input.studentId && !input.sectionId)
), {
  message: 'Choose a valid notice audience.',
});

const updateNoticeSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  body: z.string().trim().min(1).max(10000).optional(),
  scope: z.enum(['SCHOOL', 'CLASS', 'SECTION', 'STUDENT']).optional(),
  recipientRoles: z.array(z.enum(ROLES)).max(ROLES.length).optional(),
  classId: z.string().uuid().nullable().optional(),
  sectionId: z.string().uuid().nullable().optional(),
  studentId: z.string().uuid().nullable().optional(),
  pinned: z.boolean().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
}).strict().refine((input) => Object.keys(input).length > 0, {
  message: 'Provide at least one field to update.',
});

const markReadSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(100) }).strict();

module.exports = { createNoticeSchema, updateNoticeSchema, markReadSchema };
