const { env } = require('../config/env');
const { signToken } = require('./token');

const COOKIE_NAME = 'smartedu_session';
const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;
const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: env.NODE_ENV === 'production',
  path: '/',
};

/** Signs the person in by setting the HTTP-only session cookie. Used by normal and quick login. */
function startSession(res, userId, tokenVersion = 0) {
  res.cookie(COOKIE_NAME, signToken(userId, tokenVersion), { ...cookieOptions, maxAge: SESSION_MAX_AGE_MS });
}

module.exports = { COOKIE_NAME, cookieOptions, SESSION_MAX_AGE_MS, startSession };
