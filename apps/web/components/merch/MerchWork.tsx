'use client';
import { Check } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import React, { useMemo, useState } from 'react';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import { Quick } from '../../lib/quick';
import { pictureColumn } from '../sample/ItemPicture';
import { Cell, TrackRow, TrackTask } from '../../lib/tracking';
import { LoadError, useLists } from '../fabric/kit';
import { ReqPanel } from '../fabric/YarnWorkspace';
import { TnaPopup } from '../planning/TnaPopup';
import Shell from '../Shell';
import { Badge, Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { JobWorkflowPanel } from '../workflow/JobWorkflowPanel';
import { jobText } from './parts';

type Data = { today: string; canTick: boolean; tasks: TrackTask[]; rows: TrackRow[]; /** styles without a job, for the yarn requisition */ early?: TrackRow[] };
type View = { title: string; /** the tasks shown, the main one first in `main` */ tasks: string[]; main: string; /** the approval of the paper */ ok: string; todo: string; empty: string };
/** One list for each main paper of a merchandiser: the jobs, how the paper stands, and the work before and after it. */
const VIEWS: Record<string, View> = {
  fabric: { title: 'Fabric Order', tasks: ['yarnReq', 'cad', 'fabric', 'sheetOk'], main: 'fabric', ok: 'sheetOk', todo: 'Sheet to make', empty: 'No job needs a fabric order sheet' },
  // Also the styles without a job where an order is expected: their requisition is an estimate for the supply chain.
  yarn: { title: 'Yarn Requisition', tasks: ['yarnReq', 'cad', 'fabric'], main: 'yarnReq', ok: '', todo: 'Requisition to send', empty: 'No job needs a yarn requisition' },
  // The time and action plan itself: for every step the planned day and the real one.
  ta: { title: 'T&A', tasks: ['cad', 'ie', 'thread', 'lace'], main: 'ta', ok: 'planOk', todo: 'T&A to make', empty: 'No job here' },
};
export const viewOf = (v: string | null) => (v && VIEWS[v] ? v : 'fabric');
const WORD: Record<Cell[0], string> = { done: 'Done', late: 'Pending', run: 'Pending', plan: 'Pending', na: 'Not needed' };

export default function MerchWork() { const view = viewOf(useSearchParams().get('view')); return <Shell title={VIEWS[view].title}><ToastProvider><Work key={view} view={view} /></ToastProvider></Shell>; }

function Work({ view }: { view: string }) {
  const { show: toast } = useToast(), v = VIEWS[view], { data, ready, error, load } = useLists({ t: '/merch/tracking', ...(view === 'yarn' ? { counts: '/yarn/counts' } : {}) });
  const d: Data | undefined = data.t?.tasks ? data.t : undefined, [open, setOpen] = useState<TrackRow | null>(null), [ta, setTa] = useState<string | null>(null), [req, setReq] = useState<TrackRow | null>(null);
  const at = useMemo(() => new Map((d?.tasks || []).map((t, i) => [t.key, i])), [d]), cell = (r: TrackRow, key: string): Cell => (!r.styleId ? (key === v.main ? [r.yarnAsked ? 'done' : 'run', null, 0, null] : ['na', null, 0, null]) : r.cells[at.get(key)!]), main = (r: TrackRow) => cell(r, v.main)[0];
  const rows = useMemo(() => [...(d?.rows || []), ...(view === 'yarn' ? (d?.early || []).filter((r) => r.yarnDue || r.yarnAsked) : [])], [d, view]);
  // The steps of the T&A: everything from the file handover and the materials to the shipment.
  const steps = useMemo(() => (d?.tasks || []).map((t, i) => (t.stage >= 2 || t.key === 'file' ? i : -1)).filter((i) => i >= 0), [d]), planned = (r: TrackRow) => !!r.styleId && steps.some((i) => r.cells[i][4]);
  const taWord = (r: TrackRow) => (planned(r) ? 'Made' : main(r) === 'run' ? 'To make' : cell(r, 'planOk')[0] === 'run' ? 'With Planning' : main(r) === 'done' ? 'No dates' : 'Not due yet');
  // A paper is there or it is pending; the approval tick comes from Planning only.
  const paperWord = (r: TrackRow, key: string) => (key === v.ok && cell(r, key)[0] === 'run' ? 'With Planning' : key === v.ok && cell(r, key)[0] !== 'done' ? '' : WORD[cell(r, key)[0]]);
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  const columns: GridColumn<TrackRow>[] = [
    { key: 'buyer', header: 'Buyer', width: 110, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 115, value: (r) => (r.styleId ? jobText(r) : 'No job yet') }, { key: 'styleNo', header: 'Style', width: view === 'ta' ? 120 : 140, value: (r) => r.styleNo }, pictureColumn((r) => r), { key: 'item', header: 'Item', width: 190, hiddenByDefault: true, value: (r) => r.item || '' },
    { key: 'merchandiser', header: 'Merchandiser', width: 130, hiddenByDefault: view === 'ta', value: (r) => r.merchandiser || '' }, { key: 'qty', header: 'Order qty', width: 105, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty, render: (r) => fmtNum(r.qty) },
    { key: 'shipDate', header: 'CCD', width: 96, value: (r) => fmtDate(r.shipDate), order: (r) => r.shipDate || '9', render: (r) => <span className={r.shipDate && r.shipDate < d.today ? 'mj-bad' : undefined}>{fmtDate(r.shipDate)}</span> },
    ...v.tasks.map((key): GridColumn<TrackRow> => ({ key, header: d.tasks[at.get(key)!].name, width: 130, value: (r) => paperWord(r, key), render: (r) => <Paper word={paperWord(r, key)} /> })),
    ...(view === 'ta' ? [
      { key: 'taState', header: 'T&A', width: 110, value: (r: TrackRow) => taWord(r), render: (r: TrackRow) => (planned(r) ? <Button size="sm" aria-label={`T&A of ${jobText(r)}`} onClick={(e) => { e.stopPropagation(); setTa(r.styleId); }}>Open</Button> : <Badge tone={taWord(r) === 'To make' ? 'balance' : 'quiet'}>{taWord(r)}</Badge>) },
      { key: 'delay', header: 'Delayed step', width: 140, value: (r: TrackRow) => (r.hold >= 0 && steps.includes(r.hold) ? `${d.tasks[r.hold].name}, ${r.cells[r.hold][2]} d` : ''), order: (r: TrackRow) => (r.hold >= 0 && steps.includes(r.hold) ? -r.cells[r.hold][2] : 1), render: (r: TrackRow) => (r.hold >= 0 && steps.includes(r.hold) ? <span className="mj-bad">{d.tasks[r.hold].name}, {r.cells[r.hold][2]} d</span> : '') },
      ...steps.flatMap((i): GridColumn<TrackRow>[] => [
        { key: `${d.tasks[i].key}Plan`, header: 'Plan', band: d.tasks[i].name, width: 84, value: (r) => fmtDate(r.cells[i][4] || null), order: (r) => r.cells[i][4] || '9', render: (r) => (r.cells[i][0] === 'na' ? <span className="ot-plan">–</span> : fmtDay(r.cells[i][4] || null)) },
        { key: `${d.tasks[i].key}Actual`, header: 'Actual', band: d.tasks[i].name, width: 92, value: (r) => actualText(r.cells[i]), order: (r) => r.cells[i][5] || r.cells[i][1] || '9', render: (r) => <Actual c={r.cells[i]} /> },
      ]),
    ] : []),
  ];
  const taQuick: Quick<TrackRow>[] = [{ key: 'todo', label: 'T&A to make', tone: 'amber', test: (r) => taWord(r) === 'To make' }, { key: 'planning', label: 'With Planning', tone: 'blue', test: (r) => taWord(r) === 'With Planning' }, { key: 'delayed', label: 'Delayed', tone: 'red', test: (r) => r.hold >= 0 && steps.includes(r.hold) }, { key: 'made', label: 'T&A made', tone: 'green', test: planned }];
  const quick: Quick<TrackRow>[] = [{ key: 'todo', label: v.todo, tone: 'amber', test: (r) => main(r) === 'run' }, ...(v.ok ? [{ key: 'planning', label: 'With Planning', tone: 'blue' as const, test: (r: TrackRow) => cell(r, v.ok)[0] === 'run' }] : []), { key: 'waiting', label: view === 'yarn' ? 'No requisition yet' : 'CAD pending', tone: null, test: (r) => main(r) === 'plan' && (view === 'yarn' || cell(r, 'cad')[0] !== 'done') },
    // The reports of the factory bring jobs whose CAD is done and that name no sheet.
    ...(view === 'fabric' ? [{ key: 'none', label: 'No sheet recorded', tone: null, test: (r: TrackRow) => main(r) === 'plan' && cell(r, 'cad')[0] === 'done' }] : []), { key: 'done', label: 'Done', tone: 'green', test: (r) => main(r) === 'done' }, ...(view === 'yarn' ? [{ key: 'early', label: 'Estimate, no job yet', tone: 'blue' as const, test: (r: TrackRow) => !r.styleId }] : [])];
  const pick = (r: TrackRow) => { if (r.styleId && (view !== 'yarn' || main(r) === 'done' || !d.canTick)) return setOpen(r); if (main(r) !== 'done' && d.canTick) setReq(r); };
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <DataGrid storageKey={`merch-work-${view}`} exportName={v.title.toLowerCase().replace(/\W+/g, '-')} rows={rows} columns={columns} rowKey={(r) => r.id} frozenColumns={2} quick={view === 'ta' ? taQuick : quick} quickBase={view === 'ta' ? undefined : (r) => main(r) !== 'done'} emptyText={v.empty} onRowClick={view === 'ta' ? (r) => (planned(r) ? setTa(r.styleId) : setOpen(r)) : pick} />
      {open && !ta && <JobWorkflowPanel merch key={open.id} styleId={open.styleId!} onClose={() => setOpen(null)} onChanged={(t) => { toast(t); load(); }} />}
      {req && <ReqPanel key={req.id} counts={data.counts || []} job={{ jobNo: req.jobNo || undefined, ...(req.styleId ? { styleId: req.styleId } : { sampleId: req.id, basis: 'PROJECTED' }), buyer: req.buyer, style: req.styleNo, qty: req.qty }} onClose={() => setReq(null)} onDone={async (t) => { toast(t); setReq(null); await load(); }} />}
      {ta && <TnaPopup key={ta} styleId={ta} onClose={() => setTa(null)} />}
    </div>
  );
}

/** One paper of a job: a tick, Pending, or where it waits. */
const Paper = ({ word }: { word: string }) => (word === 'Done' ? <Check size={16} className="ot-done" aria-label="Done" /> : word === 'Pending' ? <Badge tone="balance">Pending</Badge> : word === 'With Planning' ? <Badge tone="info">With Planning</Badge> : <span className="ot-plan">{word === 'Not needed' ? '–' : ''}</span>);
const actualText = (c: Cell) => (c[0] === 'na' ? '' : c[0] === 'done' ? (c[5] ? fmtDate(c[5]) : 'Done') : c[0] === 'late' ? `Delayed ${c[2]} d` : c[0] === 'run' && c[4] ? (c[3] ? `${c[3]}%` : 'Running') : '');
/** The real side of one T&A step: the day it was finished (red when after the plan), else how it stands today. */
function Actual({ c }: { c: Cell }) {
  const [state, , late, pct, plan, real] = c;
  if (state === 'done') return real ? <span className={plan && real > plan ? 'mj-bad' : 'ot-done'}>{fmtDay(real)}</span> : <span className="ot-done">Done</span>;
  if (state === 'late') return <Badge tone="balance">{late} d</Badge>;
  if (state === 'run' && plan) return <Badge tone="info">{pct ? `${fmtNum(pct)}%` : 'Running'}</Badge>;
  return null;
}
