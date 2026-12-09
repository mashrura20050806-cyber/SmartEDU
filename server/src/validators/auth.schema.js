const { z } = require('zod');
const CodeFactory = require('../core/factories/CodeFactory');

const roles = ['ADMIN', 'PRINCIPAL', 'TEACHER', 'CLASS_TEACHER', 'ASSISTANT', 'STUDENT'];
// Administrator and principal accounts are created by an existing administrator, never through the public form.
const publicRoles = roles.filter((role) => role !== 'ADMIN' && role !== 'PRINCIPAL');
const email = z.string().trim().email().max(254).transform((value) => value.toLowerCase());
const password = z.string().min(8).max(128);

const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email,
  institutionalId: z.string().trim().min(1).max(50),
  phone: z.string().trim().min(7).max(30),
  guardianPhone: z.string().trim().min(7).max(30).optional(),
  // Optional: when given, the guardian is emailed if the student is marked absent for the day.
  guardianEmail: z.string().trim().email().max(254).transform((value) => value.toLowerCase()).optional().or(z.literal('').transform(() => undefined)),
  rollNumber: z.string().trim().min(1).max(30).optional(),
  classId: z.string().uuid().optional(),
  sectionId: z.string().uuid().optional(),
  password,
  confirmPassword: z.string().min(8).max(128),
  role: z.enum(publicRoles),
  codeReservationId: z.string().uuid(),
  generatedCode: z.string().trim().toUpperCase().regex(/^[A-Z]{3}-[2-9A-HJ-NP-Z]{6}$/),
}).refine((input) => input.password === input.confirmPassword, {
  path: ['confirmPassword'],
  message: 'Passwords do not match.',
}).refine((input) => CodeFactory.hasRolePrefix(input.role, input.generatedCode), {
  path: ['generatedCode'],
  message: 'The generated code does not match the selected role.',
}).refine((input) => input.role !== 'STUDENT' || (
  Boolean(input.guardianPhone?.trim())
  && Boolean(input.rollNumber?.trim())
  && Boolean(input.classId)
  && Boolean(input.sectionId)
), {
  path: ['sectionId'],
  message: 'Students must provide a roll number, guardian phone, class, and section.',
});

const generateCodeSchema = z.object({ role: z.enum(publicRoles) });
const loginSchema = z.object({
  email,
  password: z.string().min(1).max(128),
  // Optional: the role is read from the code's prefix. If a client still sends one it must agree.
  role: z.enum(roles).optional(),
  generatedCode: z.string().trim().toUpperCase().regex(/^[A-Z]{3}-[2-9A-HJ-NP-Z]{6}$/),
  phone: z.string().trim().min(7).max(30).optional().or(z.literal('')),
}).refine((input) => CodeFactory.roleFromCode(input.generatedCode) !== null, {
  path: ['generatedCode'],
  message: 'Invalid credentials',
});
const passwordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: password,
});

const recoveryToken = z.string().trim().regex(/^[a-f0-9]{64}$/, 'This link is invalid or has expired.');
const forgotSchema = z.object({ email });
const resetPasswordSchema = z.object({
  token: recoveryToken,
  newPassword: password,
  confirmPassword: z.string().min(8).max(128),
}).refine((input) => input.newPassword === input.confirmPassword, {
  path: ['confirmPassword'],
  message: 'Passwords do not match.',
});
const resetCodeSchema = z.object({
  token: recoveryToken,
  password: z.string().min(1).max(128),
});

module.exports = {
  roles,
  generateCodeSchema,
  registerSchema,
  loginSchema,
  passwordSchema,
  forgotSchema,
  resetPasswordSchema,
  resetCodeSchema,
};