const rateLimit = require('express-rate-limit');
const { env } = require('../config/env');

const pass = (_req, _res, next) => next();

function waitText(seconds) {
  if (seconds <= 1) return 'a moment';
  if (seconds < 90) return `${seconds} seconds`;
  return `${Math.ceil(seconds / 60)} minutes`;
}

/** The 429 body: a friendly sentence plus a machine-readable `retryAfter` the client can count down. */
function rateLimitPayload({ message, resetTime, windowSeconds, now = Date.now() }) {
  const reset = resetTime ? new Date(resetTime).getTime() : now + windowSeconds * 1000;
  const retryAfter = Math.max(1, Math.ceil((reset - now) / 1000));
  return { retryAfter, body: { data: null, error: { message: `${message} Try again in ${waitText(retryAfter)}.`, retryAfter } } };
}

/**
 * One place to build every limiter, so they all behave the same way:
 *  - short windows, so a blocked person is back in seconds rather than a quarter of an hour;
 *  - a message that says exactly how long to wait (and a `retryAfter` field the client can count down);
 *  - optional per-identity keys, so one student's typos at a shared school IP don't block the whole class.
 */
function createLimiter({
  windowSeconds, limit, message = 'Too many requests.', key, skipSuccessfulRequests = false, skip,
}) {
  if (env.RATE_LIMIT_DISABLED) return pass;
  return rateLimit({
    windowMs: windowSeconds * 1000,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests,
    skip,
    keyGenerator: key || ((req) => req.ip),
    handler(req, res) {
      const { retryAfter, body } = rateLimitPayload({ message, resetTime: req.rateLimit?.resetTime, windowSeconds });
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json(body);
    },
  });
}

const identity = (req) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : '';
  return `${req.ip}|${email}`;
};

/** Sign-in: counts only failed attempts, and is keyed per IP + email. */
const loginLimiter = createLimiter({
  windowSeconds: env.LOGIN_RATE_WINDOW_SECONDS,
  limit: env.LOGIN_RATE_LIMIT,
  message: 'Too many sign-in attempts.',
  key: identity,
  skipSuccessfulRequests: true,
});

/** Registration and code generation: generous, because people retry while filling in a form. */
const registrationLimiter = createLimiter({
  windowSeconds: 60,
  limit: 20,
  message: 'Too many sign-up requests.',
});

/** Emails are sent from these routes, so they stay stricter, but the window is only a couple of minutes. */
const recoveryLimiter = createLimiter({
  windowSeconds: env.RECOVERY_RATE_WINDOW_SECONDS,
  limit: env.RECOVERY_RATE_LIMIT,
  message: 'Too many recovery requests.',
  key: identity,
});

/** A broad safety net for the whole API. Keyed by IP, and high enough for a whole classroom behind one router. */
const apiLimiter = createLimiter({
  windowSeconds: 60,
  limit: env.API_RATE_LIMIT,
  message: 'The server is receiving too many requests from your network.',
  skip: (req) => req.path === '/health' || req.path === '/notifications/stream',
});

/** AI calls cost money, so they are limited per signed-in user rather than per IP. */
const aiLimiter = createLimiter({
  windowSeconds: 60,
  limit: env.AI_RATE_LIMIT,
  message: 'You are sending AI requests too quickly.',
  key: (req) => req.user?.id || req.ip,
});

/** A daily cap per person, so one account cannot run up the AI bill. */
const aiDailyLimiter = createLimiter({
  windowSeconds: 24 * 60 * 60,
  limit: env.AI_DAILY_LIMIT,
  message: 'You have reached today\'s AI limit.',
  key: (req) => req.user?.id || req.ip,
});

module.exports = { rateLimitPayload, waitText, createLimiter, loginLimiter, registrationLimiter, recoveryLimiter, apiLimiter, aiLimiter, aiDailyLimiter };
