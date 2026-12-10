import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { DURATION, EASE_IN } from '../../lib/motion.js';

/**
 * A custom dropdown standing in for the browser's native <select> wherever we want it to actually
 * match the rest of the UI (a consistent squircle shape, the app's own motion language) instead of
 * whatever rounded-rect-or-pill-or-plain-rectangle a given OS/browser happens to draw natively, with
 * no way to animate its open/close at all. `id` goes on the trigger button (the thing a <label
 * htmlFor> should point focus to), options is [{ value, label }], onChange receives the raw value.
 */
export default function SquircleSelect({
  id, value, onChange, options, placeholder = 'Select…', ariaLabel, disabled, className = '',
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const selected = options.find((option) => option.value === value);

  useEffect(() => {
    if (!open) return undefined;
    function onDocPointerDown(event) {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    }
    function onKeyDown(event) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  function choose(nextValue) {
    onChange(nextValue);
    setOpen(false);
  }

  return (
    <div className={`squircle-select ${className}`} ref={rootRef}>
      <button
        type="button"
        id={id}
        className={`squircle-select-trigger ${disabled ? 'squircle-select-trigger-disabled' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => setOpen((isOpen) => !isOpen)}
      >
        <span className={selected ? 'squircle-select-value' : 'squircle-select-placeholder'}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown size={15} className={`squircle-select-chevron ${open ? 'squircle-select-chevron-open' : ''}`} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul
            className="squircle-select-panel"
            role="listbox"
            initial={{ opacity: 0, scale: 0.96, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -4 }}
            transition={{ duration: DURATION.base, ease: EASE_IN }}
          >
            {options.map((option, optionIndex) => (
              <motion.li
                key={option.value}
                role="option"
                aria-selected={option.value === value}
                className={`squircle-select-option ${option.value === value ? 'squircle-select-option-active' : ''}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, ease: EASE_IN, delay: optionIndex * 0.025 }}
                onClick={() => choose(option.value)}
              >
                <span>{option.label}</span>
                {option.value === value && <Check size={14} />}
              </motion.li>
            ))}
            {!options.length && <li className="squircle-select-empty">Nothing to choose from yet</li>}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
