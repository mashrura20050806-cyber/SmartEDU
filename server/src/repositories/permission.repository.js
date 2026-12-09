const DatabaseConnection = require('../core/singletons/DatabaseConnection');

const db = () => DatabaseConnection.getInstance().getClient();

function findAll() {
  return db().permission.findMany({ orderBy: [{ role: 'asc' }, { module: 'asc' }] });
}

function findByRole(role) {
  return db().permission.findMany({
    where: { role },
    select: { module: true, canView: true, canWrite: true, canModify: true },
  });
}

function upsert(role, module, changes) {
  return db().permission.upsert({
    where: { role_module: { role, module } },
    create: { role, module, ...changes },
    update: changes,
  });
}

module.exports = { findAll, findByRole, upsert };
