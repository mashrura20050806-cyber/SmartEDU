/**
 * A simple accessible table. `columns` is [{ key, header, render?(row), align?, className? }];
 * a column without `render` prints row[key]. Reuses the app's .user-table styling.
 */
export default function DataTable({
  columns, rows, getRowKey = (row) => row.id, caption, emptyMessage = 'Nothing to show yet.',
}) {
  return (
    <div className="user-table-wrap">
      <table className="user-table">
        {caption && <caption className="visually-hidden">{caption}</caption>}
        <thead>
          <tr>{columns.map((column) => <th key={column.key} scope="col" style={{ textAlign: column.align }}>{column.header}</th>)}</tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr><td colSpan={columns.length} className="table-empty">{emptyMessage}</td></tr>
          )}
          {rows.map((row) => (
            <tr key={getRowKey(row)}>
              {columns.map((column) => (
                <td key={column.key} className={column.className} style={{ textAlign: column.align }}>
                  {column.render ? column.render(row) : row[column.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
