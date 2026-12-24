'use client';
import { Maximize2, Search, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { sum } from '../../lib/cutting';
import { fmtDate, fmtNum } from '../../lib/format';
import { addDays, byStep, byWeek, nextStep, passed, PlanData, PlanRow, STATE_TONE, stateOf, STEP_NAME, toShip, withStep } from '../../lib/planning';
import { filterQuality, weekEnd } from '../../lib/quality';
import { LoadError } from '../fabric/kit';
import { PagePath } from '../PagePath';
import Shell from '../Shell';
import { SkeletonTable, ToastProvider, useToast } from '../ui';
import { MeetingPanel } from './MeetingPanel';
import { jobText, PlanJobPanel, STATE, StepBar, useJobFilter, usePlan } from './parts';
import { TnaPanel } from './TnaPanel';
import { LIMIT } from '../../lib/limits';
import '../trims/tv-board.css';
import '../ie/ie.css';

const PAGE = 40, tone = (t: string) => (t ? `is-${t}` : ''), NONE: PlanRow[] = [];
export default function PlanningBoardPage() { return <Shell title="Planning Board"><ToastProvider><Desk /></ToastProvider></Shell>; }

function Desk() {
  const { data, error, load } = usePlan(), { show: toast } = useToast(), f = useJobFilter(data?.jobs || NONE), [step, setStep] = useState(''), [open, setOpen] = useState<{ kind: 'job' | 'ta' | 'meet'; id: string } | null>(null);
  const job = open && data?.jobs.find((j) => j.id === open.id), close = () => setOpen(null), saved = (t: string) => { toast(t); close(); load(); };
  return (
    <div className="fl-page">
      {f.bar(undefined, !!step, () => setStep(''))}
      <LoadError error={error} retry={load} />
      {!data ? !error && <SkeletonTable rows={8} /> : <Board data={data} f={f} step={step} setStep={setStep} onJob={(id) => setOpen({ kind: 'job', id })} />}
      {data && job && (open.kind === 'job' ? <PlanJobPanel job={job} today={data.today} can={data.can} canMeet={data.canMeet} onEdit={() => setOpen({ kind: 'ta', id: job.id })} onMeet={() => setOpen({ kind: 'meet', id: job.id })} onClose={close} />
        : open.kind === 'ta' ? <TnaPanel job={job} can={data.can} today={data.today} onClose={close} onSaved={saved} /> : <MeetingPanel jobs={data.jobs} job={job} today={data.today} can onClose={close} onSaved={saved} />)}
    </div>
  );
}

/** Coming shipment weeks and the work of every department; on the right the jobs in danger, or those that the filter has found. For a TV and for the PC. */
function Board({ data, f, step, setStep, onJob }: { data: PlanData; f: ReturnType<typeof useJobFilter<PlanRow>>; step: string; setStep: (s: string) => void; onJob: (id: string) => void }) {
  const board = useRef<HTMLDivElement>(null), [now, setNow] = useState(() => new Date()), { today } = data, { filter, setFilter, shown } = f;
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  // The pressed week stays beside the other weeks.
  const weeks = useMemo(() => byWeek(filterQuality(data.jobs, filter, 'week'), today), [data.jobs, filter, today]), steps = useMemo(() => byStep(shown, today), [shown, today]);
  const open = useMemo(() => shown.filter((j) => !j.shipped), [shown]), old = open.filter((j) => passed(j, today)), live = open.filter((j) => !passed(j, today)), soon = live.filter((j) => j.ccd && j.ccd <= addDays(today, 14));
  const miss = live.filter((j) => stateOf(j, today) === 'MISS').sort((a, b) => a.ccd!.localeCompare(b.ccd!)), wait = live.filter((j) => j.ta !== 'APPROVED'), noLine = live.filter((j) => !j.lineName), late = sum(steps, (s) => s.late), hits = step ? withStep(shown, step, today) : null;
  const next = useMemo(() => live.flatMap((j) => { const s = nextStep(j); return s ? [{ j, s }] : []; }).sort((a, b) => a.s.end.localeCompare(b.s.end)), [live]);
  const cards: [string, string, string, string][] = [
    ['To ship', fmtNum(sum(live, toShip)), `pcs · ${fmtNum(live.length)} jobs`, ''], ['Ship in 14 days', fmtNum(sum(soon, toShip)), `pcs · ${soon.length} jobs`, soon.length ? 'mid' : 'done'], ['Will miss date', fmtNum(miss.length), 'jobs', miss.length ? 'due' : 'done'], ['Steps late', fmtNum(late), 'in jobs still open', late ? 'due' : 'done'],
    ['Steps this week', fmtNum(sum(steps, (s) => s.due)), `due in ${LIMIT.stepDue} days`, ''], ['T&A to approve', fmtNum(wait.length), 'jobs', wait.length ? 'mid' : 'done'], ['No sewing line', fmtNum(noLine.length), 'jobs', noLine.length ? 'mid' : 'done'], ['Date passed', fmtNum(old.length), 'jobs', old.length ? 'due' : 'done'],
  ];
  const row = (j: PlanRow, right: React.ReactNode, sub: React.ReactNode) => <button key={j.id} type="button" className="tv-wait" onClick={() => onJob(j.id)}><span><strong>{jobText(j)}</strong> {sub}</span>{right}</button>;
  return (
    <div className="tv-board qc-tv ie-tv ct-tv pl-tv" ref={board} data-fx-ignore>
      <header className="tv-head">
        <div><PagePath section={{ name: 'Central Planning' }} /><h2>Planning</h2></div>
        <label className="tv-search"><Search size={20} aria-hidden /><input type="text" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} placeholder="Job or style" aria-label="Search job or style on the board" /></label>
        <div className="tv-filter">{f.selects}{(f.on || step) && <button type="button" onClick={() => { setFilter({ week: '', mr: '', buyer: '', floor: '', line: '', q: '' }); setStep(''); }} aria-label="Clear board filters"><X size={18} /></button>}</div>
        <time>{fmtDate(today)} · {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' })}</time>
        <button type="button" className="tv-full" onClick={() => { void board.current?.requestFullscreen?.(); }} aria-label="Full screen"><Maximize2 size={18} /></button>
      </header>
      <section className="tv-cards">{cards.map(([label, value, unit, c]) => <div key={label} className={`tv-card ${tone(c)}`}><span>{label}</span><strong>{value}</strong><small>{unit}</small></div>)}</section>
      <div className="tv-body">
        <section className="qc-map" aria-label="Shipment weeks and steps">
          <div><h3>Shipment weeks · pieces to ship</h3>{!weeks.length && <p className="tv-none">No coming shipment</p>}<div className="qc-lines">
            {weeks.slice(0, 18).map((w) => <button type="button" key={w.week} className={`qc-line ${tone(w.tone)}`} aria-pressed={filter.week === w.week} onClick={() => setFilter({ ...filter, week: filter.week === w.week ? '' : w.week })}>
              <span><strong className="pl-week">{fmtDate(w.week).slice(0, 5)}–{fmtDate(weekEnd(w.week)).slice(0, 5)}</strong><em>{fmtNum(w.left)}</em></span>
              <i className="ct-meter"><i style={{ width: `${w.sewn}%` }} /></i>
              <dl><span>Jobs <b>{w.jobs}</b></span><span>Sewn <b>{w.sewn}%</b></span></dl>
              <small>{w.miss ? `${w.miss} late or will miss` : w.late ? `${w.late} with a late step` : w.left ? 'In time' : 'Shipped'}</small>
            </button>)}
          </div></div>
          <div><h3>Steps of the T&amp;A · late jobs</h3>{!steps.length && <p className="tv-none">No dates in the T&amp;A</p>}<div className="qc-lines">
            {steps.map((s) => <button type="button" key={s.key} className={`qc-line ${tone(s.tone)}`} aria-pressed={step === s.key} onClick={() => setStep(step === s.key ? '' : s.key)}>
              <span><strong className="ct-name">{s.name}</strong><em>{s.late}</em></span>
              <dl><span>This week <b>{s.due}</b></span><span>Open <b>{s.open}</b></span></dl>
              <small>{s.worst ? `Longest ${s.worst} days late` : s.next ? `Next ${fmtDate(s.next)}` : 'All done'}</small>
            </button>)}
          </div></div>
          <div className="tv-legend"><span><i style={{ background: 'var(--tv-done)' }} />In time</span><span><i style={{ background: 'var(--tv-mid)' }} />Due in {LIMIT.stepDue} days, or a step is late</span><span><i style={{ background: 'var(--tv-due)' }} />Late, or will miss the ship date</span></div>
        </section>
        <aside className="tv-panel">{hits ? <><h3>{STEP_NAME[step]} · {fmtNum(hits.length)} jobs</h3><div className="tv-list">{!hits.length && <p>None</p>}{hits.slice(0, PAGE * 2).map(({ j, s }) => row(j, <><span>{fmtNum(j.orderQty)} pcs</span><b className={s.end < today ? 'is-due' : s.end <= addDays(today, 7) ? 'is-mid' : ''}>{s.end < today ? `${s.days} d` : fmtDate(s.end).slice(0, 5)}</b></>, j.buyer))}</div></>
          : f.on ? <Found jobs={shown} today={today} onJob={onJob} /> : <>
            <h3>Will miss the ship date</h3>
            <div className="tv-list">{!miss.length && <p>None</p>}{miss.slice(0, PAGE).map((j) => row(j, <><span>{fmtDate(j.ccd).slice(0, 5)}</span><b className="is-due">+{j.slip} d</b></>, j.lineName ? `line ${j.lineName}` : j.buyer))}</div>
            <h3>Late and next steps</h3>
            <div className="tv-list">{!next.length && <p>None</p>}{next.slice(0, PAGE).map(({ j, s }) => row(j, <b className={s.end < today ? 'is-due' : s.end <= addDays(today, 7) ? 'is-mid' : ''}>{fmtDate(s.end).slice(0, 5)}</b>, STEP_NAME[s.key]))}</div>
          </>}</aside>
      </div>
    </div>
  );
}

function Found({ jobs, today, onJob }: { jobs: PlanRow[]; today: string; onJob: (id: string) => void }) {
  const list = useMemo(() => [...jobs].sort((a, b) => Number(a.shipped) - Number(b.shipped) || (a.ccd || '9').localeCompare(b.ccd || '9')), [jobs]), [more, setMore] = useState({ jobs, count: PAGE }), count = more.jobs === jobs ? more.count : PAGE;
  return <>
    <h3>{fmtNum(list.length)} {list.length === 1 ? 'job' : 'jobs'} found</h3>
    <div className="tv-list">
      {!list.length && <p className="tv-none">Nothing found</p>}
      {list.slice(0, count).map((j) => { const s = stateOf(j, today), n = nextStep(j); return <article key={j.id} className="tv-result">
        <button type="button" onClick={() => onJob(j.id)}><strong>{jobText(j)}</strong><span>{j.buyer}</span><b className={tone(STATE_TONE[s])}>{STATE[s][0]}</b></button>
        <p>{[j.styleNo, j.ccd && `Ship ${fmtDate(j.ccd)}`, j.lineName && `Line ${j.lineName}`, j.merchandiser].filter(Boolean).join(' · ')}</p>
        <StepBar job={j} today={today} />
        <div className="tv-item"><dl><div><dt>Order</dt><dd>{fmtNum(j.orderQty)}</dd></div><div><dt>Cut</dt><dd>{fmtNum(j.cut)}</dd></div><div><dt>Sewn</dt><dd>{fmtNum(j.sewn)}</dd></div><div><dt>Shipped</dt><dd>{fmtNum(j.ship)}</dd></div></dl>{n && <p>Next: {STEP_NAME[n.key]}, {fmtDate(n.end)}</p>}</div>
      </article>; })}
      {list.length > count && <button type="button" className="tv-more" onClick={() => setMore({ jobs, count: count + PAGE })}>{fmtNum(list.length - count)} more</button>}
    </div>
  </>;
}
