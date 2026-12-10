import { ClipboardList, Copy, Download, Eye, FileText, MoreVertical, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { dueLabel } from '../../utils/taskState.js';
import Badge from '../ui/Badge.jsx';

function RowMenu({ file, onDuplicate, onDelete }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    function onClick(event) { if (ref.current && !ref.current.contains(event.target)) setOpen(false); }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);
  return (
    <div className="menu-wrap" ref={ref}>
      <button type="button" className="icon-button" aria-label={`Actions for ${file.title}`} aria-expanded={open} onClick={() => setOpen((value) => !value)}><MoreVertical size={17} /></button>
      {open && (
        <div className="menu" role="menu">
          <Link role="menuitem" to={`/app/files/${file.id}/edit`}><Pencil size={15} /> Edit</Link>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onDuplicate(file); }}><Copy size={15} /> Duplicate</button>
          <button type="button" role="menuitem" className="menu-danger" onClick={() => { setOpen(false); onDelete(file); }}><Trash2 size={15} /> Delete</button>
        </div>
      )}
    </div>
  );
}

/** One row in the Files & tasks list: a task (opens its page) or a study material (preview / download). */
export default function FileCard({
  file, state, submission, isStudent, canManage, onPreview, onDownload, onDuplicate, onDelete,
}) {
  const isTask = file.kind === 'TASK';
  return (
    <li className="post-row">
      <Link className="post-main" to={isTask ? `/app/tasks/${file.id}` : '#'} onClick={(event) => {
        if (isTask) return;
        event.preventDefault();
        onPreview(file);
      }}>
        <span className={`task-icon ${isTask ? '' : 'task-icon-material'}`}>{isTask ? <ClipboardList size={20} /> : <FileText size={20} />}</span>
        <span className="post-copy">
          <strong>{file.title}</strong>
          <small>
            {file.schoolClass?.name || 'School-wide'}{file.section ? ` · ${file.section.name}` : ''} · {file.uploader?.name}
            {isTask && file.dueAt ? ` · ${dueLabel(file.dueAt)}` : ''}
          </small>
          {!isTask && file.description && <small className="post-description">{file.description}</small>}
        </span>
      </Link>
      <div className="post-side">
        {state && <Badge tone={state.tone}>{state.label}{state.label === 'Graded' && submission?.grade != null ? ` · ${submission.grade}${file.points != null ? `/${file.points}` : ''}` : ''}</Badge>}
        {isTask && file.stats && !isStudent && (
          <Link className="post-stats" to={`/app/files/${file.id}/submissions`} title="Review student work">
            <strong>{file.stats.turnedIn}</strong>/{file.stats.assigned} turned in
            {file.stats.waiting > 0 && <Badge tone="warn">{file.stats.waiting} to review</Badge>}
          </Link>
        )}
        {file.originalName && !isTask && (
          <>
            <button type="button" className="icon-button" aria-label={`Preview ${file.title}`} title="Open" onClick={() => onPreview(file)}><Eye size={17} /></button>
            <button type="button" className="icon-button" aria-label={`Download ${file.title}`} title="Download" onClick={() => onDownload(file)}><Download size={17} /></button>
          </>
        )}
        {canManage && <RowMenu file={file} onDuplicate={onDuplicate} onDelete={onDelete} />}
      </div>
    </li>
  );
}
