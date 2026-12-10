import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import NoticeApi from '../../api/notice.api.js';
import ConfirmDialog from '../../components/common/ConfirmDialog.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useCan } from '../../hooks/useCan.js';
import { formatSize, saveBlob } from '../../utils/format.js';
import { dateGroupKey, dateGroupLabel, formatTime } from '../../utils/formatDate.js';

const scopeLabel = (notice) => {
  if (notice.scope === 'SCHOOL') return 'School-wide';
  if (notice.scope === 'CLASS') return notice.schoolClass?.name || 'Class';
  if (notice.scope === 'SECTION') return `${notice.schoolClass?.name || 'Class'} · ${notice.section?.name || 'Section'}`;
  return `${notice.schoolClass?.name || 'Class'} · ${notice.student?.name || 'Student-specific'}`;
};

/** Pinned notices form their own group at the top; the rest are grouped into same-day buckets (newest first). */
function groupByDate(notices) {
  const groups = [];
  const pinned = notices.filter((notice) => notice.pinned && !notice.expired);
  if (pinned.length) groups.push({ key: 'pinned', label: 'Pinned', notices: pinned });
  let current = null;
  for (const notice of notices.filter((item) => !(item.pinned && !item.expired))) {
    const key = dateGroupKey(notice.createdAt);
    if (!current || current.key !== key) {
      current = { key, label: dateGroupLabel(notice.createdAt), notices: [] };
      groups.push(current);
    }
    current.notices.push(notice);
  }
  return groups;
}

export default function NoticeListPage() {
  const { user } = useAuth();
  const location = useLocation();
  const canCreate = useCan('NOTICE', 'canWrite');
  const canModify = useCan('NOTICE', 'canModify');
  const [notices, setNotices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [highlightId, setHighlightId] = useState('');
  const [missingNotice, setMissingNotice] = useState(false);
  const [readersFor, setReadersFor] = useState('');
  const [readers, setReaders] = useState(null);
  const pendingReads = useRef(new Set());
  const readTimer = useRef(0);
  const refetchedFor = useRef('');
  // /app/notices?notice=<id> comes from a notification: scroll to that notice and flash it.
  const focusId = new URLSearchParams(location.search).get('notice') || '';

  const load = useCallback(() => NoticeApi.list()
    .then(({ notices: rows }) => { setNotices(rows); return rows; })
    .catch((loadError) => { setError(loadError.message); return null; })
    .finally(() => setLoading(false)), []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!focusId || loading) return undefined;
    setMissingNotice(false);
    const target = document.getElementById(`notice-${focusId}`);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightId(focusId);
      const timer = window.setTimeout(() => setHighlightId(''), 3500);
      return () => window.clearTimeout(timer);
    }
    // The list on screen may predate the notice (the page was already open): fetch once more before giving up.
    const attempt = `${focusId}:${location.key}`;
    if (refetchedFor.current !== attempt) {
      refetchedFor.current = attempt;
      load();
    } else {
      setMissingNotice(true);
    }
    return undefined;
  }, [focusId, location.key, loading, notices, load]);

  const groups = useMemo(() => groupByDate(notices), [notices]);

  // A notice counts as read once it has been on screen: report visible unread ones in small batches.
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const flush = () => {
      const ids = [...pendingReads.current];
      pendingReads.current.clear();
      if (!ids.length) return;
      NoticeApi.markRead(ids)
        .then(() => setNotices((rows) => rows.map((row) => (ids.includes(row.id) ? { ...row, readAt: new Date().toISOString() } : row))))
        .catch(() => {});
    };
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        pendingReads.current.add(entry.target.dataset.unreadId);
        observer.unobserve(entry.target);
      }
      window.clearTimeout(readTimer.current);
      readTimer.current = window.setTimeout(flush, 1500);
    }, { threshold: 0.6 });
    document.querySelectorAll('[data-unread-id]').forEach((node) => observer.observe(node));
    return () => { observer.disconnect(); window.clearTimeout(readTimer.current); };
  }, [notices]);

  async function toggleReaders(notice) {
    if (readersFor === notice.id) { setReadersFor(''); return; }
    setReadersFor(notice.id);
    setReaders(null);
    try { setReaders(await NoticeApi.readers(notice.id)); } catch (readersError) { setError(readersError.message); setReadersFor(''); }
  }

  async function togglePin(notice) {
    try {
      await NoticeApi.update(notice.id, { pinned: !notice.pinned });
      await load();
    } catch (pinError) { setError(pinError.message); }
  }

  async function downloadAttachment(notice) {
    try { saveBlob(await NoticeApi.download(notice.id), notice.attachmentName); } catch (downloadError) { setError(downloadError.message); }
  }
  const isLeader = user?.role === 'ADMIN' || user?.role === 'PRINCIPAL';

  async function confirmDelete() {
    setDeleting(true);
    try {
      await NoticeApi.remove(toDelete.id);
      setNotices((rows) => rows.filter((row) => row.id !== toDelete.id));
      setError('');
      setToDelete(null);
    } catch (deleteError) {
      setError(deleteError.message);
      setToDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="dashboard-page">
      <div className="welcome-row">
        <div><div className="page-kicker">SCHOOL UPDATES</div><h1>Notices</h1><p className="welcome-subtitle">Updates shared with your role, class, or section.</p></div>
        {canCreate && <Link className="button button-primary" to="/app/notices/new">Create notice</Link>}
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {missingNotice && <div className="form-error" role="status">That notice is no longer available, or it is not shown to your account.</div>}
      {location.state?.message && <div className="form-success" role="status">{location.state.message}</div>}
      {loading ? <p role="status">Loading notices…</p> : (
        <>
          {groups.map((group) => (
            <div className="notice-date-group" key={group.key}>
              <div className="notice-date-heading">{group.label}</div>
              <div className="file-card-list">
                {group.notices.map((notice) => (
                  <article
                    className={`file-resource-card notice-card ${highlightId === notice.id ? 'notice-highlight' : ''}`}
                    id={`notice-${notice.id}`}
                    key={notice.id}
                    data-unread-id={notice.readAt ? undefined : notice.id}
                  >
                    <div className="file-resource-main">
                      <span className="file-kind-badge">{scopeLabel(notice)}</span>
                      {notice.pinned && <span className="file-kind-badge">Pinned</span>}
                      {!notice.readAt && <span className="file-kind-badge notice-new-badge">New</span>}
                      {notice.expired && <span className="file-kind-badge">Expired</span>}
                      <h2>{notice.title}</h2>
                      <p className="notice-body">{notice.body}</p>
                      <div className="file-resource-meta">
                        <span>Shared by {notice.author.name}</span>
                        <span className="date-chip">{formatTime(notice.createdAt)}</span>
                        {notice.expiresAt && !notice.expired && <span>Expires {new Date(notice.expiresAt).toLocaleString()}</span>}
                        {notice.recipientRoles.length > 0 && <span>For {notice.recipientRoles.map((role) => role.toLowerCase().replaceAll('_', ' ')).join(', ')}</span>}
                      </div>
                    </div>
                    {readersFor === notice.id && (
                      <div className="notice-readers" role="region" aria-label="Who has read this notice">
                        {!readers ? <span>Loading…</span> : (
                          <>
                            <strong>Seen by {readers.readCount} of {readers.audience}</strong>
                            {readers.readers.length > 0 && <p>Read: {readers.readers.map((person) => person.name).join(', ')}</p>}
                            {readers.pending.length > 0 && <p>Not yet: {readers.pending.map((person) => person.name).join(', ')}</p>}
                          </>
                        )}
                      </div>
                    )}
                    <div className="file-resource-actions">
                      {notice.hasAttachment && <button type="button" className="text-button" onClick={() => downloadAttachment(notice)}>Attachment: {notice.attachmentName}{notice.attachmentSize ? ` (${formatSize(notice.attachmentSize)})` : ''}</button>}
                      {notice.readCount !== undefined && <button type="button" className="text-button" onClick={() => toggleReaders(notice)}>Seen by {notice.readCount}</button>}
                      {(canModify && (isLeader || notice.authorId === user?.id)) && <button type="button" className="text-button" onClick={() => togglePin(notice)}>{notice.pinned ? 'Unpin' : 'Pin'}</button>}
                      {(canModify && (user?.role === 'ADMIN' || notice.authorId === user?.id)) && (
                        <Link className="text-button" to={`/app/notices/${notice.id}/edit`}>Edit</Link>
                      )}
                      {(canCreate && (isLeader || notice.authorId === user?.id)) && (
                        <button type="button" className="text-button" onClick={() => setToDelete(notice)}>Delete</button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          ))}
          {!notices.length && <div className="empty-section-list">There are no notices for your account yet.</div>}
        </>
      )}
      <ConfirmDialog
        open={Boolean(toDelete)}
        title="Delete notice?"
        message={toDelete ? `"${toDelete.title}" will be removed for everyone who can see it.` : ''}
        confirmLabel="Delete"
        danger
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
    </section>
  );
}
