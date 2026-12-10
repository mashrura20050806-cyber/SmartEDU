const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto');
const bcrypt = require('bcryptjs');
const CodeFactory = require('../core/factories/CodeFactory');
const { env } = require('../config/env');
const UserRepository = require('../repositories/user.repository');
const AppError = require('../utils/AppError');
const { comparePassword, hashPassword } = require('../utils/hash');
const Logger = require('../core/singletons/Logger');
const { sendRecoveryEmail, isMailConfigured } = require('../utils/mailer');

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = env.LOGIN_LOCKOUT_SECONDS * 1000;
const CODE_RESERVATION_MS = 15 * 60 * 1000;
const INVALID_CREDENTIALS = 'Invalid credentials';
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('smartedu-invalid-credential-check', 12);
const RECOVERY_TTL_MS = 30 * 60 * 1000;
const RECOVERY_RESEND_MS = 60 * 1000;
const INVALID_RECOVERY_LINK = 'This link is invalid or has expired. Request a new one.';
const RECOVERY_PATHS = { PASSWORD_RESET: '/reset-password', CODE_RESET: '/reset-code' };

class AuthService {
  constructor({ mailer = { sendRecoveryEmail } } = {}) {
    this.users = new UserRepository();
    this.mailer = mailer;
  }

  async generateCode(role) {
    if (role === 'ADMIN' || role === 'PRINCIPAL') throw new AppError('That account type cannot be created through registration.', 403);
    const now = new Date();
    await this.users.deleteExpiredReservations(now);
    const generator = CodeFactory.create(role);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = generator.generate();
      const codeDigest = this.digestCode(code);
      if (await this.users.hasCodeDigest(codeDigest)) continue;

      try {
        const reservation = await this.users.createReservation({
          role,
          codeHash: await hashPassword(code),
          codeDigest,
          expiresAt: new Date(now.getTime() + CODE_RESERVATION_MS),
        });
        return { code, reservationId: reservation.id, expiresAt: reservation.expiresAt };
      } catch (error) {
        if (error.code !== 'P2002') throw error;
      }
    }

    throw new AppError('Could not generate a unique code. Please try again.', 503);
  }

  async register(input) {
    await this.users.deleteExpiredReservations(new Date());
    const existing = await this.users.findRegistrationConflict(input.email, input.institutionalId);
    if (existing) throw new AppError('An account with that email or school ID already exists.', 409);

    const reservation = await this.users.findReservationById(input.codeReservationId);
    if (
      !reservation
      || reservation.expiresAt <= new Date()
      || reservation.role !== input.role
      || !CodeFactory.hasRolePrefix(input.role, input.generatedCode)
      || !(await comparePassword(input.generatedCode, reservation.codeHash))
      || !this.digestMatches(input.generatedCode, reservation.codeDigest)
    ) {
      throw new AppError('The generated code has expired or is invalid. Generate a new code and try again.', 400);
    }

    let user;
    try {
      user = await this.users.createAccountFromReservation({
        reservation,
        name: input.name,
        email: input.email,
        institutionalId: input.institutionalId,
        passwordHash: await hashPassword(input.password),
        phone: input.phone,
        guardianPhone: input.guardianPhone,
        guardianEmail: input.guardianEmail,
        rollNumber: input.rollNumber,
        sectionId: input.sectionId,
        classId: input.classId,
      });
    } catch (error) {
      if (error.code === 'P2002') throw new AppError('An account with that email, school ID, roll number, or generated code already exists.', 409);
      throw error;
    }
    return {
      user,
      message: user.status === 'PENDING'
        ? 'Your account has been created and is pending administrator approval.'
        : 'Your student account has been created. You can now sign in.',
    };
  }

  listRegistrationOptions() {
    return this.users.listRegistrationOptions();
  }

  async login({ email, password, role, generatedCode, phone }) {
    const user = await this.users.findByEmail(email);
    if (!user) {
      await Promise.all([
        comparePassword(password, DUMMY_PASSWORD_HASH),
        comparePassword(generatedCode, DUMMY_PASSWORD_HASH),
      ]);
      throw new AppError(INVALID_CREDENTIALS, 401);
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      // Spend the same time as a normal failure so a locked account cannot be told apart by speed.
      await Promise.all([
        comparePassword(password, DUMMY_PASSWORD_HASH),
        comparePassword(generatedCode, DUMMY_PASSWORD_HASH),
      ]);
      throw new AppError(INVALID_CREDENTIALS, 401);
    }

    const [validPassword, validCode] = await Promise.all([
      comparePassword(password, user.passwordHash),
      user.loginCodeHash
        ? comparePassword(generatedCode, user.loginCodeHash)
        : comparePassword(generatedCode, DUMMY_PASSWORD_HASH),
    ]);
    // The role comes from the code's prefix. A role sent by an older client must agree with it.
    const codeRole = CodeFactory.roleFromCode(generatedCode);
    const validRole = codeRole === user.role && (!role || role === user.role);

    if (!validPassword || !validCode || !validRole || (phone && phone !== user.phone)) {
      await this.users.recordFailedLogin(user.id, MAX_FAILED_LOGINS, LOCKOUT_MS);
      throw new AppError(INVALID_CREDENTIALS, 401);
    }

    if (user.status === 'PENDING') {
      throw new AppError('Your account is waiting for administrator approval. Contact your school administrator.', 403);
    }
    if (user.status !== 'ACTIVE') {
      throw new AppError('Your account is inactive. Contact your school administrator.', 403);
    }

    if (user.failedLogins || user.lockedUntil) {
      await this.users.updateLoginState(user.id, 0, null);
    }
    return { user: this.toSafeUser(user), tokenVersion: user.tokenVersion ?? 0 };
  }

  digestCode(code) {
    return createHmac('sha256', env.JWT_SECRET).update(code).digest('hex');
  }

  digestMatches(code, expectedDigest) {
    const actual = Buffer.from(this.digestCode(code), 'hex');
    const expected = Buffer.from(expectedDigest, 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  async changePassword(userId, { currentPassword, newPassword }) {
    const user = await this.users.findById(userId);
    if (!user || !(await comparePassword(currentPassword, user.passwordHash))) {
      throw new AppError('Current password is incorrect.', 400);
    }
    await this.users.updatePassword(userId, await hashPassword(newPassword));
  }

  // ---------- forgot password / forgot code ----------

  digestRecoveryToken(token) {
    return createHmac('sha256', env.JWT_SECRET).update(`recovery:${token}`).digest('hex');
  }

  /**
   * Emails a one-time link. Always resolves the same way whether or not the account
   * exists, so the endpoint cannot be used to find out which emails are registered.
   */
  async requestRecovery(email, purpose, { baseUrl } = {}) {
    const user = await this.users.findByEmail(email);
    if (!user || user.status !== 'ACTIVE') return {};

    // Local development without SMTP: nobody receives an email, so the link is handed
    // back to the page instead. Never happens in production or when SMTP is configured.
    const devMode = env.ALLOW_DEV_RECOVERY_LINK && !isMailConfigured();

    const now = new Date();
    const since = new Date(now.getTime() - RECOVERY_RESEND_MS);
    if (!devMode && await this.users.hasRecentRecoveryToken(user.id, purpose, since)) return {};

    await this.users.deleteStaleRecoveryTokens(now);
    const token = randomBytes(32).toString('hex');
    await this.users.createRecoveryToken({
      userId: user.id,
      purpose,
      tokenDigest: this.digestRecoveryToken(token),
      expiresAt: new Date(now.getTime() + RECOVERY_TTL_MS),
    });

    const link = `${(baseUrl || env.CLIENT_URL).replace(/\/+$/, '')}${RECOVERY_PATHS[purpose]}?token=${token}`;

    // Deliberately not awaited: response time must not reveal whether the account exists.
    Promise.resolve(this.mailer.sendRecoveryEmail({
      to: user.email,
      name: user.name,
      purpose,
      link,
      expiresInMinutes: RECOVERY_TTL_MS / 60000,
    })).catch((error) => {
      Logger.getInstance().error('Recovery email could not be sent.', { message: error.message });
    });

    return devMode ? { devLink: link } : {};
  }

  async resetPassword({ token, newPassword }) {
    const now = new Date();
    const record = await this.users.findValidRecoveryToken(
      this.digestRecoveryToken(token),
      'PASSWORD_RESET',
      now,
    );
    if (!record || record.user.status !== 'ACTIVE') throw new AppError(INVALID_RECOVERY_LINK, 400);

    await this.users.resetPasswordWithToken({
      tokenId: record.id,
      userId: record.userId,
      passwordHash: await hashPassword(newPassword),
      now,
    });
  }

  /**
   * The sign-in code is a second credential, so a recovery link alone is not enough:
   * the account password must be supplied too. Wrong guesses count towards the
   * normal account lockout.
   */
  async resetCode({ token, password }) {
    const now = new Date();
    const record = await this.users.findValidRecoveryToken(
      this.digestRecoveryToken(token),
      'CODE_RESET',
      now,
    );
    if (!record || record.user.status !== 'ACTIVE') throw new AppError(INVALID_RECOVERY_LINK, 400);

    const { user } = record;
    if (user.lockedUntil && user.lockedUntil > now) {
      throw new AppError('Too many incorrect attempts. Try again in a few minutes.', 429);
    }
    if (!(await comparePassword(password, user.passwordHash))) {
      await this.users.recordFailedLogin(user.id, MAX_FAILED_LOGINS, LOCKOUT_MS);
      throw new AppError('Incorrect password.', 400);
    }

    const generator = CodeFactory.create(user.role);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = generator.generate();
      const loginCodeDigest = this.digestCode(code);
      if (await this.users.hasCodeDigest(loginCodeDigest)) continue;

      try {
        await this.users.replaceLoginCodeWithToken({
          tokenId: record.id,
          userId: user.id,
          loginCodeHash: await hashPassword(code),
          loginCodeDigest,
          now,
        });
        return { code, role: user.role, email: user.email };
      } catch (error) {
        if (error.code !== 'P2002') throw error;
      }
    }
    throw new AppError('Could not generate a unique code. Please try again.', 503);
  }

  toSafeUser(user) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      institutionalId: user.institutionalId,
      role: user.role,
      status: user.status,
    };
  }
}

module.exports = AuthService;