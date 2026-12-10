const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const controller = require('../controllers/user.controller');

const router = Router();

router.use(authenticate);
router.get('/', authorize('USERS', 'view'), controller.list);
router.post('/', authorize('USERS', 'write'), controller.create);
router.post('/import', authorize('USERS', 'write'), authorize.requireRole(['ADMIN']), controller.importAccounts);
router.patch('/:id', authorize('USERS', 'modify'), controller.update);
// A lighter-weight approval action: ADMIN or PRINCIPAL can approve/reject/suspend
// a registration without needing full USERS "modify" access.
router.patch('/:id/approval', authorize.requireRole(['ADMIN', 'PRINCIPAL']), controller.setApprovalStatus);

module.exports = router;