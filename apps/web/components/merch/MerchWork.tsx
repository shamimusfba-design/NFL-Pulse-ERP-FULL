'use client';
import { useSearchParams } from 'next/navigation';
import React, { useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import { Quick } from '../../lib/quick';
import { Cell, TrackRow, TrackTask } from '../../lib/tracking';
import { LoadError, useLists } from '../fabric/kit';
import { ReqPanel } from '../fabric/YarnWorkspace';
import { TnaPopup } from '../planning/TnaPopup';
import Shell from '../Shell';
import { Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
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
  ta: { title: 'T&A', tasks: ['cad', 'ie', 'ta', 'planOk'], main: 'ta', todo: 'T&A to make', empty: 'No job needs a T&A' },
};
export const viewOf = (v: string | null) => (v && VIEWS[v] ? v : 'fabric');
const WORD: Record<Cell[0], string> = { done: 'Done', late: 'Late', run: 'Open', plan: 'Waiting', na: 'Not needed' };

export default function MerchWork() { const view = viewOf(useSearchParams().get('view')); return <Shell title={VIEWS[view].title}><ToastProvider><Work key={view} view={view} /></ToastProvider></Shell>; }

function Work({ view }: { view: string }) {
  const { show: toast } = useToast(), v = VIEWS[view], { data, ready, error, load } = useLists({ t: '/merch/tracking', ...(view === 'yarn' ? { counts: '/yarn/counts' } : {}) });
  const d: Data | undefined = data.t?.tasks ? data.t : undefined, [open, setOpen] = useState<TrackRow | null>(null), [ta, setTa] = useState<string | null>(null), [req, setReq] = useState<{ row: TrackRow; kg: number | null } | null>(null);
  const at = useMemo(() => new Map((d?.tasks || []).map((t, i) => [t.key, i])), [d]), cell = (r: TrackRow, key: string): Cell => (!r.styleId ? (key === v.main ? [r.yarnAsked ? 'done' : 'run', null, 0, null] : ['na', null, 0, null]) : r.cells[at.get(key)!]), main = (r: TrackRow) => cell(r, v.main)[0];
  const rows = useMemo(() => (d?.rows || []).filter((r) => r.styleId || (view === 'yarn' && r.smsSent)), [d, view]);
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  const columns: GridColumn<TrackRow>[] = [
    { key: 'buyer', header: 'Buyer', width: 110, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 115, value: (r) => (r.styleId ? jobText(r) : 'No job yet') }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo }, { key: 'item', header: 'Item', width: 190, hiddenByDefault: true, value: (r) => r.item || '' },
    { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' }, { key: 'qty', header: 'Order qty', width: 105, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty, render: (r) => fmtNum(r.qty) },
    { key: 'shipDate', header: 'CCD', width: 96, value: (r) => fmtDate(r.shipDate), order: (r) => r.shipDate || '9', render: (r) => <span className={r.shipDate && r.shipDate < d.today ? 'mj-bad' : undefined}>{fmtDate(r.shipDate)}</span> },
    ...v.tasks.map((key): GridColumn<TrackRow> => ({ key, header: d.tasks[at.get(key)!].name, width: 130, value: (r) => WORD[cell(r, key)[0]], render: (r) => <TaskCell c={cell(r, key)} /> })),
    ...(view === 'ta' ? [{ key: 'see', header: 'See', width: 80, filterable: false, value: () => '', render: (r: TrackRow) => (cell(r, 'ta')[0] === 'done' ? <Button size="sm" aria-label={`T&A of ${jobText(r)}`} onClick={(e) => { e.stopPropagation(); setTa(r.styleId); }}>T&A</Button> : null) }] : []),
  ];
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
      <DataGrid storageKey={`merch-work-${view}`} exportName={v.title.toLowerCase().replace(/\W+/g, '-')} rows={rows} columns={columns} rowKey={(r) => r.id} frozenColumns={2} quick={quick} quickBase={(r) => main(r) !== 'done'} emptyText={v.empty} onRowClick={pick} />
      {open && !ta && <JobWorkflowPanel key={open.id} styleId={open.styleId!} onClose={() => setOpen(null)} onChanged={(t) => { toast(t); load(); }} />}
      {req && <ReqPanel counts={data.counts || []} job={{ buyer: req.row.buyer, style: req.row.styleNo, kg: req.kg, basis: req.row.styleId ? undefined : 'PROJECTED' }} onClose={() => setReq(null)} onDone={async (t) => { toast(t); setReq(null); await load(); }} />}
      {ta && <TnaPopup key={ta} styleId={ta} onClose={() => setTa(null)} />}
    </div>
  );
}
