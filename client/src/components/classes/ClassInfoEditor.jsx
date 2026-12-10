import { Save } from 'lucide-react';
import { useState } from 'react';
import ClassInfoApi from '../../api/classInfo.api.js';
import { useToast } from '../../hooks/useToast.js';
import { CLASS_INFO_FIELDS } from '../../utils/constants.js';
import Button from '../ui/Button.jsx';
import Input from '../ui/Input.jsx';

const toDraft = (info) => Object.fromEntries(CLASS_INFO_FIELDS.map(({ key }) => [key, info?.[key] || '']));

/** Form the section's class teacher (or the principal / admin) uses to manage the class information. */
export default function ClassInfoEditor({ sectionId, info, onSaved, onCancel }) {
  const { push } = useToast();
  const [draft, setDraft] = useState(() => toDraft(info));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const { info: saved } = await ClassInfoApi.update(sectionId, draft);
      push({ type: 'success', title: 'Saved', message: 'Class information updated.' });
      onSaved(saved);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="editor-card" onSubmit={save} aria-label="Edit class information">
      <h3 className="editor-card-title">Edit class information <small>Everyone in this section can read it.</small></h3>
      {error && <div className="form-error" role="alert">{error}</div>}
      {CLASS_INFO_FIELDS.map(({ key, label, help }) => (
        <Input
          key={key}
          multiline
          rows={4}
          label={label}
          hint={`${help} ${draft[key].length}/4000`}
          maxLength={4000}
          value={draft[key]}
          onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
        />
      ))}
      <div className="editor-actions">
        <Button type="submit" icon={Save} loading={saving}>Save changes</Button>
        <Button variant="secondary" onClick={onCancel} disabled={saving}>Cancel</Button>
      </div>
    </form>
  );
}
