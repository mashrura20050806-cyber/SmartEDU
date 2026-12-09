const AppError = require('../utils/AppError');
const { QUICK_ACCOUNTS } = require('../config/demoAccounts');

const NOT_SEEDED = 'That demo account does not exist yet. Run "npm run seed:demo" in the server folder.';

/**
 * One-click sign-in to the demo accounts, for local development and demos.
 *
 * Safety rules (all enforced here, not in the UI):
 *  - it only exists when `enabled` is true, and the env module never enables it in production;
 *  - only accounts listed in config/demoAccounts.js can be reached, looked up by their fixed key;
 *    a caller can never pass an email or an id, so real accounts are out of reach;
 *  - the account must be ACTIVE and still have the role the demo config says it has.
 */
class QuickLoginService {
  constructor({ users, enabled, accounts = QUICK_ACCOUNTS }) {
    if (!users) throw new Error('QuickLoginService needs a user repository.');
    this.users = users;
    this.enabled = Boolean(enabled);
    this.accounts = accounts;
  }

  assertEnabled() {
    if (!this.enabled) throw new AppError('Quick login is not available.', 404);
  }

  isUsable(account, user) {
    return Boolean(user && user.status === 'ACTIVE' && user.role === account.role);
  }

  async list() {
    this.assertEnabled();
    const users = await Promise.all(this.accounts.map((account) => this.users.findByEmail(account.email)));
    return this.accounts.map((account, index) => ({
      key: account.key,
      role: account.role,
      name: account.name,
      email: account.email,
      blurb: account.blurb,
      available: this.isUsable(account, users[index]),
    }));
  }

  async login(key) {
    this.assertEnabled();
    const account = this.accounts.find((item) => item.key === key);
    if (!account) throw new AppError('Unknown quick-login account.', 404);

    const user = await this.users.findByEmail(account.email);
    if (!user || user.role !== account.role) throw new AppError(NOT_SEEDED, 404);
    if (user.status !== 'ACTIVE') throw new AppError('That demo account is not active.', 403);

    if (user.failedLogins || user.lockedUntil) await this.users.updateLoginState(user.id, 0, null);
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      institutionalId: user.institutionalId,
      role: user.role,
      status: user.status,
      tokenVersion: user.tokenVersion ?? 0,
    };
  }
}

module.exports = QuickLoginService;
