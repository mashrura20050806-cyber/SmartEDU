import { ArrowLeft, Sparkles, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import AiApi from '../../api/ai.api.js';
import ClassApi from '../../api/class.api.js';
import FileApi from '../../api/file.api.js';
import SectionApi from '../../api/section.api.js';
import TemplateApi from '../../api/template.api.js';
import FileDropzone from '../../components/files/FileDropzone.jsx';
import Spinner from '../../components/ui/Spinner.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useCan } from '../../hooks/useCan.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useLocalStorage } from '../../hooks/useLocalStorage.js';
import { useToast } from '../../hooks/useToast.js';
import { toLocalInputValue } from '../../utils/format.js';

const BLANK = { title: '', description: '', classId: '', sectionId: '', dueAt: '', points: '100', topic: '', allowLate: true };

/**
 * One editor for creating and editing both tasks and study materials, laid out like a Google Classroom
 * post: the content on the left, the settings (who, points, due date, topic) on the right.
 */
export default function ClassworkEditorPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const { push } = useToast();
  const { user } = useAuth();
  // Assistants have no Classes module, but may still address a class or section when they post.
  const canViewClasses = useCan('CLASSES', 'canView') || user?.role === 'ASSISTANT';
  const canUseAi = useCan('AI', 'canWrite');

  const [kind, setKind] = useState(search.get('kind') === 'MATERIAL' ? 'MATERIAL' : 'TASK');
  const draftKey = `smartedu:draft:${kind}`;
  const [savedDraft, setSavedDraft] = useLocalStorage(draftKey, null);
  const [form, setForm] = useState(BLANK);
  const [file, setFile] = useState(null);
  const [existing, setExisting] = useState(null);
  const [removeExisting, setRemoveExisting] = useState(false);
  const [classes, setClasses] = useState([]);
  const [sections, setSections] = useState([]);
  const [topics, setTopics] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [aiOpen, setAiOpen] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiForm, setAiForm] = useState({ topic: '', level: '' });
  const [templates, setTemplates] = useState([]);
  const [templateId, setTemplateId] = useState('');
  const isTask = kind === 'TASK';
  useDocumentTitle(editing ? 'Edit post' : isTask ? 'Create task' : 'Upload material');

  const set = (changes) => setForm((current) => ({ ...current, ...changes }));

  // Load classes, existing topics, and (when editing) the post itself.
  useEffect(() => {
    let active = true;
    Promise.all([
      canViewClasses ? ClassApi.list() : Promise.resolve({ classes: [] }),
      FileApi.list(),
      editing ? FileApi.get(id) : Promise.resolve(null),
    ]).then(([classData, fileData, current]) => {
      if (!active) return;
      setClasses(classData.classes);
      setTopics([...new Set(fileData.files.map((row) => row.topic).filter(Boolean))].sort());
      if (current) {
        const post = current.file;
        setKind(post.kind);
        setForm({
          title: post.title,
          description: post.description || '',
          classId: post.classId || '',
          sectionId: post.sectionId || '',
          dueAt: toLocalInputValue(post.dueAt),
          points: post.points == null ? '' : String(post.points),
          topic: post.topic || '',
          allowLate: post.allowLate,
        });
        if (post.originalName) setExisting({ name: post.originalName, size: post.sizeBytes, mimeType: post.mimeType });
      }
    }).catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [canViewClasses, editing, id]);

  useEffect(() => {
    if (!form.classId) { setSections([]); return undefined; }
    let active = true;
    SectionApi.list(form.classId).then(({ sections: rows }) => { if (active) setSections(rows); }).catch(() => {});
    return () => { active = false; };
  }, [form.classId]);

  // Saved task templates are only relevant for brand-new tasks.
  useEffect(() => {
    if (editing || !isTask) return;
    TemplateApi.list().then(({ templates: rows }) => setTemplates(rows)).catch(() => {});
  }, [editing, isTask]);

  function applyTemplate(id) {
    setTemplateId(id);
    const template = templates.find((row) => row.id === id);
    if (!template) return;
    const dueAt = template.durationDays
      ? (() => { const due = new Date(); due.setDate(due.getDate() + template.durationDays); due.setHours(23, 59, 0, 0); return toLocalInputValue(due); })()
      : form.dueAt;
    set({
      title: template.title,
      description: template.description || '',
      points: template.points == null ? '' : String(template.points),
      topic: template.topic || '',
      allowLate: template.allowLate,
      dueAt,
    });
  }

  /** Overwrites the template chosen in the menu with what is in the form now. */
  async function updateTemplate() {
    if (!templateId) return;
    try {
      const durationDays = form.dueAt ? Math.max(1, Math.round((new Date(form.dueAt) - new Date()) / 86400000)) : null;
      const { template } = await TemplateApi.update(templateId, {
        title: form.title,
        description: form.description || null,
        points: form.points === '' ? null : Number(form.points),
        topic: form.topic || null,
        allowLate: form.allowLate,
        durationDays,
      });
      setTemplates((current) => current.map((row) => (row.id === template.id ? template : row)));
      push({ type: 'success', title: 'Template updated', message: `"${template.title}" now matches this task.` });
    } catch (templateError) {
      setError(templateError.message);
    }
  }

  async function saveAsTemplate() {
    if (!form.title.trim()) { setError('Add a title before saving it as a template.'); return; }
    try {
      const durationDays = form.dueAt ? Math.max(1, Math.round((new Date(form.dueAt) - new Date()) / 86400000)) : null;
      const { template } = await TemplateApi.create({
        title: form.title,
        description: form.description || null,
        points: form.points === '' ? null : Number(form.points),
        topic: form.topic || null,
        allowLate: form.allowLate,
        durationDays,
      });
      setTemplates((current) => [template, ...current]);
      push({ type: 'success', title: 'Saved as template', message: 'Reuse it next time from the "Start from a template" menu.' });
    } catch (templateError) {
      setError(templateError.message);
    }
  }

  // Autosave an unfinished new post, so a refresh or an expired session never loses the writing.
  useEffect(() => {
    if (editing || loading) return;
    if (form.title || form.description) setSavedDraft({ ...form, savedAt: Date.now() });
  }, [editing, loading, form, setSavedDraft]);

  const dirty = useMemo(() => Boolean(form.title || form.description || file), [form, file]);
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function generateWithAi(event) {
    event.preventDefault();
    setAiBusy(true);
    setError('');
    try {
      const draft = await AiApi.draftTask({
        topic: aiForm.topic,
        ...(aiForm.level ? { level: aiForm.level } : {}),
        ...(form.points ? { points: Number(form.points) } : {}),
      });
      set({
        title: draft.title || form.title,
        description: draft.instructions || form.description,
        topic: form.topic || draft.topic || '',
        points: form.points || (draft.suggestedPoints ? String(draft.suggestedPoints) : ''),
      });
      setAiOpen(false);
      push({ type: 'success', title: 'Draft ready', message: 'Review and edit it before you assign.' });
    } catch (aiError) {
      setError(aiError.message);
    } finally {
      setAiBusy(false);
    }
  }

  async function improveDescription() {
    setAiBusy(true);
    setError('');
    try {
      const { text } = await AiApi.improve(form.description, 'make the instructions clearer and well structured, keep the same meaning');
      set({ description: text });
    } catch (aiError) {
      setError(aiError.message);
    } finally {
      setAiBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (!form.title.trim()) return setError('Add a title.');
    if (isTask && !form.dueAt) return setError('Choose a due date for the task.');
    if (!isTask && !file && !(existing && !removeExisting)) return setError('Choose a PDF or image to share.');
    if (form.points !== '' && (Number(form.points) < 0 || Number(form.points) > 1000)) return setError('Points must be between 0 and 1000.');

    setBusy(true);
    try {
      if (editing) {
        const changes = {
          title: form.title,
          description: form.description || null,
          topic: form.topic || null,
          ...(isTask ? { dueAt: new Date(form.dueAt).toISOString(), points: form.points === '' ? null : Number(form.points), allowLate: form.allowLate } : {}),
        };
        if (file) {
          const data = new FormData();
          Object.entries(changes).forEach(([key, value]) => data.append(key, value ?? ''));
          data.append('file', file);
          await FileApi.update(id, data);
        } else {
          await FileApi.update(id, { ...changes, ...(removeExisting ? { removeAttachment: true } : {}) });
        }
        push({ type: 'success', title: 'Saved', message: `"${form.title}" was updated.` });
        navigate(isTask ? `/app/tasks/${id}` : '/app/files', { replace: true });
      } else {
        const data = new FormData();
        data.append('title', form.title);
        data.append('kind', kind);
        if (form.description) data.append('description', form.description);
        if (form.topic) data.append('topic', form.topic);
        if (form.classId) data.append('classId', form.classId);
        if (form.sectionId) data.append('sectionId', form.sectionId);
        if (isTask) {
          data.append('dueAt', new Date(form.dueAt).toISOString());
          if (form.points !== '') data.append('points', form.points);
          data.append('allowLate', String(form.allowLate));
        }
        if (file) data.append('file', file);
        const { file: created } = await FileApi.upload(data);
        setSavedDraft(null);
        push({ type: 'success', title: isTask ? 'Task assigned' : 'Material shared', message: `"${created.title}" is now visible to the class.` });
        navigate(isTask ? `/app/tasks/${created.id}` : '/app/files', { replace: true });
      }
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <section className="dashboard-page"><Spinner /></section>;

  return (
    <section className="dashboard-page editor-page">
      <form onSubmit={submit}>
        <div className="editor-bar">
          <button type="button" className="icon-button" aria-label="Back" onClick={() => navigate(-1)}><ArrowLeft size={18} /></button>
          <h1>{editing ? (isTask ? 'Edit task' : 'Edit material') : isTask ? 'New task' : 'New study material'}</h1>
          {!editing && (
            <div className="segmented" role="tablist" aria-label="Type">
              <button type="button" role="tab" aria-selected={isTask} className={isTask ? 'is-active' : ''} onClick={() => setKind('TASK')}>Task</button>
              <button type="button" role="tab" aria-selected={!isTask} className={!isTask ? 'is-active' : ''} onClick={() => setKind('MATERIAL')}>Material</button>
            </div>
          )}
          <span className="editor-bar-spacer" />
          {!editing && isTask && form.title.trim() && (
            <button type="button" className="text-button" onClick={saveAsTemplate}>Save as template</button>
          )}
          <button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save' : isTask ? 'Assign' : 'Share'}</button>
        </div>

        {error && <div className="form-error" role="alert">{error}</div>}
        {!editing && savedDraft && !form.title && !form.description && (
          <div className="draft-banner">
            <span>You have an unfinished draft from {new Date(savedDraft.savedAt).toLocaleString()}.</span>
            <button type="button" className="text-button" onClick={() => { const { savedAt: _savedAt, ...rest } = savedDraft; setForm({ ...BLANK, ...rest }); }}>Restore it</button>
            <button type="button" className="text-button" onClick={() => setSavedDraft(null)}>Discard</button>
          </div>
        )}

        <div className="editor-grid">
          <div className="editor-main">
            <div className="editor-card">
              <label className="floating-field">
                <span>Title</span>
                <input required maxLength="160" value={form.title} onChange={(event) => set({ title: event.target.value })} autoFocus={!editing} />
              </label>
              <label className="floating-field">
                <span>{isTask ? 'Instructions (optional)' : 'Description (optional)'}</span>
                <textarea rows="8" maxLength="4000" value={form.description} onChange={(event) => set({ description: event.target.value })} />
              </label>
              {canUseAi && (
                <div className="ai-tools">
                  <button type="button" className="chip-button chip-ai" onClick={() => setAiOpen((open) => !open)}><Sparkles size={14} /> Draft with AI</button>
                  {form.description.trim().length > 20 && (
                    <button type="button" className="chip-button chip-ai" onClick={improveDescription} disabled={aiBusy}><Wand2 size={14} /> {aiBusy ? 'Working…' : 'Improve my wording'}</button>
                  )}
                </div>
              )}
              {aiOpen && (
                <div className="ai-draft-panel">
                  <label className="floating-field">
                    <span>What should students do?</span>
                    <input value={aiForm.topic} maxLength="300" placeholder="e.g. Practise solving two-step equations" onChange={(event) => setAiForm({ ...aiForm, topic: event.target.value })} />
                  </label>
                  <label className="floating-field">
                    <span>Level (optional)</span>
                    <input value={aiForm.level} maxLength="60" placeholder="e.g. Class 7" onChange={(event) => setAiForm({ ...aiForm, level: event.target.value })} />
                  </label>
                  <button type="button" className="button button-primary" disabled={aiBusy || aiForm.topic.trim().length < 3} onClick={generateWithAi}>{aiBusy ? 'Writing…' : 'Write the task'}</button>
                </div>
              )}
            </div>
            <div className="editor-card">
              <h3 className="editor-card-title">Attachment {isTask && <small>(optional)</small>}</h3>
              <FileDropzone
                file={file}
                existing={removeExisting ? null : existing}
                onFile={(picked) => { setFile(picked); if (picked) setRemoveExisting(false); }}
                onRemoveExisting={() => (isTask || file ? setRemoveExisting(true) : setError('A study material needs its file. Drop a new one to replace it.'))}
                onError={setError}
              />
            </div>
          </div>

          <aside className="editor-side editor-card">
            {!editing && isTask && templates.length > 0 && (
              <label className="side-field">
                <span>Start from a template</span>
                <select value={templateId} onChange={(event) => applyTemplate(event.target.value)}>
                  <option value="">Blank task</option>
                  {templates.map((template) => <option key={template.id} value={template.id}>{template.title}</option>)}
                </select>
                {templateId && <button type="button" className="text-button" onClick={updateTemplate}>Update this template with the current values</button>}
              </label>
            )}
            <h3 className="editor-card-title">For</h3>
            <label className="side-field">
              <span>Class</span>
              <select disabled={editing} value={form.classId} onChange={(event) => set({ classId: event.target.value, sectionId: '' })}>
                <option value="">School-wide</option>
                {classes.map((schoolClass) => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name} · {schoolClass.academicYear}</option>)}
              </select>
            </label>
            {form.classId && (
              <label className="side-field">
                <span>Students</span>
                <select disabled={editing} value={form.sectionId} onChange={(event) => set({ sectionId: event.target.value })}>
                  <option value="">All sections</option>
                  {sections.map((section) => <option key={section.id} value={section.id}>{section.name}</option>)}
                </select>
              </label>
            )}
            {editing && <p className="field-help">Who it is for cannot be changed after posting. Duplicate it to share with another class.</p>}

            {isTask && (
              <>
                <label className="side-field">
                  <span>Points</span>
                  <input type="number" min="0" max="1000" step="any" placeholder="Ungraded" value={form.points} onChange={(event) => set({ points: event.target.value })} />
                </label>
                <label className="side-field">
                  <span>Due</span>
                  <input required type="datetime-local" value={form.dueAt} onChange={(event) => set({ dueAt: event.target.value })} />
                </label>
                <div className="quick-due">
                  {[['Tomorrow', 1], ['In 3 days', 3], ['Next week', 7]].map(([label, days]) => (
                    <button type="button" key={label} className="chip-button" onClick={() => {
                      const due = new Date(); due.setDate(due.getDate() + days); due.setHours(23, 59, 0, 0);
                      set({ dueAt: toLocalInputValue(due) });
                    }}>{label}</button>
                  ))}
                </div>
                <label className="check-field">
                  <input type="checkbox" checked={form.allowLate} onChange={(event) => set({ allowLate: event.target.checked })} />
                  <span>Accept late work<small>Late turn-ins are marked “Done late”.</small></span>
                </label>
              </>
            )}

            <label className="side-field">
              <span>Topic</span>
              <input list="topic-options" maxLength="80" placeholder="No topic" value={form.topic} onChange={(event) => set({ topic: event.target.value })} />
              <datalist id="topic-options">{topics.map((topic) => <option key={topic} value={topic} />)}</datalist>
            </label>
          </aside>
        </div>
      </form>
    </section>
  );
}
