'use client';
import { Maximize2, Search, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { byJob, bySewingLine, byTable, CuttingData, daysSince, filterLines, Flow, Info, Job, Joined, lateJobs, Loose, outside, percent, PlanLine, stateOf, sum } from '../../lib/cutting';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { isFiltered, NO_FILTER, QualityFilter } from '../../lib/quality';
import { PagePath } from '../PagePath';
import { LIMIT } from '../../lib/limits';
import '../trims/tv-board.css';
import '../quality/quality.css';
import '../ie/ie.css';
import './cutting.css';

const PAGE = 40, tone = (t: string) => (t ? `is-${t}` : ''), FROM = { IE: 'IE target', PLAN: 'line plan', AVERAGE: 'own average' };
const STATE = { LATE: ['Late', 'due'], OPEN: ['To cut', 'mid'], PART: ['Cutting', 'mid'], OUT: ['Print / emb', 'mid'], READY: ['Ready', 'done'], SEWING: ['On the line', 'done'] } as const;

/** Cutting tables with plan against cut, sewing lines with their input in hand; on the right what runs dry or late, or the jobs that the filter has found. For a TV and for the PC. */
export default function CuttingBoard({ data, info, jobs, plan, loose, flow, period, filter, setFilter, table, setTable, filters, onJob }: {
  data: CuttingData; info: Map<string, Info>; jobs: Joined<Job>[]; plan: Joined<PlanLine>[]; loose: Joined<Loose>[]; flow: Joined<Flow>[]; period: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; table: string | null; setTable: (t: string | null) => void; filters: React.ReactNode; onJob: (styleId: string) => void;
}) {
  const board = useRef<HTMLDivElement>(null), [now, setNow] = useState(() => new Date()), { today } = data;
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  // The rows come without the line filter, so a pressed line filters figures and the right side while the other lines stay on the board.
  const tables = useMemo(() => byTable(data.tables, plan, loose, today), [data.tables, plan, loose, today]), lines = useMemo(() => bySewingLine(data.sewing, data.jobs), [data.sewing, data.jobs]);
  const onBoard = useMemo(() => filterLines(lines, info, filter, 'line'), [lines, info, filter]), own = filter.line ? onBoard.filter((l) => l.key === filter.line) : onBoard;
  const mine = useMemo(() => {
    const atTable = table === null ? null : new Set(tables.find((t) => t.code === table)?.jobs), atLine = filter.line ? new Set(lines.filter((l) => l.key === filter.line).flatMap((l) => [...l.jobs, ...l.next].map((j) => j.styleId))) : null;
    return (id: string) => (!atTable || atTable.has(id)) && (!atLine || atLine.has(id));
  }, [table, tables, lines, filter.line]);
  const shown = useMemo(() => jobs.filter((j) => mine(j.styleId)), [jobs, mine]), late = useMemo(() => lateJobs(shown, today), [shown, today]), out = useMemo(() => outside(shown, today), [shown, today]);
  const t = byTable(data.tables, plan.filter((l) => mine(l.styleId)), loose.filter((l) => mine(l.styleId)), today).filter((x) => table === null || x.code === table), planned = sum(t, (x) => x.planned), met = sum(t, (x) => x.met), input = sum(flow.filter((f) => f.process === 'INPUT' && mine(f.styleId) && (!filter.line || f.sewLine === filter.line)), (f) => f.qty);
  const dry = own.filter((l) => l.tone === 'due' && (table === null || [...l.jobs, ...l.next].some((j) => mine(j.styleId)))).sort((a, b) => (a.days || 0) - (b.days || 0)), short = t.some((x) => x.tone === 'due'), found = isFiltered(filter) || table !== null;
  const cards: [string, string, string, string][] = [
    ['Planned to cut', fmtNum(planned), 'pcs', ''], ['Cut', fmtNum(sum(t, (x) => x.cut)), 'pcs', ''], ['Plan reached', planned ? `${percent(met, planned)}%` : '—', 'of the plan', !planned ? '' : met >= planned ? 'done' : short ? 'due' : 'mid'], ['Given to sewing', fmtNum(input), 'pcs', ''],
    ['Left to cut', fmtNum(sum(shown, (j) => j.balance)), `${fmtNum(late.length)} jobs late`, late.length ? 'due' : 'done'], ['Print and emb', fmtNum(sum(out, (o) => o.qty)), 'pcs outside', out.length ? 'mid' : 'done'], ['Ready for input', fmtNum(sum(shown, (j) => j.ready)), 'pcs', ''], ['Lines running dry', String(dry.length), 'under half a day', dry.length ? 'due' : 'done'],
  ];
  const clear = () => { setFilter(NO_FILTER); setTable(null); }, floors = [...new Set(onBoard.map((l) => l.floor))];
  return (
    <div className="tv-board qc-tv ie-tv ct-tv" ref={board} data-fx-ignore>
      <header className="tv-head">
        <div><PagePath section={{ name: 'Cutting & Input' }} /><h2>Cutting and input</h2></div>
        <label className="tv-search"><Search size={20} aria-hidden /><input type="text" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} placeholder="Job or line" aria-label="Search job or line on the board" /></label>
        <div className="tv-filter">{filters}{found && <button type="button" onClick={clear} aria-label="Clear board filters"><X size={18} /></button>}</div>
        <time>{period} · {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' })}</time>
        <button type="button" className="tv-full" onClick={() => { void board.current?.requestFullscreen?.(); }} aria-label="Full screen"><Maximize2 size={18} /></button>
      </header>
      <section className="tv-cards">{cards.map(([label, value, unit, c]) => <div key={label} className={`tv-card ${tone(c)}`}><span>{label}</span><strong>{value}</strong><small>{unit}</small></div>)}</section>
      <div className="tv-body">
        <section className="qc-map" aria-label="Cutting tables and sewing lines">
          <div><h3>Cutting tables · cut against plan</h3><div className="qc-lines">
            {tables.map((x) => <button type="button" key={x.code} className={`qc-line ${tone(x.tone)}`} aria-pressed={table === x.code} onClick={() => setTable(table === x.code ? null : x.code)}>
              <span><strong>{x.code || 'No table'}</strong><em>{x.reached === null ? '—' : `${x.reached}%`}</em></span>
              <i className="ct-meter"><i style={{ width: `${Math.min(100, x.reached || 0)}%` }} /></i>
              <dl><span><b>{fmtNum(x.cut)}</b>{x.planned ? ` / ${fmtNum(x.planned)}` : ' pcs'}</span><span>{x.floor}</span></dl>
              <small>{x.jobs.map((id) => displayJobNo(info.get(id)!.jobNo, info.get(id)!.buyer)).join(', ') || 'Nothing planned'}</small>
            </button>)}
          </div></div>
          {!onBoard.length && <div><h3>Sewing lines · input in hand</h3><p className="tv-none">{lines.length ? 'No line found' : 'No line has input or a running target'}</p></div>}
          {floors.map((floor) => <div key={floor}><h3>{floor} · input in hand</h3><div className="qc-lines">
            {onBoard.filter((l) => l.floor === floor).map((l) => <button type="button" key={l.key} className={`qc-line ${tone(l.tone)}`} aria-pressed={filter.line === l.key} title={l.targetFrom ? `Day target from ${FROM[l.targetFrom]}` : 'No day target'} onClick={() => setFilter({ ...filter, line: filter.line === l.key ? '' : l.key })}>
              <span><strong>{l.line}</strong><em>{l.days === null ? '—' : l.days}<sub>{l.days === null ? '' : l.days === 1 ? ' day' : ' days'}</sub></em></span>
              <i className="ct-meter"><i style={{ width: `${Math.min(100, ((l.days || 0) / 2) * 100)}%` }} /></i>
              <dl><span><b>{fmtNum(l.pieces)}</b> pcs</span><span>{l.target ? <>Target <b>{fmtNum(l.target)}</b></> : 'No target'}</span></dl>
              <small>{l.jobs.filter((j) => j.wip > 0).map((j) => { const i = info.get(j.styleId); return i ? displayJobNo(i.jobNo, i.buyer) : ''; }).filter(Boolean).join(', ') || 'No input on the line'}</small>
              <small>{l.next[0] ? <>Next {displayJobNo(l.next[0].jobNo, l.next[0].buyer)}{l.next[0].ready ? <b className="ct-go"> {fmtNum(l.next[0].ready)} ready</b> : ' not ready'}</> : 'No next job'}</small>
            </button>)}
          </div></div>)}
          <div className="tv-legend"><span><i style={{ background: 'var(--tv-done)' }} />Plan cut, or enough input</span><span><i style={{ background: 'var(--tv-mid)' }} />Cutting now, or under {LIMIT.inputAmber} day of input</span><span><i style={{ background: 'var(--tv-due)' }} />Short, or under {LIMIT.inputRed} day of input</span></div>
        </section>
        <aside className="tv-panel">{found ? <Found jobs={shown} today={today} onJob={onJob} /> : <>
          <h3>Lines running dry</h3>
          <div className="tv-list">{!dry.length && <p>None</p>}{dry.slice(0, PAGE).map((l) => <button key={l.key} type="button" className="tv-wait" onClick={() => setFilter({ ...filter, line: l.key })}><span><strong>{l.line}</strong> {l.ready ? `${fmtNum(l.ready)} pcs ready` : 'nothing ready'}</span><span>{fmtNum(l.pieces)} pcs</span><b className="is-due">{l.days} d</b></button>)}</div>
          <h3>Late to cut · {fmtNum(late.length)}</h3>
          <div className="tv-list">{!late.length && <p>None</p>}{late.slice(0, PAGE).map((j) => <button key={j.styleId} type="button" className="tv-wait" onClick={() => onJob(j.styleId)}><span><strong>{displayJobNo(j.jobNo, j.buyer)}</strong> {j.buyer}</span><span>{fmtNum(j.balance)} pcs</span><b className={j.sewingStart! < today ? 'is-due' : 'is-mid'}>{fmtDate(j.sewingStart).slice(0, 5)}</b></button>)}</div>
          <h3>At print and embroidery</h3>
          <div className="tv-list">{!out.length && <p>None</p>}{out.slice(0, PAGE).map((j) => <button key={j.styleId} type="button" className="tv-wait" onClick={() => onJob(j.styleId)}><span><strong>{displayJobNo(j.jobNo, j.buyer)}</strong> {j.buyer}</span><span>{fmtNum(j.qty)} pcs</span><b className={(j.days || 0) > 7 ? 'is-due' : 'is-mid'}>{j.days === null ? '' : `${j.days} d`}</b></button>)}</div>
        </>}</aside>
      </div>
    </div>
  );
}

/** The jobs behind the filter, the one whose sewing starts first on top. */
function Found({ jobs, today, onJob }: { jobs: Job[]; today: string; onJob: (id: string) => void }) {
  const list = useMemo(() => byJob(jobs), [jobs]), [more, setMore] = useState({ jobs, count: PAGE }), count = more.jobs === jobs ? more.count : PAGE;
  return <>
    <h3>{fmtNum(list.length)} {list.length === 1 ? 'job' : 'jobs'} found</h3>
    <div className="tv-list">
      {!list.length && <p className="tv-none">No open job found</p>}
      {list.slice(0, count).map((j) => { const [label, c] = STATE[stateOf(j, today)], days = daysSince(j.colors.map((x) => x.outSince).filter(Boolean).sort()[0] || null, today); return <article key={j.styleId} className="tv-result">
        <button type="button" onClick={() => onJob(j.styleId)}><strong>{displayJobNo(j.jobNo, j.buyer)}</strong><span>{j.buyer}</span><b className={tone(c)}>{label}</b></button>
        <p>{[j.styleNo, j.ccd && `Ship ${fmtDate(j.ccd)}`, j.merchandiser].filter(Boolean).join(' · ')}</p>
        <div className="tv-item"><div><span>{[j.line && `Line ${j.line}`, j.sewingStart && `sewing ${fmtDate(j.sewingStart)}`].filter(Boolean).join(', ') || 'No line planned'}</span></div>
          <dl><div><dt>Order</dt><dd>{fmtNum(j.orderQty)}</dd></div><div><dt>Cut</dt><dd>{fmtNum(j.cut)}</dd></div><div><dt>Left</dt><dd className={j.balance ? tone(c) : 'is-done'}>{fmtNum(j.balance)}</dd></div><div><dt>Input</dt><dd>{fmtNum(j.input)}</dd></div></dl>
          <p>{[j.ready ? `${fmtNum(j.ready)} ready` : '', j.atPrint + j.atEmb ? `${fmtNum(j.atPrint + j.atEmb)} outside${days ? ` for ${days} days` : ''}` : '', j.planned ? `${fmtNum(j.planned)} planned` : '', j.fabricPct === null ? '' : `Fabric ${j.fabricPct}%`].filter(Boolean).join(' · ')}</p></div>
      </article>; })}
      {list.length > count && <button type="button" className="tv-more" onClick={() => setMore({ jobs, count: count + PAGE })}>{fmtNum(list.length - count)} more</button>}
    </div>
  </>;
}
