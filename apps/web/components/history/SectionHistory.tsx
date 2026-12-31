'use client';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum, fmtTime } from '../../lib/format';
import { sectionOf } from '../../lib/navigation';
import { Facts, Field, LoadError, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, Tools } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import { Change, ChangeTable } from '../setup/AccountsWorkspace';
import Shell from '../Shell';
import { Alert, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';

type Import = { id: string; at: string; name: string; part: string; file: string; by: string; takenBackAt: string | null; takenBackBy: string | null; reason: string | null; back: number | null; kept: string[]; can: boolean };
const STATE: StatusMap = { SAVED: ['Saved', 'green'], BACK: ['Taken back', null] }, stateOf = (r: Import) => (r.takenBackAt ? 'BACK' : 'SAVED');
const rows = (n: number) => `${fmtNum(n)} ${n === 1 ? 'row' : 'rows'}`;

export default function SectionHistory() { return <Shell title="Change history"><ToastProvider><Suspense fallback={<SkeletonTable rows={8} />}><Page /></Suspense></ToastProvider></Shell>; }

/** What was corrected in a section, and its Excel imports. The section stands in the address. */
function Page() {
  const id = useSearchParams().get('view') || '', { show } = useToast(), [from, setFrom] = useState(todayDhaka(-30)), [to, setTo] = useState(todayDhaka()), [tab, setTab] = useState<'CHANGES' | 'IMPORTS'>('CHANGES'), [round, setRound] = useState(0);
  const [data, setData] = useState<{ changes: Change[]; imports: Import[] } | null>(null), [error, setError] = useState(''), [open, setOpen] = useState<Import | null>(null);
  useEffect(() => { let on = true; api(`/history/${encodeURIComponent(id)}?from=${from}&to=${to}`).then((r) => { if (on) { setData(r); setError(''); } }).catch((e) => { if (on) setError(e.message); }); return () => { on = false; }; }, [id, from, to, round]);
  const columns = useMemo<GridColumn<Import>[]>(() => [
    { key: 'at', header: 'Time', width: 150, value: (r) => fmtTime(r.at) }, { key: 'name', header: 'Report', width: 190, value: (r) => r.name }, { key: 'file', header: 'File', width: 320, value: (r) => r.file }, { key: 'by', header: 'User', width: 160, value: (r) => r.by },
    { key: 'state', header: 'Status', width: 120, value: (r) => statusText(STATE, stateOf(r)), render: (r) => <Status map={STATE} value={stateOf(r)} /> }, { key: 'backBy', header: 'Taken back by', width: 160, value: (r) => r.takenBackBy || '' }, { key: 'reason', header: 'Reason', width: 240, value: (r) => r.reason || '' }, { key: 'kept', header: 'Kept', width: 200, value: (r) => r.kept.join(', ') },
  ], []);
  if (!sectionOf(`/modules/history?view=${id}`)) return <Alert tone="danger">Open the history from the page of a section</Alert>;
  if (!data) return error ? <LoadError error={error} retry={() => setRound((n) => n + 1)} /> : <SkeletonTable rows={8} />;
  const imports = tab === 'IMPORTS' && data.imports.length > 0;
  return (
    <div className="fl-page">
      <LoadError error={error} retry={() => setRound((n) => n + 1)} />
      {data.imports.length > 0 && <Tools><Tabs value={tab} onChange={setTab} items={[['CHANGES', 'Changes', data.changes.length], ['IMPORTS', 'Excel imports', data.imports.length]]} /></Tools>}
      {imports ? <DataGrid storageKey="history-imports" exportName="excel-imports" rows={data.imports} columns={columns} rowKey={(r) => r.id} onRowClick={setOpen} emptyText="No imports yet" />
        : <ChangeTable jobs name={`history-${id}`} rows={data.changes} empty="No changes in this period"
          toolbar={<span className="fl-bar" style={{ display: 'inline-flex', gap: 6 }}><Text type="date" aria-label="From" value={from} max={to} onText={(v) => v && setFrom(v)} /><Text type="date" aria-label="To" value={to} min={from} onText={(v) => v && setTo(v)} /></span>} />}
      {open && <ImportPanel run={open} onClose={() => setOpen(null)} onDone={(t) => { show(t); setOpen(null); setRound((n) => n + 1); }} />}
    </div>
  );
}

function ImportPanel({ run: r, onClose, onDone }: { run: Import; onClose: () => void; onDone: (text: string) => void }) {
  const [reason, setReason] = useState('');
  return (
    <SidePanel title={r.name} onClose={onClose} tone="danger" saveLabel="Take back" disabled={!reason.trim()} onSave={r.can ? async () => { const x: { back: number; kept: string[] } = await post(`/history/imports/${r.id}/take-back`, { reason: reason.trim() }); onDone(`${rows(x.back)} put back${x.kept.length ? `, ${fmtNum(x.kept.length)} kept` : ''}`); } : undefined}>
      <div className="fl-job fl-wide"><span><b>{r.file}</b><br />{fmtTime(r.at)} · {r.by}</span><Status map={STATE} value={stateOf(r)} /></div>
      {r.takenBackAt && <Facts rows={[['Taken back', [fmtDate(r.takenBackAt), r.takenBackBy].filter(Boolean).join(', ')], ['Reason', r.reason || ''], ['Rows put back', fmtNum(r.back || 0)]]} />}
      {r.kept.length > 0 && <div className="fl-wide"><Alert tone="info">{`Kept, because work was done on them: ${r.kept.slice(0, 30).join(', ')}${r.kept.length > 30 ? ` and ${r.kept.length - 30} more` : ''}`}</Alert></div>}
      {r.can && <Field label="Reason" wide><Text required maxLength={300} value={reason} onText={setReason} /></Field>}
    </SidePanel>
  );
}
