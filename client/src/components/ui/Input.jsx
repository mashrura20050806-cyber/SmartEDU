import { forwardRef, useId } from 'react';

/** A labelled text input (or textarea when `multiline`) with optional help text and an error message. */
const Input = forwardRef(function Input({
  label, hint, error, multiline = false, rows = 4, className = '', id, ...rest
}, ref) {
  const generated = useId();
  const inputId = id || generated;
  const describedBy = [hint && `${inputId}-hint`, error && `${inputId}-error`].filter(Boolean).join(' ') || undefined;
  const Control = multiline ? 'textarea' : 'input';
  return (
    <div className={`ui-field ${className}`.trim()}>
      {label && <label className="ui-label" htmlFor={inputId}>{label}</label>}
      <Control
        ref={ref}
        id={inputId}
        className="ui-control"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...(multiline ? { rows } : {})}
        {...rest}
      />
      {hint && <small id={`${inputId}-hint`} className="ui-hint">{hint}</small>}
      {error && <small id={`${inputId}-error`} className="ui-error" role="alert">{error}</small>}
    </div>
  );
});

export default Input;
