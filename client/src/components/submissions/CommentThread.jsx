import { AnimatePresence, motion } from 'framer-motion';
import { MessageCircle, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DURATION, EASE_IN } from '../../lib/motion.js';
import SubmissionApi from '../../api/submission.api.js';
import { useAuth } from '../../hooks/useAuth.js';
import { formatDateTime } from '../../utils/formatDate.js';

/** A private back-and-forth on one submission - only the student and the task's grader ever see it. */
export default function CommentThread({ submissionId }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [comments, setComments] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || loaded) return;
    SubmissionApi.listComments(submissionId)
      .then(({ comments: rows }) => { setComments(rows); setLoaded(true); })
      .catch((loadError) => setError(loadError.message));
  }, [open, loaded, submissionId]);

  useEffect(() => { setComments([]); setLoaded(false); setBody(''); }, [submissionId]);

  async function send(event) {
    event.preventDefault();
    if (!body.trim()) return;
    setSending(true);
    setError('');
    try {
      const { comment } = await SubmissionApi.addComment(submissionId, body.trim());
      setComments((current) => [...current, comment]);
      setBody('');
    } catch (sendError) {
      setError(sendError.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="comment-thread">
      <button type="button" className="text-button" onClick={() => setOpen((value) => !value)}>
        <MessageCircle size={14} /> {open ? 'Hide private comments' : `Private comments${comments.length ? ` (${comments.length})` : ''}`}
      </button>
      {open && (
        <div className="comment-thread-body">
          {error && <div className="form-error" role="alert">{error}</div>}
          <ul className="comment-list">
            <AnimatePresence initial={false}>
              {comments.map((comment) => (
                <motion.li
                  key={comment.id}
                  className={`comment-row ${comment.author.id === user?.id ? 'comment-mine' : ''}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: DURATION.base, ease: EASE_IN }}
                >
                  <span className="avatar avatar-sm">{(comment.author.name || '?').charAt(0).toUpperCase()}</span>
                  <div className="comment-copy">
                    <strong>{comment.author.name || 'Deleted user'}</strong>
                    <p>{comment.body}</p>
                    <time>{formatDateTime(comment.createdAt)}</time>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
            {loaded && !comments.length && <li className="field-help">No comments yet. Only you and your {user?.role === 'STUDENT' ? 'teacher' : 'student'} can see this thread.</li>}
          </ul>
          <form className="comment-form" onSubmit={send}>
            <input
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Write a private comment…"
              maxLength={1000}
              aria-label="Write a private comment"
            />
            <button type="submit" className="icon-button" aria-label="Send comment" disabled={sending || !body.trim()}><Send size={16} /></button>
          </form>
        </div>
      )}
    </div>
  );
}
