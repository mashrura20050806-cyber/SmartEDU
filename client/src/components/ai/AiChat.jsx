import { Bot, RotateCcw, Send, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import AiApi from '../../api/ai.api.js';

const MAX_HISTORY = 12;

/** Chat with the school's AI helper. With `taskId` it also knows the task's instructions. */
export default function AiChat({ taskId, suggestions = [], placeholder = 'Ask anything about your schoolwork…', compact = false }) {
  const [status, setStatus] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef(null);

  useEffect(() => {
    AiApi.status().then(setStatus).catch((statusError) => setError(statusError.message));
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
  }, [messages, busy]);

  async function send(text) {
    const content = (text ?? draft).trim();
    if (!content || busy) return;
    const next = [...messages, { role: 'user', content }];
    setMessages(next);
    setDraft('');
    setError('');
    setBusy(true);
    try {
      const { reply } = await AiApi.chat(next.slice(-MAX_HISTORY), taskId);
      setMessages([...next, { role: 'assistant', content: reply }]);
    } catch (sendError) {
      setError(sendError.message);
    } finally {
      setBusy(false);
    }
  }

  if (status && !status.enabled) {
    return (
      <div className="ai-disabled">
        <Bot size={22} />
        <strong>AI helper is not switched on</strong>
        <p>The administrator needs to add an AI key in the server settings (<code>AI_API_KEY</code>). Everything else keeps working without it.</p>
      </div>
    );
  }

  return (
    <div className={`ai-chat ${compact ? 'ai-chat-compact' : ''}`}>
      <div className="ai-thread" aria-live="polite">
        {!messages.length && (
          <div className="ai-intro">
            <span className="ai-intro-icon"><Sparkles size={22} /></span>
            <strong>How can I help?</strong>
            <p>I can explain ideas, give examples, and quiz you. For graded work I will guide you rather than give the answer away.</p>
            <div className="ai-suggestions">
              {suggestions.map((suggestion) => (
                <button type="button" key={suggestion} className="chip-button" onClick={() => send(suggestion)} disabled={busy}>{suggestion}</button>
              ))}
            </div>
          </div>
        )}
        {messages.map((message, index) => (
          <div key={`${message.role}-${index}`} className={`ai-message ai-message-${message.role}`}>
            {message.role === 'assistant' && <span className="ai-avatar"><Bot size={15} /></span>}
            <div className="ai-bubble">{message.content}</div>
          </div>
        ))}
        {busy && <div className="ai-message ai-message-assistant"><span className="ai-avatar"><Bot size={15} /></span><div className="ai-bubble ai-typing"><i /><i /><i /></div></div>}
        <div ref={endRef} />
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      <form className="ai-compose" onSubmit={(event) => { event.preventDefault(); send(); }}>
        <textarea
          rows={compact ? 2 : 2}
          maxLength={4000}
          value={draft}
          placeholder={placeholder}
          aria-label="Message"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(); } }}
        />
        <div className="ai-compose-actions">
          {messages.length > 0 && <button type="button" className="icon-button" aria-label="Start over" title="Start over" onClick={() => { setMessages([]); setError(''); }}><RotateCcw size={16} /></button>}
          <button type="submit" className="button button-primary ai-send" disabled={busy || !draft.trim()}><Send size={15} /> Send</button>
        </div>
      </form>
    </div>
  );
}
