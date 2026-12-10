import { animate as animateValue, AnimatePresence, motion, useMotionValue, useTransform } from 'framer-motion';
import { CalendarDays, ClipboardList, CornerDownLeft, Plus, Search, Settings, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AiApi from '../../api/ai.api.js';
import FileApi from '../../api/file.api.js';
import menuFactory from '../../factories/menuFactory.js';
import { NAV_ITEMS } from '../../factories/navConfig.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useCan } from '../../hooks/useCan.js';
import { matchItems } from '../../lib/searchMatch.js';
import { EASE_OUT, panelVariants, scrimVariants, springGlide } from '../../lib/motion.js';

// How "urgently" a keystroke counts as fast typing: anything closer together than this many ms
// adds a touch of blur to the results below; a pause of even a beat clears it. The *typed text
// itself never blurs* — only the results list gets this treatment, so what you're actually
// reading stays perfectly crisp while the list still feels alive while you're mid-word.
const FAST_TYPING_MS = 220;
// Wait this long after the last keystroke before asking the AI to rerank — short enough to feel
// quick, long enough that it only fires once someone's actually paused, not every keystroke.
const AI_SEARCH_DEBOUNCE_MS = 320;
const AI_SEARCH_MIN_LENGTH = 3;

/** Ctrl/⌘ + K: jump to any page, or to a task/material by name. */
export default function CommandPalette({ open, onClose }) {
  const { user, permissions } = useAuth();
  const canWriteFiles = useCan('FILES', 'canWrite');
  const canWriteNotices = useCan('NOTICE', 'canWrite');
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [files, setFiles] = useState([]);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiResult, setAiResult] = useState(null); // { query, list } | null — a semantic reranking, once one arrives
  const aiRequestRef = useRef(0);
  const resultsBlur = useMotionValue(0);
  const resultsFilter = useTransform(resultsBlur, (value) => `blur(${value.toFixed(2)}px)`);
  const lastKeystroke = useRef(0);
  const decayTimer = useRef(null);

  // Check once whether the school has AI configured at all, so typing never fires requests
  // that are only going to come back "not set up" (see ai.service.js's `status()`).
  useEffect(() => {
    AiApi.status().then((result) => setAiEnabled(Boolean(result.enabled))).catch(() => {});
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setCursor(0);
    setAiResult(null);
    lastKeystroke.current = 0;
    window.setTimeout(() => inputRef.current?.focus(), 0);
    FileApi.list().then(({ files: rows }) => setFiles(rows)).catch(() => {});
  }, [open]);

  // Clear any pending blur-decay timer if the palette unmounts mid-type.
  useEffect(() => () => window.clearTimeout(decayTimer.current), []);

  function handleQueryChange(event) {
    const now = performance.now();
    const interval = now - lastKeystroke.current;
    lastKeystroke.current = now;
    if (interval < FAST_TYPING_MS) {
      const intensity = Math.min(1, (FAST_TYPING_MS - interval) / FAST_TYPING_MS);
      animateValue(resultsBlur, Math.max(resultsBlur.get(), intensity * 1.8), { duration: 0.06 });
    }
    window.clearTimeout(decayTimer.current);
    decayTimer.current = window.setTimeout(() => animateValue(resultsBlur, 0, { duration: 0.32, ease: EASE_OUT }), 150);
    setQuery(event.target.value);
  }

  // Everything the palette could possibly jump to. Built once per data/permission change (not per
  // keystroke) so both the local matcher and the AI reranker always work from the same full pool —
  // including things the local keyword match alone might miss entirely.
  const { pagesAndActions, allCandidates } = useMemo(() => {
    const pages = [
      { id: 'home', label: 'Overview', hint: 'Page', to: '/app', icon: ClipboardList },
      { id: 'calendar', label: 'Calendar', hint: 'Page', to: '/app/calendar', icon: CalendarDays },
      { id: 'settings', label: 'Settings', hint: 'Page', to: '/app/settings', icon: Settings },
      ...(['ADMIN', 'PRINCIPAL'].includes(user?.role) ? [{ id: 'approvals', label: 'Approvals', hint: 'Page', to: '/app/approvals', icon: NAV_ITEMS.Approvals.icon }] : []),
      ...menuFactory(user?.role, permissions).map((label) => ({ id: label, label, hint: 'Page', to: NAV_ITEMS[label].to, icon: NAV_ITEMS[label].icon })),
    ];
    const actions = [
      ...(canWriteFiles ? [
        { id: 'new-task', label: 'Create task', hint: 'Action', to: '/app/files/new?kind=TASK', icon: Plus },
        { id: 'new-material', label: 'Upload study material', hint: 'Action', to: '/app/files/new?kind=MATERIAL', icon: Plus },
      ] : []),
      ...(canWriteNotices ? [{ id: 'new-notice', label: 'Create notice', hint: 'Action', to: '/app/notices/new', icon: Plus }] : []),
    ];
    const posts = files.map((file) => ({
      id: file.id,
      label: file.title,
      hint: file.kind === 'TASK' ? 'Task' : 'Material',
      to: file.kind === 'TASK' ? `/app/tasks/${file.id}` : '/app/files',
      icon: ClipboardList,
    }));
    const pagesAndActionsList = [...pages, ...actions];
    return { pagesAndActions: pagesAndActionsList, allCandidates: [...pagesAndActionsList, ...posts].slice(0, 60) };
  }, [canWriteFiles, canWriteNotices, files, permissions, user?.role]);

  // Instant, local, no network: keyword + synonym matching (see lib/searchMatch.js). This is what's
  // on screen the moment you type, and what stays on screen if AI search isn't configured at all.
  const localItems = useMemo(() => {
    const needle = query.trim();
    return (needle ? matchItems(needle, allCandidates) : pagesAndActions).slice(0, 9);
  }, [query, allCandidates, pagesAndActions]);

  // Optional semantic layer: once someone pauses for a beat, ask the configured AI provider to
  // rerank/select from the full candidate pool by actual intent, not just keyword overlap. If AI
  // isn't configured, this effect never fires a request at all (see the `aiEnabled` check).
  useEffect(() => {
    if (!aiEnabled) return undefined;
    const needle = query.trim();
    if (needle.length < AI_SEARCH_MIN_LENGTH) return undefined;
    const requestId = (aiRequestRef.current += 1);
    const timer = window.setTimeout(() => {
      const candidatePool = allCandidates.map(({ id, label, hint }) => ({ id, label, hint }));
      AiApi.search(needle, candidatePool)
        .then(({ ids }) => {
          if (requestId !== aiRequestRef.current || !ids?.length) return;
          const byId = new Map(allCandidates.map((item) => [item.id, item]));
          const ranked = ids.map((id) => byId.get(id)).filter(Boolean).slice(0, 9);
          if (ranked.length) setAiResult({ query: needle, list: ranked });
        })
        .catch(() => {}); // a failed/unconfigured AI call just means we keep showing localItems
    }, AI_SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query, aiEnabled, allCandidates]);

  // Show the semantic ranking only while it still matches exactly what's currently typed — a
  // result that arrives after the person has kept typing is stale and gets ignored automatically.
  const items = (aiResult && aiResult.query === query.trim()) ? aiResult.list : localItems;

  useEffect(() => { setCursor(0); }, [query]);

  if (!open) return null;

  function go(item) {
    onClose();
    navigate(item.to);
  }

  function onKeyDown(event) {
    if (event.key === 'Escape') onClose();
    else if (event.key === 'ArrowDown') { event.preventDefault(); setCursor((value) => Math.min(value + 1, items.length - 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setCursor((value) => Math.max(value - 1, 0)); }
    else if (event.key === 'Enter' && items[cursor]) { event.preventDefault(); go(items[cursor]); }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-scrim palette-scrim"
          variants={scrimVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
        >
          <motion.div
            className="palette"
            role="dialog"
            aria-modal="true"
            aria-label="Quick search"
            onKeyDown={onKeyDown}
            variants={panelVariants}
            initial="initial"
            animate="animate"
            exit="exit"
          >
            <div className="palette-input">
              <Search size={17} />
              <input ref={inputRef} value={query} onChange={handleQueryChange} placeholder="Jump to a page, task or material…" aria-label="Search" />
              {aiResult?.query === query.trim() && query.trim() && (
                <span className="palette-ai-badge" title="Results reordered by the AI assistant based on what you typed">
                  <Sparkles size={12} /> Smart match
                </span>
              )}
              <kbd>Esc</kbd>
            </div>
            <motion.ul className="palette-list" role="listbox" style={{ filter: resultsFilter }}>
              <AnimatePresence initial={false} mode="popLayout">
                {items.map((item, index) => {
                  const Icon = item.icon;
                  return (
                    <motion.li
                      key={item.id}
                      layout
                      role="option"
                      aria-selected={index === cursor}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0, transition: { duration: 0.14 } }}
                      exit={{ opacity: 0, transition: { duration: 0.08 } }}
                      transition={{ layout: { duration: 0.16 } }}
                    >
                      <button type="button" className={index === cursor ? 'is-active' : ''} onMouseEnter={() => setCursor(index)} onClick={() => go(item)}>
                        {index === cursor && <motion.span className="palette-pill" layoutId="palette-pill" transition={springGlide} aria-hidden="true" />}
                        <Icon size={16} /><span>{item.label}</span><small>{item.hint}</small>
                        {index === cursor && <CornerDownLeft size={14} />}
                      </button>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
              {!items.length && <li className="palette-empty">Nothing matches “{query}”.</li>}
            </motion.ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
