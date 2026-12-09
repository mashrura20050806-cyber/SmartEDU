import { ArrowLeft, CalendarClock, ClipboardList, Copy, Download, Eye, MoreVertical, Pencil, Sparkles, Trash2, Users } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import FileApi from '../../api/file.api.js';
import SubmissionApi from '../../api/submission.api.js';
import AiChat from '../../components/ai/AiChat.jsx';
import ConfirmDialog from '../../components/common/ConfirmDialog.jsx';
import FileDropzone from '../../components/files/FileDropzone.jsx';
import CommentThread from '../../components/submissions/CommentThread.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Spinner from '../../components/ui/Spinner.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useCan } from '../../hooks/useCan.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useToast } from '../../hooks/useToast.js';
import { iconForMime } from '../../utils/fileIcons.js';
import { formatSize, saveBlob } from '../../utils/format.js';
import { dueLabel, studentTaskState } from '../../utils/taskState.js';
import { formatDateTime } from '../../utils/formatDate.js';

export function AttachmentCard({ name, size, mimeType, onDownload, onPreview }) {
  const Icon = iconForMime(mimeType);
  return (
    <div className="attachment-chip attachment-chip-wide">
      <span className="attachment-chip-icon"><Icon size={20} /></span>
      <span className="attachment-chip-copy"><strong>{name}</strong><small>{formatSize(size)}</small></span>
      {onPreview && <button type="button" className="icon-button" title="Open in a new tab" aria-label="Open in a new tab" onClick={onPreview}><Eye size={17} /></button>}
      <button type="button" className="icon-button" title="Download" aria-label="Download" onClick={onDownload}><Download size={17} /></button>
    </div>
  );
}

/** Opens a blob in a new tab. The tab is opened synchronously so popup blockers allow it. */
export async function previewBlob(loader) {
  const tab = window.open('', '_blank');
  try {
    const blob = await loader();
    const url = URL.createObjectURL(blob);
    if (tab) tab.location.href = url;
    else saveBlob(blob, 'file');
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (error) {
    tab?.close();
    throw error;
  }
}

function YourWork({ task, submission, onChange }) {
  const { push } = useToast();
  const [text, setText] = useState(submission?.textResponse || '');
  const [file, setFile] = useState(null);
  const [removeFile, setRemoveFile] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const graded = submission?.status === 'GRADED';
  const turnedIn = ['SUBMITTED', 'LATE', 'GRADED'].includes(submission?.status);
  const overdue = task.dueAt && new Date(task.dueAt) < new Date();
  const locked = graded || (turnedIn && submission?.status !== 'RETURNED');
  const closed = overdue && !task.allowLate;

  // Keep the form in sync after a save, unsubmit, or load.
  useEffect(() => {
    setText(submission?.textResponse || '');
    setFile(null);
    setRemoveFile(false);
  }, [submission?.id, submission?.status, submission?.textResponse]);

  const existingFile = submission?.originalName && !removeFile ? { name: submission.originalName, size: submission.sizeBytes, mimeType: submission.mimeType } : null;
  const hasWork = Boolean(file || existingFile || text.trim());

  async function save(turnIn) {
    setBusy(turnIn ? 'turn' : 'draft');
    setError('');
    try {
      const data = new FormData();
      data.append('turnIn', String(turnIn));
      data.append('textResponse', text);
      if (file) data.append('file', file);
      if (removeFile && !file) data.append('removeAttachment', 'true');
      const { submission: saved } = await SubmissionApi.submit(task.id, data);
      onChange(saved);
      push({ type: 'success', title: turnIn ? 'Turned in' : 'Draft saved', message: turnIn ? `"${task.title}" was handed in.` : 'You can finish it later.' });
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy('');
    }
  }

  async function unsubmit() {
    setBusy('unsubmit');
    setError('');
    try {
      const { submission: saved } = await SubmissionApi.unsubmit(task.id);
      onChange(saved);
    } catch (unsubmitError) {
      setError(unsubmitError.message);
    } finally {
      setBusy('');
    }
  }

  async function open(download) {
    try {
      if (download) saveBlob(await SubmissionApi.download(submission.id), submission.originalName);
      else await previewBlob(() => SubmissionApi.download(submission.id));
    } catch (openError) {
      setError(openError.message);
    }
  }

  const state = studentTaskState(task, submission);

  return (
    <aside className="work-card">
      <div className="work-card-head">
        <h3>Your work</h3>
        <Badge tone={state.tone}>{state.label}</Badge>
      </div>

      {graded && (
        <div className="grade-box">
          <strong>{submission.grade ?? '–'}{task.points != null && <small> / {task.points}</small>}</strong>
          <span>Graded {submission.gradedAt && formatDateTime(submission.gradedAt)}</span>
        </div>
      )}
      {submission?.status === 'RETURNED' && <div className="form-error">Your teacher asked for changes. Update your work and turn it in again.</div>}
      {submission?.feedback && <div className="feedback-box"><strong>Feedback from your teacher</strong><p>{submission.feedback}</p></div>}
      {error && <div className="form-error" role="alert">{error}</div>}
      {closed && !turnedIn && <div className="form-error">The due date has passed and this task no longer accepts late work.</div>}

      {locked ? (
        <>
          {submission?.originalName && <AttachmentCard name={submission.originalName} size={submission.sizeBytes} mimeType={submission.mimeType} onPreview={() => open(false)} onDownload={() => open(true)} />}
          {submission?.textResponse && <div className="answer-box">{submission.textResponse}</div>}
          {turnedIn && <p className="field-help">Turned in {formatDateTime(submission.submittedAt)}{submission.status === 'LATE' ? ' (late)' : ''}</p>}
          {!graded && <button type="button" className="button button-secondary work-button" onClick={unsubmit} disabled={Boolean(busy)}>{busy === 'unsubmit' ? 'Working…' : 'Unsubmit'}</button>}
          {submission && <CommentThread submissionId={submission.id} />}
        </>
      ) : (
        <>
          <FileDropzone compact file={file} existing={existingFile} onFile={(picked) => { setFile(picked); if (picked) setRemoveFile(false); }} onRemoveExisting={() => setRemoveFile(true)} onError={setError} label="Add a file" />
          <label className="side-field">
            <span>Type your answer (optional)</span>
            <textarea rows="5" maxLength="20000" value={text} placeholder="Write here, or attach a file above…" onChange={(event) => setText(event.target.value)} />
          </label>
          <div className="work-buttons">
            <button type="button" className="button button-primary work-button" disabled={Boolean(busy) || !hasWork || closed} onClick={() => save(true)}>
              {busy === 'turn' ? 'Turning in…' : submission?.status === 'RETURNED' ? 'Turn in again' : overdue ? 'Turn in late' : 'Turn in'}
            </button>
            <button type="button" className="button button-secondary work-button" disabled={Boolean(busy) || !hasWork} onClick={() => save(false)}>{busy === 'draft' ? 'Saving…' : 'Save draft'}</button>
          </div>
        </>
      )}
    </aside>
  );
}

export default function TaskDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { push } = useToast();
  const canModify = useCan('FILES', 'canModify');
  const canViewAi = useCan('AI');
  const [task, setTask] = useState(null);
  const [stats, setStats] = useState(null);
  const [submission, setSubmission] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const menuRef = useRef(null);
  useDocumentTitle(task?.title);

  const isStudent = user?.role === 'STUDENT';
  const owner = task && (user?.role === 'ADMIN' || task.uploaderId === user?.id);
  const reviewer = task && (owner || user?.role === 'PRINCIPAL');

  const load = useCallback(async () => {
    try {
      const { file } = await FileApi.get(id);
      setTask(file);
      if (user?.role === 'STUDENT') {
        const { submission: mine } = await SubmissionApi.mine(id);
        setSubmission(mine);
      } else if (file.kind === 'TASK' && (file.uploaderId === user?.id || ['ADMIN', 'PRINCIPAL'].includes(user?.role))) {
        const { files } = await FileApi.list('TASK');
        setStats(files.find((row) => row.id === id)?.stats || null);
      }
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [id, user?.id, user?.role]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    function onClick(event) { if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false); }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  async function openAttachment(download) {
    try {
      if (download) saveBlob(await FileApi.download(id), task.originalName);
      else await previewBlob(() => FileApi.download(id));
    } catch (openError) {
      setError(openError.message);
    }
  }

  async function duplicate() {
    setMenuOpen(false);
    try {
      const { file } = await FileApi.duplicate(id);
      push({ type: 'success', title: 'Duplicated', message: 'Adjust the new copy and its due date.' });
      navigate(`/app/files/${file.id}/edit`);
    } catch (duplicateError) {
      setError(duplicateError.message);
    }
  }

  async function remove() {
    setDeleting(true);
    try {
      await FileApi.remove(id);
      push({ type: 'success', title: 'Deleted', message: `"${task.title}" was removed.` });
      navigate('/app/files', { replace: true });
    } catch (deleteError) {
      setError(deleteError.message);
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  if (loading) return <section className="dashboard-page"><Spinner /></section>;
  if (!task) return <section className="dashboard-page"><div className="form-error" role="alert">{error || 'Not found.'}</div><Link className="back-link" to="/app/files">← Back to files & tasks</Link></section>;

  const isTask = task.kind === 'TASK';
  const overdue = isTask && task.dueAt && new Date(task.dueAt) < new Date();

  return (
    <section className="dashboard-page task-page">
      <Link className="back-link" to="/app/files"><ArrowLeft size={14} /> Files & tasks</Link>
      {error && <div className="form-error" role="alert">{error}</div>}

      <div className={`task-layout ${isTask && isStudent ? 'task-layout-split' : ''}`}>
        <article className="task-main">
          <header className="task-head">
            <span className={`task-icon ${isTask ? '' : 'task-icon-material'}`}><ClipboardList size={22} /></span>
            <div className="task-head-copy">
              <h1>{task.title}</h1>
              <p>
                {task.uploader?.name} · {new Date(task.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                {task.updatedAt && task.updatedAt !== task.createdAt && new Date(task.updatedAt) - new Date(task.createdAt) > 60000 ? ' (edited)' : ''}
              </p>
            </div>
            {canModify && owner && (
              <div className="menu-wrap" ref={menuRef}>
                <button type="button" className="icon-button" aria-label="More actions" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}><MoreVertical size={18} /></button>
                {menuOpen && (
                  <div className="menu" role="menu">
                    <Link role="menuitem" to={`/app/files/${id}/edit`}><Pencil size={15} /> Edit</Link>
                    <button type="button" role="menuitem" onClick={duplicate}><Copy size={15} /> Duplicate</button>
                    <button type="button" role="menuitem" className="menu-danger" onClick={() => { setMenuOpen(false); setConfirmDelete(true); }}><Trash2 size={15} /> Delete</button>
                  </div>
                )}
              </div>
            )}
          </header>

          <div className="task-facts">
            <span>{task.schoolClass?.name || 'School-wide'}{task.section ? ` · ${task.section.name}` : ''}</span>
            {task.topic && <Badge>{task.topic}</Badge>}
            {isTask && <span>{task.points != null ? `${task.points} points` : 'Ungraded'}</span>}
            {isTask && <span className={overdue ? 'fact-overdue' : ''}><CalendarClock size={14} /> {dueLabel(task.dueAt)}</span>}
            {isTask && !task.allowLate && <Badge tone="warn">No late work</Badge>}
          </div>

          <div className="task-body">{task.description ? task.description : <span className="muted-hidden">No instructions were added.</span>}</div>

          {task.originalName && (
            <AttachmentCard name={task.originalName} size={task.sizeBytes} mimeType={task.mimeType} onPreview={() => openAttachment(false)} onDownload={() => openAttachment(true)} />
          )}

          {isTask && reviewer && (
            <div className="review-summary">
              <div className="stat-grid">
                <div><strong>{stats?.turnedIn ?? '–'}</strong><span>Turned in</span></div>
                <div><strong>{stats ? Math.max(stats.assigned - stats.turnedIn, 0) : '–'}</strong><span>Not yet</span></div>
                <div><strong>{stats?.graded ?? '–'}</strong><span>Graded</span></div>
              </div>
              <Link className="button button-primary" to={`/app/files/${id}/submissions`}><Users size={16} /> Review student work</Link>
            </div>
          )}

          {isTask && isStudent && canViewAi && (
            <div className="ai-inline">
              <button type="button" className="chip-button chip-ai" onClick={() => setAiOpen((open) => !open)}><Sparkles size={14} /> {aiOpen ? 'Hide AI helper' : 'Need help? Ask the AI helper about this task'}</button>
              {aiOpen && <AiChat compact taskId={id} suggestions={['Explain what I need to do', 'Break this into small steps', 'Give me a similar practice example']} />}
            </div>
          )}
        </article>

        {isTask && isStudent && <YourWork task={task} submission={submission} onChange={setSubmission} />}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        danger
        busy={deleting}
        title="Delete this post?"
        message={`“${task.title}” and everything students turned in for it will be permanently removed.`}
        confirmLabel="Delete"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={remove}
      />
    </section>
  );
}
