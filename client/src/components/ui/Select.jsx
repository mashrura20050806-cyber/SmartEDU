import { forwardRef, useId } from 'react';

/** A labelled native select. `options` is [{ value, label }]; plain strings are accepted too. */
const Select = forwardRef(function Select({
  label, options = [], hint, className = '', id, ...rest
}, ref) {
  const generated = useId();
  const selectId = id || generated;
  return (
    <div className={`ui-field ${className}`.trim()}>
      {label && <label className="ui-label" htmlFor={selectId}>{label}</label>}
      <select ref={ref} id={selectId} className="ui-control" aria-describedby={hint ? `${selectId}-hint` : undefined} {...rest}>
        {options.map((option) => {
          const { value, label: text } = typeof option === 'string' ? { value: option, label: option } : option;
          return <option key={value} value={value}>{text}</option>;
        })}
      </select>
      {hint && <small id={`${selectId}-hint`} className="ui-hint">{hint}</small>}
    </div>
  );
});

export default Select;
