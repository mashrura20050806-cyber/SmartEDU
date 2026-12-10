const jwt = require('jsonwebtoken');
const { env } = require('../config/env');

function signToken(userId, tokenVersion = 0) {
  return jwt.sign({ tv: tokenVersion }, env.JWT_SECRET, { subject: userId, expiresIn: env.JWT_EXPIRES_IN });
}

module.exports = { signToken };