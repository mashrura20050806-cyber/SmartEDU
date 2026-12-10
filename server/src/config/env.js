const { z } = require('zod');

const schema = z.object({
  // Fail closed: a missing NODE_ENV means production (Secure cookies, no demo accounts, no reset links in responses).
  NODE_ENV: z.enum(['development', 'test', 'production']).default('production'),
  PORT: z.coerce.number().int().positive().default(4001),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must contain at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('8h'),
  CLIENT_URL: z.string().url().default('http://localhost:5174'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.string().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().optional(),
  // Rate limiting. Short windows keep a mistyped password from locking someone out for a quarter of an hour.
  RATE_LIMIT_DISABLED: z.enum(['true', 'false']).default('false'),
  TRUST_PROXY: z.string().optional(),
  LOGIN_RATE_LIMIT: z.coerce.number().int().positive().default(10),
  LOGIN_RATE_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
  RECOVERY_RATE_LIMIT: z.coerce.number().int().positive().default(5),
  RECOVERY_RATE_WINDOW_SECONDS: z.coerce.number().int().positive().default(120),
  API_RATE_LIMIT: z.coerce.number().int().positive().default(600),
  AI_RATE_LIMIT: z.coerce.number().int().positive().default(15),
  AI_DAILY_LIMIT: z.coerce.number().int().positive().default(150),
  LOGIN_LOCKOUT_SECONDS: z.coerce.number().int().positive().default(120),
  // One-click sign-in to the demo accounts (never active in production, whatever this says).
  QUICK_LOGIN: z.enum(['true', 'false']).optional(),
  // Local development only: hand the password-reset link back in the API response when no SMTP is set up.
  ALLOW_DEV_RECOVERY_LINK: z.enum(['true', 'false']).default('false'),
  // Attendance.
  SCHOOL_TIMEZONE: z.string().default('Asia/Dhaka'),
  STAFF_LATE_AFTER: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM').default('09:15'),
  ATTENDANCE_WARNING_PERCENT: z.coerce.number().min(1).max(100).default(75),
  ATTENDANCE_EDIT_WINDOW_DAYS: z.coerce.number().int().min(0).default(7),
  // AI assistant. Leave AI_API_KEY empty to switch the AI features off.
  AI_PROVIDER: z.enum(['anthropic', 'openai']).default('anthropic'),
  AI_API_KEY: z.string().optional(),
  AI_MODEL: z.string().optional(),
  AI_BASE_URL: z.string().optional(),
});

const result = schema.safeParse(process.env);
if (!result.success) {
  throw new Error(`Invalid server configuration: ${result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`);
}

// Guard rails that must never be switched off in a live deployment, whatever a stray .env says.
if (result.data.NODE_ENV === 'production') {
  if (result.data.RATE_LIMIT_DISABLED === 'true') {
    throw new Error('Invalid server configuration: RATE_LIMIT_DISABLED=true is not allowed when NODE_ENV=production.');
  }
  if (/replace-with|change-?me|secret-?key|^(.)\1+$/i.test(result.data.JWT_SECRET)) {
    throw new Error('Invalid server configuration: JWT_SECRET looks like a placeholder. Generate a random one for production.');
  }
}

const env = Object.freeze({
  NODE_ENV: result.data.NODE_ENV,
  PORT: result.data.PORT,
  DATABASE_URL: result.data.DATABASE_URL,
  JWT_SECRET: result.data.JWT_SECRET,
  JWT_EXPIRES_IN: result.data.JWT_EXPIRES_IN,
  CLIENT_URL: result.data.CLIENT_URL,
  // Empty values in .env mean "not configured".
  SMTP_HOST: result.data.SMTP_HOST?.trim() || null,
  SMTP_PORT: Number(result.data.SMTP_PORT) || 587,
  SMTP_USER: result.data.SMTP_USER?.trim() || null,
  SMTP_PASS: result.data.SMTP_PASS || null,
  MAIL_FROM: result.data.MAIL_FROM?.trim() || 'SmartEDU <no-reply@smartedu.local>',
  RATE_LIMIT_DISABLED: result.data.RATE_LIMIT_DISABLED === 'true',
  TRUST_PROXY: result.data.TRUST_PROXY?.trim() || null,
  LOGIN_RATE_LIMIT: result.data.LOGIN_RATE_LIMIT,
  LOGIN_RATE_WINDOW_SECONDS: result.data.LOGIN_RATE_WINDOW_SECONDS,
  RECOVERY_RATE_LIMIT: result.data.RECOVERY_RATE_LIMIT,
  RECOVERY_RATE_WINDOW_SECONDS: result.data.RECOVERY_RATE_WINDOW_SECONDS,
  API_RATE_LIMIT: result.data.API_RATE_LIMIT,
  AI_RATE_LIMIT: result.data.AI_RATE_LIMIT,
  AI_DAILY_LIMIT: result.data.AI_DAILY_LIMIT,
  LOGIN_LOCKOUT_SECONDS: result.data.LOGIN_LOCKOUT_SECONDS,
  QUICK_LOGIN_ENABLED: result.data.NODE_ENV !== 'production' && result.data.QUICK_LOGIN !== 'false',
  ALLOW_DEV_RECOVERY_LINK: result.data.NODE_ENV !== 'production' && result.data.ALLOW_DEV_RECOVERY_LINK === 'true',
  SCHOOL_TIMEZONE: result.data.SCHOOL_TIMEZONE,
  STAFF_LATE_AFTER: result.data.STAFF_LATE_AFTER,
  ATTENDANCE_WARNING_PERCENT: result.data.ATTENDANCE_WARNING_PERCENT,
  ATTENDANCE_EDIT_WINDOW_DAYS: result.data.ATTENDANCE_EDIT_WINDOW_DAYS,
  AI_PROVIDER: result.data.AI_PROVIDER,
  AI_API_KEY: result.data.AI_API_KEY?.trim() || null,
  AI_MODEL: result.data.AI_MODEL?.trim() || (result.data.AI_PROVIDER === 'anthropic' ? 'claude-haiku-5-5' : 'gpt-4o-mini'),
  AI_BASE_URL: (result.data.AI_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(/\/$/, ''),
});

module.exports = { env };