import { useEffect, useState } from 'react';
import AuditApi from '../../api/audit.api.js';
import FileApi from '../../api/file.api.js';
import NoticeApi from '../../api/notice.api.js';
import UserApi from '../../api/user.api.js';
import { useAuth } from '../../hooks/useAuth.js';
import { formatDateTime } from '../../utils/formatDate.js';
import AuditLogPanel from './AuditLogPanel.jsx';

const TABS = [
  { key: 'registrations', label: 'Registrations' },
  { key: 'uploads', label: 'Recent uploads' },
  { key: 'notices', label: 'Recent notices' },
  { key: 'audit', label: 'Audit log' },
];

export default function ApprovalCenterPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState('registrations');
  const [users, setUsers] = useState([]);
  const [files, setFiles] = useState([]);
  const [notices, setNotices] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    // Each list loads on its own: one failing request must not blank the tabs that did load.
    Promise.allSettled([UserApi.list(), FileApi.list(), NoticeApi.list()])
      .then(([userData, fileData, noticeData]) => {
        if (!active) return;
        if (userData.status === 'fulfilled') setUsers(userData.value.users);
        if (fileData.status === 'fulfilled') setFiles(fileData.value.files);
        if (noticeData.status === 'fulfilled') setNotices(noticeData.value.notices);
        const failed = [userData, fileData, noticeData].find((result) => result.status === 'rejected');
        if (failed) setError(failed.reason?.message || 'Some of this page could not be loaded.');
      })
      .catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function setStatus(id, status) {
    setError('');
    try {
      const { user: updated } = await UserApi.approve(id, status);
      setUsers((rows) => rows.map((row) => (row.id === id ? { ...row, ...updated } : row)));
      setNotice(`${updated.name} is now ${status.toLowerCase()}.`);
    } catch (approveError) {
      setError(approveError.message);
    }
  }

  const pending = users.filter((row) => row.status === 'PENDING' && row.id !== user?.id);

  return (
    <section className="dashboard-page">
      <div className="welcome-row">
        <div>
          <div className="page-kicker">LEADERSHIP</div>
          <h1>Approval center</h1>
          <p className="welcome-subtitle">Registrations, uploads, notices and the audit trail, in one place.</p>
        </div>
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {notice && <div className="form-success" role="status">{notice}</div>}
      <div className="approval-tabs">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`approval-tab ${tab === item.key ? 'active' : ''}`}
            onClick={() => setTab(item.key)}
          >
            {item.label}{item.key === 'registrations' && pending.length > 0 ? ` (${pending.length})` : ''}
          </button>
        ))}
      </div>
      {tab === 'audit' && <AuditLogPanel />}
      {tab !== 'audit' && (loading ? <p role="status">Loading…</p> : (
        <>
          {tab === 'registrations' && (
            <div className="file-card-list">
              {pending.map((row) => (
                <article className="file-resource-card" key={row.id}>
                  <div className="file-resource-main">
                    <h2>{row.name}</h2>
                    <div className="file-resource-meta">
                      <span>{row.role.toLowerCase().replaceAll('_', ' ')}</span>
                      <span>{row.email}</span>
                      <span>Registered {formatDateTime(row.createdAt)}</span>
                    </div>
                  </div>
                  <div className="file-resource-actions">
                    <button className="button button-primary" type="button" onClick={() => setStatus(row.id, 'ACTIVE')}>Approve</button>
                    <button className="text-button" type="button" onClick={() => setStatus(row.id, 'INACTIVE')}>Reject</button>
                  </div>
                </article>
              ))}
              {!pending.length && <div className="empty-section-list">No registrations are waiting for approval.</div>}
            </div>
          )}

          {tab === 'uploads' && (
            <div className="file-card-list">
              {files.slice(0, 30).map((file) => (
                <article className="file-resource-card" key={file.id}>
                  <div className="file-resource-main">
                    <span className={`file-kind-badge ${file.kind === 'TASK' ? 'file-kind-task' : ''}`}>{file.kind}</span>
                    <h2>{file.title}</h2>
                    <div className="file-resource-meta">
                      <span>Uploaded by {file.uploader.name}</span>
                      <span>{file.schoolClass?.name || 'School-wide'}{file.section ? ` · ${file.section.name}` : ''}</span>
                      <span>{formatDateTime(file.createdAt)}</span>
                    </div>
                  </div>
                </article>
              ))}
              {!files.length && <div className="empty-section-list">No files have been uploaded yet.</div>}
            </div>
          )}

          {tab === 'notices' && (
            <div className="file-card-list">
              {notices.slice(0, 30).map((item) => (
                <article className="file-resource-card" key={item.id}>
                  <div className="file-resource-main">
                    <h2>{item.title}</h2>
                    <div className="file-resource-meta">
                      <span>By {item.author.name}</span>
                      <span>{item.scope}</span>
                      <span>{formatDateTime(item.createdAt)}</span>
                    </div>
                  </div>
                </article>
              ))}
              {!notices.length && <div className="empty-section-list">No notices have been published yet.</div>}
            </div>
          )}

          {tab === 'audit' && (
            <div className="file-resource-card">
              {logs.map((entry) => (
                <div className="audit-entry" key={entry.id}>
                  <strong>{entry.summary}</strong>
                  <p>{entry.actorName}{entry.actorRole ? ` · ${entry.actorRole.toLowerCase().replaceAll('_', ' ')}` : ''} · {formatDateTime(entry.createdAt)}</p>
                </div>
              ))}
              {!logs.length && <div className="empty-section-list">No activity has been recorded yet.</div>}
            </div>
          )}
        </>
      ))}
    </section>
  );
}
