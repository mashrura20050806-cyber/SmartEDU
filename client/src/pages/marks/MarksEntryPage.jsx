import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import ClassApi from '../../api/class.api.js';
import MarksApi from '../../api/marks.api.js';
import SubjectApi from '../../api/subject.api.js';
import ConfirmDialog from '../../components/common/ConfirmDialog.jsx';
import { useCan } from '../../hooks/useCan.js';
import { EXAM_CATEGORIES, categoryLabel } from '../../utils/constants.js';
import { csvCell } from '../../utils/format.js';

const toLocalInput = (value) => new Date(new Date(value).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);


const examFormStart = () => ({
  title: '',
  category: 'EXAM',
  classId: '',
  subjectId: '',
  maxMarks: '100',
  examDate: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16),
});

export default function MarksEntryPage() {
  const canWrite = useCan('MARKS', 'canWrite');
  const canModify = useCan('MARKS', 'canModify');
  const [classes, setClasses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [exams, setExams] = useState([]);
  const [examForm, setExamForm] = useState(examFormStart);
  const [selectedId, setSelectedId] = useState('');
  const [roster, setRoster] = useState(null);
  const [scoreEdits, setScoreEdits] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(null);
  const [examToDelete, setExamToDelete] = useState(null);
  const subjectsForClass = useMemo(
    () => subjects.filter((subject) => subject.classId === examForm.classId),
    [subjects, examForm.classId],
  );

  useEffect(() => {
    let active = true;
    const requests = [MarksApi.listExams()];
    if (canWrite) requests.push(ClassApi.list(), SubjectApi.list());
    Promise.all(requests)
      .then((results) => {
        if (!active) return;
        setExams(results[0].exams);
        if (canWrite) {
          setClasses(results[1].classes);
          setSubjects(results[2].subjects);
          if (results[1].classes.length) {
            setExamForm((form) => ({ ...form, classId: results[1].classes[0].id }));
          }
        }
      })
      .catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [canWrite]);

  async function loadRoster(examId) {
    setSelectedId(examId);
    setRoster(null);
    setError('');
    try {
      const result = await MarksApi.examMarks(examId);
      setRoster(result);
      setScoreEdits(Object.fromEntries(result.students.map((student) => [
        student.id,
        {
          score: student.marks[0]?.score ?? '',
          comment: student.marks[0]?.comment ?? '',
        },
      ])));
    } catch (loadError) {
      setError(loadError.message);
    }
  }

  async function createExam(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { exam } = await MarksApi.createExam({
        ...examForm,
        maxMarks: Number(examForm.maxMarks),
        examDate: new Date(examForm.examDate).toISOString(),
      });
      setExams((rows) => [{ ...exam, _count: exam._count || { marks: 0 } }, ...rows]);
      setExamForm((form) => ({ ...examFormStart(), classId: form.classId }));
      await loadRoster(exam.id);
    } catch (createError) {
      setError(createError.message);
    } finally {
      setBusy(false);
    }
  }

  const dirtyRows = () => (roster?.students || []).filter((student) => {
    const values = scoreEdits[student.id];
    if (!values || values.score === '' || values.score == null) return false;
    const saved = student.marks[0];
    return !saved || Number(values.score) !== saved.score || (values.comment || '') !== (saved.comment || '');
  });

  async function saveMark(student) {
    const values = scoreEdits[student.id];
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (student.marks[0]) {
        await MarksApi.updateMark(student.marks[0].id, {
          score: Number(values.score),
          comment: values.comment || null,
        });
      } else {
        await MarksApi.createMark(roster.exam.id, {
          studentId: student.id,
          score: Number(values.score),
          comment: values.comment || null,
        });
      }
      await refreshAfterSave();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveAll() {
    const rows = dirtyRows();
    if (!rows.length) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await MarksApi.saveExamMarks(roster.exam.id, rows.map((student) => ({
        studentId: student.id,
        score: Number(scoreEdits[student.id].score),
        comment: scoreEdits[student.id].comment || null,
      })));
      await refreshAfterSave();
      setNotice(`Saved ${rows.length} mark${rows.length === 1 ? '' : 's'}.`);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  async function refreshAfterSave() {
    await loadRoster(roster.exam.id);
    const { exams: latest } = await MarksApi.listExams();
    setExams(latest);
  }

  async function removeMark(student) {
    setBusy(true);
    setError('');
    try {
      await MarksApi.deleteMark(student.marks[0].id);
      await refreshAfterSave();
    } catch (removeError) {
      setError(removeError.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveExamEdit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { exam } = await MarksApi.updateExam(editing.id, {
        title: editing.title,
        category: editing.category,
        maxMarks: Number(editing.maxMarks),
        examDate: new Date(editing.examDate).toISOString(),
      });
      setExams((rows) => rows.map((row) => (row.id === exam.id ? exam : row)));
      if (selectedId === exam.id) await loadRoster(exam.id);
      setEditing(null);
    } catch (editError) {
      setError(editError.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteExam() {
    setBusy(true);
    setError('');
    try {
      await MarksApi.deleteExam(examToDelete.id);
      setExams((rows) => rows.filter((row) => row.id !== examToDelete.id));
      if (selectedId === examToDelete.id) { setSelectedId(''); setRoster(null); }
      setExamToDelete(null);
    } catch (deleteError) {
      setError(deleteError.message);
      setExamToDelete(null);
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    const header = ['Name', 'School ID', 'Section', `Score (out of ${roster.exam.maxMarks})`, 'Percentage', 'Comment'];
    const lines = roster.students.map((student) => {
      const mark = student.marks[0];
      const pct = mark ? ((mark.score / roster.exam.maxMarks) * 100).toFixed(1) : '';
      return [student.name, student.institutionalId, student.section?.name || '', mark?.score ?? '', pct, mark?.comment || ''];
    });
    const csv = [header, ...lines].map((row) => row.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${roster.exam.title.replace(/[^\w-]+/g, '_') || 'exam'}-marks.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="dashboard-page">
      <div className="welcome-row"><div><div className="page-kicker">ACADEMIC PROGRESS</div><h1>Marks & exams</h1><p className="welcome-subtitle">Create assessments and record marks for your assigned classes.</p></div><Link className="button button-secondary" to="/app/performance">Performance graph</Link></div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {notice && <div className="form-success" role="status">{notice}</div>}
      {canWrite && (
        <form className="user-create-form" onSubmit={createExam}>
          <h2>Create exam</h2>
          <div className="user-form-grid">
            <label className="user-form-field"><span>Exam title</span><input required maxLength="120" value={examForm.title} onChange={(event) => setExamForm({ ...examForm, title: event.target.value })} /></label>
            <label className="user-form-field"><span>Type</span><select value={examForm.category} onChange={(event) => setExamForm({ ...examForm, category: event.target.value })}>{EXAM_CATEGORIES.map((key) => <option key={key} value={key}>{categoryLabel(key)}</option>)}</select></label>
            <label className="user-form-field"><span>Class</span><select required value={examForm.classId} onChange={(event) => setExamForm({ ...examForm, classId: event.target.value, subjectId: '' })}><option value="">Select class</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.academicYear}</option>)}</select></label>
            <label className="user-form-field"><span>Subject</span><select required value={examForm.subjectId} onChange={(event) => setExamForm({ ...examForm, subjectId: event.target.value })}><option value="">Select subject</option>{subjectsForClass.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <label className="user-form-field"><span>Maximum marks</span><input required type="number" min="0.01" max="100" step="any" value={examForm.maxMarks} onChange={(event) => setExamForm({ ...examForm, maxMarks: event.target.value })} /></label>
            <label className="user-form-field"><span>Exam date</span><input required type="datetime-local" value={examForm.examDate} onChange={(event) => setExamForm({ ...examForm, examDate: event.target.value })} /></label>
          </div>
          <button className="button button-primary" disabled={busy || !classes.length || !subjectsForClass.length}>{busy ? 'Saving…' : 'Create exam'}</button>
        </form>
      )}
      <div className="section-heading"><div><span className="page-kicker">ASSESSMENTS</span><h2>Available exams</h2></div></div>
      {loading ? <p role="status">Loading exams…</p> : (
        <div className="file-card-list">
          {exams.map((exam) => (
            <article className="file-resource-card" key={exam.id}>
              {editing?.id === exam.id ? (
                <form className="user-form-grid" onSubmit={saveExamEdit} style={{ flex: 1 }}>
                  <label className="user-form-field"><span>Title</span><input required maxLength="120" value={editing.title} onChange={(event) => setEditing({ ...editing, title: event.target.value })} /></label>
                  <label className="user-form-field"><span>Type</span><select value={editing.category} onChange={(event) => setEditing({ ...editing, category: event.target.value })}>{EXAM_CATEGORIES.map((key) => <option key={key} value={key}>{categoryLabel(key)}</option>)}</select></label>
                  <label className="user-form-field"><span>Maximum marks</span><input required type="number" min="0.01" max="100" step="any" value={editing.maxMarks} onChange={(event) => setEditing({ ...editing, maxMarks: event.target.value })} /></label>
                  <label className="user-form-field"><span>Exam date</span><input required type="datetime-local" value={editing.examDate} onChange={(event) => setEditing({ ...editing, examDate: event.target.value })} /></label>
                  <div className="file-resource-actions">
                    <button className="button button-primary" disabled={busy}>Save</button>
                    <button className="button button-secondary" type="button" onClick={() => setEditing(null)}>Cancel</button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="file-resource-main"><span className="file-kind-badge">{categoryLabel(exam.category)} · {exam.schoolClass?.name} · {exam.subject?.name}</span><h2>{exam.title}</h2><div className="file-resource-meta"><span>{new Date(exam.examDate).toLocaleString()}</span><span>Maximum: {exam.maxMarks}</span><span>{exam._count?.marks ?? 0} marks recorded</span></div></div>
                  <div className="file-resource-actions">
                    <button className="button button-secondary permission-save" type="button" onClick={() => loadRoster(exam.id)}>{canWrite ? 'Enter marks' : 'View marks'}</button>
                    {canWrite && <button className="text-button" type="button" onClick={() => setEditing({ id: exam.id, title: exam.title, category: exam.category || 'EXAM', maxMarks: String(exam.maxMarks), examDate: toLocalInput(exam.examDate) })}>Edit</button>}
                    {canWrite && <button className="text-button" type="button" onClick={() => setExamToDelete(exam)}>Delete</button>}
                  </div>
                </>
              )}
            </article>
          ))}
          {!exams.length && <div className="empty-section-list">No exams have been created for your classes.</div>}
        </div>
      )}
      {selectedId && roster && (
        <div className="user-table-wrap">
          <div className="section-heading">
            <h2>{roster.exam.title} · Student results</h2>
            <div className="file-resource-actions">
              <button className="text-button" type="button" onClick={exportCsv}>Export CSV</button>
              {canWrite && <button className="button button-primary" type="button" disabled={busy || !dirtyRows().length} onClick={saveAll}>{busy ? 'Saving…' : `Save all changes (${dirtyRows().length})`}</button>}
            </div>
          </div>
          <table className="user-table">
            <thead><tr><th>Student</th><th>Section</th><th>Score / {roster.exam.maxMarks}</th><th>Comment</th>{canWrite && <th>Action</th>}</tr></thead>
            <tbody>{roster.students.map((student) => {
              const existingMark = student.marks[0];
              return (
                <tr key={student.id}>
                  <td>{student.name}<small>{student.institutionalId}</small></td><td>{student.section?.name || '—'}</td>
                  <td>{canWrite ? <input aria-label={`${student.name} score`} type="number" min="0" max={roster.exam.maxMarks} step="any" value={scoreEdits[student.id]?.score ?? ''} onChange={(event) => setScoreEdits({ ...scoreEdits, [student.id]: { ...scoreEdits[student.id], score: event.target.value } })} /> : existingMark?.score ?? '—'}</td>
                  <td>{canWrite ? <input aria-label={`${student.name} comment`} value={scoreEdits[student.id]?.comment ?? ''} onChange={(event) => setScoreEdits({ ...scoreEdits, [student.id]: { ...scoreEdits[student.id], comment: event.target.value } })} /> : existingMark?.comment || '—'}</td>
                  {canWrite && <td><button className="text-button" type="button" disabled={busy || scoreEdits[student.id]?.score === ''} onClick={() => saveMark(student)}>{existingMark ? 'Update' : 'Save'}</button>{existingMark && <button className="text-button" type="button" disabled={busy} onClick={() => removeMark(student)}>Clear</button>}</td>}
                </tr>
              );
            })}{!roster.students.length && <tr><td colSpan={canWrite ? 5 : 4}>No students in the assigned class or section.</td></tr>}</tbody>
          </table>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(examToDelete)}
        title="Delete exam?"
        message={examToDelete ? `"${examToDelete.title}" and its ${examToDelete._count?.marks ?? 0} recorded mark(s) will be removed.` : ''}
        confirmLabel="Delete"
        danger
        busy={busy}
        onConfirm={confirmDeleteExam}
        onCancel={() => setExamToDelete(null)}
      />
    </section>
  );
}