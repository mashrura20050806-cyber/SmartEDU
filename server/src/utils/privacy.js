/**
 * Who may see whose contact details.
 *
 * - Everyone sees their own details.
 * - Students never see another account's email, phone or school ID (fellow students
 *   or staff). They only get names and roles.
 * - Staff see the contact details of people at or below their own rank. Someone
 *   with higher permissions (e.g. a teacher looking at the principal) stays private.
 *
 * Roles are listed lowest to highest. TEACHER and CLASS_TEACHER are peers.
 */
const RANK = Object.freeze({
  STUDENT: 1,
  ASSISTANT: 2,
  TEACHER: 3,
  CLASS_TEACHER: 3,
  PRINCIPAL: 4,
  ADMIN: 5,
});

const CONTACT_FIELDS = Object.freeze(['email', 'phone', 'guardianPhone', 'guardianEmail', 'institutionalId']);

const rankOf = (role) => RANK[role] ?? 0;

function canSeeContact(viewer, target, targetRole = target?.role) {
  if (!viewer || !target) return false;
  if (viewer.id && viewer.id === target.id) return true;
  if (viewer.role === 'STUDENT') return false;
  return rankOf(viewer.role) >= rankOf(targetRole);
}

/** Returns a copy of `target` without contact fields the viewer may not see. */
function redactContact(viewer, target, targetRole = target?.role) {
  if (!target || canSeeContact(viewer, target, targetRole)) return target;
  const copy = { ...target };
  for (const field of CONTACT_FIELDS) delete copy[field];
  return copy;
}

/** A person may only create or change accounts at or below their own rank. */
function outranks(actorRole, targetRole) {
  return rankOf(actorRole) >= rankOf(targetRole);
}

module.exports = { RANK, CONTACT_FIELDS, canSeeContact, redactContact, outranks };
