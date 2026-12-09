import { useEffect } from 'react';
import FileApi from '../api/file.api.js';
import MarksApi from '../api/marks.api.js';
import SubmissionApi from '../api/submission.api.js';
import { useToast } from './useToast.js';

const CHECK_INTERVAL_MS = 10 * 60 * 1000; // re-check every 10 minutes ...
const REMIND_AGAIN_MS = 3 * 60 * 60 * 1000; // ... but only repeat the same reminder every 3 hours
const lastShown = new Map(); // reminder key -> { signature, at }
const HOUR_MS = 60 * 60 * 1000;

/** Reads the student's self-chosen reminder lead time from Settings, falling back to the default. */
function leadTimeMs(key, defaultHours) {
  try {
    const stored = window.localStorage.getItem(key);
    const hours = stored ? Number(JSON.parse(stored)) : defaultHours;
    return (Number.isFinite(hours) && hours > 0 ? hours : defaultHours) * HOUR_MS;
  } catch {
    return defaultHours * HOUR_MS;
  }
}

/** True when this reminder is new (different tasks than last time) or the same one has not been shown for a while. */
function shouldRemind(key, signature) {
  const previous = lastShown.get(key);
  if (previous && previous.signature === signature && Date.now() - previous.at < REMIND_AGAIN_MS) return false;
  lastShown.set(key, { signature, at: Date.now() });
  return true;
}

/**
 * A recurring toast reminder for tasks that still need attention:
 *  - Students: tasks due soon or overdue that they haven't submitted yet.
 *  - Teachers/class teachers/admins/principals: submissions waiting to be graded.
 * Runs once on mount and then on an interval for as long as the app is open.
 */
export function useTaskReminders(user) {
  const { push } = useToast();

  useEffect(() => {
    if (!user) return undefined;

    async function checkStudentTasks() {
      const [{ files: tasks }, { submissions: mine }] = await Promise.all([
        FileApi.list('TASK'),
        SubmissionApi.myAll(),
      ]);
      // Drafts and work sent back for revision still need the student's attention; turned-in and graded work does not.
      const submittedTaskIds = new Set(mine.filter((submission) => ['SUBMITTED', 'LATE', 'GRADED'].includes(submission.status)).map((submission) => submission.fileId));
      const now = Date.now();
      const dueSoonMs = leadTimeMs('smartedu:reminder-lead:task', 24);
      const due = tasks.filter((task) => {
        if (!task.dueAt || submittedTaskIds.has(task.id)) return false;
        const dueAt = new Date(task.dueAt).getTime();
        if (dueAt < now && task.allowLate === false) return false; // can no longer be turned in, so a reminder is no use
        return dueAt - now < dueSoonMs;
      });
      if (!due.length) return;
      if (!shouldRemind(`tasks:${user.id}`, due.map((task) => task.id).sort().join(','))) return;
      const overdue = due.filter((task) => new Date(task.dueAt).getTime() < now);
      const soon = due.length - overdue.length;
      const parts = [];
      if (overdue.length) parts.push(`${overdue.length} overdue`);
      if (soon) parts.push(`${soon} due within ${Math.round(dueSoonMs / HOUR_MS)}h`);
      push({
        type: overdue.length ? 'error' : 'warning',
        title: `You have ${due.length} task${due.length === 1 ? '' : 's'} to submit`,
        message: `${parts.join(', ')}. Open Files & tasks to turn them in.`,
        duration: 10000,
        // Due-soon alerts now arrive as live notifications (with their own chime, urgent when due within
        // hours), so this recurring reminder stays silent rather than double-ding.
        sound: false,
      });
    }

    async function checkUpcomingExams() {
      const { exams } = await MarksApi.listExams();
      const now = Date.now();
      const examSoonMs = leadTimeMs('smartedu:reminder-lead:exam', 48);
      const upcoming = (exams || []).filter((exam) => {
        const diff = new Date(exam.examDate).getTime() - now;
        return diff > 0 && diff < examSoonMs;
      });
      if (!upcoming.length) return;
      if (!shouldRemind(`exams:${user.id}`, upcoming.map((exam) => exam.id).sort().join(','))) return;
      const names = upcoming.slice(0, 3).map((exam) => exam.title).join(', ');
      push({
        type: 'warning',
        title: `${upcoming.length} exam${upcoming.length === 1 ? '' : 's'} coming up`,
        message: `${names}${upcoming.length > 3 ? ', and more' : ''}. Check the Calendar for dates.`,
        duration: 10000,
      });
    }

    async function checkTeacherGrading() {
      // The task list already carries per-task counts, so this is one request instead of one per task.
      const { files: tasks } = await FileApi.list('TASK');
      const waiting = tasks
        .filter((task) => task.uploaderId === user.id)
        .reduce((total, task) => total + (task.stats?.waiting || 0), 0);
      if (!waiting) return;
      if (!shouldRemind(`grading:${user.id}`, String(waiting))) return;
      push({
        type: 'info',
        title: `${waiting} submission${waiting === 1 ? '' : 's'} waiting to be graded`,
        message: 'Open a task from Files & tasks to review them.',
        duration: 10000,
      });
    }

    async function run() {
      try {
        if (user.role === 'STUDENT') {
          await checkStudentTasks();
          await checkUpcomingExams();
        } else if (['TEACHER', 'CLASS_TEACHER'].includes(user.role)) {
          await checkTeacherGrading();
        }
      } catch {
        // Reminders are a convenience, not critical - stay quiet on failure.
      }
    }

    run();
    const timer = window.setInterval(run, CHECK_INTERVAL_MS);
    return () => window.clearInterval(timer);
    // Deliberately keyed on the person, not on `push`: re-running on every render would restart the timer.
  }, [user?.id, user?.role]);
}
