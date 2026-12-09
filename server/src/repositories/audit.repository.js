const DatabaseConnection = require('../core/singletons/DatabaseConnection');

// The client is resolved on every call (not cached) so tests can swap the singleton's instance.
const db = () => DatabaseConnection.getInstance().getClient();

const AUDIT_LOG_DETAILS = {
  id: true,
  actorId: true,
  actorName: true,
  actorRole: true,
  action: true,
  entityType: true,
  entityId: true,
  summary: true,
  metadata: true,
  createdAt: true,
};

function create(data) {
  return db().auditLog.create({ data });
}

/** Builds the Prisma `where` for the audit log filters. Exported so the filters can be unit tested. */
function buildWhere({ action, entityType, actorId, search, from, to } = {}) {
  return {
    ...(action ? { action } : {}),
    ...(entityType ? { entityType } : {}),
    ...(actorId ? { actorId } : {}),
    ...(search ? {
      OR: [
        { summary: { contains: search, mode: 'insensitive' } },
        { actorName: { contains: search, mode: 'insensitive' } },
      ],
    } : {}),
    ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
  };
}

/** Newest first. Asks for one row more than `take` so the caller can tell whether another page exists. */
function findMany({ take, cursor, ...filters }) {
  return db().auditLog.findMany({
    where: buildWhere(filters),
    select: AUDIT_LOG_DETAILS,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: take + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
}

module.exports = { create, findMany, buildWhere, AUDIT_LOG_DETAILS };
