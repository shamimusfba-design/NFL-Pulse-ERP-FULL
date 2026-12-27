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
import { JobViews, jobText } from './parts';
import { JobWorkflowPanel } from '../workflow/JobWorkflowPanel';
import './merch.css';

type Data = { today: string; section: string | null; all: boolean; canTick: boolean; ticked: string[]; stages: string[]; tasks: TrackTask[]; rows: TrackRow[]; team?: boolean };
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
export default function OrderTracking() { const view = useSearchParams().get('view'); return <Shell title="Order Tracking"><ToastProvider>{view === 'list' ? <BulkJobs switcher /> : view === 'team' ? <TeamView /> : <Workspace />}</ToastProvider></Shell>; }

function Workspace() {
  const { data, ready, error, load } = useLists({ t: '/merch/tracking' });
  const d: Data | undefined = data.t?.tasks ? data.t : undefined, [wide, setWide] = useState<Set<number>>(new Set()), [open, setOpen] = useState<string | null>(null), [ta, setTa] = useState<string | null>(null), [job, setJob] = useState<string | null>(null), [flow, setFlow] = useState<string | null>(null), { show: toast } = useToast();
  const tasks = d?.tasks || [], section = d?.section || null, today = d?.today || todayDhaka();
  const columns = useMemo((): GridColumn<TrackRow>[] => [
    { key: 'buyer', header: 'Buyer', width: 92, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 108, value: name },
    { key: 'styleNo', header: 'Style', width: 140, hiddenByDefault: true, value: (r) => r.styleNo }, { key: 'merchandiser', header: 'Merchandiser', width: 130, hiddenByDefault: true, value: (r) => r.merchandiser || '' },
    { key: 'shipDate', header: 'CCD', width: 96, value: (r) => fmtDate(r.shipDate), order: (r) => r.shipDate || '9', render: (r) => <span className={r.shipDate && r.shipDate < today ? 'mj-bad' : undefined}>{fmtDate(r.shipDate)}</span> },
    { key: 'hold', header: 'Delayed at', width: 100, value: (r) => (r.hold >= 0 ? tasks[r.hold].owner : ''), render: (r) => (r.hold >= 0 ? <Badge tone="balance">{tasks[r.hold].owner}</Badge> : '') },
    ...(d?.stages || []).flatMap((stage, s): GridColumn<TrackRow>[] => (wide.has(s)
      ? tasks.flatMap((t, i) => (t.stage === s ? [{ key: t.key, header: t.name, band: stage, width: 112, value: (r: TrackRow) => WORD[r.cells[i][0]], order: (r: TrackRow) => r.cells[i][1] || '', render: (r: TrackRow) => <TaskCell c={r.cells[i]} /> }] : []))
      : [{ key: `stage${s}`, header: SHORT[stage] || stage, width: 106, filterable: false, value: (r) => { const c = stageCell(r, tasks, s); return c.task >= 0 ? `${tasks[c.task].name}${c.late ? `, ${days(c.late)}` : ''}` : WORD[c.state]; }, order: (r) => { const c = stageCell(r, tasks, s); return ['late', 'run', 'plan', 'done', 'na'].indexOf(c.state) * 1000 - c.late; },
          render: (r) => { const c = stageCell(r, tasks, s); return c.state === 'done' ? <Check size={16} className="ot-done" aria-label="Done" /> : c.state === 'late' ? <span title={tasks[c.task].name}><Badge tone="balance">{days(c.late)}</Badge></span> : c.state === 'run' ? <span className="ot-run" title={`${tasks[c.task].name}, ${tasks[c.task].owner}`}>{tasks[c.task].name}</span> : <span className="ot-plan">{c.state === 'na' ? '–' : fmtDay(c.date)}</span>; } }])),
  ], [d, tasks, wide, today]);
  const shown = useMemo(() => { const t = d?.today || '', at = (r: TrackRow) => (!r.shipDate ? `1` : r.shipDate >= t ? `0${r.shipDate}` : `2${99999999 - Number(r.shipDate.replace(/-/g, ''))}`); return [...(d?.rows || [])].sort((a, b) => at(a).localeCompare(at(b))); }, [d]); // shipments to come first, the nearest on top; then jobs whose day is over
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  const rows = shown, mine = (r: TrackRow) => dueFor(r, tasks, section).length > 0, stuck = (r: TrackRow) => stuckElsewhere(r, tasks, section);
  const quick: Quick<TrackRow>[] = [
    ...(section ? [{ key: 'mine', label: 'My work due', tone: 'amber' as const, test: mine }] : []), { key: 'stuck', label: section ? 'Delayed at other sections' : 'Delayed', tone: 'red', test: stuck },
    { key: 'passed', label: 'Ship date passed', tone: 'red', test: (r) => !!r.shipDate && r.shipDate < today }, { key: 'nopo', label: 'No PO yet', tone: 'blue', test: (r) => !r.styleId },
  ];
  const flip = (s: number) => setWide((w) => { const n = new Set(w); if (n.has(s)) n.delete(s); else n.add(s); return n; }), every = wide.size === d.stages.length, row = open ? rows.find((r) => r.id === open) : null;
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <DataGrid storageKey="order-tracking" exportName="order-tracking" rows={rows} columns={columns} rowKey={(r) => r.id} frozenColumns={2} quick={quick} selectedRowKey={open} onRowClick={(r) => setOpen(r.id)} emptyText="No open job here"
        top={<Figures items={[['Open jobs', rows.length, 'jobs'], ...(section ? [['My work due', rows.filter(mine).length, 'jobs', 'mid'] as [string, number, string, 'mid']] : []), [section ? 'Delayed at other sections' : 'Delayed', rows.filter(stuck).length, 'jobs', 'balance']]} />}
        toolbarLeft={<><JobViews value="tracking" team={!!d.team} /><div className="fl-seg ot-stages" role="group" aria-label="Show the tasks of a stage">{d.stages.map((n, s) => <button key={n} type="button" aria-pressed={wide.has(s)} onClick={() => flip(s)}>{n}</button>)}<button type="button" aria-pressed={every} onClick={() => setWide(new Set(every ? [] : d.stages.map((_, s) => s)))}>All tasks</button></div></>} />
      {row && !ta && !job && !flow && <JobTrack row={row} d={d} onClose={() => setOpen(null)} onTa={() => setTa(row.styleId)} onJob={() => setJob(row.styleId)} onChanged={load} />}
      {job && !flow && !ta && <JobPanel key={job} styleId={job} onClose={() => setJob(null)} onChanged={(t) => { toast(t); load(); }} onWorkflow={() => setFlow(job)} onTa={() => setTa(job)} />}
      {flow && <JobWorkflowPanel key={flow} styleId={flow} onClose={() => setFlow(null)} onChanged={(t) => { toast(t); load(); }} />}
      {ta && <TnaPopup key={ta} styleId={ta} onClose={() => setTa(null)} />}
    </div>
  );
}

/** Every task of one job, stage by stage: who does it, its day, and how it stands. */
function JobTrack({ row, d, onClose, onTa, onJob, onChanged }: { row: TrackRow; d: Data; onClose: () => void; onTa?: () => void; onJob?: () => void; onChanged: () => void }) {
  const { show: toast } = useToast(), [busy, setBusy] = useState(''), now = standing(row, d.tasks);
  const tick = async (key: string, done: boolean) => { setBusy(key); try { await post(`/merch/tracking/${row.styleId}/tick`, { key, done }, 'PUT'); toast(done ? 'Marked as done' : 'Mark taken back'); onChanged(); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(''); } };
  return (
    <SidePanel title={`${name(row)} · ${row.styleNo}`} onClose={onClose} extra={row.styleId && onTa && onJob ? <><Button type="button" onClick={onTa}>T&A</Button><Button type="button" variant="primary" onClick={onJob}>Open job</Button></> : null}>
      <div className="fl-wide ot-job">
        <p className="ot-now">{now.tone === 'late' ? <><Badge tone="balance">Delayed at {now.who}</Badge> {now.what}, {days(now.late)}</> : now.tone === 'run' ? <><Badge tone="info">Open at {now.who}</Badge> {now.what}</> : <Badge tone="done">All tasks done</Badge>}</p>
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

type Team = { team: string; leaders: { name: string; userId: string | null }[]; lines: string[]; people: { id: string; name: string }[] };
type TeamData = { today: string; all: boolean; teams: Team[]; stages: string[]; tasks: TrackTask[]; rows: TrackRow[] };
type Member = { key: string; id: string; name: string; team: string; lines: string; jobs: number; qty: number; due: number; stuck: number; passed: number; soon: number; noPo: number; late: number };
const MERCH = 'Merchandising';

/** The team leader's view: one line per merchandiser of the team with what is open, due and stuck; a click shows that person's jobs. Teams and leaders are the quota lines. */
function TeamView() {
  const { data, ready, error, load } = useLists({ t: '/merch/tracking/team' }), d: TeamData | undefined = data.t?.teams ? data.t : undefined, [who, setWho] = useState<Member | null>(null), [open, setOpen] = useState<string | null>(null);
  const tasks = d?.tasks || [], today = d?.today || todayDhaka();
  const members = useMemo((): Member[] => (d?.teams || []).flatMap((t) => t.people.map((p) => {
    const rows = d!.rows.filter((r) => r.merchandiserId === p.id), jobs = rows.filter((r) => r.styleId), soon = new Date(new Date(today).getTime() + 45 * 86400000).toISOString().slice(0, 10);
    return { key: `${t.team}|${p.id}`, id: p.id, name: p.name, team: t.team, lines: t.lines.join(', '), jobs: jobs.length, qty: jobs.reduce((a, r) => a + r.qty, 0), due: rows.filter((r) => dueFor(r, tasks, MERCH).length > 0).length, stuck: rows.filter((r) => stuckElsewhere(r, tasks, MERCH)).length,
      passed: jobs.filter((r) => r.shipDate && r.shipDate < today).length, soon: jobs.filter((r) => r.shipDate && r.shipDate >= today && r.shipDate <= soon).length, noPo: rows.length - jobs.length, late: Math.max(0, ...rows.map((r) => (r.hold >= 0 ? r.cells[r.hold][2] : 0))) };
  })), [d, tasks, today]);
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const switcher = <JobViews value="team" team={d.teams.length > 0} />;
  if (!d.teams.length) return <div className="fl-page"><DataGrid storageKey="merch-team" rows={[] as Member[]} columns={[{ key: 'name', header: 'Merchandiser', width: 200, value: (r) => r.name }]} rowKey={(r) => r.key} toolbarLeft={switcher} emptyText="No team is set for this login. Teams and their leaders come from the Quota page." /></div>;
  if (who) {
    const rows = d.rows.filter((r) => r.merchandiserId === who.id).sort((a, b) => (b.hold >= 0 ? b.cells[b.hold][2] : -1) - (a.hold >= 0 ? a.cells[a.hold][2] : -1)), row = open ? rows.find((r) => r.id === open) : null;
    const columns: GridColumn<TrackRow>[] = [
      { key: 'buyer', header: 'Buyer', width: 100, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 112, value: name }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo }, { key: 'item', header: 'Item', width: 170, hiddenByDefault: true, value: (r) => r.item || '' },
      { key: 'qty', header: 'Order qty', width: 100, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty, render: (r) => (r.qty ? fmtNum(r.qty) : '') },
      { key: 'shipDate', header: 'CCD', width: 96, value: (r) => fmtDate(r.shipDate), order: (r) => r.shipDate || '9', render: (r) => <span className={r.shipDate && r.shipDate < today ? 'mj-bad' : undefined}>{fmtDate(r.shipDate)}</span> },
      { key: 'who', header: 'Delayed at', width: 120, value: (r) => (r.hold >= 0 ? tasks[r.hold].owner : ''), render: (r) => (r.hold >= 0 ? <Badge tone="balance">{tasks[r.hold].owner}</Badge> : '') },
      { key: 'what', header: 'Task', width: 180, value: (r) => standing(r, tasks).what }, { key: 'late', header: 'Days late', width: 96, numeric: true, value: (r) => (r.hold >= 0 ? r.cells[r.hold][2] : null) },
    ];
    const quick: Quick<TrackRow>[] = [{ key: 'due', label: 'Work due', tone: 'amber', test: (r) => dueFor(r, tasks, MERCH).length > 0 }, { key: 'stuck', label: 'Delayed at other sections', tone: 'red', test: (r) => stuckElsewhere(r, tasks, MERCH) }, { key: 'passed', label: 'Ship date passed', tone: 'red', test: (r) => !!r.shipDate && r.shipDate < today }, { key: 'nopo', label: 'No PO yet', tone: 'blue', test: (r) => !r.styleId }];
    return (
      <div className="fl-page">
        <DataGrid storageKey="merch-team-jobs" exportName={`team-${who.name}`} rows={rows} columns={columns} rowKey={(r) => r.id} frozenColumns={2} quick={quick} selectedRowKey={open} onRowClick={(r) => setOpen(r.id)} emptyText="No open job"
          top={<Figures items={[['Open jobs', who.jobs, 'jobs'], ['Work due', who.due, 'jobs', 'mid'], ['Delayed at other sections', who.stuck, 'jobs', 'balance'], ['Ship date passed', who.passed, 'jobs', 'balance']]} />}
          toolbarLeft={<><Button type="button" onClick={() => { setWho(null); setOpen(null); }}>Back to team</Button><strong className="ot-who">{who.name}</strong></>} />
        {row && <JobTrack row={row} d={{ ...d, section: MERCH, canTick: false, ticked: [] }} onClose={() => setOpen(null)} onChanged={load} />}
      </div>
    );
  }
  const columns: GridColumn<Member>[] = [
    { key: 'team', header: 'Team', width: 130, value: (r) => r.team }, { key: 'name', header: 'Merchandiser', width: 170, value: (r) => r.name }, { key: 'lines', header: 'Sub-brand', width: 200, hiddenByDefault: true, value: (r) => r.lines },
    { key: 'jobs', header: 'Open jobs', width: 100, numeric: true, total: true, value: (r) => r.jobs }, { key: 'qty', header: 'Order qty', width: 110, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty },
    { key: 'due', header: 'Work due', width: 100, numeric: true, total: true, value: (r) => r.due, render: (r) => (r.due ? <Badge tone="mid">{fmtNum(r.due)}</Badge> : '') },
    { key: 'stuck', header: 'Delayed at other sections', width: 195, numeric: true, total: true, value: (r) => r.stuck, render: (r) => (r.stuck ? <Badge tone="balance">{fmtNum(r.stuck)}</Badge> : '') },
    { key: 'late', header: 'Most days late', width: 120, numeric: true, value: (r) => r.late || null }, { key: 'passed', header: 'Ship date passed', width: 130, numeric: true, total: true, value: (r) => r.passed || null },
    { key: 'soon', header: 'Ship in 45 days', width: 125, numeric: true, total: true, value: (r) => r.soon || null }, { key: 'noPo', header: 'No PO yet', width: 100, numeric: true, total: true, value: (r) => r.noPo || null },
  ];
  const unlinked = d.all ? d.teams.flatMap((t) => t.leaders.filter((l) => !l.userId).map((l) => l.name)) : [];
  const quick: Quick<Member>[] = [{ key: 'due', label: 'Work due', tone: 'amber', test: (r) => r.due > 0 }, { key: 'stuck', label: 'Delayed at other sections', tone: 'red', test: (r) => r.stuck > 0 }, { key: 'passed', label: 'Ship date passed', tone: 'red', test: (r) => r.passed > 0 }];
  const sum = (k: 'jobs' | 'due' | 'stuck') => new Set(d.rows.filter((r) => (k === 'jobs' ? r.styleId : k === 'due' ? dueFor(r, tasks, MERCH).length > 0 : stuckElsewhere(r, tasks, MERCH))).map((r) => r.id)).size;
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <DataGrid storageKey="merch-team" exportName="team" rows={members} columns={columns} rowKey={(r) => r.key} frozenColumns={2} quick={quick} onRowClick={(r) => setWho(r)} emptyText="No merchandiser in this team yet"
        top={<><Figures items={[['Merchandisers', new Set(members.map((m) => m.id)).size, 'people'], ['Open jobs', sum('jobs'), 'jobs'], ['Work due', sum('due'), 'jobs', 'mid'], ['Delayed at other sections', sum('stuck'), 'jobs', 'balance']]} />{unlinked.length > 0 && <p className="ot-facts">No login found for the leader: {[...new Set(unlinked)].join(', ')}</p>}</>}
        toolbarLeft={switcher} />
    </div>
  );
}
