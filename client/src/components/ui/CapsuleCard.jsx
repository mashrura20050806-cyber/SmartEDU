import { Link } from 'react-router-dom';

/** A compact statistic tile: icon, label, big value and a hint. Becomes a link when `to` is given. */
export default function CapsuleCard({
  label, value, hint, icon: Icon, tone = 'icon-sage', to,
}) {
  const body = (
    <>
      {Icon && <span className={`quick-icon ${tone}`}><Icon size={18} aria-hidden="true" /></span>}
      <span className="capsule-copy">
        <small className="capsule-label">{label}</small>
        <strong className="capsule-value">{value ?? '—'}</strong>
        {hint && <small className="capsule-hint">{hint}</small>}
      </span>
    </>
  );
  return to
    ? <Link className="capsule-card capsule-card-link" to={to}>{body}</Link>
    : <div className="capsule-card">{body}</div>;
}
