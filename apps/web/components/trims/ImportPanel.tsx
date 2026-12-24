'use client';
import React, { useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { Alert, Button } from '../ui';
import { fmtNum } from '../../lib/format';
import { allocateJobs, importPreview, mergeJobs, tidyStore, withBoardLayout, type StoreData } from '../../lib/trims-store';
import { combineWorkbooks, parseTrimsFile, type TrimsWorkbookParseResult } from '../../lib/trims-workbook-parser';
import { SidePanel, type ViewProps } from './shared';

/** Reads the workbook, shows what will change, and only then writes. A workbook never deletes store data; a backup replaces it. */
export default function ImportPanel({ data, update, notify, onClose }: { data: StoreData; update: ViewProps['update']; notify: ViewProps['notify']; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ name: string; result: TrimsWorkbookParseResult } | null>(null);
  const [backup, setBackup] = useState<{ name: string; data: StoreData } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const preview = useMemo(() => (state ? importPreview(data.jobs, state.result.jobs) : null), [state, data.jobs]);

  const read = async (list?: FileList | null) => {
    const files = [...(list ?? [])];
    if (files.length === 0) return;
    setBusy(true); setError(''); setState(null); setBackup(null);
    try {
      const file = files[0];
      if (files.length === 1 && /\.json$/i.test(file.name)) {
        const saved = JSON.parse(await file.text()) as StoreData;
        if (![saved.jobs, saved.racks, saved.gatePasses, saved.movements].every(Array.isArray)) throw new Error('not a backup');
        setBackup({ name: file.name, data: tidyStore(withBoardLayout(saved)) });
        return;
      }
      const result = combineWorkbooks(await Promise.all(files.map(parseTrimsFile)));
      if (result.jobs.length === 0) setError('No Job No and Item columns found in this file.');
      else setState({ name: files.map((f) => f.name).join(', '), result });
    } catch {
      setError('This file could not be read. Use .xlsx, .xls, .csv or a Trims Store backup.');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  const save = async () => {
    if (backup) {
      setBusy(true);
      const restored = await update(() => backup.data, 'RESTORE');
      setBusy(false);
      if (restored) { notify('Backup restored'); onClose(); }
      return;
    }
    if (!state) return;
    setBusy(true);
    const ok = await update((d) => ({ ...d, jobs: allocateJobs(mergeJobs(d.jobs, state.result.jobs), d.racks) }), 'IMPORT');
    setBusy(false);
    if (ok) { notify(`${fmtNum(state.result.jobs.length)} jobs imported`); onClose(); }
  };

  return (
    <SidePanel title="Import Excel" subtitle={state?.name ?? backup?.name} onClose={onClose} footer={<><span className="spacer" /><Button onClick={onClose}>Cancel</Button><Button variant={backup ? 'danger' : 'primary'} disabled={!(state || backup) || busy} onClick={save}>{backup ? 'Replace with backup' : 'Import'}</Button></>}>
      <button type="button" className={`ts-drop ${over ? 'is-over' : ''}`} disabled={busy} onClick={() => input.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void read(e.dataTransfer.files); }}>
        <Upload size={22} />{busy ? 'Reading…' : state ? 'Choose other files' : 'Choose or drop files'}
      </button>
      <input ref={input} type="file" multiple hidden accept=".xlsx,.xls,.csv,.json" onChange={(e) => void read(e.target.files)} />
      {error && <Alert tone="danger">{error}</Alert>}
      {backup && <Alert tone="warn">Replaces all present data with {fmtNum(backup.data.jobs.length)} jobs and {fmtNum(backup.data.movements.length)} stock movements.</Alert>}
      {preview && (
        <ul className="ts-preview">
          <li><span>New jobs</span><b className="is-done">{fmtNum(preview.newJobs)}</b></li>
          <li><span>Jobs updated</span><b>{fmtNum(preview.updatedJobs)}</b></li>
          {preview.lower > 0 && <li><span>Received quantity goes down</span><b className="is-balance">{fmtNum(preview.lower)}</b></li>}
          <li><span>Items</span><b>{fmtNum(preview.items)}</b></li>
          <li><span>Items without order quantity</span><b className={preview.noQty ? 'is-mid' : ''}>{fmtNum(preview.noQty)}</b></li>
          <li><span>Items received above order</span><b className={preview.overReceived ? 'is-mid' : ''}>{fmtNum(preview.overReceived)}</b></li>
          <li><span>Jobs without ship date</span><b className={preview.noShipDate ? 'is-mid' : ''}>{fmtNum(preview.noShipDate)}</b></li>
        </ul>
      )}
    </SidePanel>
  );
}
