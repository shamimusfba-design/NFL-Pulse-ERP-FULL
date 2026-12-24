'use client';
import { Maximize2, Search, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { byJob, showPct, toneOf, totals } from '../../lib/ie';
import { isFiltered, NO_FILTER, QualityFilter } from '../../lib/quality';
import { Built, dhuPct, hourText, isDry, lateOnLine, lineTiles, rejectPct, SewData, SewJob, sum } from '../../lib/sewing';
import { PagePath } from '../PagePath';
import { LIMIT } from '../../lib/limits';
import '../trims/tv-board.css';
import '../quality/quality.css';
import '../ie/ie.css';
import '../cutting/cutting.css';
import './sewing.css';

const PAGE = 40, tone = (t: string) => (t ? `is-${t}` : ''), jobText = (j: { jobNo: string; buyer: string }) => displayJobNo(j.jobNo, j.buyer), short = (d: string | null) => fmtDate(d).slice(0, 5);

/** Every sewing line with its hours, target and input in hand; on the right what needs a look, or the jobs that the filter or the pressed line has found. For a TV and for the PC. */
export default function SewingBoard({ data, rows, missing, period, filter, setFilter, filters, onJob, onMissing, wall }: {
  data: SewData; /** without the line filter */ rows: Built; missing: Map<string, number[]>; period: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; onJob?: (styleId: string) => void; onMissing?: (line: string) => void; wall?: boolean;
}) {
  const { dhuLimit } = data, board = useRef<HTMLDivElement>(null), [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  // A wall screen that stays on one floor keeps its alerts. Lines that only have a next job are shown when somebody looks for a job.
  const found = isFiltered({ ...filter, floor: wall ? '' : filter.floor }), looking = found && isFiltered({ ...filter, line: '' }), tiles = useMemo(() => lineTiles(data, rows, missing, looking), [data, rows, missing, looking]), floors = [...new Set(tiles.map((l) => l.floor))];
  // A pressed line filters the figures and the right side; the other lines stay on the board.
  const mine = <T extends { lineId?: string | null }>(l: T[]) => (filter.line ? l.filter((r) => r.lineId === filter.line) : l), own = filter.line ? tiles.filter((t) => t.key === filter.line) : tiles;
  const made = mine(rows.rows), t = totals(made), dhu = dhuPct(mine(rows.checks)), reject = rejectPct(mine(rows.flow)), wip = sum(own, (l) => l.wip), input = sum(mine(rows.flow).filter((f) => f.process === 'INPUT'), (f) => f.qty);
  const behind = own.filter((l) => l.tone === 'due').sort((a, b) => a.total.achievement! - b.total.achievement!), dry = own.filter(isDry).sort((a, b) => a.days! - b.days!), late = useMemo(() => lateOnLine(rows.jobs), [rows.jobs]), open = own.filter((l) => l.missing.length);
  const cards: [string, string, string, string][] = [
    ['Output', fmtNum(t.output), 'pcs', ''], ['Target due', fmtNum(t.due), 'pcs', ''], ['Achievement', showPct(t.achievement), 'lines with a target', toneOf(t.achievement)], ['Lines sewing', String(t.lines), `of ${fmtNum(own.length)}`, ''],
    ['Lines behind', String(behind.length), 'below 80%', behind.length ? 'due' : 'done'], ['On the lines', fmtNum(wip), `pcs · input ${fmtNum(input)}`, dry.length ? 'mid' : ''], ['Reject', showPct(reject), 'of the output', ''], ['DHU', showPct(dhu), `limit ${dhuLimit}%`, dhu === null ? '' : dhu >= dhuLimit ? 'due' : 'done'],
  ];
  return (
    <div className={`tv-board qc-tv ie-tv ct-tv sw-tv ${wall ? 'is-wall' : ''} ${wall && floors.length === 1 ? 'is-one' : ''}`} ref={board} data-fx-ignore>
      <header className="tv-head">
        <div><PagePath section={{ name: 'Sewing & Finishing' }} /><h2>Sewing lines</h2></div>
        <label className="tv-search"><Search size={20} aria-hidden /><input type="text" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} placeholder="Job or line" aria-label="Search job or line on the board" /></label>
        <div className="tv-filter">{filters}{isFiltered(filter) && <button type="button" onClick={() => setFilter(NO_FILTER)} aria-label="Clear board filters"><X size={18} /></button>}</div>
        <time>{period} · {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' })}</time>
        <button type="button" className="tv-full" onClick={() => { void board.current?.requestFullscreen?.(); }} aria-label="Full screen"><Maximize2 size={18} /></button>
      </header>
      <section className="tv-cards">{cards.map(([label, value, unit, c]) => <div key={label} className={`tv-card ${tone(c)}`}><span>{label}</span><strong>{value}</strong><small>{unit}</small></div>)}</section>
      <div className="tv-body">
        <section className="qc-map" aria-label="Sewing lines">
          {!tiles.length && <p className="tv-none">{found ? 'No line found' : 'No input, output or target on any line in this period'}</p>}
          {floors.map((floor) => { const f = totals(rows.rows.filter((r) => r.floor === floor)); return <div key={floor}><h3>{floor} · {fmtNum(f.output)} pcs · {showPct(f.achievement)}</h3><div className="qc-lines">
            {tiles.filter((l) => l.floor === floor).map((l) => <button type="button" key={l.key} className={`qc-line ${tone(l.tone)}`} aria-pressed={filter.line === l.key} onClick={() => setFilter({ ...filter, line: filter.line === l.key ? '' : l.key })}>
              <span><strong>{l.line}</strong><em>{showPct(l.total.achievement)}</em></span>
              <span className="qc-hours">{[...l.boxes.map((b) => ({ ...b, style: tone(b.tone) })), ...l.missing.map((h) => ({ label: String(h), title: `Hour ${h}: not entered`, style: 'is-none' }))].sort((a, b) => (l.missing.length ? Number(a.label) - Number(b.label) : 0)).map((b) => <i key={b.label + b.style} className={b.style} title={b.title}>{b.label}</i>)}</span>
              <dl><span><b>{fmtNum(l.total.output)}</b>{l.total.due ? ` / ${fmtNum(l.total.due)}` : ' pcs'}</span>{l.dhu !== null && <span className={l.dhu >= dhuLimit ? 'is-bad' : ''}>DHU <b>{l.dhu}%</b></span>}</dl>
              <i className="ct-meter" style={{ '--c': `var(--tv-${l.hand || 'line'})` } as React.CSSProperties}><i style={{ width: `${Math.min(100, ((l.days || 0) / 2) * 100)}%` }} /></i>
              <small>{fmtNum(l.wip)} on line{l.days === null ? '' : ` · ${l.days} ${l.days === 1 ? 'day' : 'days'}`}</small>
              <small>{l.jobs.map(jobText).join(', ') || 'No job'}</small>
              {l.next && <small>Next {jobText(l.next)} · {short(l.next.start)}</small>}
            </button>)}
          </div></div>; })}
          <div className="tv-legend"><span><i style={{ background: 'var(--tv-done)' }} />Target reached</span><span><i style={{ background: 'var(--tv-mid)' }} />{LIMIT.lineAmber}% or more</span><span><i style={{ background: 'var(--tv-due)' }} />Below {LIMIT.lineAmber}%</span><span>Bar: input in hand, red under {LIMIT.inputRed} day</span></div>
        </section>
        <aside className="tv-panel">{found ? <Found rows={rows} line={filter.line} onJob={onJob} /> : <>
          <h3>Behind the target</h3>
          <div className="tv-list">{!behind.length && <p>None</p>}{behind.slice(0, PAGE).map((l) => <button key={l.key} type="button" className="tv-wait" onClick={() => setFilter({ ...filter, line: l.key })}><span><strong>{l.line}</strong> {l.jobs.map(jobText).join(', ')}</span><span>{fmtNum(l.total.output - l.total.due)}</span><b className="is-due">{showPct(l.total.achievement)}</b></button>)}</div>
          <h3>Hours not entered</h3>
          <div className="tv-list">{!open.length && <p>None</p>}{open.slice(0, PAGE).map((l) => <button key={l.key} type="button" className="tv-wait" onClick={() => (onMissing || ((line: string) => setFilter({ ...filter, line })))(l.key)}><span><strong>{l.line}</strong> {l.jobs.map(jobText).join(', ')}</span><span /><b className="is-mid">{hourText(l.missing)}</b></button>)}</div>
          <h3>Input runs out</h3>
          <div className="tv-list">{!dry.length && <p>None</p>}{dry.slice(0, PAGE).map((l) => <button key={l.key} type="button" className="tv-wait" onClick={() => setFilter({ ...filter, line: l.key })}><span><strong>{l.line}</strong> {l.next ? `next ${jobText(l.next)}` : l.jobs.map(jobText).join(', ')}</span><span>{fmtNum(l.wip)} pcs</span><b className="is-due">{l.days} d</b></button>)}</div>
          <h3>Will miss the ship date</h3>
          <div className="tv-list">{!late.length && <p>None</p>}{late.slice(0, PAGE).map((j) => <button key={j.styleId} type="button" className="tv-wait" onClick={() => (onJob ? onJob(j.styleId) : setFilter({ ...NO_FILTER, q: j.jobNo }))}><span><strong>{jobText(j)}</strong> {j.buyer}</span><span>{fmtNum(j.orderQty - j.sewn)} left</span><b className="is-due">{short(j.ccd)}</b></button>)}</div>
        </>}</aside>
      </div>
    </div>
  );
}

export const STATE_TONE: Record<SewJob['state'], [string, string]> = { LATE: ['Will miss ship date', 'due'], BEHIND: ['Behind', 'mid'], RUNNING: ['Running', 'done'], TO_START: ['To start', ''], NO_LINE: ['No line', 'mid'], DONE: ['Sewn', 'done'] };
/** The jobs behind the filter: first the ones on the lines, then the ones that start next. */
function Found({ rows, line, onJob }: { rows: Built; line: string; onJob?: (id: string) => void }) {
  const list = useMemo(() => {
    const on = new Map(byJob(rows.rows.filter((r) => !line || r.key === line), []).map((j) => [j.id, j])), wait = new Map<string, number>(); for (const w of rows.waiting) if (!line || w.key === line) wait.set(w.styleId, (wait.get(w.styleId) || 0) + Math.max(0, w.wip));
    return rows.jobs.filter((j) => on.has(j.styleId) || wait.has(j.styleId) || (j.state !== 'DONE' && (!line || j.lineId === line))).map((j) => ({ ...j, made: on.get(j.styleId), here: wait.get(j.styleId) || 0 })).sort((a, b) => Number(!a.made && !a.here) - Number(!b.made && !b.here) || (a.start || '9').localeCompare(b.start || '9'));
  }, [rows, line]);
  const [more, setMore] = useState({ list, count: PAGE }), count = more.list === list ? more.count : PAGE;
  return <>
    <h3>{fmtNum(list.length)} {list.length === 1 ? 'job' : 'jobs'} found</h3>
    <div className="tv-list">
      {!list.length && <p className="tv-none">Nothing found</p>}
      {list.slice(0, count).map((j) => { const [label, c] = STATE_TONE[j.state]; return <article key={j.styleId} className="tv-result">
        <button type="button" onClick={() => onJob?.(j.styleId)}><strong>{jobText(j)}</strong><span>{j.buyer}</span><b className={tone(c)}>{label}</b></button>
        <p>{[j.styleNo, j.ccd && `Ship ${fmtDate(j.ccd)}`, j.merchandiser].filter(Boolean).join(' · ')}</p>
        <div className="tv-item"><div><span>{[j.made?.lines.length || j.lineName ? `Line ${j.made?.lines.join(', ') || j.lineName}` : 'No line', j.start && `plan ${short(j.start)} to ${short(j.finish)}`].filter(Boolean).join(', ')}</span></div>
          <dl><div><dt>Output</dt><dd>{fmtNum(j.made?.total.output || 0)}</dd></div><div><dt>Reached</dt><dd className={tone(toneOf(j.made?.total.achievement ?? null))}>{showPct(j.made?.total.achievement)}</dd></div><div><dt>On line</dt><dd>{fmtNum(j.here)}</dd></div><div><dt>Left</dt><dd>{fmtNum(Math.max(0, j.orderQty - j.sewn))}</dd></div></dl>
          <p>{[`${fmtNum(j.sewn)} of ${fmtNum(j.orderQty)} sewn`, j.forecast && (j.sewn || j.input) ? `ends ${fmtDate(j.forecast)}` : ''].filter(Boolean).join(' · ')}</p></div>
      </article>; })}
      {list.length > count && <button type="button" className="tv-more" onClick={() => setMore({ list, count: count + PAGE })}>{fmtNum(list.length - count)} more</button>}
    </div>
  </>;
}
