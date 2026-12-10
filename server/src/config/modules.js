const MODULES = Object.freeze([
  'DASHBOARD',
  'NOTICE',
  'MARKS',
  'FILES',
  'USERS',
  'CLASSES',
  'SUBJECTS',
  'ASSIGNMENTS',
  'AUTH',
  'RBAC',
  'SUBMISSIONS',
  'AUDIT',
  'NOTIFICATIONS',
  'ATTENDANCE',
  'AI',
  'TIMETABLE',
  'LEAVE',
]);

const ACTION_FIELDS = Object.freeze({
  view: 'canView',
  write: 'canWrite',
  modify: 'canModify',
});

module.exports = { MODULES, ACTION_FIELDS };