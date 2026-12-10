const AuthService = require('../services/auth.service');
const { env } = require('../config/env');
const { COOKIE_NAME, cookieOptions, startSession } = require('../utils/session');
const {
  generateCodeSchema, registerSchema, loginSchema, passwordSchema,
  forgotSchema, resetPasswordSchema, resetCodeSchema,
} = require('../validators/auth.schema');

const auditService = require('../services/audit.service');
const notificationService = require('../services/notification.service');

const authService = new AuthService();

function registrationOptions(_req, res, next) {
  return authService.listRegistrationOptions()
    .then((classes) => res.json({ data: { classes }, error: null }))
    .catch(next);
}

function register(req, res, next) {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ data: null, error: { message: parsed.error.issues[0].message } });
  return authService.register(parsed.data)
    .then((data) => {
      res.status(201).json({ data, error: null });
      if (data?.user?.status === 'PENDING') {
        auditService.record({
          actor: data.user,
          action: 'USER_REGISTERED',
          entityType: 'User',
          entityId: data.user.id,
          summary: `${data.user.name} registered as ${data.user.role} and is awaiting approval.`,
        }).catch(() => {});
        notificationService.leadershipAudience()
          .then((ids) => notificationService.notify(ids, {
            type: 'REGISTRATION_PENDING',
            title: 'New registration awaiting approval',
            body: `${data.user.name} (${data.user.role}) is waiting to be approved.`,
            link: '/app/approvals',
          }))
          .catch(() => {});
      }
    })
    .catch(next);
}

function generateCode(req, res, next) {
  const parsed = generateCodeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ data: null, error: { message: 'Choose a valid role.' } });
  return authService.generateCode(parsed.data.role)
    .then((data) => res.status(201).json({ data, error: null }))
    .catch(next);
}

function login(req, res, next) {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(401).json({ data: null, error: { message: 'Invalid credentials' } });
  return authService.login(parsed.data)
    .then(({ user, tokenVersion }) => {
      startSession(res, user.id, tokenVersion);
      res.json({ data: { user }, error: null });
    })
    .catch(next);
}

function logout(_req, res) {
  res.clearCookie(COOKIE_NAME, cookieOptions);
  res.json({ data: { message: 'Signed out.' }, error: null });
}

function me(req, res) {
  res.json({ data: { user: req.user }, error: null });
}

function changePassword(req, res, next) {
  const parsed = passwordSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ data: null, error: { message: parsed.error.issues[0].message } });
  return authService.changePassword(req.user.id, parsed.data)
    .then(() => {
      auditService.record({ actor: req.user, action: 'PASSWORD_CHANGED', entityType: 'User', entityId: req.user.id, summary: `${req.user.name} changed their password.` }).catch(() => {});
      res.clearCookie(COOKIE_NAME, cookieOptions);
      res.json({ data: { message: 'Password updated. Please sign in again.' }, error: null });
    })
    .catch(next);
}

// The link must open the app the person is actually using. In development that can be any
// localhost port (Vite picks one), so trust the browser's Origin only for localhost; in
// production always use the configured CLIENT_URL.
function recoveryBaseUrl(req) {
  if (env.NODE_ENV === 'production') return env.CLIENT_URL;
  const origin = req.get('origin');
  return origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ? origin : env.CLIENT_URL;
}

const RECOVERY_REQUEST_MESSAGE = 'If an active account exists for that email, we have sent instructions to it. The link works for 30 minutes.';

function requestRecovery(purpose) {
  return (req, res, next) => {
    const parsed = forgotSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ data: null, error: { message: 'Enter a valid email address.' } });
    return authService.requestRecovery(parsed.data.email, purpose, { baseUrl: recoveryBaseUrl(req) })
      .then(({ devLink } = {}) => res.json({
        data: { message: RECOVERY_REQUEST_MESSAGE, ...(devLink ? { devLink } : {}) },
        error: null,
      }))
      .catch(next);
  };
}

const forgotPassword = requestRecovery('PASSWORD_RESET');
const forgotCode = requestRecovery('CODE_RESET');

function resetPassword(req, res, next) {
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ data: null, error: { message: parsed.error.issues[0].message } });
  return authService.resetPassword(parsed.data)
    .then(() => {
      auditService.record({ action: 'PASSWORD_RESET', entityType: 'User', summary: 'A password was reset with an emailed recovery link.' }).catch(() => {});
      res.json({ data: { message: 'Password updated. Sign in with your new password.' }, error: null });
    })
    .catch(next);
}

function resetCode(req, res, next) {
  const parsed = resetCodeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ data: null, error: { message: parsed.error.issues[0].message } });
  return authService.resetCode(parsed.data)
    .then((data) => {
      res.set('Cache-Control', 'no-store');
      res.json({ data, error: null });
    })
    .catch(next);
}

module.exports = {
  registrationOptions, generateCode, register, login, logout, me, changePassword,
  forgotPassword, resetPassword, forgotCode, resetCode,
};