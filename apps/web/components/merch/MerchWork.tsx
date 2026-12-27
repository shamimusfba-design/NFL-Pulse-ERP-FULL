'use client';
import { useSearchParams } from 'next/navigation';
import React, { useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import { Quick } from '../../lib/quick';
import { Cell, TrackRow, TrackTask } from '../../lib/tracking';
import { LoadError, useLists } from '../fabric/kit';
import { ReqPanel } from '../fabric/YarnWorkspace';
import { TnaPopup } from '../planning/TnaPopup';
import Shell from '../Shell';
import { Badge, Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { JobWorkflowPanel } from '../workflow/JobWorkflowPanel';
import { TaskCell } from './OrderTracking';
import { jobText } from './parts';

type Data = { today: string; canTick: boolean; tasks: TrackTask[]; rows: TrackRow[] };
type View = { title: string; /** the tasks shown, the main one first in `main` */ tasks: string[]; main: string; todo: string; empty: string };
/** One list for each main paper of a merchandiser: the jobs, how the paper stands, and the work before and after it. */
const VIEWS: Record<string, View> = {
  fabric: { title: 'Fabric Order', tasks: ['cad', 'fabric', 'planOk', 'yarnReq'], main: 'fabric', todo: 'Sheet to make', empty: 'No job needs a fabric order sheet' },
  // Also the styles without a job whose salesman sample is sent: their requisition is an estimate for the supply chain.
  yarn: { title: 'Yarn Requisition', tasks: ['fabric', 'planOk', 'yarnReq', 'yarn'], main: 'yarnReq', todo: 'Requisition to send', empty: 'No job needs a yarn requisition' },
  // The time and action plan itself: for every step the planned day and the real one (TaColumns below).
  ta: { title: 'T&A', tasks: [], main: 'ta', todo: 'T&A to make', empty: 'No job here' },
};
export const viewOf = (v: string | null) => (v && VIEWS[v] ? v : 'fabric');
const WORD: Record<Cell[0], string> = { done: 'Done', late: 'Late', run: 'Open', plan: 'Waiting', na: 'Not needed' };

export default function MerchWork() { const view = viewOf(useSearchParams().get('view')); return <Shell title={VIEWS[view].title}><ToastProvider><Work key={view} view={view} /></ToastProvider></Shell>; }

function Work({ view }: { view: string }) {
  const { show: toast } = useToast(), v = VIEWS[view], { data, ready, error, load } = useLists({ t: '/merch/tracking', ...(view === 'yarn' ? { counts: '/yarn/counts' } : {}) });
  const d: Data | undefined = data.t?.tasks ? data.t : undefined, [open, setOpen] = useState<TrackRow | null>(null), [ta, setTa] = useState<string | null>(null), [req, setReq] = useState<{ row: TrackRow; kg: number | null } | null>(null);
  const at = useMemo(() => new Map((d?.tasks || []).map((t, i) => [t.key, i])), [d]), cell = (r: TrackRow, key: string): Cell => (!r.styleId ? (key === v.main ? [r.yarnAsked ? 'done' : 'run', null, 0, null] : ['na', null, 0, null]) : r.cells[at.get(key)!]), main = (r: TrackRow) => cell(r, v.main)[0];
  const rows = useMemo(() => (d?.rows || []).filter((r) => r.styleId || (view === 'yarn' && r.smsSent)), [d, view]);
  // The steps of the T&A: everything from the materials to the shipment.
  const steps = useMemo(() => (d?.tasks || []).map((t, i) => (t.stage >= 3 ? i : -1)).filter((i) => i >= 0), [d]), planned = (r: TrackRow) => !!r.styleId && steps.some((i) => r.cells[i][4]);
  const taWord = (r: TrackRow) => (planned(r) ? 'Made' : main(r) === 'run' ? 'To make' : cell(r, 'planOk')[0] === 'run' ? 'With Planning' : main(r) === 'done' ? 'No dates' : 'Not due yet');
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  const columns: GridColumn<TrackRow>[] = [
    { key: 'buyer', header: 'Buyer', width: 110, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 115, value: (r) => (r.styleId ? jobText(r) : 'No job yet') }, { key: 'styleNo', header: 'Style', width: view === 'ta' ? 120 : 140, value: (r) => r.styleNo }, { key: 'item', header: 'Item', width: 190, hiddenByDefault: true, value: (r) => r.item || '' },
    { key: 'merchandiser', header: 'Merchandiser', width: 130, hiddenByDefault: view === 'ta', value: (r) => r.merchandiser || '' }, { key: 'qty', header: 'Order qty', width: 105, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty, render: (r) => fmtNum(r.qty) },
    { key: 'shipDate', header: 'CCD', width: 96, value: (r) => fmtDate(r.shipDate), order: (r) => r.shipDate || '9', render: (r) => <span className={r.shipDate && r.shipDate < d.today ? 'mj-bad' : undefined}>{fmtDate(r.shipDate)}</span> },
    ...v.tasks.map((key): GridColumn<TrackRow> => ({ key, header: d.tasks[at.get(key)!].name, width: 130, value: (r) => WORD[cell(r, key)[0]], render: (r) => <TaskCell c={cell(r, key)} /> })),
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
  const quick: Quick<TrackRow>[] = [{ key: 'todo', label: v.todo, tone: 'amber', test: (r) => main(r) === 'run' }, { key: 'planning', label: 'With Planning', tone: 'blue', test: (r) => cell(r, 'planOk')[0] === 'run' }, { key: 'waiting', label: 'Waiting for earlier work', tone: null, test: (r) => main(r) === 'plan' }, { key: 'done', label: 'Done', tone: 'green', test: (r) => main(r) === 'done' }, ...(view === 'yarn' ? [{ key: 'early', label: 'Estimate, no job yet', tone: 'blue' as const, test: (r: TrackRow) => !r.styleId }] : [])];
  // A requisition takes its kg from the fabric order sheet of the job.
  const pick = async (r: TrackRow) => {
    if (!r.styleId) return main(r) === 'done' || !d.canTick ? undefined : setReq({ row: r, kg: null });
    if (view !== 'yarn' || main(r) === 'done' || !d.canTick) return setOpen(r);
    try { const job = await api(`/merch/bulk/jobs/${r.styleId}`); setReq({ row: r, kg: Number(job?.stepData?.FABRIC_SHEET?.greyKg) || null }); } catch (e: any) { toast(e.message, 'err'); }
  };
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <DataGrid storageKey={`merch-work-${view}`} exportName={v.title.toLowerCase().replace(/\W+/g, '-')} rows={rows} columns={columns} rowKey={(r) => r.id} frozenColumns={2} quick={view === 'ta' ? taQuick : quick} quickBase={view === 'ta' ? undefined : (r) => main(r) !== 'done'} emptyText={v.empty} onRowClick={view === 'ta' ? (r) => (planned(r) ? setTa(r.styleId) : setOpen(r)) : pick} />
      {open && !ta && <JobWorkflowPanel key={open.id} styleId={open.styleId!} onClose={() => setOpen(null)} onChanged={(t) => { toast(t); load(); }} />}
      {req && <ReqPanel counts={data.counts || []} job={{ buyer: req.row.buyer, style: req.row.styleNo, kg: req.kg, basis: req.row.styleId ? undefined : 'PROJECTED' }} onClose={() => setReq(null)} onDone={async (t) => { toast(t); setReq(null); await load(); }} />}
      {ta && <TnaPopup key={ta} styleId={ta} onClose={() => setTa(null)} />}
    </div>
  );
}

const actualText = (c: Cell) => (c[0] === 'na' ? '' : c[0] === 'done' ? (c[5] ? fmtDate(c[5]) : 'Done') : c[0] === 'late' ? `Delayed ${c[2]} d` : c[0] === 'run' && c[4] ? (c[3] ? `${c[3]}%` : 'Running') : '');
/** The real side of one T&A step: the day it was finished (red when after the plan), else how it stands today. */
function Actual({ c }: { c: Cell }) {
  const [state, , late, pct, plan, real] = c;
  if (state === 'done') return real ? <span className={plan && real > plan ? 'mj-bad' : 'ot-done'}>{fmtDay(real)}</span> : <span className="ot-done">Done</span>;
  if (state === 'late') return <Badge tone="balance">{late} d</Badge>;
  if (state === 'run' && plan) return <Badge tone="info">{pct ? `${fmtNum(pct)}%` : 'Running'}</Badge>;
  return null;
}
