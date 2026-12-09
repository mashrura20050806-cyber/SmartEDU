import { Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import AiApi from '../../api/ai.api.js';
import ClassApi from '../../api/class.api.js';
import NoticeApi from '../../api/notice.api.js';
import SectionApi from '../../api/section.api.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useCan } from '../../hooks/useCan.js';
import { toLocalInputValue } from '../../utils/format.js';

const roles = ['ADMIN', 'PRINCIPAL', 'TEACHER', 'CLASS_TEACHER', 'ASSISTANT', 'STUDENT'];
// Mirrors notice.service.js's own validateScope: only these roles may post SCHOOL-wide. Kept in
// sync with the server so the dropdown never offers a choice the backend would then reject.
const SCHOOL_WIDE_AUTHORS = ['ADMIN', 'PRINCIPAL', 'ASSISTANT'];
const blank = (role) => ({
  title: '', body: '', scope: SCHOOL_WIDE_AUTHORS.includes(role) ? 'SCHOOL' : 'CLASS',
  recipientRoles: [], classId: '', sectionId: '', studentId: '', pinned: false, expiresAt: '',
});
const MAX_ATTACHMENT = 10 * 1024 * 1024;

export default function NoticeEditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAssistant = user?.role === 'ASSISTANT';
  const canSchoolWide = SCHOOL_WIDE_AUTHORS.includes(user?.role);
  // Assistants have no Classes module, but may still address a class or section when they post.
  const canViewClasses = useCan('CLASSES', 'canView') || isAssistant;
  const canUseAi = useCan('AI', 'canWrite');
  const [aiOpen, setAiOpen] = useState(false);
  const [aiTopic, setAiTopic] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [form, setForm] = useState(() => blank(user?.role));
  const [classes, setClasses] = useState([]);
  const [sections, setSections] = useState([]);
  const [loading, setLoading] = useState(Boolean(id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [existing, setExisting] = useState(null);
  const [newFile, setNewFile] = useState(null);
  const [removeFile, setRemoveFile] = useState(false);
  const [originalExpiry, setOriginalExpiry] = useState('');

  useEffect(() => {
    let active = true;
    const requests = [];
    if (canViewClasses) requests.push(ClassApi.list());
    if (id) requests.push(NoticeApi.list());
    Promise.all(requests)
      .then((results) => {
        if (!active) return;
        let index = 0;
        if (canViewClasses) {
          setClasses(results[index].classes);
          index += 1;
        }
        if (id) {
          const notice = results[index].notices.find((item) => item.id === id);
          if (!notice) {
            setError('Notice not found or not visible to your account.');
          } else {
            setForm({
              title: notice.title,
              body: notice.body,
              scope: notice.scope,
              recipientRoles: notice.recipientRoles,
              classId: notice.classId || '',
              sectionId: notice.sectionId || '',
              studentId: notice.studentId || '',
              pinned: Boolean(notice.pinned),
              expiresAt: notice.expiresAt ? toLocalInputValue(notice.expiresAt) : '',
            });
            setOriginalExpiry(notice.expiresAt ? toLocalInputValue(notice.expiresAt) : '');
            setExisting(notice.hasAttachment ? { name: notice.attachmentName } : null);
          }
        }
      })
      .catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [canViewClasses, id]);

  useEffect(() => {
    if (!form.classId || !canViewClasses) {
      setSections([]);
      return;
    }
    let active = true;
    SectionApi.list(form.classId)
      .then(({ sections: rows }) => { if (active) setSections(rows); })
      .catch((loadError) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, [canViewClasses, form.classId]);

  async function draftWithAi() {
    setAiBusy(true);
    setError('');
    try {
      const audience = form.scope === 'SCHOOL' ? 'the whole school' : form.scope.toLowerCase();
      const draft = await AiApi.draftNotice({ topic: aiTopic, audience });
      setForm((current) => ({ ...current, title: draft.title || current.title, body: draft.body || current.body }));
      setAiOpen(false);
    } catch (aiError) {
      setError(aiError.message);
    } finally {
      setAiBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const payload = {
      title: form.title,
      body: form.body,
      scope: form.scope,
      recipientRoles: form.recipientRoles,
      classId: form.scope === 'SCHOOL' ? null : form.classId || null,
      sectionId: form.scope === 'SECTION' ? form.sectionId || null : null,
      studentId: form.scope === 'STUDENT' ? form.studentId || null : null,
      pinned: form.pinned,
    };
    // Re-sending an expiry that has already passed would be refused, so only send it when it changed.
    if (!id || form.expiresAt !== originalExpiry) payload.expiresAt = form.expiresAt ? new Date(form.expiresAt).toISOString() : null;
    if (newFile && newFile.size > MAX_ATTACHMENT) {
      setError('The attachment is larger than 10 MB.');
      setBusy(false);
      return;
    }
    try {
      const saved = id ? await NoticeApi.update(id, payload) : await NoticeApi.create(payload);
      const noticeId = saved.notice?.id || id;
      let message = id ? 'Notice updated.' : 'Notice created.';
      try {
        if (newFile) await NoticeApi.attach(noticeId, newFile);
        else if (removeFile && existing) await NoticeApi.detach(noticeId);
      } catch (attachError) {
        // The notice itself is saved; say what went wrong with the file rather than losing the whole save.
        message = `${message} The attachment could not be saved: ${attachError.message}`;
      }
      navigate('/app/notices', { state: { message } });
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="dashboard-page">
      <div className="welcome-row"><div><div className="page-kicker">SCHOOL UPDATES</div><h1>{id ? 'Edit notice' : 'Create notice'}</h1><p className="welcome-subtitle">Choose who should receive this update.</p></div><Link className="button button-secondary" to="/app/notices">Back to notices</Link></div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {loading ? <p role="status">Loading notice…</p> : (
        <form className="user-create-form" onSubmit={submit}>
          <div className="user-form-grid">
            <label className="user-form-field"><span>Title</span><input required maxLength="160" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
            <label className="user-form-field"><span>Audience</span><select value={form.scope} onChange={(event) => setForm({ ...form, scope: event.target.value, sectionId: '', studentId: '' })}>
              {canSchoolWide && <option value="SCHOOL">School-wide</option>}
              {classes.length > 0 && <><option value="CLASS">Class</option><option value="SECTION">Section</option>{!isAssistant && <option value="STUDENT">Individual student</option>}</>}
            </select></label>
            {form.scope !== 'SCHOOL' && <label className="user-form-field"><span>Class</span><select required value={form.classId} onChange={(event) => setForm({ ...form, classId: event.target.value, sectionId: '', studentId: '' })}><option value="">Select class</option>{classes.map((schoolClass) => <option value={schoolClass.id} key={schoolClass.id}>{schoolClass.name} · {schoolClass.academicYear}</option>)}</select></label>}
            {form.scope === 'SECTION' && <label className="user-form-field"><span>Section</span><select required value={form.sectionId} onChange={(event) => setForm({ ...form, sectionId: event.target.value })}><option value="">Select section</option>{sections.map((section) => <option value={section.id} key={section.id}>{section.name}</option>)}</select></label>}
            {form.scope === 'STUDENT' && <label className="user-form-field"><span>Student</span><select required value={form.studentId} onChange={(event) => setForm({ ...form, studentId: event.target.value })}><option value="">Select student</option>{sections.flatMap((section) => section.students || []).map((student) => <option value={student.id} key={student.id}>{student.name} · {student.institutionalId}</option>)}</select></label>}
            <label className="user-form-field"><span>Expires (optional)</span><input type="datetime-local" value={form.expiresAt} onChange={(event) => setForm({ ...form, expiresAt: event.target.value })} /></label>
            <label className="user-form-field user-form-checkbox"><span>Pin to the top</span><input type="checkbox" checked={form.pinned} onChange={(event) => setForm({ ...form, pinned: event.target.checked })} /></label>
            <div className="user-form-field">
              <span>Attachment (PDF or image, max 10 MB)</span>
              {existing && !removeFile && !newFile && <div className="file-resource-meta"><span>{existing.name}</span><button type="button" className="text-button" onClick={() => setRemoveFile(true)}>Remove</button></div>}
              {removeFile && !newFile && <div className="file-resource-meta"><span>The attachment will be removed.</span><button type="button" className="text-button" onClick={() => setRemoveFile(false)}>Undo</button></div>}
              <input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" onChange={(event) => setNewFile(event.target.files?.[0] || null)} />
            </div>
            <label className="user-form-field"><span>Recipient roles (leave empty for everyone)</span><select multiple value={form.recipientRoles} onChange={(event) => setForm({ ...form, recipientRoles: Array.from(event.target.selectedOptions, (option) => option.value) })}>{roles.map((role) => <option value={role} key={role}>{role.replaceAll('_', ' ')}</option>)}</select></label>
          </div>
          {canUseAi && (
            <div className="ai-tools">
              <button type="button" className="chip-button chip-ai" onClick={() => setAiOpen((open) => !open)}><Sparkles size={14} /> Draft with AI</button>
              {aiOpen && (
                <div className="ai-draft-panel" style={{ flexBasis: '100%' }}>
                  <label className="floating-field"><span>What is the notice about?</span><input value={aiTopic} onChange={(event) => setAiTopic(event.target.value)} placeholder="e.g. Parent-teacher meeting this Thursday at 3pm" /></label>
                  <button type="button" className="button button-primary" disabled={aiBusy || aiTopic.trim().length < 3} onClick={draftWithAi}>{aiBusy ? 'Writing…' : 'Write the notice'}</button>
                  <p className="field-help">You can edit the draft before publishing. Check dates and names.</p>
                </div>
              )}
            </div>
          )}
          <label className="user-form-field"><span>Message</span><textarea required maxLength="10000" rows="7" value={form.body} onChange={(event) => setForm({ ...form, body: event.target.value })} /></label>
          <button className="button button-primary" disabled={busy}>{busy ? 'Saving…' : id ? 'Save notice' : 'Publish notice'}</button>
        </form>
      )}
    </section>
  );
}