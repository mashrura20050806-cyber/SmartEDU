/**
 * Google-Classroom-style task state for the signed-in person.
 * Students: Assigned / Missing / Turned in / Done late / Graded / Needs revision.
 * Everyone else just gets due-date wording.
 */
export const STATE = {
  ASSIGNED: { key: 'assigned', label: 'Assigned', tone: 'neutral' },
  DUE_SOON: { key: 'assigned', label: 'Due soon', tone: 'warn' },
  MISSING: { key: 'missing', label: 'Missing', tone: 'danger' },
  DRAFT: { key: 'assigned', label: 'Draft saved', tone: 'neutral' },
  TURNED_IN: { key: 'done', label: 'Turned in', tone: 'ok' },
  LATE: { key: 'done', label: 'Done late', tone: 'warn' },
  GRADED: { key: 'done', label: 'Graded', tone: 'ok' },
  RETURNED: { key: 'assigned', label: 'Needs revision', tone: 'danger' },
};

const DAY = 86400000;

export function studentTaskState(task, submission, now = Date.now()) {
  if (submission?.status === 'GRADED') return STATE.GRADED;
  if (submission?.status === 'RETURNED') return STATE.RETURNED;
  if (submission?.status === 'LATE') return STATE.LATE;
  if (submission?.status === 'SUBMITTED') return STATE.TURNED_IN;
  const due = task.dueAt ? new Date(task.dueAt).getTime() : null;
  if (due && due < now) return STATE.MISSING;
  if (submission?.status === 'DRAFT') return STATE.DRAFT;
  if (due && due - now < DAY) return STATE.DUE_SOON;
  return STATE.ASSIGNED;
}

export function dueLabel(dueAt, now = Date.now()) {
  if (!dueAt) return 'No due date';
  const due = new Date(dueAt);
  const diff = due.getTime() - now;
  const time = due.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
  const dayDiff = Math.floor((new Date(due).setHours(0, 0, 0, 0) - startOfToday.getTime()) / DAY);
  if (diff < 0) return `Was due ${due.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${time}`;
  if (dayDiff === 0) return `Due today, ${time}`;
  if (dayDiff === 1) return `Due tomorrow, ${time}`;
  return `Due ${due.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}, ${time}`;
}
