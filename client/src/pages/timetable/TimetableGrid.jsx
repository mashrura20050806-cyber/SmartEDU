import { shiftDate } from '../../utils/format.js';

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Which weekdays to show: always Sunday to Thursday, plus Friday/Saturday only when a lesson falls there. */
export function visibleDays(lessons) {
  const used = new Set(lessons.map((lesson) => lesson.dayOfWeek));
  return [0, 1, 2, 3, 4, 5, 6].filter((day) => day <= 4 || used.has(day));
}

const timeRange = (period) => `${period.startTime}–${period.endTime}`;

/**
 * Days across, periods down. `cell(dayOfWeek, periodNumber)` returns the content for a lesson slot (or null).
 * Break periods are drawn as a full-width row.
 */
export default function TimetableGrid({ periods, days, weekStart, cell, today }) {
  if (!periods.length) return <p className="empty-state">The school has not set up its periods yet.</p>;
  return (
    <div className="table-wrap">
      <table className="data-table timetable-grid">
        <thead>
          <tr>
            <th scope="col">Period</th>
            {days.map((day) => {
              const date = weekStart ? shiftDate(weekStart, day) : null;
              return (
                <th scope="col" key={day} className={date && date === today ? 'is-today' : ''}>
                  {DAY_NAMES[day]}{date && <small>{date.slice(5)}</small>}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {periods.map((period) => (
            <tr key={period.number} className={period.isBreak ? 'timetable-break' : ''}>
              <th scope="row">{period.label || (period.isBreak ? 'Break' : `Period ${period.number}`)}<small>{timeRange(period)}</small></th>
              {period.isBreak
                ? <td colSpan={days.length}>{period.label || 'Break'}</td>
                : days.map((day) => <td key={day}>{cell(day, period.number)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
