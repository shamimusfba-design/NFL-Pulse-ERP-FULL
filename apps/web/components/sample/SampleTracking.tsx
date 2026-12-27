'use client';
import { useSearchParams } from 'next/navigation';
import React, { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import { Quick } from '../../lib/quick';
import { Cell, stageCell, standing, TrackRow, TrackTask } from '../../lib/tracking';
import { LoadError, SidePanel, useLists } from '../fabric/kit';
import { TaskCell } from '../merch/OrderTracking';
import { SAMPLE_VIEWS, ViewSwitch } from '../merch/parts';
import Shell from '../Shell';
import { Badge, Button, DataGrid, Figures, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { KIND } from './sample';
import SampleWorkspace from './SampleWorkspace';
import { StylePanel } from './StylePanel';
import '../merch/merch.css';

/** One sample of one style. The states of its steps come from the server (apps/api/src/merch/sample-tracking.rules.ts). */
type Row = {
  id: string; sheetId: string | null; sheetNo: string | null; sampleStyleId: string | null; styleId: string | null; jobNo: string | null; buyer: string; styleNo: string; styleName: string | null; kind: string; round: number; qty: number;
  merchandiser: string | null; mine: boolean; due: string | null; sentAt: string | null; sentRef: string | null; result: string | null; comments: string | null; returnReason: string | null; next: string; cells: Cell[]; hold: number;
};
type Data = { today: string; all: boolean; sections: string[]; stages: string[]; tasks: TrackTask[]; rows: Row[] };
const WORD: Record<Cell[0], string> = { done: 'Done', late: 'Late', run: 'Open', plan: 'Planned', na: 'Not needed' };
const days = (n: number) => `${fmtNum(n)} ${n === 1 ? 'day' : 'days'} late`;
const sample = (r: Row) => `${KIND[r.kind] || r.kind}${r.round > 1 ? ` ${fmtNum(r.round)}` : ''}`;
/** The helpers of the order tracking read the same cells. */
const as = (r: Row) => r as unknown as TrackRow;
const closed = (r: Row) => r.cells.every((c) => c[0] === 'done' || c[0] === 'na');

/** The Sample page: every sample step by step, or (view=styles) the list of styles with their forms. */
export default function SampleTracking() {
  const styles = useSearchParams().get('view') === 'styles';
  if (styles) return <SampleWorkspace title="Sample" view="styles" switcher />;
  return <Shell title="Sample"><ToastProvider><Workspace /></ToastProvider></Shell>;
}

function Workspace() {
  const { show: toast } = useToast(), { data, ready, error, load } = useLists({ t: '/merch/sample-tracking' });
  const d: Data | undefined = data.t?.tasks ? data.t : undefined, [wide, setWide] = useState<Set<number>>(new Set()), [open, setOpen] = useState<string | null>(null), [style, setStyle] = useState<string | null>(null);
  const tasks = d?.tasks || [], today = d?.today || '', sections = d?.sections || [];
  const columns = useMemo((): GridColumn<Row>[] => [
    { key: 'buyer', header: 'Buyer', width: 100, value: (r) => r.buyer }, { key: 'styleNo', header: 'Style', width: 120, value: (r) => r.styleNo },
    { key: 'jobNo', header: 'Job', width: 108, hiddenByDefault: true, value: (r) => (r.jobNo ? displayJobNo(r.jobNo, r.buyer) : '') }, { key: 'merchandiser', header: 'Merchandiser', width: 130, hiddenByDefault: true, value: (r) => r.merchandiser || '' },
    { key: 'kind', header: 'Sample', width: 92, value: sample }, { key: 'qty', header: 'Qty', width: 66, numeric: true, unit: 'pcs', hiddenByDefault: true, value: (r) => r.qty || null },
    { key: 'due', header: 'Due', width: 92, value: (r) => fmtDate(r.due), order: (r) => r.due || '9', render: (r) => <span className={r.due && r.due < today && !r.sentAt ? 'mj-bad' : undefined}>{fmtDate(r.due)}</span> },
    { key: 'hold', header: 'Delayed step', width: 124, value: (r) => (r.hold >= 0 ? tasks[r.hold].name : ''), render: (r) => (r.hold >= 0 ? <Badge tone="balance">{tasks[r.hold].name}</Badge> : '') },
    ...(d?.stages || []).flatMap((stage, s): GridColumn<Row>[] => (wide.has(s)
      ? tasks.flatMap((t, i) => (t.stage === s ? [{ key: t.key, header: t.name, band: stage, width: 112, value: (r: Row) => WORD[r.cells[i][0]], order: (r: Row) => r.cells[i][1] || '', render: (r: Row) => <TaskCell c={r.cells[i]} /> }] : []))
      : [{ key: `stage${s}`, header: stage, width: 118, filterable: false, value: (r) => { const c = stageCell(as(r), tasks, s); return c.task >= 0 ? `${tasks[c.task].name}${c.late ? `, ${days(c.late)}` : ''}` : WORD[c.state]; }, order: (r) => { const c = stageCell(as(r), tasks, s); return ['late', 'run', 'plan', 'done', 'na'].indexOf(c.state) * 1000 - c.late; },
          render: (r) => { const c = stageCell(as(r), tasks, s); return c.state === 'done' ? <Check size={16} className="ot-done" aria-label="Done" /> : c.state === 'late' ? <span title={tasks[c.task].name}><Badge tone="balance">{days(c.late)}</Badge></span> : c.state === 'run' ? <span className="ot-run" title={`${tasks[c.task].name}, ${tasks[c.task].owner}`}>{tasks[c.task].name}</span> : <span className="ot-plan">{c.state === 'na' ? '–' : fmtDay(c.date)}</span>; } }])),
    { key: 'ref', header: 'DHL no.', width: 120, hiddenByDefault: true, value: (r) => r.sentRef || '' }, { key: 'next', header: 'Next', width: 230, hiddenByDefault: true, value: (r) => r.next },
  ], [d, tasks, wide, today]);
  // Samples that are late first, then by the day they are due
  const rows = useMemo(() => [...(d?.rows || [])].sort((a, b) => Number(closed(a)) - Number(closed(b)) || (a.due || '9').localeCompare(b.due || '9')), [d]);
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  const at = (k: string) => tasks.findIndex((t) => t.key === k), mine = (r: Row) => tasks.some((t, i) => sections.includes(t.owner) && ['run', 'late'].includes(r.cells[i][0])), stuck = (r: Row) => r.hold >= 0 && !sections.includes(tasks[r.hold].owner);
  const buyer = (r: Row) => r.cells[at('comments')][0] === 'run', toOrder = (r: Row) => !r.sheetId;
  const quick: Quick<Row>[] = [
    ...(sections.length ? [{ key: 'mine', label: 'My work due', tone: 'amber' as const, test: mine }] : []), { key: 'stuck', label: sections.length ? 'Delayed at other sections' : 'Delayed', tone: 'red', test: stuck },
    { key: 'order', label: 'To order', tone: 'amber', test: toOrder }, { key: 'buyer', label: 'Comments due', tone: 'blue', test: buyer }, { key: 'sms', label: 'SMS', tone: null, test: (r) => r.kind === 'SMS' }, { key: 'pp', label: 'PP', tone: null, test: (r) => r.kind === 'PP' }, { key: 'fit', label: 'Fit', tone: null, test: (r) => r.kind === 'Fit' },
  ];
  const flip = (s: number) => setWide((w) => { const n = new Set(w); if (n.has(s)) n.delete(s); else n.add(s); return n; }), every = wide.size === d.stages.length, row = open ? rows.find((r) => r.id === open) : null, live = rows.filter((r) => !closed(r));
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <DataGrid storageKey="sample-tracking" exportName="sample-tracking" rows={rows} columns={columns} rowKey={(r) => r.id} frozenColumns={2} quick={quick} quickBase={(r) => !closed(r)} selectedRowKey={open} onRowClick={(r) => setOpen(r.id)} emptyText="No sample here"
        top={<Figures items={[['Open samples', live.length, 'samples'], ...(sections.length ? [['My work due', live.filter(mine).length, 'samples', 'mid'] as [string, number, string, 'mid']] : []), [sections.length ? 'Delayed at other sections' : 'Delayed', live.filter(stuck).length, 'samples', 'balance'], ['Comments due', live.filter(buyer).length, 'samples']]} />}
        toolbarLeft={<><ViewSwitch value="tracking" items={SAMPLE_VIEWS} /><div className="fl-seg ot-stages" role="group" aria-label="Show the steps of a stage">{d.stages.map((n, s) => <button key={n} type="button" aria-pressed={wide.has(s)} onClick={() => flip(s)}>{n}</button>)}<button type="button" aria-pressed={every} onClick={() => setWide(new Set(every ? [] : d.stages.map((_, s) => s)))}>All steps</button></div></>} />
      {row && !style && <SampleTrack row={row} d={d} onClose={() => setOpen(null)} onStyle={() => setStyle(row.sampleStyleId)} />}
      {style && <StylePanel key={style} id={style} onClose={() => { setStyle(null); load(); }} onChanged={(t) => { toast(t); load(); }} />}
    </div>
  );
}

/** Every step of one sample, stage by stage: who does it, its day, how it stands; then the courier number and the buyer's comments. */
function SampleTrack({ row, d, onClose, onStyle }: { row: Row; d: Data; onClose: () => void; onStyle: () => void }) {
  const now = standing(as(row), d.tasks);
  return (
    <SidePanel title={`${row.styleNo} · ${sample(row)} sample`} onClose={onClose} extra={row.sampleStyleId ? <Button type="button" variant="primary" onClick={onStyle}>{row.sheetId ? 'Open sample' : 'Order sample'}</Button> : null}>
      <div className="fl-wide ot-job">
        <p className="ot-now">{now.tone === 'late' ? <><Badge tone="balance">Delayed at {now.who}</Badge> {now.what}, {days(now.late)}</> : now.tone === 'run' ? <><Badge tone="info">Open at {now.who}</Badge> {now.what}</> : <Badge tone="done">All steps done</Badge>}</p>
        <p className="ot-facts">{[row.buyer, row.jobNo ? displayJobNo(row.jobNo, row.buyer) : 'No job yet', row.styleName, row.qty ? `${fmtNum(row.qty)} pcs` : '', row.due ? `Due ${fmtDate(row.due)}` : '', row.merchandiser, row.sheetNo].filter(Boolean).join(' · ')}</p>
        {row.returnReason && <p className="ot-facts"><Badge tone="balance">Returned by Sample Planning</Badge> {row.returnReason}</p>}
        {d.stages.map((stage, s) => { const c = stageCell(as(row), d.tasks, s); if (c.state === 'na') return null; return (
          <details key={stage} className={`ot-stage is-${c.state}`} open={c.state !== 'done'}>
            <summary><i aria-hidden="true" />{stage}<small>{fmtNum(c.done)} of {fmtNum(c.of)} done</small></summary>
            <ul>{d.tasks.map((t, i) => { const cell = row.cells[i]; if (t.stage !== s || cell[0] === 'na') return null; return (
              <li key={t.key} className={d.sections.includes(t.owner) ? 'is-mine' : undefined}><span>{t.name}</span><small>{t.owner}</small><em>{cell[0] !== 'plan' && fmtDay(cell[1])}</em><b><TaskCell c={cell} /></b></li>); })}</ul>
          </details>); })}
        {(row.sentAt || row.result) && <p className="ot-facts">{[row.sentAt ? `Sent ${fmtDate(row.sentAt)}` : '', row.sentRef ? `DHL ${row.sentRef}` : '', row.result === 'APPROVED' ? 'Approved by the buyer' : row.result === 'REVISE' ? 'To be made again' : ''].filter(Boolean).join(' · ')}</p>}
        {row.comments && <p className="ot-now">{row.comments}</p>}
        {row.next && <p className="ot-facts">Next: {row.next}</p>}
      </div>
    </SidePanel>
  );
}
