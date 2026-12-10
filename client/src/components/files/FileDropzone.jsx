import { Paperclip, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { iconForMime } from '../../utils/fileIcons.js';
import { formatSize } from '../../utils/format.js';

const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp';
const ALLOWED = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Drag-and-drop (or click) file picker. `existing` shows an attachment that is already saved
 * (name + size) so it can be replaced or removed, like attachments on a Classroom post.
 */
export default function FileDropzone({ file, existing, onFile, onRemoveExisting, onError, compact = false, label = 'Drag a PDF or image here, or click to browse' }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  function accept(candidate) {
    if (!candidate) return;
    if (!ALLOWED.has(candidate.type)) {
      onError?.('Only PDF, JPEG, PNG, and WebP files are allowed.');
      return;
    }
    if (candidate.size > MAX_BYTES) {
      onError?.('The maximum file size is 10 MB.');
      return;
    }
    onError?.('');
    onFile(candidate);
  }

  const shown = file ? { name: file.name, size: file.size, mimeType: file.type } : existing;
  if (shown) {
    const Icon = iconForMime(shown.mimeType);
    return (
      <div className="attachment-chip">
        <span className="attachment-chip-icon"><Icon size={18} /></span>
        <span className="attachment-chip-copy"><strong>{shown.name}</strong><small>{formatSize(shown.size)}{file ? ' · ready to upload' : ''}</small></span>
        <button type="button" className="icon-button" aria-label="Remove attachment" onClick={() => (file ? onFile(null) : onRemoveExisting?.())}><X size={16} /></button>
      </div>
    );
  }

  return (
    <div
      className={`dropzone ${dragging ? 'dropzone-active' : ''} ${compact ? 'dropzone-compact' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => inputRef.current?.click()}
      onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); inputRef.current?.click(); } }}
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => { event.preventDefault(); setDragging(false); accept(event.dataTransfer.files?.[0]); }}
    >
      {compact ? <Paperclip size={16} /> : <Upload size={22} />}
      <span>{label}</span>
      <small>PDF, JPG, PNG or WebP · up to 10 MB</small>
      <input ref={inputRef} type="file" accept={ACCEPT} hidden onChange={(event) => { accept(event.target.files?.[0]); event.target.value = ''; }} />
    </div>
  );
}
