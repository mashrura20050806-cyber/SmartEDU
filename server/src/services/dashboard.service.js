const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const DashboardFactory = require('../core/factories/DashboardFactory');
const PermissionRegistry = require('../core/singletons/PermissionRegistry');
const noticeService = require('./notice.service');
const fileService = require('./file.service');
const marksService = require('./marks.service');
const classService = require('./class.service');
const submissionService = require('./submission.service');

const HOUR_MS = 60 * 60 * 1000;
// Same thresholds as the due-soon reminder job (dueSoon.service.js), reused here so the color a
// student sees on their dashboard always agrees with the reminder they'd get about the same task.
const RED_WINDOW_MS = 3 * HOUR_MS;
const YELLOW_WINDOW_MS = 72 * HOUR_MS;

/** red: unsubmitted and due very soon (or already overdue). yellow: unsubmitted but there's still
 * runway. green: submitted, or due far enough out that it isn't urgent yet. */
function priorityFor(task, submitted) {
  if (submitted) return 'green';
  if (!task.dueAt) return 'green';
  const msLeft = new Date(task.dueAt).getTime() - Date.now();
  if (msLeft <= RED_WINDOW_MS) return 'red';
  if (msLeft <= YELLOW_WINDOW_MS) return 'yellow';
  return 'green';
}

const db = () => DatabaseConnection.getInstance().getClient();
const PREVIEW_LENGTH = 3;

const preview = (rows, toItem) => rows.slice(0, PREVIEW_LENGTH).map(toItem);

/**
 * One loader per module. Each returns { count, summary, items } for the widget that module feeds,
 * reusing the same services (and therefore the same role scoping) as the full pages.
 */
const LOADERS = {
  async NOTICE(user) {
    const notices = await noticeService.listNotices(user);
    return { count: notices.length, items: preview(notices, (notice) => ({ id: notice.id, text: notice.title })) };
  },
  async FILES(user) {
    const files = await fileService.listFiles(user, 'TASK');
    if (user.role !== 'STUDENT') {
      return {
        count: files.length,
        items: preview(files, (file) => ({ id: file.id, text: file.title, meta: file.dueAt ? `Due ${file.dueAt.toISOString().slice(0, 10)}` : '' })),
      };
    }
    // Students get a priority-ranked view: what's unsubmitted and due very soon floats to the top
    // (red), then unsubmitted-but-has-runway (yellow), then everything already handled (green) —
    // same colors as the login page's "what needs attention" demo, driven by real submissions here.
    const mySubmissions = await submissionService.listMySubmissions(user);
    // DRAFT and RETURNED both still need the student to act, so only these statuses count as "done".
    const DONE_STATUSES = new Set(['SUBMITTED', 'LATE', 'GRADED']);
    const submittedFileIds = new Set(
      mySubmissions.filter((submission) => DONE_STATUSES.has(submission.status)).map((submission) => submission.fileId),
    );
    const ranked = files
      .map((file) => ({ file, priority: priorityFor(file, submittedFileIds.has(file.id)) }))
      .sort((a, b) => ({ red: 0, yellow: 1, green: 2 }[a.priority] - { red: 0, yellow: 1, green: 2 }[b.priority]));
    return {
      count: files.length,
      items: preview(ranked.map((r) => r.file), (file) => {
        const { priority } = ranked.find((r) => r.file.id === file.id);
        return {
          id: file.id,
          text: file.title,
          meta: file.dueAt ? `Due ${file.dueAt.toISOString().slice(0, 10)}` : '',
          priority,
        };
      }),
    };
  },
  async MARKS(user) {
    if (user.role === 'STUDENT') {
      const performance = await marksService.getMyPerformance(user);
      return { count: performance.results.length, average: performance.averagePercentage, trend: performance.graph.summary.trend };
    }
    const exams = await marksService.listExams(user);
    return { count: exams.length, items: preview(exams, (exam) => ({ id: exam.id, text: exam.title })) };
  },
  async CLASSES(user) {
    const classes = await classService.listClasses(user);
    return { count: classes.length };
  },
  async USERS() {
    const [active, pending] = await Promise.all([
      db().user.count({ where: { status: 'ACTIVE' } }),
      db().user.count({ where: { status: 'PENDING' } }),
    ]);
    return { count: active, pending };
  },
  async SUBJECTS() {
    return { count: await db().subject.count() };
  },
  async ASSIGNMENTS() {
    return { count: await db().teacherAssignment.count() };
  },
  async RBAC() {
    return { count: await db().permission.count() };
  },
};

/** The signed-in user's dashboard: the widgets their role is entitled to, with live numbers. */
async function getDashboard(user) {
  const { role, headline, widgets } = DashboardFactory.describe(user.role);
  const registry = PermissionRegistry.getInstance();

  const allowed = [];
  for (const widget of widgets) {
    if (await registry.can(role, widget.module, widget.action)) allowed.push(widget);
  }

  const loaded = await Promise.all(allowed.map(async (widget) => {
    const load = LOADERS[widget.module];
    if (!load) return { ...widget, count: null, items: [] };
    try {
      return { items: [], ...widget, ...await load(user) };
    } catch {
      // One failing widget must not blank the whole dashboard.
      return { ...widget, count: null, items: [], unavailable: true };
    }
  }));

  return { role, headline, widgets: loaded };
}

module.exports = { getDashboard, LOADERS };
