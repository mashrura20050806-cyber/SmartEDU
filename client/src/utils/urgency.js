const HOUR = 60 * 60 * 1000;

/**
 * How pressing a deadline is right now. Used for the priority dot on task and exam notifications.
 *   critical  under 3 hours left           red, pulsing
 *   high      under 24 hours               orange
 *   medium    under 3 days                 amber
 *   low       further away                 green
 *   past      the deadline has gone        grey
 * Returns null when there is no deadline, so ordinary notifications get no dot.
 */
export function urgencyOf(dueAt, now = Date.now()) {
  if (!dueAt) return null;
  const due = new Date(dueAt).getTime();
  if (Number.isNaN(due)) return null;
  const left = due - now;
  if (left <= 0) return { level: 'past', label: 'Deadline passed' };
  if (left <= 3 * HOUR) return { level: 'critical', label: `Very urgent: due in ${untilText(left)}` };
  if (left <= 24 * HOUR) return { level: 'high', label: `Urgent: due in ${untilText(left)}` };
  if (left <= 72 * HOUR) return { level: 'medium', label: `Coming up: due in ${untilText(left)}` };
  return { level: 'low', label: `Due in ${untilText(left)}` };
}

function untilText(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} days`;
}
