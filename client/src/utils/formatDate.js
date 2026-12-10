const TIME_OPTIONS = { hour: 'numeric', minute: '2-digit' };
const DATE_OPTIONS = { month: 'short', day: 'numeric', year: 'numeric' };

/** "Today", "Yesterday", or a short date - used to head grouped lists. */
export function dateGroupLabel(date) {
  const target = new Date(date);
  const today = new Date();
  const startOf = (value) => new Date(value.getFullYear(), value.getMonth(), value.getDate());
  const diffDays = Math.round((startOf(today) - startOf(target)) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays > 1 && diffDays < 7) return target.toLocaleDateString(undefined, { weekday: 'long' });
  return target.toLocaleDateString(undefined, DATE_OPTIONS);
}

/** A key that's stable per calendar day, for grouping a list by date. */
export function dateGroupKey(date) {
  const target = new Date(date);
  return `${target.getFullYear()}-${target.getMonth()}-${target.getDate()}`;
}

export function formatTime(date) {
  return new Date(date).toLocaleTimeString(undefined, TIME_OPTIONS);
}

export function formatDateTime(date) {
  return new Date(date).toLocaleString(undefined, { ...DATE_OPTIONS, ...TIME_OPTIONS });
}

/** "2h ago", "in 3h", etc - used for due-date urgency in toasts and badges. */
export function relativeToNow(date) {
  const diffMs = new Date(date) - new Date();
  const abs = Math.abs(diffMs);
  const minutes = Math.round(abs / 60000);
  const hours = Math.round(abs / 3600000);
  const days = Math.round(abs / 86400000);
  const unit = minutes < 60 ? `${minutes}m` : hours < 24 ? `${hours}h` : `${days}d`;
  return diffMs < 0 ? `${unit} ago` : `in ${unit}`;
}

export default { dateGroupLabel, dateGroupKey, formatTime, formatDateTime, relativeToNow };
