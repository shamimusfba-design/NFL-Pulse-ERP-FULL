'use client';
import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { fmtNum } from '../../lib/format';
import { Alert, Button } from '../ui';
import { PROCESS, Process, sheetToEntries, TEMPLATE_COLUMNS } from './floor';

/** Excel import: every row is checked by the server first; Save is possible only when all rows are correct. */
export function ImportPanel({ processes, onClose, onSaved }: { processes: Process[]; onClose: () => void; onSaved: (text: string) => void }) {
  useEffect(() => { const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc); }, [onClose]);
  const [process, setProcess] = useState<Process>(processes[0]);
  const [entries, setEntries] = useState<Record<string, any>[]>([]);
  const [check, setCheck] = useState<{ valid: number; errors: string[]; warnings: string[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const send = (rows: Record<string, any>[], dryRun: boolean) => api('/production/entries', { method: 'POST', body: JSON.stringify({ entries: rows, dryRun }) });

  async function run(work: () => Promise<void>) {
    setBusy(true); setError('');
    try { await work(); } catch (e: any) { setError(e.message || 'Could not read the file'); } finally { setBusy(false); }
  }
  const pick = (file?: File) => file && run(async () => {
    setCheck(null); setEntries([]);
    const XLSX = await import('xlsx');
    const book = XLSX.read(await file.arrayBuffer(), { cellDates: true });
    const rows = sheetToEntries(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, raw: true }) as unknown[][], process);
    if (!rows.length) throw new Error('The sheet has no rows');
    if (rows.length > 1000) throw new Error('One file can have up to 1,000 rows');
    setEntries(rows);
    setCheck(await send(rows, true));
  });
  const template = async () => {
    const XLSX = await import('xlsx');
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([TEMPLATE_COLUMNS(process)]), PROCESS[process].label);
    XLSX.writeFile(book, `${PROCESS[process].label.toLowerCase().replace(/\s+/g, '-')}.xlsx`);
  };

  return (
    <div className="fl-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fl-panel" role="dialog" aria-modal="true" aria-label="Import from Excel">
        <header><h2>Import from Excel</h2><Button variant="quiet" size="sm" aria-label="Close" onClick={onClose}>✕</Button></header>
        <div className="body">
          <label className="fl-f">Type<select className="fl-input" value={process} onChange={(e) => { setProcess(e.target.value as Process); setCheck(null); setEntries([]); }}>{processes.map((p) => <option key={p} value={p}>{PROCESS[p].label}</option>)}</select></label>
          <div className="fl-f">Blank sheet<Button onClick={template}>Download</Button></div>
          <label className="fl-f fl-wide">File<input key={process} className="fl-input" type="file" accept=".xlsx,.xls,.csv" onChange={(e) => pick(e.target.files?.[0])} /></label>
          {busy && <div className="fl-wide">Checking…</div>}
          {error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
          {check && <div className="fl-wide" style={{ display: 'grid', gap: 8 }}>
            <Alert tone={check.errors.length ? 'warn' : 'info'}>{fmtNum(check.valid)} of {fmtNum(entries.length)} rows are correct</Alert>
            {check.errors.slice(0, 50).map((x) => <div key={x} style={{ fontSize: 13, color: 'var(--nos-balance)' }}>{x}</div>)}
            {check.warnings.slice(0, 50).map((x) => <div key={x} style={{ fontSize: 13, color: 'var(--nos-mid)' }}>{x}</div>)}
          </div>}
        </div>
        <footer><Button onClick={onClose}>Close</Button><Button variant="primary" disabled={busy || !check || check.errors.length > 0} onClick={() => run(async () => { const r = await send(entries, false); onSaved(`${fmtNum(r.saved)} rows saved`); onClose(); })}>Save {check ? fmtNum(check.valid) : ''} rows</Button></footer>
      </div>
    </div>
  );
}
