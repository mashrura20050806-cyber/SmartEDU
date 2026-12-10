const { z } = require('zod');

const bodySchema = z.object({ key: z.string().trim().min(1).max(40) });

/** Built with injected collaborators so it can be tested without a database or JWT setup. */
function createQuickLoginController({ service, startSession }) {
  function listAccounts(_req, res, next) {
    return service.list()
      .then((accounts) => res.json({ data: { accounts }, error: null }))
      .catch(next);
  }

  function quickLogin(req, res, next) {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ data: null, error: { message: 'Choose a demo account.' } });
    return service.login(parsed.data.key)
      .then(({ tokenVersion, ...user }) => {
        startSession(res, user.id, tokenVersion);
        res.json({ data: { user }, error: null });
      })
      .catch(next);
  }

  return { listAccounts, quickLogin };
}

module.exports = { createQuickLoginController };
