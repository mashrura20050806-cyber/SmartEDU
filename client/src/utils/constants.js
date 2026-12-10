/** Shared client-side constants: roles, labels and a few page-level defaults. */
export const ROLES = Object.freeze({
  ADMIN: 'ADMIN',
  PRINCIPAL: 'PRINCIPAL',
  TEACHER: 'TEACHER',
  CLASS_TEACHER: 'CLASS_TEACHER',
  ASSISTANT: 'ASSISTANT',
  STUDENT: 'STUDENT',
});

export const ROLE_LABELS = Object.freeze({
  ADMIN: 'Admin',
  PRINCIPAL: 'Principal',
  TEACHER: 'Teacher',
  CLASS_TEACHER: 'Class Teacher',
  ASSISTANT: 'Assistant',
  STUDENT: 'Student',
});

export const roleLabel = (role) => ROLE_LABELS[role] || role || '';

/** Roles that monitor students rather than being one. */
export const MONITORING_ROLES = Object.freeze([ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.TEACHER, ROLES.CLASS_TEACHER]);

export const PAGE_SIZE = 10;

/** What kind of assessment an exam is. TERM is the MT1 / HY / MT2 term marks, which teachers enter separately. */
export const EXAM_CATEGORIES = Object.freeze(['QUIZ', 'CLASS_TEST', 'EXAM', 'PROJECT']);
const CATEGORY_LABELS = Object.freeze({
  QUIZ: 'Quiz', CLASS_TEST: 'Class test', EXAM: 'Exam', PROJECT: 'Project', TERM: 'Term exam',
});
const CATEGORY_PLURALS = Object.freeze({
  QUIZ: 'Quizzes', CLASS_TEST: 'Class tests', EXAM: 'Exams', PROJECT: 'Projects', TERM: 'Term exams',
});
export const categoryLabel = (key) => CATEGORY_LABELS[key || 'EXAM'] || 'Exam';
export const categoryPlural = (key) => CATEGORY_PLURALS[key || 'EXAM'] || 'Exams';

export const TREND_LABELS = Object.freeze({
  improving: 'Improving',
  steady: 'Steady',
  declining: 'Declining',
});

/** The four boxes of class information a class teacher maintains for their section. */
export const CLASS_INFO_FIELDS = Object.freeze([
  { key: 'routine', label: 'Class routine', help: 'Days, timings and period order.' },
  { key: 'syllabus', label: 'Syllabus', help: 'What is being covered this term.' },
  { key: 'examNotes', label: 'Exam notes', help: 'Dates, what to bring, how to prepare.' },
  { key: 'remarks', label: 'Remarks', help: 'Anything else the class or parents should know.' },
]);

export const PROGRESS_SORTS = Object.freeze([
  { value: 'roll', label: 'Roll number' },
  { value: 'name', label: 'Name' },
  { value: 'average', label: 'Average (lowest first)' },
  { value: 'attendance', label: 'Attendance (lowest first)' },
]);
