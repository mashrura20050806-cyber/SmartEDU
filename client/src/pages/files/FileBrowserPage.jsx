import { BookMarked, ChevronDown, ClipboardList, FileText, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import FileApi from '../../api/file.api.js';
import SubmissionApi from '../../api/submission.api.js';
import ConfirmDialog from '../../components/common/ConfirmDialog.jsx';
import FileCard from '../../components/files/FileCard.jsx';
import FileFilterBar from '../../components/files/FileFilterBar.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import Spinner from '../../components/ui/Spinner.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useCan } from '../../hooks/useCan.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useLocalStorage } from '../../hooks/useLocalStorage.js';
import { useToast } from '../../hooks/useToast.js';
import { saveBlob } from '../../utils/format.js';
import { studentTaskState } from '../../utils/taskState.js';
import { previewBlob } from './TaskDetailPage.jsx';

const NO_TOPIC = 'No topic';

export default function FileBrowserPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { push } = useToast();
  const canUpload = useCan('FILES', 'canWrite');
  const canModify = useCan('FILES', 'canModify');
  const isStudent = user?.role === 'STUDENT';
  useDocumentTitle('Files & tasks');

  const [files, setFiles] = useState([]);
  const [mine, setMine] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [view, setView] = useLocalStorage('smartedu:classwork:view', { kind: '', state: 'all', sort: 'new' });
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search);
  const [createOpen, setCreateOpen] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const createRef = useRef(null);

  useEffect(() => {
    let active = true;
    Promise.all([FileApi.list(), isStudent ? SubmissionApi.myAll() : Promise.resolve(null)])
      .then(([fileData, submissionData]) => {
        if (!active) return;
        setFiles(fileData.files);
        if (submissionData) setMine(Object.fromEntries(submissionData.submissions.map((row) => [row.fileId, row])));
      })
      .catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [isStudent]);

  useEffect(() => {
    function onClick(event) { if (createRef.current && !createRef.current.contains(event.target)) setCreateOpen(false); }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const items = useMemo(() => {
    const needle = debouncedSearch.trim().toLowerCase();
    const list = files
      .map((file) => ({ file, state: file.kind === 'TASK' && isStudent ? studentTaskState(file, mine[file.id]) : null }))
      .filter(({ file, state }) => {
        if (view.kind && file.kind !== view.kind) return false;
        if (needle && !`${file.title} ${file.description || ''} ${file.topic || ''}`.toLowerCase().includes(needle)) return false;
        if (isStudent && view.state !== 'all') {
          if (file.kind !== 'TASK') return false;
          return state?.key === view.state;
        }
        return true;
      });
    const dueValue = (file) => (file.dueAt ? new Date(file.dueAt).getTime() : Infinity);
    list.sort((a, b) => (view.sort === 'due'
      ? dueValue(a.file) - dueValue(b.file)
      : new Date(b.file.createdAt) - new Date(a.file.createdAt)));
    return list;
  }, [debouncedSearch, files, isStudent, mine, view]);

  const groups = useMemo(() => {
    const map = new Map();
    for (const item of items) {
      const key = item.file.topic || NO_TOPIC;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(item);
    }
    // Named topics first (alphabetical), then everything without a topic.
    return [...map.entries()].sort(([a], [b]) => (a === NO_TOPIC ? -1 : b === NO_TOPIC ? 1 : a.localeCompare(b)));
  }, [items]);

  async function downloadFile(file) {
    try { saveBlob(await FileApi.download(file.id), file.originalName); } catch (downloadError) { setError(downloadError.message); }
  }

  function previewFile(file) {
    previewBlob(() => FileApi.download(file.id)).catch((previewError) => setError(previewError.message));
  }

  async function duplicate(file) {
    try {
      const { file: copy } = await FileApi.duplicate(file.id);
      push({ type: 'success', title: 'Duplicated', message: 'Adjust the copy, then save.' });
      navigate(`/app/files/${copy.id}/edit`);
    } catch (duplicateError) { setError(duplicateError.message); }
  }

  async function confirmDelete() {
    setDeleting(true);
    try {
      await FileApi.remove(toDelete.id);
      setFiles((rows) => rows.filter((row) => row.id !== toDelete.id));
      push({ type: 'success', title: 'Deleted', message: `"${toDelete.title}" was removed.` });
    } catch (deleteError) {
      setError(deleteError.message);
    } finally {
      setDeleting(false);
      setToDelete(null);
    }
  }

  const todoCount = isStudent ? files.filter((file) => file.kind === 'TASK' && studentTaskState(file, mine[file.id]).key !== 'done').length : 0;

  return (
    <section className="dashboard-page">
      <div className="welcome-row">
        <div>
          <div className="page-kicker">CLASSWORK</div>
          <h1>Files & tasks</h1>
          <p className="welcome-subtitle">{isStudent ? (todoCount ? `${todoCount} task${todoCount === 1 ? '' : 's'} still to turn in.` : 'You are all caught up.') : 'Tasks and study materials you can see.'}</p>
        </div>
        {canUpload && (
          <div className="menu-wrap" ref={createRef}>
            <button type="button" className="button button-primary" aria-expanded={createOpen} onClick={() => setCreateOpen((open) => !open)}><Plus size={16} /> Create <ChevronDown size={14} /></button>
            {createOpen && (
              <div className="menu menu-right" role="menu">
                <Link role="menuitem" to="/app/files/new?kind=TASK"><ClipboardList size={15} /> Task</Link>
                <Link role="menuitem" to="/app/files/new?kind=MATERIAL"><BookMarked size={15} /> Study material</Link>
              </div>
            )}
          </div>
        )}
      </div>

      {error && <div className="form-error" role="alert">{error}</div>}

      <FileFilterBar search={search} onSearchChange={setSearch} view={view} onViewChange={setView} isStudent={isStudent} />

      {loading ? <Spinner label="Loading classwork…" /> : !items.length ? (
        <EmptyState icon={FileText} title={files.length ? 'Nothing matches your filters' : 'Nothing here yet'}>
          {files.length ? 'Try a different search or filter.' : isStudent ? 'When your teachers post tasks or materials they will show up here.' : 'Create a task or share a study material to get started.'}
        </EmptyState>
      ) : groups.map(([topic, entries]) => (
        <div className="topic-group" key={topic}>
          {(groups.length > 1 || topic !== NO_TOPIC) && <h2 className="topic-title">{topic}</h2>}
          <ul className="post-list">
            {entries.map(({ file, state }) => (
              <FileCard
                key={file.id}
                file={file}
                state={state}
                submission={mine[file.id]}
                isStudent={isStudent}
                canManage={canModify && (user?.role === 'ADMIN' || file.uploaderId === user?.id)}
                onPreview={previewFile}
                onDownload={downloadFile}
                onDuplicate={duplicate}
                onDelete={setToDelete}
              />
            ))}
          </ul>
        </div>
      ))}

      <ConfirmDialog
        open={Boolean(toDelete)}
        danger
        busy={deleting}
        title="Delete this post?"
        message={toDelete ? `“${toDelete.title}” and everything students turned in for it will be permanently removed.` : ''}
        confirmLabel="Delete"
        onCancel={() => setToDelete(null)}
        onConfirm={confirmDelete}
      />
    </section>
  );
}
