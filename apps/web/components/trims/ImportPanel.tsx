'use client';
import React, { useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { Alert, Badge, Button } from '../ui';
import { fmtDate, fmtNum } from '../../lib/format';
import { allocateJobs, importPreview, mergeJobs, tidyStore, withBoardLayout, type StoreData } from '../../lib/trims-store';
import { applyChecklists, parseChecklists, type ChecklistFile } from '../../lib/trims-checklist';
import { combineWorkbooks, openWorkbook, parseTrimsWorkbook, type TrimsWorkbookParseResult } from '../../lib/trims-workbook-parser';
import ChecklistReview, { useOrderFacts, usePlan, type Picks } from './ChecklistReview';
import { api } from '../../lib/api';
import { lastImport, takeBackImport } from '../../lib/trims-correct';
import { AskReason, SidePanel, countText, me, type ViewProps } from './shared';

const NO_LISTS: ChecklistFile = { lists: [], noJob: [] };

/** Reads the workbook, shows what will change, and only then writes. A workbook never deletes store data; a backup replaces it. */
export default function ImportPanel({ data, today, update, notify, onClose }: { data: StoreData; today: string; update: ViewProps['update']; notify: ViewProps['notify']; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ name: string; result: TrimsWorkbookParseResult } | null>(null);
  const [backup, setBackup] = useState<{ name: string; data: StoreData } | null>(null);
  const [checks, setChecks] = useState<(ChecklistFile & { name: string; others: string[] }) | null>(null);
  const [picks, setPicks] = useState<Picks>(new Map());
  const facts = useOrderFacts(checks !== null);
  const rows = usePlan(data.jobs, (checks ?? NO_LISTS).lists, facts, picks, today);
  const chosen = rows.filter((r) => r.picked);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const preview = useMemo(() => (state ? importPreview(data.jobs, state.result.jobs) : null), [state, data.jobs]);

  const read = async (list?: FileList | null) => {
    const files = [...(list ?? [])];
    if (files.length === 0) return;
    setBusy(true); setError(''); setState(null); setBackup(null); setChecks(null); setPicks(new Map());
    try {
      const file = files[0];
      if (files.length === 1 && /\.json$/i.test(file.name)) {
        const saved = JSON.parse(await file.text()) as StoreData;
        if (![saved.jobs, saved.racks, saved.gatePasses, saved.movements].every(Array.isArray)) throw new Error('not a backup');
        setBackup({ name: file.name, data: tidyStore(withBoardLayout(saved)) });
        return;
      }
      const books = await Promise.all(files.map(openWorkbook)), found = books.map((b) => parseChecklists(b.wb, b.utils));
      if (found.some((f) => f.lists.length > 0)) {
        const isList = (i: number) => found[i].lists.length + found[i].noJob.length > 0;
        setChecks({ name: files.filter((_, i) => isList(i)).map((f) => f.name).join(', '), others: files.filter((_, i) => !isList(i)).map((f) => f.name), lists: found.flatMap((f) => f.lists), noJob: found.flatMap((f) => f.noJob) });
        return;
      }
      if (found.some((f) => f.noJob.length > 0)) { setError('This checklist has no job number. Write it in the Job No. column and choose the file again.'); return; }
      const result = combineWorkbooks(books.map((b) => parseTrimsWorkbook(b.wb, b.utils)));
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
    if (checks) {
      const lists = chosen.map((r) => r.change.list);
      setBusy(true);
      const saved = await update((d) => ({ ...d, jobs: allocateJobs(applyChecklists(d.jobs, lists, today, facts), d.racks, d.places) }), 'CHANGE', { file: checks.name });
      setBusy(false);
      if (saved) { notify(`${countText(lists.length, 'checklist')} imported`); onClose(); }
      return;
    }
    if (!state) return;
    setBusy(true);
    const ok = await update((d) => ({ ...d, jobs: allocateJobs(mergeJobs(d.jobs, state.result.jobs), d.racks, d.places) }), 'IMPORT', { file: state.name });
    setBusy(false);
    if (ok) { notify(`${fmtNum(state.result.jobs.length)} jobs imported`); onClose(); }
  };

  return (
    <SidePanel title="Import Excel" wide={checks !== null} subtitle={state?.name ?? checks?.name ?? backup?.name} onClose={onClose} footer={<>{checks && <span>{countText(chosen.length, 'job')}, {countText(chosen.reduce((n, r) => n + r.change.added.length, 0), 'new item')}</span>}<span className="spacer" /><Button onClick={onClose}>Cancel</Button><Button variant={backup ? 'danger' : 'primary'} disabled={!(state || backup || chosen.length > 0) || busy} onClick={save}>{backup ? 'Replace with backup' : 'Import'}</Button></>}>
      <button type="button" className={`ts-drop ${over ? 'is-over' : ''} ${checks ? 'is-small' : ''}`} disabled={busy} onClick={() => input.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void read(e.dataTransfer.files); }}>
        <Upload size={22} />{busy ? 'Reading…' : state || checks ? 'Choose other files' : 'Choose or drop files'}
      </button>
      <input ref={input} type="file" multiple hidden accept=".xlsx,.xls,.csv,.json" onChange={(e) => void read(e.target.files)} />
      {!state && !checks && !backup && <Imports data={data} update={update} notify={notify} />}
      {error && <Alert tone="danger">{error}</Alert>}
      {backup && <Alert tone="warn">Replaces all present data with {fmtNum(backup.data.jobs.length)} jobs and {fmtNum(backup.data.movements.length)} stock movements.</Alert>}
      {checks && checks.others.length > 0 && <Alert tone="warn">{`Not a checklist, import it apart: ${checks.others.join(', ')}`}</Alert>}
      {checks && <ChecklistReview rows={rows} noJob={checks.noJob} setPicks={setPicks} />}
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

/** The imports so far. The newest one can be taken back as a whole; what was worked on since stays and is named. */
function Imports({ data, update, notify }: { data: StoreData } & Pick<ViewProps, 'update' | 'notify'>) {
  const [asking, setAsking] = useState(false), [busy, setBusy] = useState(false), last = lastImport(data), list = data.imports ?? [];
  if (list.length === 0) return null;
  // Without a server (ids with I-) only the last imports keep the jobs from before them.
  const takeBack = async (reason: string) => {
    if (!last) return;
    setBusy(true);
    try {
      const jobs = last.jobs ?? (await api(`/trims/imports/${encodeURIComponent(last.id)}`)).jobs;
      let kept = 0;
      const ok = await update((d) => { const next = takeBackImport(d, last.id, jobs, reason, me().name || undefined); kept = next.imports?.find((i) => i.id === last.id)?.kept?.length ?? 0; return next; }, 'IMPORT');
      if (ok) { notify(kept > 0 ? `Import taken back, ${countText(kept, 'item')} kept` : 'Import taken back'); setAsking(false); }
    } catch (e) { notify((e as Error).message, 'err'); } finally { setBusy(false); }
  };
  return (
    <>
      <h3>Imports</h3>
      <ul className="ts-moves">
        {list.map((i) => (
          <li key={i.id} className={i.takenBackAt ? 'is-off' : ''}>
            <span>{i.file}<small>{[fmtDate(i.at), i.by, `${fmtNum(i.newJobs)} new, ${fmtNum(i.changedJobs)} changed`].filter(Boolean).join(' · ')}</small>
              {i.takenBackAt && <small>{[fmtDate(i.takenBackAt), i.takenBackBy, i.reason].filter(Boolean).join(' · ')}</small>}
              {i.kept && i.kept.length > 0 && <small className="is-mid">Kept: {i.kept.slice(0, 20).join(', ')}{i.kept.length > 20 && ` and ${i.kept.length - 20} more`}</small>}</span>
            {i.takenBackAt ? <Badge tone="balance">Taken back</Badge> : i === last && (i.jobs || !i.id.startsWith('I-')) && !asking && <Button size="sm" onClick={() => setAsking(true)}>Take back</Button>}
          </li>
        ))}
      </ul>
      {asking && last && <AskReason action="Take back" busy={busy} onDone={takeBack} onClose={() => setAsking(false)} />}
    </>
  );
}
