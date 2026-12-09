import { ArrowLeft, ChevronLeft, ChevronRight, FileDown, Search, Sparkles, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import AiApi from '../../api/ai.api.js';
import SubmissionApi from '../../api/submission.api.js';
import Badge from '../../components/ui/Badge.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import Spinner from '../../components/ui/Spinner.jsx';
import { useCan } from '../../hooks/useCan.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useToast } from '../../hooks/useToast.js';
import { downloadCsv, saveBlob } from '../../utils/format.js';
import { formatDateTime } from '../../utils/formatDate.js';
import CommentThread from '../../components/submissions/CommentThread.jsx';
import { AttachmentCard, previewBlob } from './TaskDetailPage.jsx';

const STATUS = {
  NONE: { label: 'Assigned', tone: 'neutral' },
  SUBMITTED: { label: 'Turned in', tone: 'ok' },
  LATE: { label: 'Done late', tone: 'warn' },
  GRADED: { label: 'Graded', tone: 'ok' },
  RETURNED: { label: 'Needs revision', tone: 'danger' },
};
const FILTERS = [
  ['all', 'All'],
  ['waiting', 'To review'],
  ['graded', 'Graded'],
  ['missing', 'Not turned in'],
];

function ImagePreview({ submission }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    if (submission.mimeType?.startsWith('image/')) {
      SubmissionApi.download(submission.id).then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      }).catch(() => {});
    }
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [submission.id, submission.mimeType]);
  return url ? <img className="work-image" src={url} alt={`Work from ${submission.student.name}`} /> : null;
}

function GradePanel({ task, submission, onSaved, onNext }) {
  const { push } = useToast();
  const canUseAi = useCan('AI', 'canWrite');
  const [grade, setGrade] = useState(submission.grade ?? '');
  const [feedback, setFeedback] = useState(submission.feedback || '');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  // A different student (or a saved change) resets the form.
  useEffect(() => {
    setGrade(submission.grade ?? '');
    setFeedback(submission.feedback || '');
    setError('');
  }, [submission.id, submission.grade, submission.feedback]);

  async function save(status, goNext) {
    setBusy(status);
    setError('');
    try {
      const { submission: updated } = await SubmissionApi.grade(submission.id, {
        grade: grade === '' ? null : Number(grade),
        feedback: feedback || null,
        status,
      });
      onSaved(updated);
      push({ type: 'success', title: status === 'GRADED' ? 'Returned with grade' : 'Sent back for revision', message: submission.student.name });
      if (goNext) onNext();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy('');
    }
  }

  async function suggest() {
    setBusy('ai');
    setError('');
    try {
      const result = await AiApi.feedback(submission.id);
      if (result.feedback) setFeedback(result.feedback);
      if (result.suggestedGrade != null && grade === '') setGrade(result.suggestedGrade);
      push({ type: 'info', title: 'AI suggestion added', message: 'Read it and edit before returning.' });
    } catch (aiError) {
      setError(aiError.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="grade-panel">
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="grade-input-row">
        <label className="side-field">
          <span>Grade</span>
          <div className="grade-input">
            <input type="number" min="0" max={task.points ?? 1000} step="any" value={grade} onChange={(event) => setGrade(event.target.value)} aria-label="Grade" />
            {task.points != null && <small>/ {task.points}</small>}
          </div>
        </label>
        {canUseAi && (
          <button type="button" className="chip-button chip-ai" onClick={suggest} disabled={Boolean(busy)} title="Draft feedback from the typed answer">
            <Sparkles size={14} /> {busy === 'ai' ? 'Thinking…' : 'Suggest feedback'}
          </button>
        )}
      </div>
      <label className="side-field">
        <span>Feedback</span>
        <textarea rows="4" maxLength="1000" value={feedback} onChange={(event) => setFeedback(event.target.value)} placeholder="What went well? What should they improve?" />
      </label>
      <div className="work-buttons">
        <button type="button" className="button button-primary work-button" disabled={Boolean(busy)} onClick={() => save('GRADED', false)}>{busy === 'GRADED' ? 'Saving…' : submission.status === 'GRADED' ? 'Update grade' : 'Return with grade'}</button>
        <button type="button" className="button button-secondary work-button" disabled={Boolean(busy)} onClick={() => save('GRADED', true)}>Return &amp; next</button>
      </div>
      <button type="button" className="text-button" disabled={Boolean(busy)} onClick={() => save('RETURNED', false)}>Ask for revision instead</button>
    </div>
  );
}

export default function TaskSubmissionsPage() {
  const { id } = useParams();
  const [task, setTask] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [roster, setRoster] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [bulkIds, setBulkIds] = useState(() => new Set());
  const [bulkGrade, setBulkGrade] = useState('');
  const [bulkFeedback, setBulkFeedback] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const { push } = useToast();
  useDocumentTitle(task ? `Student work · ${task.title}` : 'Student work');

  useEffect(() => {
    let active = true;
    SubmissionApi.listForTask(id)
      .then((data) => {
        if (!active) return;
        setTask(data.task);
        setSubmissions(data.submissions);
        setRoster(data.roster);
        const first = data.submissions.find((row) => ['SUBMITTED', 'LATE'].includes(row.status)) || data.submissions[0];
        if (first) setSelectedId(first.studentId);
      })
      .catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  const rows = useMemo(() => {
    const bySubmission = new Map(submissions.map((row) => [row.studentId, row]));
    const merged = roster.map((student) => ({ student, submission: bySubmission.get(student.id) || null }));
    // A student who moved sections after turning in still appears.
    for (const row of submissions) if (!roster.some((student) => student.id === row.studentId)) merged.push({ student: row.student, submission: row });
    return merged;
  }, [roster, submissions]);

  const visible = rows.filter(({ student, submission }) => {
    const needle = query.trim().toLowerCase();
    if (needle && !`${student.name} ${student.rollNumber || ''}`.toLowerCase().includes(needle)) return false;
    if (filter === 'waiting') return submission && ['SUBMITTED', 'LATE'].includes(submission.status);
    if (filter === 'graded') return submission?.status === 'GRADED';
    if (filter === 'missing') return !submission;
    return true;
  });

  const selectedIndex = visible.findIndex(({ student }) => student.id === selectedId);
  const selected = rows.find(({ student }) => student.id === selectedId) || null;
  const counts = {
    all: rows.length,
    waiting: rows.filter((row) => row.submission && ['SUBMITTED', 'LATE'].includes(row.submission.status)).length,
    graded: rows.filter((row) => row.submission?.status === 'GRADED').length,
    missing: rows.filter((row) => !row.submission).length,
  };

  function step(direction) {
    const next = visible[selectedIndex + direction];
    if (next) setSelectedId(next.student.id);
  }

  function handleSaved(updated) {
    setSubmissions((current) => current.map((row) => (row.id === updated.id ? updated : row)));
  }

  function toggleBulk(submissionId) {
    setBulkIds((current) => {
      const next = new Set(current);
      if (next.has(submissionId)) next.delete(submissionId); else next.add(submissionId);
      return next;
    });
  }

  async function gradeMissingWork() {
    const zero = window.prompt(`Give every student who has not turned this in a grade. Enter the grade (0 to ${task?.points ?? 1000}):`, '0');
    if (zero === null || zero.trim() === '' || Number.isNaN(Number(zero))) return;
    setBulkBusy(true);
    setError('');
    try {
      const { count } = await SubmissionApi.bulkGrade(task.id, { submissionIds: [], gradeMissing: true, grade: Number(zero), status: 'GRADED' });
      const data = await SubmissionApi.listForTask(id);
      setSubmissions(data.submissions);
      setRoster(data.roster);
      push({ type: 'success', title: `${count} missing submission${count === 1 ? '' : 's'} graded`, message: `Not-turned-in work scored ${zero}.` });
    } catch (gradeError) {
      setError(gradeError.message);
    } finally {
      setBulkBusy(false);
    }
  }

  async function applyBulkGrade(status) {
    if (!bulkIds.size) return;
    setBulkBusy(true);
    setError('');
    try {
      const payload = { submissionIds: [...bulkIds], status };
      if (bulkGrade !== '') payload.grade = Number(bulkGrade);
      if (bulkFeedback) payload.feedback = bulkFeedback;
      const { count } = await SubmissionApi.bulkGrade(task.id, payload);
      setSubmissions((current) => current.map((row) => (
        bulkIds.has(row.id) ? { ...row, status, ...(payload.grade !== undefined ? { grade: payload.grade } : {}), ...(payload.feedback !== undefined ? { feedback: payload.feedback } : {}) } : row
      )));
      push({ type: 'success', title: `${count} submission${count === 1 ? '' : 's'} updated`, message: status === 'GRADED' ? 'Graded and returned.' : 'Sent back for revision.' });
      setBulkIds(new Set());
      setBulkGrade('');
      setBulkFeedback('');
    } catch (bulkError) {
      setError(bulkError.message);
    } finally {
      setBulkBusy(false);
    }
  }

  function nextToReview() {
    const after = visible.slice(selectedIndex + 1).find(({ submission }) => submission && ['SUBMITTED', 'LATE'].includes(submission.status));
    if (after) setSelectedId(after.student.id);
    else step(1);
  }

  function exportCsv() {
    downloadCsv(`${task.title.replace(/[^\w-]+/g, '_')}-grades.csv`, [
      ['Name', 'Roll', 'Status', `Grade${task.points != null ? ` (/${task.points})` : ''}`, 'Turned in at', 'Feedback'],
      ...rows.map(({ student, submission }) => [
        student.name, student.rollNumber || '', STATUS[submission?.status || 'NONE'].label,
        submission?.grade ?? '', submission ? formatDateTime(submission.submittedAt) : '', submission?.feedback || '',
      ]),
    ]);
  }

  async function openWork(download) {
    try {
      if (download) saveBlob(await SubmissionApi.download(selected.submission.id), selected.submission.originalName);
      else await previewBlob(() => SubmissionApi.download(selected.submission.id));
    } catch (openError) {
      setError(openError.message);
    }
  }

  if (loading) return <section className="dashboard-page"><Spinner label="Loading student work…" /></section>;

  return (
    <section className="dashboard-page">
      <Link className="back-link" to={`/app/tasks/${id}`}><ArrowLeft size={14} /> Back to task</Link>
      <div className="welcome-row">
        <div>
          <div className="page-kicker">STUDENT WORK</div>
          <h1>{task ? task.title : 'Submissions'}</h1>
          {task && <p className="welcome-subtitle">{task.points != null ? `${task.points} points · ` : ''}Due {task.dueAt && formatDateTime(task.dueAt)}</p>}
        </div>
        {task && (
          <div className="file-resource-actions">
            {counts.missing > 0 && <button type="button" className="button button-secondary" disabled={bulkBusy} onClick={gradeMissingWork}>Grade {counts.missing} missing</button>}
            <button type="button" className="button button-secondary" onClick={exportCsv}><FileDown size={16} /> Export grades</button>
          </div>
        )}
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}

      {!rows.length ? (
        <EmptyState icon={Users} title="No students are assigned to this task yet">Students in the selected class or section will appear here.</EmptyState>
      ) : (
        <div className="review-layout">
          <aside className="review-list">
            <div className="search-box"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search students" aria-label="Search students" /></div>
            <div className="filter-tabs" role="tablist">
              {FILTERS.map(([key, label]) => (
                <button type="button" role="tab" key={key} aria-selected={filter === key} className={filter === key ? 'is-active' : ''} onClick={() => setFilter(key)}>{label} <small>{counts[key]}</small></button>
              ))}
            </div>
            <ul>
              {visible.map(({ student, submission }) => {
                const meta = STATUS[submission?.status || 'NONE'];
                return (
                  <li key={student.id} className="review-row-wrap">
                    {submission && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${student.name} for bulk grading`}
                        checked={bulkIds.has(submission.id)}
                        onChange={() => toggleBulk(submission.id)}
                      />
                    )}
                    <button type="button" className={`review-row ${student.id === selectedId ? 'is-active' : ''}`} onClick={() => setSelectedId(student.id)}>
                      <span className="avatar avatar-sm">{student.name.charAt(0).toUpperCase()}</span>
                      <span className="review-row-copy"><strong>{student.name}</strong><small>{student.rollNumber ? `Roll ${student.rollNumber}` : 'No roll no.'}</small></span>
                      <Badge tone={submission ? meta.tone : 'neutral'}>{submission ? (submission.status === 'GRADED' && submission.grade != null ? `${submission.grade}${task.points != null ? `/${task.points}` : ''}` : meta.label) : 'Missing'}</Badge>
                    </button>
                  </li>
                );
              })}
              {!visible.length && <li className="palette-empty">No students match.</li>}
            </ul>
            {bulkIds.size > 0 && (
              <div className="bulk-grade-bar">
                <strong>{bulkIds.size} selected</strong>
                <input type="number" min="0" max={task?.points ?? 1000} placeholder="Grade" value={bulkGrade} onChange={(event) => setBulkGrade(event.target.value)} aria-label="Bulk grade" />
                <input placeholder="Feedback for all" value={bulkFeedback} onChange={(event) => setBulkFeedback(event.target.value)} aria-label="Bulk feedback" />
                <button type="button" className="button button-primary" disabled={bulkBusy} onClick={() => applyBulkGrade('GRADED')}>Grade all</button>
                <button type="button" className="text-button" disabled={bulkBusy} onClick={() => applyBulkGrade('RETURNED')}>Return all for revision</button>
                <button type="button" className="icon-button" aria-label="Clear selection" onClick={() => setBulkIds(new Set())}>×</button>
              </div>
            )}
          </aside>

          <div className="review-detail">
            {!selected ? <EmptyState title="Pick a student">Choose someone from the list to see their work.</EmptyState> : (
              <>
                <div className="review-detail-head">
                  <div>
                    <h2>{selected.student.name}</h2>
                    <p>{selected.student.rollNumber ? `Roll ${selected.student.rollNumber}` : ''}{selected.submission ? ` · Turned in ${formatDateTime(selected.submission.submittedAt)}` : ' · Has not turned in'}</p>
                  </div>
                  <div className="step-buttons">
                    <button type="button" className="icon-button" aria-label="Previous student" disabled={selectedIndex <= 0} onClick={() => step(-1)}><ChevronLeft size={18} /></button>
                    <span>{selectedIndex + 1} / {visible.length}</span>
                    <button type="button" className="icon-button" aria-label="Next student" disabled={selectedIndex === -1 || selectedIndex >= visible.length - 1} onClick={() => step(1)}><ChevronRight size={18} /></button>
                  </div>
                </div>
                {!selected.submission ? (
                  <EmptyState title="Nothing turned in yet">{task.dueAt && new Date(task.dueAt) < new Date() ? 'This work is missing and past its due date.' : 'They still have time to hand it in.'}</EmptyState>
                ) : (
                  <div className="review-body">
                    <div className="review-work">
                      {selected.submission.status === 'LATE' && <Badge tone="warn">Turned in late</Badge>}
                      {selected.submission.originalName && (
                        <>
                          <AttachmentCard name={selected.submission.originalName} size={selected.submission.sizeBytes} mimeType={selected.submission.mimeType} onPreview={() => openWork(false)} onDownload={() => openWork(true)} />
                          <ImagePreview submission={selected.submission} />
                        </>
                      )}
                      {selected.submission.textResponse && <div className="answer-box">{selected.submission.textResponse}</div>}
                      {selected.submission.note && <p className="field-help">Note from student: {selected.submission.note}</p>}
                    </div>
                    <GradePanel key={selected.submission.id} task={task} submission={selected.submission} onSaved={handleSaved} onNext={nextToReview} />
                    <CommentThread submissionId={selected.submission.id} />
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
