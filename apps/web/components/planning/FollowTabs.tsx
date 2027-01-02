'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { group, sum } from '../../lib/cutting';
import { DEMO_STEPS, demoTimes } from '../../lib/demo-fill';
import { beforeCutting, Before, BehindRow, behindRows, cellsOf, Message, messagesOf, Running, runningJobs, stepsWithTime, TimeLine, timeTaken, TrackData } from '../../lib/follow-tabs';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import { DashRow, joinRows } from '../../lib/plan-dash';
import { passed, STEP_NAME, STEPS } from '../../lib/planning';
import type { Cell } from '../../lib/tracking';
import { Kpis, LoadError, Tabs } from '../fabric/kit';
import { Badge, Button, Card, DataGrid, GridColumn, SkeletonTable, useCross, useFresh, useToast } from '../ui';
import { workdays } from '../../lib/floor-load';
import { closedOf } from './ApprovalDesk';
import { useMore } from './BulkDashboard';
import { MeetingPanel } from './MeetingPanel';
import { jobText, PlanJobPanel, useJobFilter, usePlan } from './parts';
import { useSections } from './SlotLoad';
import { TnaPanel } from './TnaPanel';
import './approval.css';

export type FollowTab = 'late' | 'pre' | 'run' | 'ship' | 'time' | 'msg';
const NONE: DashRow[] = [];
/** The tabs of the Follow-up that read the plan; the shipment has its own page part. */
export function FollowTabs({ tab }: { tab: Exclude<FollowTab, 'ship'> }) {
  const { data, error, load } = usePlan(), more = useMore(), { show } = useToast(), [track, setTrack] = useState<TrackData | null>(null), [open, setOpen] = useState<{ kind: 'job' | 'ta' | 'meet'; id: string } | null>(null);
  const read = useCallback(() => { api('/merch/tracking').then((d) => Array.isArray(d?.rows) && setTrack(d)).catch(() => {}); }, []); useEffect(read, [read]); useFresh(read);
  const jobs = useMemo(() => (data ? joinRows(data.jobs, more.money, more.insight) : NONE), [data, more.money, more.insight]), f = useJobFilter(jobs, true, true, '', true), sections = useSections(data?.today.slice(0, 7), 6), off = useMemo(() => closedOf(sections.data), [sections.data]);
  const job = open && jobs.find((j) => j.id === open.id), close = () => setOpen(null), saved = (t: string) => { show(t); close(); load(); }, go = (id: string) => setOpen({ kind: 'job', id });
  return <>
    {f.bar()}
    <LoadError error={error} retry={load} />
    {!data ? !error && <SkeletonTable rows={8} /> : tab === 'late' ? <JobList jobs={f.shown} today={data.today} onJob={go} /> : !track ? <SkeletonTable rows={8} /> : tab === 'pre' ? <Pre jobs={f.shown} track={track} today={data.today} onJob={go} /> : tab === 'run' ? <Run jobs={f.shown} all={jobs} today={data.today} off={off} onJob={go} /> : tab === 'time' ? <Time jobs={f.shown} every={jobs} onPick={(k, id) => id && f.setFilter({ ...f.filter, [k]: f.filter[k] === id ? '' : id })} /> : <Messages jobs={f.shown} track={track} today={data.today} onJob={go} />}
    {data && job && (open.kind === 'job' ? <PlanJobPanel job={job} today={data.today} can={data.can} canMeet={data.canMeet} onEdit={() => setOpen({ kind: 'ta', id: job.id })} onMeet={() => setOpen({ kind: 'meet', id: job.id })} onClose={close} />
      : open.kind === 'ta' ? <TnaPanel job={job} can={data.can} today={data.today} onClose={close} onSaved={saved} /> : <MeetingPanel jobs={data.jobs} job={job} today={data.today} can onClose={close} onSaved={saved} />)}
  </>;
}

const say = (c: Cell | null) => (!c ? '' : c[0] === 'done' ? 'Done' : c[0] === 'na' ? 'Not needed' : c[0] === 'late' ? `${c[2]} days late` : c[1] ? fmtDate(c[1]) : 'Due');
const TONE = { done: 'done', na: 'quiet', late: 'balance', run: 'mid', plan: 'quiet' } as const, col = (key: string, header: string, of: (r: Before) => Cell | null): GridColumn<Before> => ({ key, header, width: 125, value: (r) => say(of(r)), order: (r) => { const c = of(r); return c?.[0] === 'late' ? `0${String(999 - c[2]).padStart(3, '0')}` : c?.[1] || '9'; }, render: (r) => { const c = of(r); return c ? <Badge tone={TONE[c[0]]}>{say(c)}</Badge> : ''; } });
const SAMPLE = { OK: ['Approved', 'done'], SENT: ['Sent, no comment', 'mid'], NOT: ['Not sent', 'balance'] } as const, TRIMS = { IN: ['In-house', 'done'], ORDERED: ['Ordered', 'mid'], DUE: ['Due', 'balance'], NONE: ['Not updated', 'quiet'] } as const;
const trimsOf = (r: DashRow) => r.trimsText || TRIMS[r.trimsNow][0];
const first = <T extends DashRow>(): GridColumn<T>[] => [{ key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }], ship = <T extends DashRow>(): GridColumn<T> => ({ key: 'ccd', header: 'Ship date', width: 100, value: (r) => fmtDate(r.ccd), order: (r) => r.ccd });

/** All jobs; the filters leave the ones that are behind, on time or shipped, or behind in one section. */
function JobList({ jobs, today, onJob }: { jobs: DashRow[]; today: string; onJob: (id: string) => void }) {
  const rows = useMemo(() => behindRows(jobs, today), [jobs, today]), keys = STEPS.map(([k]) => k).filter((k) => rows.some((r) => r.at === k));
  const columns: GridColumn<BehindRow>[] = [...first<BehindRow>(), { key: 'at', header: 'Section behind', width: 170, value: (r) => STEP_NAME[r.at] || '' }, { key: 'days', header: 'Days behind', width: 105, numeric: true, value: (r) => r.behind || '', order: (r) => r.behind, render: (r) => (r.behind ? <span className="mj-bad">{fmtNum(r.behind)}</span> : '') }, ship<BehindRow>(),
    { key: 'qty', header: 'Order pcs', width: 95, numeric: true, total: true, value: (r) => r.orderQty }, { key: 'line', header: 'Line', width: 120, value: (r) => [r.floor, r.lineName].filter(Boolean).join(' · ') }, { key: 'mr', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' }, { key: 'also', header: 'Also behind', width: 260, value: (r) => r.also.map((k) => STEP_NAME[k]).join(', ') }];
  return <DataGrid storageKey="follow-jobs" exportName="jobs" quick={[{ key: 'behind', label: 'Behind', tone: 'red' as const, test: (r: BehindRow) => !!r.at }, { key: 'time', label: 'On time', tone: 'green' as const, test: (r: BehindRow) => !r.at && !r.shipped }, { key: 'shipped', label: 'Shipped', tone: 'green' as const, test: (r: BehindRow) => r.shipped }, ...keys.map((k) => ({ key: k, label: STEP_NAME[k], tone: 'amber' as const, test: (r: BehindRow) => r.at === k }))]} rows={rows} columns={columns} rowKey={(r) => r.id} frozenColumns={2} emptyText="No job here" onRowClick={(r) => onJob(r.id)} />;
}

/** From the approval to the PP meeting. */
function Pre({ jobs, track, today, onJob }: { jobs: DashRow[]; track: TrackData; today: string; onJob: (id: string) => void }) {
  const rows = useMemo(() => beforeCutting(jobs, cellsOf(track), today), [jobs, track, today]), late = (c: Cell | null) => c?.[0] === 'late';
  const x = useCross<Before>([
    { key: 'ready', label: 'Ready for PP meeting', tone: 'green', test: (r) => r.ready }, { key: 'pp', label: 'PP sample not approved', tone: 'amber', test: (r) => r.ppSample !== 'OK' }, { key: 'file', label: 'File late', tone: 'red', test: (r) => late(r.file) }, { key: 'trims', label: 'Trims late', tone: 'red', test: (r) => r.trimsNow !== 'IN' && late(r.trimsIn) },
    { key: 'cut', label: 'Cutting day passed', tone: 'red', test: (r) => !!r.cutOn && r.cutOn < today }, { key: 'soon', label: 'Cutting in 14 days', tone: 'amber', test: (r) => !!r.cutOn && r.cutOn >= today && r.cutOn <= new Date(Date.parse(today) + 14 * 864e5).toISOString().slice(0, 10) }]), seen = x.rows(rows, 'cards');
  const card = (label: string, pick: string, test: (r: Before) => boolean, tone: 'red' | 'amber' | 'green') => { const l = seen.filter(test); return { label, pick, value: l.length, unit: `jobs · ${fmtNum(sum(l, (r) => r.orderQty))} pcs`, tone }; };
  const columns: GridColumn<Before>[] = [...first<Before>(), { key: 'cutOn', header: 'Cutting', width: 100, value: (r) => fmtDate(r.cutOn), order: (r) => r.cutOn, render: (r) => <span className={r.cutOn && r.cutOn < today ? 'mj-bad' : undefined}>{fmtDate(r.cutOn)}</span> },
    { key: 'ppSample', header: 'PP sample', width: 140, value: (r) => SAMPLE[r.ppSample][0], render: (r) => <Badge tone={SAMPLE[r.ppSample][1]}>{SAMPLE[r.ppSample][0]}</Badge> }, col('file', 'File handover', (r) => r.file), { key: 'trims', header: 'Trims', width: 180, value: trimsOf, render: (r) => <Badge tone={TRIMS[r.trimsNow][1]}>{trimsOf(r)}</Badge> }, col('trimsIn', 'Trims in-house', (r) => (r.trimsNow === 'IN' ? ['done', null, 0, null] : r.trimsIn)),
    { key: 'fabric', header: 'Fabric', width: 80, numeric: true, unit: '%', value: (r) => r.fabricPct }, col('cad', 'CAD', (r) => r.cad), col('sizeSet', 'Size set', (r) => r.sizeSet), col('meeting', 'PP meeting', (r) => r.meeting), { key: 'ready', header: 'Ready', width: 85, value: (r) => (r.ready ? 'Ready' : ''), render: (r) => (r.ready ? <Badge tone="done">Ready</Badge> : '') },
    { key: 'styleNo', header: 'Style', width: 125, value: (r) => r.styleNo }, { key: 'qty', header: 'Order pcs', width: 95, numeric: true, total: true, value: (r) => r.orderQty }, ship<Before>(), { key: 'line', header: 'Line', width: 120, value: (r) => [r.floor, r.lineName].filter(Boolean).join(' · ') }, { key: 'mr', header: 'Merchandiser', width: 125, value: (r) => r.merchandiser || '' }];
  return <>
    <Kpis {...x.cards} items={[card('Ready for PP meeting', 'ready', (r) => r.ready, 'green'), card('PP sample not approved', 'pp', (r) => r.ppSample !== 'OK', 'amber'), card('File late', 'file', (r) => late(r.file), 'red'), card('Trims late', 'trims', (r) => r.trimsNow !== 'IN' && late(r.trimsIn), 'red'), card('Cutting day passed', 'cut', (r) => !!r.cutOn && r.cutOn < today, 'red')]} />
    <DataGrid storageKey="follow-before" exportName="before-cutting" {...x.table(rows)} columns={columns} rowKey={(r) => r.id} frozenColumns={2} emptyText="No job here" onRowClick={(r) => onJob(r.id)} />
  </>;
}

function Run({ jobs, all, today, off, onJob }: { jobs: DashRow[]; all: DashRow[]; today: string; off: Set<string>; onJob: (id: string) => void }) {
  const ids = useMemo(() => new Set(jobs.map((j) => j.id)), [jobs]), rows = useMemo(() => runningJobs(all, today, (a, b) => workdays(a, b, off)).filter((r) => ids.has(r.id)), [all, ids, today, off]), late = (r: Running) => r.slip > 0 || passed(r, today), slow = (r: Running) => r.average !== null && r.average < r.need;
  const action = (r: Running) => (r.stopped ? `No sewing since ${fmtDay(r.run!.last)}` : !late(r) ? (slow(r) ? 'More pcs a day needed' : 'Keep going') : r.second ? `Second line ${r.second.line}, ${r.second.floor}, free ${fmtDay(r.second.from)}` : 'Overtime, no line is free');
  const x = useCross<Running>([{ key: 'late', label: 'Late for shipment', tone: 'red', test: (r) => !r.stopped && late(r) }, { key: 'slow', label: 'Below daily need', tone: 'amber', test: (r) => !r.stopped && slow(r) }, { key: 'ok', label: 'On time', tone: 'green', test: (r) => !r.stopped && !late(r) }, { key: 'stop', label: 'Stopped, not finished', tone: 'red', test: (r) => r.stopped }]), cards = x.rows(rows, 'cards'), seen = cards.filter((r) => !r.stopped), n = (key: string, header: string, f: (r: Running) => number | null, width = 95): GridColumn<Running> => ({ key, header, width, numeric: true, value: (r) => f(r) });
  const card = (label: string, pick: string, l: Running[], tone: 'red' | 'amber' | 'green' | 'blue') => ({ label, pick, value: l.length, unit: `jobs · ${fmtNum(sum(l, (r) => r.left))} pcs to sew`, tone });
  const columns: GridColumn<Running>[] = [...first<Running>(), { key: 'line', header: 'Line', width: 125, value: (r) => [r.floor, r.lineName].filter(Boolean).join(' · ') }, n('onLine', 'Days on line', (r) => r.onLine || null, 90), { ...n('qty', 'Order pcs', (r) => r.orderQty), total: true }, { ...n('sewn', 'Sewn', (r) => r.sewn), total: true }, { ...n('left', 'Balance', (r) => r.left), total: true }, n('target', 'Target a day', (r) => (r.target ? Math.round(r.target) : null)), n('average', 'Average a day', (r) => r.average),
    { ...n('achieved', 'Achieved, %', (r) => r.achieved), render: (r) => (r.achieved === null ? '' : <Badge tone={r.achieved >= 98 ? 'done' : r.achieved >= 90 ? 'mid' : 'balance'}>{fmtNum(r.achieved)}%</Badge>) }, { ...n('need', 'Needed a day', (r) => (r.stopped ? null : r.need)), render: (r) => <span className={slow(r) ? 'mj-bad' : undefined}>{r.stopped ? '' : fmtNum(r.need)}</span> }, { key: 'forecast', header: 'Expected end', width: 110, value: (r) => fmtDate(r.forecast), order: (r) => r.forecast }, ship<Running>(), { key: 'slip', header: 'Days late', width: 85, numeric: true, value: (r) => (r.slip > 0 ? r.slip : null), render: (r) => (r.slip > 0 ? <b className="mj-bad">{fmtNum(r.slip)}</b> : '') },
    { key: 'action', header: 'Action', width: 270, value: action }, { key: 'styleNo', header: 'Style', width: 125, value: (r) => r.styleNo }, { key: 'item', header: 'Item', width: 150, value: (r) => r.item || '' }];
  return <>
    <Kpis {...x.cards} items={[{ label: 'On the lines', value: seen.length, unit: `jobs · ${fmtNum(sum(seen, (r) => r.left))} pcs to sew`, tone: 'blue' }, card('Late for shipment', 'late', seen.filter(late), 'red'), card('Below daily need', 'slow', seen.filter(slow), 'amber'), card('On time', 'ok', seen.filter((r) => !late(r)), 'green'), card('Stopped, not finished', 'stop', cards.filter((r) => r.stopped), 'red')]} />
    <DataGrid storageKey="follow-running" exportName="running-jobs" {...x.table(rows)} columns={columns} rowKey={(r) => r.id} frozenColumns={2} quickBase={(r) => !r.stopped} emptyText="No job on a line" onRowClick={(r) => onJob(r.id)} />
  </>;
}

const TIME_BY: ['buyer' | 'mr' | 'floor', string][] = [['buyer', 'Buyer'], ['mr', 'Merchandiser'], ['floor', 'Floor']];
function Time({ jobs, every, onPick }: { jobs: DashRow[]; every: DashRow[]; onPick: (k: 'buyer' | 'mr' | 'floor', id: string) => void }) {
  const [by, setBy] = useState<'buyer' | 'mr' | 'floor'>('buyer'), missing = useMemo(() => DEMO_STEPS.filter((k) => !every.some((j) => j.steps.some((s) => s.key === k && s.on && s.start))), [every]);
  const [lines, all] = useMemo(() => { const of = (key: (j: DashRow) => string) => demoTimes(timeTaken(jobs, key), jobs, key, missing); return [of((j) => (by === 'buyer' ? j.buyer : by === 'mr' ? j.merchandiser || '' : j.floor || '')), of(() => 'all')[0]]; }, [jobs, by, missing]), steps = stepsWithTime(lines);
  const tone = (s?: TimeLine['steps'][string]) => (!s?.taken ? undefined : s.taken > s.given * 1.2 ? 'mj-bad' : undefined), d = (v?: number | null) => (v ? fmtNum(v, 1) : '');
  const columns: GridColumn<TimeLine>[] = [{ key: 'id', header: TIME_BY.find(([k]) => k === by)![1], width: 150, value: (r) => r.id || 'Not given' }, { key: 'jobs', header: 'Jobs', width: 70, numeric: true, value: (r) => r.jobs }, { key: 'lead', header: 'Order to ship', width: 105, numeric: true, value: (r) => r.lead },
    ...steps.flatMap(([k, name]): GridColumn<TimeLine>[] => [{ key: `${k}g`, header: 'T&A', band: name, width: 70, numeric: true, value: (r) => r.steps[k]?.given ?? null, render: (r) => d(r.steps[k]?.given) }, { key: k, header: 'Taken', band: name, width: 75, numeric: true, value: (r) => r.steps[k]?.taken ?? null, render: (r) => <span className={tone(r.steps[k])}>{d(r.steps[k]?.taken)}</span> }, { key: `${k}l`, header: 'Late, %', band: name, width: 78, numeric: true, value: (r) => (r.steps[k] ? Math.round((r.steps[k].late / r.steps[k].n) * 100) : null) }])];
  return <>
    {all && <Kpis items={steps.map(([k, name]) => { const s = all.steps[k]; return { label: name, value: s?.taken ? `${d(s.taken)} days` : '–', unit: s ? `T&A ${d(s.given)} · ${fmtNum(Math.round((s.late / s.n) * 100))}% late` : '', tone: s?.taken && s.taken > s.given * 1.2 ? 'red' as const : 'green' as const }; })} />}
    <DataGrid key={by} storageKey={`follow-time-${by}`} exportName={`time-taken-by-${by}`} rows={lines} columns={columns} rowKey={(r) => r.id || 'none'} frozenColumns={1} emptyText="No job here" onRowClick={(r) => onPick(by, r.id)} toolbarLeft={<><b className="sr-title">Average days of each step</b><Tabs value={by} onChange={setBy} items={TIME_BY} /></>} />
  </>;
}

function Messages({ jobs, track, today, onJob }: { jobs: DashRow[]; track: TrackData; today: string; onJob: (id: string) => void }) {
  const { show } = useToast(), rows = useMemo(() => messagesOf(jobs, track, today, (j) => `${j.buyer} ${jobText(j)}`, (d) => fmtDate(d)), [jobs, track, today]);
  const x = useCross<Message>([{ key: 'LATE', label: 'Date passed', tone: 'red', test: (m) => m.why === 'LATE' }, { key: 'SOON', label: 'In 3 days', tone: 'amber', test: (m) => m.why === 'SOON' }], { to: { of: (m) => m.to }, task: { of: (m) => m.task } }), people = [...group(x.rows(rows, 'to'), (m) => m.to)].sort((a, b) => b[1].length - a[1].length), seen = x.rows(rows);
  const copy = async (l: Message[], who: string) => show((await navigator.clipboard?.writeText(l.map((m) => m.text).join('\n')).then(() => true, () => false)) ? `${fmtNum(l.length)} messages for ${who} copied` : 'Copying is not allowed in this browser'), to = x.chart('to');
  return <>
    <Kpis {...x.cards} items={[{ label: 'Date passed', value: x.rows(rows, 'cards').filter((m) => m.why === 'LATE').length, unit: 'messages', tone: 'red', pick: 'LATE' }, { label: 'In 3 days', value: x.rows(rows, 'cards').filter((m) => m.why === 'SOON').length, unit: 'messages', tone: 'amber', pick: 'SOON' }, ...[...group(x.rows(rows, 'task'), (m) => m.task)].sort((a, b) => b[1].length - a[1].length).slice(0, 4).map(([k, l]) => ({ label: k, value: l.length, unit: `${fmtNum(l.filter((m) => m.why === 'LATE').length)} passed`, tone: 'blue' as const }))]} />
    <Card title="By person"><div className="ap-people">{people.map(([who, l]) => <div key={who} aria-current={to.picked === who || undefined}><button type="button" aria-pressed={to.picked === who} onClick={() => to.onPick(who)}><b>{who}</b><small><span className="mj-bad">{fmtNum(l.filter((m) => m.why === 'LATE').length)}</span> passed · {fmtNum(l.filter((m) => m.why === 'SOON').length)} in 3 days</small></button><Button size="sm" onClick={() => copy(l, who)}>Copy</Button></div>)}</div></Card>
    <DataGrid storageKey="follow-messages" exportName="messages" {...x.table(rows)} columns={[{ key: 'to', header: 'To', width: 140, value: (m) => m.to }, { key: 'buyer', header: 'Buyer', width: 115, value: (m) => m.job.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: (m) => jobText(m.job) }, { key: 'text', header: 'Message', width: 430, value: (m) => m.text }, { key: 'why', header: 'Why', width: 115, value: (m) => (m.why === 'LATE' ? 'Date passed' : 'In 3 days'), render: (m) => <Badge tone={m.why === 'LATE' ? 'balance' : 'mid'}>{m.why === 'LATE' ? 'Date passed' : 'In 3 days'}</Badge> }, { key: 'days', header: 'Days', width: 70, numeric: true, value: (m) => m.days }, { key: 'ccd', header: 'Ship date', width: 100, value: (m) => fmtDate(m.job.ccd), order: (m) => m.job.ccd }]}
      rowKey={(m) => m.id} frozenColumns={1} emptyText="No message today" onRowClick={(m) => onJob(m.job.id)} toolbarLeft={<Button size="sm" onClick={() => copy(seen, 'this list')}>Copy the list</Button>} />
  </>;
}
