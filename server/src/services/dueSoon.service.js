const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const Logger = require('../core/singletons/Logger');
const { env } = require('../config/env');
const notificationService = require('./notification.service');

const HOUR_MS = 60 * 60 * 1000;
/** A task due within this long is "very soon": HIGH priority, urgent chime on the client. */
const URGENT_WINDOW_MS = 3 * HOUR_MS;
/** A task due within this long gets one ordinary heads-up. */
const SOON_WINDOW_MS = 24 * HOUR_MS;

/** 'urgent' | 'soon' | null for how long is left until a task is due. */
function tierFor(msLeft) {
  if (!(msLeft > 0) || msLeft > SOON_WINDOW_MS) return null;
  return msLeft <= URGENT_WINDOW_MS ? 'urgent' : 'soon';
}

function formatDue(dueAt) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: env.SCHOOL_TIMEZONE, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(new Date(dueAt));
}

function messageFor(tier, task) {
  const due = formatDue(task.dueAt);
  if (tier === 'urgent') {
    return { title: `Due very soon: "${task.title}"`, body: `Due ${due}. Turn it in before then.`, priority: 'HIGH' };
  }
  return { title: `Due within 24 hours: "${task.title}"`, body: `Due ${due}.`, priority: 'NORMAL' };
}

const CATEGORY_NAME = { QUIZ: 'quiz', CLASS_TEST: 'class test', EXAM: 'exam', PROJECT: 'project' };

function examMessageFor(tier, exam) {
  const due = formatDue(exam.examDate);
  const kind = CATEGORY_NAME[exam.category] || 'exam';
  if (tier === 'urgent') {
    return { title: `Starting very soon: ${exam.title}`, body: `Your ${kind} is on ${due}.`, priority: 'HIGH' };
  }
  return { title: `Within 24 hours: ${exam.title}`, body: `Your ${kind} is on ${due}.`, priority: 'NORMAL' };
}

/**
 * One pass: for every task falling due in the next 24 hours, tell each student in its scope who has not
 * turned it in yet. `dedupeKey` (task + tier) makes this safe to run every minute: each student hears
 * about each tier once, and a task first seen inside the 3-hour window skips straight to "very soon".
 */
async function runOnce(now = new Date()) {
  const db = DatabaseConnection.getInstance().getClient();
  const tasks = await db.learningFile.findMany({
    where: { kind: 'TASK', dueAt: { gt: now, lte: new Date(now.getTime() + SOON_WINDOW_MS) } },
    select: {
      id: true, title: true, dueAt: true, classId: true, sectionId: true,
    },
  });

  let sent = 0;
  for (const task of tasks) {
    const tier = tierFor(task.dueAt.getTime() - now.getTime());
    if (!tier) continue;
    const studentIds = await notificationService.studentsForFileScope({
      classId: task.classId, sectionId: task.sectionId, excludeSubmittedFor: task.id,
    });
    const created = await notificationService.notify(studentIds, {
      type: 'TASK_DUE_SOON',
      ...messageFor(tier, task),
      link: `/app/tasks/${task.id}`,
      dueAt: task.dueAt,
      dedupeKey: `due:${task.id}:${tier}`,
    });
    sent += created.length;
  }
  return sent + await remindAboutExams(db, now);
}

/** The same two-step reminder for exams in the next 24 hours: every active student in the exam's class hears once per tier. */
async function remindAboutExams(db, now) {
  const exams = await db.exam?.findMany?.({
    where: { examDate: { gt: now, lte: new Date(now.getTime() + SOON_WINDOW_MS) } },
    select: {
      id: true, title: true, examDate: true, category: true, classId: true,
    },
  }) || [];
  let sent = 0;
  for (const exam of exams) {
    const tier = tierFor(exam.examDate.getTime() - now.getTime());
    if (!tier) continue;
    const studentIds = await notificationService.studentsForFileScope({ classId: exam.classId });
    const created = await notificationService.notify(studentIds, {
      type: 'EXAM_DUE_SOON',
      ...examMessageFor(tier, exam),
      link: '/app/marks',
      dueAt: exam.examDate,
      dedupeKey: `due:exam:${exam.id}:${tier}`,
    });
    sent += created.length;
  }
  return sent;
}

let timer = null;
let running = false;

/** Starts the minute-by-minute check. DUE_SOON_INTERVAL_SECONDS=0 turns it off. */
function start() {
  const seconds = Number(process.env.DUE_SOON_INTERVAL_SECONDS ?? 60);
  if (timer || !(seconds > 0)) return;
  const tick = async () => {
    if (running) return; // never overlap two passes
    running = true;
    try {
      const sent = await runOnce();
      if (sent) Logger.getInstance().info(`Due-soon reminders sent: ${sent}`);
    } catch (error) {
      Logger.getInstance().warn('Due-soon check failed', { error: error.message });
    } finally {
      running = false;
    }
  };
  tick();
  timer = setInterval(tick, seconds * 1000);
  timer.unref?.();
}

function stop() {
  clearInterval(timer);
  timer = null;
}

module.exports = {
  start, stop, runOnce, tierFor, messageFor, examMessageFor, URGENT_WINDOW_MS, SOON_WINDOW_MS,
};
