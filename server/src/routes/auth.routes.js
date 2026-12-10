const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const controller = require('../controllers/auth.controller');
const { env } = require('../config/env');
const UserRepository = require('../repositories/user.repository');
const QuickLoginService = require('../services/quickLogin.service');
const { createQuickLoginController } = require('../controllers/quickLogin.controller');
const { startSession } = require('../utils/session');
const { loginLimiter, recoveryLimiter, registrationLimiter } = require('../middleware/rateLimit');

const quick = createQuickLoginController({
  service: new QuickLoginService({ users: new UserRepository(), enabled: env.QUICK_LOGIN_ENABLED }),
  startSession,
});

const router = Router();
router.post('/generate-code', registrationLimiter, controller.generateCode);
router.get('/registration-options', controller.registrationOptions);
router.post('/register', registrationLimiter, controller.register);
router.post('/login', loginLimiter, controller.login);
router.get('/quick-accounts', quick.listAccounts);
router.post('/quick-login', quick.quickLogin);
router.post('/logout', controller.logout);
router.get('/me', authenticate, controller.me);
router.patch('/password', authenticate, controller.changePassword);
router.post('/forgot-password', recoveryLimiter, controller.forgotPassword);
router.post('/reset-password', recoveryLimiter, controller.resetPassword);
router.post('/forgot-code', recoveryLimiter, controller.forgotCode);
router.post('/reset-code', recoveryLimiter, controller.resetCode);

module.exports = router;