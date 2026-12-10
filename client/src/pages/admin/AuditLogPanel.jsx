import { RefreshCw, Search } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import AuditApi from '../../api/audit.api.js';
import Badge from '../../components/ui/Badge.jsx';
import { formatDateTime } from '../../utils/formatDate.js';

const PAGE_SIZE = 50;

/** What each audit action is called on screen, which group it sits in, and the badge colour it gets. */
const ACTIONS = {
  USER_REGISTERED: { label: 'Registration', group: 'People', tone: 'info' },
  USER_CREATED: { label: 'Account created', group: 'People', tone: 'ok' },
  USER_UPDATED: { label: 'Account edited', group: 'People', tone: 'neutral' },
  USER_APPROVED: { label: 'Account approved', group: 'People', tone: 'ok' },
  USER_STATUS_CHANGED: { label: 'Status changed', group: 'People', tone: 'warn' },
  USER_ROLE_CHANGED: { label: 'Role changed', group: 'People', tone: 'warn' },
  PERMISSION_UPDATED: { label: 'Permission changed', group: 'People', tone: 'danger' },
  NOTICE_CREATED: { label: 'Notice posted', group: 'Notices & files', tone: 'info' },
  NOTICE_UPDATED: { label: 'Notice edited', group: 'Notices & files', tone: 'neutral' },
  NOTICE_DELETED: { label: 'Notice deleted', group: 'Notices & files', tone: 'danger' },
  FILE_UPLOADED: { label: 'File posted', group: 'Notices & files', tone: 'info' },
  FILE_UPDATED: { label: 'File edited', group: 'Notices & files', tone: 'neutral' },
  FILE_DELETED: { label: 'File deleted', group: 'Notices & files', tone: 'danger' },
  SUBMISSION_CREATED: { label: 'Work handed in', group: 'Classwork', tone: 'info' },
  SUBMISSION_GRADED: { label: 'Work graded', group: 'Classwork', tone: 'ok' },
  EXAM_CREATED: { label: 'Exam created', group: 'Marks', tone: 'info' },
  MARK_RECORDED: { label: 'Mark recorded', group: 'Marks', tone: 'ok' },
  MARK_UPDATED: { label: 'Mark changed', group: 'Marks', tone: 'warn' },
  TERM_MARKS_SAVED: { label: 'Term marks saved', group: 'Marks', tone: 'ok' },
  ATTENDANCE_MARKED: { label: 'Student attendance', group: 'Attendance', tone: 'neutral' },
  STAFF_ATTENDANCE_MARKED: { label: 'Staff attendance', group: 'Attendance', tone: 'neutral' },
  CLASS_INFO_UPDATED: { label: 'Class info edited', group: 'Classes', tone: 'neutral' },
};

const GROUPS = [...new Set(Object.values(ACTIONS).map((item) => item.group))];
const actionMeta = (action) => ACTIONS[action] || { label: String(action || 'Activity').replaceAll('_', ' ').toLowerCase(), tone: 'neutral' };
const EMPTY_FILTERS = { action: '', search: '', from: '', to: '' };

/** The audit trail: newest first, filterable by what happened, who or what it was about, and when. */
export default function AuditLogPanel() {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [applied, setApplied] = useState(EMPTY_FILTERS);
  const [logs, setLogs] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  const load = useCallback(async (filterSet) => {
    const id = requestId.current + 1;
    requestId.current = id;
    setLoading(true);
    setError('');
    try {
      const data = await AuditApi.list({ ...filterSet, take: PAGE_SIZE });
      if (requestId.current !== id) return; // a newer search replaced this one
      setLogs(data.logs);
      setNextCursor(data.nextCursor);
    } catch (loadError) {
      if (requestId.current === id) setError(loadError.message);
    } finally {
      if (requestId.current === id) setLoading(false);
    }
  }, []);

  useEffect(() => { load(applied); }, [applied, load]);

  async function loadMore() {
    setLoadingMore(true);
    setError('');
    try {
      const data = await AuditApi.list({ ...applied, take: PAGE_SIZE, cursor: nextCursor });
      setLogs((rows) => [...rows, ...data.logs]);
      setNextCursor(data.nextCursor);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoadingMore(false);
    }
  }

  const change = (field) => (event) => setFilters((current) => ({ ...current, [field]: event.target.value }));
  const hasFilters = Object.values(applied).some(Boolean);
  const dateOrderWrong = filters.from && filters.to && filters.from > filters.to;

  return (
    <div className="audit-panel">
      <form
        className="audit-filters"
        onSubmit={(event) => { event.preventDefault(); if (!dateOrderWrong) setApplied({ ...filters, search: filters.search.trim() }); }}
      >
        <label className="audit-field audit-field-grow">
          <span>Search</span>
          <span className="audit-search">
            <Search size={15} aria-hidden="true" />
            <input type="search" value={filters.search} onChange={change('search')} placeholder="Person or what happened" maxLength="100" />
          </span>
        </label>
        <label className="audit-field">
          <span>Activity</span>
          <select value={filters.action} onChange={change('action')}>
            <option value="">All activity</option>
            {GROUPS.map((group) => (
              <optgroup key={group} label={group}>
                {Object.entries(ACTIONS).filter(([, item]) => item.group === group).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="audit-field"><span>From</span><input type="date" value={filters.from} max={filters.to || undefined} onChange={change('from')} /></label>
        <label className="audit-field"><span>To</span><input type="date" value={filters.to} min={filters.from || undefined} onChange={change('to')} /></label>
        <div className="audit-actions">
          <button type="submit" className="button button-primary" disabled={loading || dateOrderWrong}>Apply</button>
          {(hasFilters || Object.values(filters).some(Boolean)) && (
            <button type="button" className="text-button" onClick={() => { setFilters(EMPTY_FILTERS); setApplied(EMPTY_FILTERS); }}>Clear</button>
          )}
          <button type="button" className="icon-button" aria-label="Refresh" title="Refresh" disabled={loading} onClick={() => load(applied)}><RefreshCw size={16} /></button>
        </div>
      </form>
      {dateOrderWrong && <div className="form-error" role="alert">The start date must be on or before the end date.</div>}
      {error && <div className="form-error" role="alert">{error}</div>}

      {loading ? <p role="status">Loading activity…</p> : (
        <div className="file-card-list">
          {logs.map((entry) => {
            const meta = actionMeta(entry.action);
            return (
              <article className="file-resource-card" key={entry.id}>
                <div className="file-resource-main">
                  <span><Badge tone={meta.tone}>{meta.label}</Badge></span>
                  <h2>{entry.summary}</h2>
                  <div className="file-resource-meta">
                    <span>By {entry.actorName}{entry.actorRole ? ` (${entry.actorRole.toLowerCase().replaceAll('_', ' ')})` : ''}</span>
                    <time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt)}</time>
                  </div>
                </div>
              </article>
            );
          })}
          {!logs.length && !error && (
            <div className="empty-section-list">{hasFilters ? 'Nothing matches these filters.' : 'No activity has been recorded yet.'}</div>
          )}
          {nextCursor && (
            <div className="audit-more">
              <button type="button" className="button button-secondary" disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading…' : 'Load older activity'}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
