import { FileDown, Upload } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import UserApi from '../../api/user.api.js';
import { downloadCsv, parseCsv } from '../../utils/format.js';

const COLUMNS = ['name', 'email', 'institutionalId', 'role', 'phone', 'className', 'academicYear', 'sectionName', 'rollNumber', 'guardianPhone', 'guardianEmail'];
const MAX_ROWS = 300;

export default function ImportUsersPage() {
  const [rows, setRows] = useState([]);
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function chooseFile(event) {
    const file = event.target.files?.[0];
    setResult(null);
    setError('');
    setRows([]);
    if (!file) return;
    setFileName(file.name);
    const table = parseCsv(await file.text());
    const header = (table[0] || []).map((cell) => cell.trim());
    const missing = ['name', 'email', 'institutionalId', 'role'].filter((column) => !header.includes(column));
    if (missing.length) {
      setError(`The first row must be a header that includes: ${missing.join(', ')}.`);
      return;
    }
    const parsed = table.slice(1).map((cells) => Object.fromEntries(header.filter((column) => COLUMNS.includes(column)).map((column) => [column, (cells[header.indexOf(column)] || '').trim()])));
    if (parsed.length > MAX_ROWS) {
      setError(`Import at most ${MAX_ROWS} accounts at a time. This file has ${parsed.length}.`);
      return;
    }
    setRows(parsed);
  }

  async function runImport() {
    setBusy(true);
    setError('');
    try {
      setResult(await UserApi.importAccounts(rows));
      setRows([]);
    } catch (importError) {
      setError(importError.message);
    } finally {
      setBusy(false);
    }
  }

  function downloadCredentials() {
    downloadCsv('new-accounts.csv', [
      ['name', 'email', 'role', 'temporary password', 'login code'],
      ...result.created.map((row) => [row.name, row.email, row.role, row.temporaryPassword, row.loginCode]),
    ]);
  }

  function downloadTemplate() {
    downloadCsv('accounts-template.csv', [
      COLUMNS,
      ['Tina Teacher', 'tina@example.com', 'TCH-001', 'TEACHER', '', '', '', '', '', '', ''],
      ['Sam Student', 'sam@example.com', 'STU-001', 'STUDENT', '', 'Class 5', '2026', 'SEC-A', '7', '01700000000', 'parent@example.com'],
    ]);
  }

  return (
    <section className="dashboard-page">
      <div className="welcome-row">
        <div>
          <div className="page-kicker">USERS</div>
          <h1>Import accounts</h1>
          <p className="welcome-subtitle">Create many teacher, assistant and student accounts from a spreadsheet saved as CSV.</p>
        </div>
        <Link className="button button-secondary" to="/app/users">Back to users</Link>
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="user-create-form">
        <p>Columns: <code>{COLUMNS.join(', ')}</code>. Roles: TEACHER, CLASS_TEACHER, ASSISTANT, STUDENT. Students are placed using className, academicYear and sectionName exactly as they appear under Classes. Administrator and principal accounts are created one at a time.</p>
        <div className="button-row">
          <button type="button" className="button button-secondary" onClick={downloadTemplate}><FileDown size={16} /> Download template</button>
          <label className="button button-primary"><Upload size={16} /> Choose CSV file<input type="file" accept=".csv,text/csv" hidden onChange={chooseFile} /></label>
        </div>
        {fileName && rows.length > 0 && <p role="status">{rows.length} accounts found in {fileName}. Check the first few, then import.</p>}
        {rows.length > 0 && (
          <>
            <table className="data-table"><thead><tr>{['name', 'email', 'institutionalId', 'role'].map((column) => <th key={column}>{column}</th>)}</tr></thead>
              <tbody>{rows.slice(0, 5).map((row, index) => <tr key={index}><td>{row.name}</td><td>{row.email}</td><td>{row.institutionalId}</td><td>{row.role}</td></tr>)}</tbody></table>
            <button type="button" className="button button-primary" disabled={busy} onClick={runImport}>{busy ? 'Importing…' : `Import ${rows.length} accounts`}</button>
          </>
        )}
      </div>
      {result && (
        <div className="user-create-form" role="status">
          <h2>{result.created.length} created, {result.failed.length} skipped</h2>
          {result.created.length > 0 && (
            <>
              <p><strong>Download the passwords now.</strong> They are shown only once and are not stored in readable form. Ask each person to change their password after signing in.</p>
              <button type="button" className="button button-primary" onClick={downloadCredentials}><FileDown size={16} /> Download new account details</button>
            </>
          )}
          {result.failed.length > 0 && (
            <table className="data-table"><thead><tr><th>Line</th><th>Email</th><th>Problem</th></tr></thead>
              <tbody>{result.failed.map((row) => <tr key={row.line}><td>{row.line}</td><td>{row.email}</td><td>{row.error}</td></tr>)}</tbody></table>
          )}
        </div>
      )}
    </section>
  );
}
