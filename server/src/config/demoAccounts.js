/**
 * Demo / sample accounts for LOCAL DEVELOPMENT ONLY.
 *
 * Pure data (no database, no secrets of value). It is the single source of truth for:
 *   - prisma/seed-demo.js   (creates these accounts and the sample school around them)
 *   - the "Quick login" page (one-click sign-in to one account per role)
 *   - the unit tests        (consistency checks)
 *
 * Every demo account shares one known password and a predictable sign-in code, so none of this
 * may ever be used against a real database. The quick-login endpoint refuses to run in production.
 */
const DOMAIN = 'smartedu.test';
const ACADEMIC_YEAR = '2026';
const DEFAULT_DEMO_PASSWORD = 'Demo@1234';

const CLASSES = [
  { key: 'c5', name: 'Class 5', grade: 5 },
  { key: 'c6', name: 'Class 6', grade: 6 },
];
// Section names must be SEC-A / SEC-B: the sign-up form only offers those.
const SECTIONS = ['SEC-A', 'SEC-B'];
const SUBJECTS = [
  { name: 'Mathematics', code: 'MATH' },
  { name: 'English', code: 'ENG' },
  { name: 'Science', code: 'SCI' },
  { name: 'Bangla', code: 'BAN' },
];

const STAFF = [
  { key: 'admin', role: 'ADMIN', name: 'Demo Administrator', email: `admin@${DOMAIN}`, id: 'DEMO-ADM-001', phone: '01700000001', code: 'ADM-DEMA22' },
  { key: 'principal', role: 'PRINCIPAL', name: 'Farhana Rahman', email: `principal@${DOMAIN}`, id: 'DEMO-PRI-001', phone: '01700000101', code: 'PRI-DEMA22' },
  { key: 'teacher1', role: 'TEACHER', name: 'Abdul Karim', email: `teacher1@${DOMAIN}`, id: 'DEMO-TCH-001', phone: '01700000201', code: 'TCH-DEMA22' },
  { key: 'teacher2', role: 'TEACHER', name: 'Nasrin Akter', email: `teacher2@${DOMAIN}`, id: 'DEMO-TCH-002', phone: '01700000202', code: 'TCH-DEMA23' },
  { key: 'classTeacher1', role: 'CLASS_TEACHER', name: 'Shamim Hossain', email: `classteacher1@${DOMAIN}`, id: 'DEMO-CLT-001', phone: '01700000301', code: 'CLT-DEMA22' },
  { key: 'classTeacher2', role: 'CLASS_TEACHER', name: 'Rubina Yasmin', email: `classteacher2@${DOMAIN}`, id: 'DEMO-CLT-002', phone: '01700000302', code: 'CLT-DEMA23' },
  { key: 'assistant', role: 'ASSISTANT', name: 'Mizanur Rahman', email: `assistant@${DOMAIN}`, id: 'DEMO-AST-001', phone: '01700000401', code: 'AST-DEMA22' },
  // Waiting for approval: shows the admin "approve" flow on the Approvals / People pages.
  { key: 'pending', role: 'TEACHER', status: 'PENDING', name: 'Tania Sultana', email: `pending.teacher@${DOMAIN}`, id: 'DEMO-TCH-003', phone: '01700000203', code: 'TCH-DEMA24' },
];

const STUDENT_ROWS = [
  { name: 'Rafiq Ahmed', cls: 'c5', section: 'SEC-A', roll: '1' },
  { name: 'Sadia Islam', cls: 'c5', section: 'SEC-A', roll: '2' },
  { name: 'Tanvir Hasan', cls: 'c5', section: 'SEC-A', roll: '3' },
  { name: 'Mim Chowdhury', cls: 'c5', section: 'SEC-B', roll: '1' },
  { name: 'Nabila Khan', cls: 'c6', section: 'SEC-A', roll: '1' },
  { name: 'Imran Hossain', cls: 'c6', section: 'SEC-A', roll: '2' },
  { name: 'Jannat Ara', cls: 'c6', section: 'SEC-A', roll: '3' },
  { name: 'Fahim Reza', cls: 'c6', section: 'SEC-B', roll: '1' },
];

const STUDENTS = STUDENT_ROWS.map((student, index) => ({
  ...student,
  key: `student${index + 1}`,
  role: 'STUDENT',
  email: `student${index + 1}@${DOMAIN}`,
  id: `DEMO-STU-${String(index + 1).padStart(3, '0')}`,
  phone: `0170000050${index + 1}`,
  guardianPhone: `0180000060${index + 1}`,
  code: `STU-DEMA2${index + 2}`,
}));

const ALL_ACCOUNTS = [...STAFF, ...STUDENTS];

/** What each quick-login card says about the person behind it. */
const QUICK_LOGIN_KEYS = [
  { key: 'admin', blurb: 'Manage people, permissions, classes and the audit trail.' },
  { key: 'principal', blurb: 'School-wide view: approvals, notices, staff attendance and performance.' },
  { key: 'teacher1', blurb: 'Teaches Mathematics. Posts tasks, grades work and records marks.' },
  { key: 'teacher2', blurb: 'Teaches English across Classes 5 and 6.' },
  { key: 'classTeacher1', blurb: 'Class teacher of Class 5 SEC-A. Takes attendance and edits marks.' },
  { key: 'classTeacher2', blurb: 'Class teacher of Class 6 SEC-A.' },
  { key: 'assistant', blurb: 'Support staff: posts notices and study materials.' },
  { key: 'student1', blurb: 'Class 5 SEC-A student with submitted and graded work.' },
  { key: 'student5', blurb: 'Class 6 SEC-A student.' },
];

function findAccount(key) {
  return ALL_ACCOUNTS.find((account) => account.key === key) || null;
}

/** The accounts offered on the Quick login page (never includes the pending account). */
const QUICK_ACCOUNTS = Object.freeze(QUICK_LOGIN_KEYS.map(({ key, blurb }) => {
  const account = findAccount(key);
  if (!account) throw new Error(`Quick login key "${key}" has no demo account.`);
  return Object.freeze({
    key: account.key,
    role: account.role,
    name: account.name,
    email: account.email,
    blurb,
  });
}));

module.exports = {
  DOMAIN,
  ACADEMIC_YEAR,
  DEFAULT_DEMO_PASSWORD,
  CLASSES,
  SECTIONS,
  SUBJECTS,
  STAFF,
  STUDENTS,
  ALL_ACCOUNTS,
  QUICK_ACCOUNTS,
  findAccount,
};
