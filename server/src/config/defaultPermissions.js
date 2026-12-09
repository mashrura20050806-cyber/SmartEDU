/**
 * Default role/module permission matrix. V = view, W = write, M = modify.
 * Used by `npm run seed` and by the server on start-up, which adds any row that is
 * missing (for example, the modules introduced after a database was first seeded)
 * without touching permissions an administrator has already customised.
 */
const ROLES = ['ADMIN', 'PRINCIPAL', 'TEACHER', 'CLASS_TEACHER', 'ASSISTANT', 'STUDENT'];

const DEFAULT_PERMISSIONS = {
  DASHBOARD: { ADMIN: 'VWM', PRINCIPAL: 'V', TEACHER: 'V', CLASS_TEACHER: 'V', ASSISTANT: 'V', STUDENT: 'V' },
  NOTICE: { ADMIN: 'VWM', PRINCIPAL: 'VWM', TEACHER: 'VW', CLASS_TEACHER: 'VW', ASSISTANT: 'VW', STUDENT: 'V' },
  // Write: create exams, enter and correct marks in the classes/subjects you are assigned to (scope is checked in the service).
  // Modify: delete an exam that already has marks; class teachers also own recorded term (MT1/HY/MT2) marks.
  MARKS: { ADMIN: 'VWM', PRINCIPAL: 'V', TEACHER: 'VW', CLASS_TEACHER: 'VWM', ASSISTANT: '', STUDENT: 'V' },
  FILES: { ADMIN: 'VWM', PRINCIPAL: 'V', TEACHER: 'VWM', CLASS_TEACHER: 'VWM', ASSISTANT: 'VWM', STUDENT: 'V' },
  USERS: { ADMIN: 'VWM', PRINCIPAL: 'V', TEACHER: 'V', CLASS_TEACHER: 'V', ASSISTANT: 'V', STUDENT: '' },
  CLASSES: { ADMIN: 'VWM', PRINCIPAL: 'V', TEACHER: 'V', CLASS_TEACHER: 'V', ASSISTANT: '', STUDENT: 'V' },
  SUBJECTS: { ADMIN: 'VWM', PRINCIPAL: 'V', TEACHER: 'V', CLASS_TEACHER: 'V', ASSISTANT: '', STUDENT: '' },
  ASSIGNMENTS: { ADMIN: 'VWM', PRINCIPAL: 'V', TEACHER: 'V', CLASS_TEACHER: 'V', ASSISTANT: '', STUDENT: '' },
  AUTH: { ADMIN: 'VWM', PRINCIPAL: 'VW', TEACHER: 'VW', CLASS_TEACHER: 'VW', ASSISTANT: 'VW', STUDENT: 'VW' },
  RBAC: { ADMIN: 'VWM', PRINCIPAL: 'V', TEACHER: 'V', CLASS_TEACHER: 'V', ASSISTANT: 'V', STUDENT: 'V' },
  // Submitting a task is "write"; grading/returning it is "modify".
  SUBMISSIONS: { ADMIN: 'VWM', PRINCIPAL: 'V', TEACHER: 'VWM', CLASS_TEACHER: 'VWM', ASSISTANT: '', STUDENT: 'VW' },
  // The audit trail is a leadership-only tool.
  AUDIT: { ADMIN: 'V', PRINCIPAL: 'V', TEACHER: '', CLASS_TEACHER: '', ASSISTANT: '', STUDENT: '' },
  // Everyone reads and acknowledges their own notifications.
  NOTIFICATIONS: { ADMIN: 'VM', PRINCIPAL: 'VM', TEACHER: 'VM', CLASS_TEACHER: 'VM', ASSISTANT: 'VM', STUDENT: 'VM' },
  // View: see attendance in your scope (students see their own). Write: take attendance / check yourself in.
  // Modify: edit records older than the edit window and mark other staff members' attendance.
  ATTENDANCE: { ADMIN: 'VWM', PRINCIPAL: 'VWM', TEACHER: 'VW', CLASS_TEACHER: 'VWM', ASSISTANT: 'V', STUDENT: 'V' },
  // View: chat with the study/teaching assistant. Write: generate drafts (tasks, notices, feedback).
  AI: { ADMIN: 'VW', PRINCIPAL: 'VW', TEACHER: 'VW', CLASS_TEACHER: 'VW', ASSISTANT: 'VW', STUDENT: 'V' },
  // View: read class timetables (students see their own section). Write: edit a section's weekly lessons
  // (leadership, or the section's class teacher). Modify: the bell schedule and substitutions.
  TIMETABLE: { ADMIN: 'VWM', PRINCIPAL: 'VWM', TEACHER: 'V', CLASS_TEACHER: 'VW', ASSISTANT: 'V', STUDENT: 'V' },
  // View/Write: see and request your own leave. Modify: decide other people's requests.
  LEAVE: { ADMIN: 'VWM', PRINCIPAL: 'VWM', TEACHER: 'VW', CLASS_TEACHER: 'VW', ASSISTANT: 'VW', STUDENT: '' },
};

module.exports = { ROLES, DEFAULT_PERMISSIONS };
