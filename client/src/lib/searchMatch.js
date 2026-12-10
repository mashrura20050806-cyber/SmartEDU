/**
 * Local, instant "understands-what-you-mean" matching for the Ctrl/⌘+K search — no network
 * call, so it's what the palette shows on every keystroke before (and if) the optional AI
 * reranking in CommandPalette.jsx arrives. Rather than requiring the query to literally appear
 * in a label, it also matches on a small per-destination list of synonyms/intents, so "who was
 * absent yesterday" can still find Attendance even though the word never appears in that label.
 *
 * Keyed by the exact label strings used across factories/navConfig.js and CommandPalette.jsx —
 * if a label there changes, update the matching key here too.
 */
const SYNONYMS = {
  Overview: ['home', 'dashboard', 'overview'],
  Calendar: ['calendar', 'schedule', 'event', 'events', 'holiday', 'timetable'],
  Settings: ['settings', 'profile', 'preferences', 'account', 'password'],
  Approvals: ['approval', 'approve', 'pending', 'request', 'review', 'sign off'],
  Notices: ['notice', 'announcement', 'circular', 'bulletin', 'parents'],
  'My class': ['class', 'classroom', 'my class', 'section'],
  'Marks & performance': ['marks', 'mark', 'grade', 'grades', 'result', 'results', 'score', 'scores', 'report card', 'performance', 'exam', 'term'],
  'Files & tasks': ['file', 'files', 'task', 'tasks', 'assignment', 'homework', 'material', 'materials', 'resource', 'document', 'upload', 'submission'],
  Attendance: ['attendance', 'present', 'absent', 'absence', 'roll call', 'late', 'who was absent', 'who is absent'],
  People: ['people', 'user', 'users', 'staff', 'student', 'students', 'teacher', 'teachers', 'directory', 'contact'],
  'Classes & sections': ['class', 'classes', 'section', 'sections', 'roster'],
  Subjects: ['subject', 'subjects', 'course', 'curriculum'],
  'Teacher assignments': ['teacher', 'assign', 'assignment', 'subject teacher'],
  Permissions: ['permission', 'permissions', 'role', 'roles', 'access'],
  'Create task': ['new task', 'create task', 'assignment', 'homework'],
  'Upload study material': ['upload', 'material', 'resource', 'notes'],
  'Create notice': ['new notice', 'send notice', 'announce', 'message parents'],
};

const normalize = (value) => value.toLowerCase().trim();
const tokenize = (value) => normalize(value).split(/[^a-z0-9]+/).filter(Boolean);

/**
 * Score one item against a query. Returns 0 for no match, higher is more relevant.
 * Combines: exact substring (handles typed fragments like "att" or "term mark"),
 * whole-word-prefix matches (order-independent: "marks term" still finds "Term marks"),
 * and synonym/intent matches (the part that makes this feel semantic rather than literal).
 */
export function scoreItem(query, item) {
  const needle = normalize(query);
  if (!needle) return 1; // empty query: everything matches, original order wins
  const label = normalize(item.label);
  let score = 0;

  if (label.includes(needle)) score += label.startsWith(needle) ? 6 : 4;

  const needleTokens = tokenize(query);
  const labelTokens = tokenize(item.label);
  const matchedTokens = needleTokens.filter((token) => labelTokens.some((word) => word.startsWith(token)));
  score += matchedTokens.length * 2;

  const synonyms = SYNONYMS[item.label];
  if (synonyms) {
    const hay = synonyms.join(' ');
    if (hay.includes(needle)) score += 3;
    else if (needleTokens.some((token) => hay.includes(token))) score += 1.5;
  }

  return score;
}

/** Filters and sorts items by relevance; ties keep the original (menu) order. */
export function matchItems(query, items) {
  return items
    .map((item, index) => ({ item, index, score: scoreItem(query, item) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item);
}
