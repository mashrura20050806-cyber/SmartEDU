import Badge from '../../components/ui/Badge.jsx';

export const STATUS_META = {
  PRESENT: { label: 'Present', short: 'P', tone: 'ok' },
  ABSENT: { label: 'Absent', short: 'A', tone: 'danger' },
  LATE: { label: 'Late', short: 'L', tone: 'warn' },
  EXCUSED: { label: 'Excused', short: 'E', tone: 'neutral' },
};
export const STATUS_ORDER = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'];

export function StatusBadge({ status }) {
  if (!status) return <Badge>Not marked</Badge>;
  return <Badge tone={STATUS_META[status].tone}>{STATUS_META[status].label}</Badge>;
}

/** The four P / A / L / E buttons used on every roster row. */
export function StatusPicker({ value, onChange, disabled, name }) {
  return (
    <div className="status-picker" role="radiogroup" aria-label={name}>
      {STATUS_ORDER.map((status) => (
        <button
          type="button"
          key={status}
          role="radio"
          aria-checked={value === status}
          aria-label={STATUS_META[status].label}
          title={STATUS_META[status].label}
          disabled={disabled}
          className={`status-option status-${status.toLowerCase()} ${value === status ? 'is-active' : ''}`}
          onClick={() => onChange(status)}
        >{STATUS_META[status].short}</button>
      ))}
    </div>
  );
}

export function PercentBadge({ percentage, threshold }) {
  if (percentage == null) return <span className="muted-hidden">–</span>;
  return <Badge tone={percentage < threshold ? 'danger' : percentage < threshold + 10 ? 'warn' : 'ok'}>{percentage}%</Badge>;
}

export function SummaryCards({ summary, threshold }) {
  return (
    <div className="stat-grid stat-grid-5">
      <div className={summary.belowThreshold ? 'stat-warn' : ''}><strong>{summary.percentage == null ? '–' : `${summary.percentage}%`}</strong><span>Attendance</span></div>
      <div><strong>{summary.counts.PRESENT}</strong><span>Present</span></div>
      <div><strong>{summary.counts.ABSENT}</strong><span>Absent</span></div>
      <div><strong>{summary.counts.LATE}</strong><span>Late</span></div>
      <div><strong>{summary.counts.EXCUSED}</strong><span>Excused</span></div>
      {summary.belowThreshold && <p className="stat-note">Below the {threshold}% target.</p>}
    </div>
  );
}
