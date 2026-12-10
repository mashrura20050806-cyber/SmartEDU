import { Search } from 'lucide-react';

const KINDS = [['', 'All'], ['TASK', 'Tasks'], ['MATERIAL', 'Materials']];
const STATES = [['all', 'Everything'], ['assigned', 'To do'], ['missing', 'Missing'], ['done', 'Done']];

/** Search box, type tabs, (for students) status tabs and sort order for the Files & tasks page. */
export default function FileFilterBar({ search, onSearchChange, view, onViewChange, isStudent }) {
  return (
    <div className="toolbar">
      <div className="search-box"><Search size={15} /><input value={search} onChange={(event) => onSearchChange(event.target.value)} placeholder="Search tasks and materials" aria-label="Search" /></div>
      <div className="filter-tabs" role="tablist" aria-label="Type">
        {KINDS.map(([value, label]) => (
          <button type="button" role="tab" key={label} aria-selected={view.kind === value} className={view.kind === value ? 'is-active' : ''} onClick={() => onViewChange({ ...view, kind: value })}>{label}</button>
        ))}
      </div>
      {isStudent && (
        <div className="filter-tabs" role="tablist" aria-label="Status">
          {STATES.map(([value, label]) => (
            <button type="button" role="tab" key={value} aria-selected={view.state === value} className={view.state === value ? 'is-active' : ''} onClick={() => onViewChange({ ...view, state: value })}>{label}</button>
          ))}
        </div>
      )}
      <select className="toolbar-select" aria-label="Sort" value={view.sort} onChange={(event) => onViewChange({ ...view, sort: event.target.value })}>
        <option value="new">Newest first</option>
        <option value="due">Due date</option>
      </select>
    </div>
  );
}
