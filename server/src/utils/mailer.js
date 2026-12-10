const { env } = require('../config/env');
const Logger = require('../core/singletons/Logger');

let transport;

function getTransport() {
  if (!env.SMTP_HOST) return null;
  if (!transport) {
    // Loaded lazily so the server still boots when SMTP is not configured.
    const nodemailer = require('nodemailer');
    transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
  }
  return transport;
}

/**
 * Sends a plain-text email. With no SMTP configured the message is not sent:
 * in development the link is written to the server log so the flow can be tested,
 * in production nothing sensitive is logged.
 */
async function sendMail({ to, subject, text, devLink }) {
  const smtp = getTransport();
  if (!smtp) {
    if (env.NODE_ENV === 'production') {
      Logger.getInstance().warn('Email not sent: SMTP_HOST is not configured.', { subject });
    } else {
      Logger.getInstance().info('DEV ONLY - SMTP not configured, email not sent. Open this link instead:', {
        to,
        subject,
        link: devLink,
      });
    }
    return { delivered: false };
  }
  await smtp.sendMail({ from: env.MAIL_FROM, to, subject, text });
  return { delivered: true };
}

function sendRecoveryEmail({ to, name, purpose, link, expiresInMinutes }) {
  const isPassword = purpose === 'PASSWORD_RESET';
  const subject = isPassword ? 'Reset your SmartEDU password' : 'Recover your SmartEDU sign-in code';
  const action = isPassword
    ? 'choose a new password'
    : 'get a new sign-in code (you will be asked for your current password)';
  const text = [
    `Hello ${name},`,
    '',
    `We received a request to ${isPassword ? 'reset your password' : 'replace your sign-in code'}.`,
    `Use this link to ${action}. It works once and expires in ${expiresInMinutes} minutes:`,
    '',
    link,
    '',
    'If you did not request this, you can ignore this email. Your account has not been changed.',
    '',
    '- SmartEDU',
  ].join('\n');
  return sendMail({ to, subject, text, devLink: link });
}

function isMailConfigured() {
  return Boolean(env.SMTP_HOST);
}

module.exports = { sendMail, sendRecoveryEmail, isMailConfigured };
