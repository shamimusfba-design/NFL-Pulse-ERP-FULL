'use client';
import { useSearchParams } from 'next/navigation';
import React, { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import { Quick } from '../../lib/quick';
import { Cell, dueFor, stageCell, standing, stuckElsewhere, TrackRow, TrackTask } from '../../lib/tracking';
import { LoadError, post, SidePanel, useLists } from '../fabric/kit';
import { TnaPopup } from '../planning/TnaPopup';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Badge, Button, DataGrid, Figures, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { JobPanel } from './JobPanel';
import { BulkJobs } from './MerchWorkspace';
import { JOB_VIEWS, jobText, ViewSwitch } from './parts';
import { JobWorkflowPanel } from '../workflow/JobWorkflowPanel';
import './merch.css';

type Data = { today: string; section: string | null; all: boolean; canTick: boolean; ticked: string[]; stages: string[]; tasks: TrackTask[]; rows: TrackRow[] };
const WORD: Record<Cell[0], string> = { done: 'Done', late: 'Late', run: 'Open', plan: 'Planned', na: 'Not needed' };
const SHORT: Record<string, string> = { 'Pre-production': 'Pre-prod.' };
const days = (n: number) => `${fmtNum(n)} ${n === 1 ? 'day' : 'days'} late`;
const name = (r: TrackRow) => (r.styleId ? jobText(r) : 'No PO yet');

/** One task of one job: a tick, the days it is late, how far it is, or the day of its T&A. */
export function TaskCell({ c }: { c: Cell }) {
  const [state, date, late, pct] = c;
  if (state === 'done') return <Check size={16} className="ot-done" aria-label="Done" />;
  if (state === 'late') return <Badge tone="balance">{days(late)}</Badge>;
  if (state === 'run') return <Badge tone="info">{pct ? `${fmtNum(pct)}%` : 'Open'}</Badge>;
  return <span className="ot-plan">{state === 'na' ? '–' : fmtDay(date)}</span>;
}

/** One page for every job: Tracking shows each job step by step, Job list (view=list) is the follow-up sheet with all its columns. Both open the same job. */
export default function OrderTracking() { const list = useSearchParams().get('view') === 'list'; return <Shell title="Order Tracking"><ToastProvider>{list ? <BulkJobs switcher /> : <Workspace />}</ToastProvider></Shell>; }

function Workspace() {
  const { data, ready, error, load } = useLists({ t: '/merch/tracking' });
  const d: Data | undefined = data.t?.tasks ? data.t : undefined, [wide, setWide] = useState<Set<number>>(new Set()), [open, setOpen] = useState<string | null>(null), [ta, setTa] = useState<string | null>(null), [job, setJob] = useState<string | null>(null), [flow, setFlow] = useState<string | null>(null), { show: toast } = useToast();
  const tasks = d?.tasks || [], section = d?.section || null, today = d?.today || todayDhaka();
  const columns = useMemo((): GridColumn<TrackRow>[] => [
    { key: 'buyer', header: 'Buyer', width: 92, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 108, value: name },
    { key: 'styleNo', header: 'Style', width: 140, hiddenByDefault: true, value: (r) => r.styleNo }, { key: 'merchandiser', header: 'Merchandiser', width: 130, hiddenByDefault: true, value: (r) => r.merchandiser || '' },
    { key: 'shipDate', header: 'CCD', width: 96, value: (r) => fmtDate(r.shipDate), order: (r) => r.shipDate || '9', render: (r) => <span className={r.shipDate && r.shipDate < today ? 'mj-bad' : undefined}>{fmtDate(r.shipDate)}</span> },
    { key: 'hold', header: 'Stuck on', width: 100, value: (r) => (r.hold >= 0 ? tasks[r.hold].owner : ''), render: (r) => (r.hold >= 0 ? <Badge tone="balance">{tasks[r.hold].owner}</Badge> : '') },
    ...(d?.stages || []).flatMap((stage, s): GridColumn<TrackRow>[] => (wide.has(s)
      ? tasks.flatMap((t, i) => (t.stage === s ? [{ key: t.key, header: t.name, band: stage, width: 112, value: (r: TrackRow) => WORD[r.cells[i][0]], order: (r: TrackRow) => r.cells[i][1] || '', render: (r: TrackRow) => <TaskCell c={r.cells[i]} /> }] : []))
      : [{ key: `stage${s}`, header: SHORT[stage] || stage, width: 106, filterable: false, value: (r) => { const c = stageCell(r, tasks, s); return c.task >= 0 ? `${tasks[c.task].name}${c.late ? `, ${days(c.late)}` : ''}` : WORD[c.state]; }, order: (r) => { const c = stageCell(r, tasks, s); return ['late', 'run', 'plan', 'done', 'na'].indexOf(c.state) * 1000 - c.late; },
          render: (r) => { const c = stageCell(r, tasks, s); return c.state === 'done' ? <Check size={16} className="ot-done" aria-label="Done" /> : c.state === 'late' ? <span title={tasks[c.task].name}><Badge tone="balance">{days(c.late)}</Badge></span> : c.state === 'run' ? <span className="ot-run" title={`${tasks[c.task].name}, ${tasks[c.task].owner}`}>{tasks[c.task].name}</span> : <span className="ot-plan">{c.state === 'na' ? '–' : fmtDay(c.date)}</span>; } }])),
  ], [d, tasks, wide, today]);
  const shown = useMemo(() => { const t = d?.today || '', at = (r: TrackRow) => (!r.shipDate ? `1` : r.shipDate >= t ? `0${r.shipDate}` : `2${99999999 - Number(r.shipDate.replace(/-/g, ''))}`); return [...(d?.rows || [])].sort((a, b) => at(a).localeCompare(at(b))); }, [d]); // shipments to come first, the nearest on top; then jobs whose day is over
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  const rows = shown, mine = (r: TrackRow) => dueFor(r, tasks, section).length > 0, stuck = (r: TrackRow) => stuckElsewhere(r, tasks, section);
  const quick: Quick<TrackRow>[] = [
    ...(section ? [{ key: 'mine', label: 'My work due', tone: 'amber' as const, test: mine }] : []), { key: 'stuck', label: section ? 'Stuck on others' : 'Stuck', tone: 'red', test: stuck },
    { key: 'passed', label: 'Ship date passed', tone: 'red', test: (r) => !!r.shipDate && r.shipDate < today }, { key: 'nopo', label: 'No PO yet', tone: 'blue', test: (r) => !r.styleId },
  ];
  const flip = (s: number) => setWide((w) => { const n = new Set(w); if (n.has(s)) n.delete(s); else n.add(s); return n; }), every = wide.size === d.stages.length, row = open ? rows.find((r) => r.id === open) : null;
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <DataGrid storageKey="order-tracking" exportName="order-tracking" rows={rows} columns={columns} rowKey={(r) => r.id} frozenColumns={2} quick={quick} selectedRowKey={open} onRowClick={(r) => setOpen(r.id)} emptyText="No open job here"
        top={<Figures items={[['Open jobs', rows.length, 'jobs'], ...(section ? [['My work due', rows.filter(mine).length, 'jobs', 'mid'] as [string, number, string, 'mid']] : []), [section ? 'Stuck on others' : 'Stuck', rows.filter(stuck).length, 'jobs', 'balance']]} />}
        toolbarLeft={<><ViewSwitch value="tracking" items={JOB_VIEWS} /><div className="fl-seg ot-stages" role="group" aria-label="Show the tasks of a stage">{d.stages.map((n, s) => <button key={n} type="button" aria-pressed={wide.has(s)} onClick={() => flip(s)}>{n}</button>)}<button type="button" aria-pressed={every} onClick={() => setWide(new Set(every ? [] : d.stages.map((_, s) => s)))}>All tasks</button></div></>} />
      {row && !ta && !job && !flow && <JobTrack row={row} d={d} onClose={() => setOpen(null)} onTa={() => setTa(row.styleId)} onJob={() => setJob(row.styleId)} onChanged={load} />}
      {job && !flow && !ta && <JobPanel key={job} styleId={job} onClose={() => setJob(null)} onChanged={(t) => { toast(t); load(); }} onWorkflow={() => setFlow(job)} onTa={() => setTa(job)} />}
      {flow && <JobWorkflowPanel key={flow} styleId={flow} onClose={() => setFlow(null)} onChanged={(t) => { toast(t); load(); }} />}
      {ta && <TnaPopup key={ta} styleId={ta} onClose={() => setTa(null)} />}
    </div>
  );
}

/** Every task of one job, stage by stage: who does it, its day, and how it stands. */
function JobTrack({ row, d, onClose, onTa, onJob, onChanged }: { row: TrackRow; d: Data; onClose: () => void; onTa: () => void; onJob: () => void; onChanged: () => void }) {
  const { show: toast } = useToast(), [busy, setBusy] = useState(''), now = standing(row, d.tasks);
  const tick = async (key: string, done: boolean) => { setBusy(key); try { await post(`/merch/tracking/${row.styleId}/tick`, { key, done }, 'PUT'); toast(done ? 'Marked as done' : 'Mark taken back'); onChanged(); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); } };
  return (
    <SidePanel title={`${name(row)} · ${row.styleNo}`} onClose={onClose} extra={row.styleId ? <><Button type="button" onClick={onTa}>T&A</Button><Button type="button" variant="primary" onClick={onJob}>Open job</Button></> : null}>
      <div className="fl-wide ot-job">
        <p className="ot-now">{now.tone === 'late' ? <><Badge tone="balance">Stuck on {now.who}</Badge> {now.what}, {days(now.late)}</> : now.tone === 'run' ? <><Badge tone="info">Open at {now.who}</Badge> {now.what}</> : <Badge tone="done">All tasks done</Badge>}</p>
        <p className="ot-facts">{[row.buyer, row.item, row.qty ? `${fmtNum(row.qty)} pcs` : '', row.shipDate ? `CCD ${fmtDate(row.shipDate)}` : '', row.merchandiser].filter(Boolean).join(' · ')}</p>
        {d.stages.map((stage, s) => { const c = stageCell(row, d.tasks, s); if (c.state === 'na') return null; return (
          <details key={stage} className={`ot-stage is-${c.state}`} open={c.state !== 'done'}>
            <summary><i aria-hidden="true" />{stage}<small>{fmtNum(c.done)} of {fmtNum(c.of)} done</small></summary>
            <ul>{d.tasks.map((t, i) => { const cell = row.cells[i]; if (t.stage !== s || cell[0] === 'na') return null; const hand = d.canTick && row.mine && !!row.styleId && d.ticked.includes(t.key); return (
              <li key={t.key} className={t.owner === d.section ? 'is-mine' : undefined}><span>{t.name}</span><small>{t.owner}</small><em>{cell[0] !== 'plan' && fmtDay(cell[1])}</em><b><TaskCell c={cell} /></b>
                {hand && <Button type="button" size="sm" disabled={busy === t.key} onClick={() => tick(t.key, cell[0] !== 'done')}>{cell[0] === 'done' ? 'Undo' : 'Mark done'}</Button>}</li>); })}</ul>
          </details>); })}
      </div>
    </SidePanel>
  );
}
