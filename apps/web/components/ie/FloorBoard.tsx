'use client';
import { Maximize2, Search, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { byJob, byLine, counted, Joined, PlanRow, showPct, Slice, Stop, ToDo, TODO_NAME, toneOf, topReasons, totals } from '../../lib/ie';
import { isFiltered, NO_FILTER, QualityFilter } from '../../lib/quality';
import { PagePath } from '../PagePath';
import { LIMIT } from '../../lib/limits';
import '../trims/tv-board.css';

const PAGE = 40, tone = (t: string) => (t ? `is-${t}` : '');

/** Every sewing line with target, output and efficiency; on the right the lines behind, or the jobs that the filter or the pressed line has found. For a TV and for the PC. */
export default function FloorBoard({ rows, stops, plans, todo, period, filter, setFilter, filters, onLine, onTodo }: {
  rows: Joined<Slice>[]; stops: Joined<Stop>[]; plans: PlanRow[]; todo: ToDo[]; period: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; onLine?: (key: string) => void; onTodo: (t: ToDo) => void;
}) {
  const board = useRef<HTMLDivElement>(null), [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  // A pressed line filters the figures and the right side; the other lines stay on the board.
  const shown = useMemo(() => (filter.line ? rows.filter((r) => r.key === filter.line) : rows), [rows, filter.line]), standing = useMemo(() => (filter.line ? stops.filter((s) => s.key === filter.line) : stops), [stops, filter.line]);
  const lines = useMemo(() => byLine(rows, plans), [rows, plans]), floors = [...new Set(lines.map((l) => l.floor))], t = useMemo(() => totals(shown), [shown]);
  const lost = Math.round(counted(standing).reduce((a, s) => a + s.lost, 0)), open = todo.filter((x) => !filter.line || x.key === filter.line), behind = lines.filter((l) => toneOf(l.total.achievement) === 'due').sort((a, b) => a.total.achievement! - b.total.achievement!), own = filter.line ? lines.filter((l) => l.key === filter.line) : lines;
  const cards: [string, string, string, string][] = [
    ['Output', fmtNum(t.output), 'pcs', ''], ['Target due', fmtNum(t.due), 'pcs', ''], ['Achievement', showPct(t.achievement), 'lines with a target', toneOf(t.achievement)], ['Efficiency', showPct(t.efficiency), t.smv ? `SMV ${t.smv}` : '', ''],
    ['Lines sewing', String(t.lines), `${fmtNum(t.people)} people`, ''], ['Lines behind', String(own.filter((l) => toneOf(l.total.achievement) === 'due').length), `below ${LIMIT.lineAmber}%`, behind.length ? 'due' : 'done'], ['Stoppage', fmtNum(lost), 'minutes lost', lost ? 'mid' : 'done'], ['To enter', String(open.length), 'entries', open.length ? 'mid' : 'done'],
  ];
  return (
    <div className="tv-board qc-tv ie-tv" ref={board} data-fx-ignore>
      <header className="tv-head">
        <div><PagePath section={{ name: 'Industrial & Production Engineering' }} /><h2>Sewing lines</h2></div>
        <label className="tv-search"><Search size={20} aria-hidden /><input type="text" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} placeholder="Job or line" aria-label="Search job or line on the board" /></label>
        <div className="tv-filter">{filters}{isFiltered(filter) && <button type="button" onClick={() => setFilter(NO_FILTER)} aria-label="Clear board filters"><X size={18} /></button>}</div>
        <time>{period} · {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' })}</time>
        <button type="button" className="tv-full" onClick={() => { void board.current?.requestFullscreen?.(); }} aria-label="Full screen"><Maximize2 size={18} /></button>
      </header>
      <section className="tv-cards">{cards.map(([label, value, unit, c]) => <div key={label} className={`tv-card ${tone(c)}`}><span>{label}</span><strong>{value}</strong><small>{unit}</small></div>)}</section>
      <div className="tv-body">
        <section className="qc-map" aria-label="Sewing lines">
          {!lines.length && <p className="tv-none">No target and no sewing output in this period</p>}
          {floors.map((floor) => <div key={floor}><h3>{floor} · {showPct(totals(rows.filter((r) => r.floor === floor)).efficiency)}</h3><div className="qc-lines">
            {lines.filter((l) => l.floor === floor).map((l) => <button type="button" key={l.key} className={`qc-line ${tone(toneOf(l.total.achievement))}`} aria-pressed={filter.line === l.key} onClick={() => setFilter({ ...filter, line: filter.line === l.key ? '' : l.key })}>
              <span><strong>{l.line}</strong><em>{showPct(l.total.achievement)}</em></span>
              <span className="qc-hours">{l.boxes.map((b) => <i key={b.label} className={tone(b.tone)} title={b.title}>{b.label}</i>)}</span>
              <dl><span><b>{fmtNum(l.total.output)}</b>{l.total.due ? ` / ${fmtNum(l.total.due)}` : ''}</span><span>Eff <b>{showPct(l.total.efficiency)}</b></span></dl>
              <small>{l.jobs.map((j) => displayJobNo(j.jobNo, j.buyer)).join(', ')}</small>
            </button>)}
          </div></div>)}
          <div className="tv-legend"><span><i style={{ background: 'var(--tv-done)' }} />Target reached</span><span><i style={{ background: 'var(--tv-mid)' }} />{LIMIT.lineAmber}% or more</span><span><i style={{ background: 'var(--tv-due)' }} />Below {LIMIT.lineAmber}%</span><span>Small boxes: hours of the day</span></div>
        </section>
        <aside className="tv-panel">{isFiltered(filter) ? <Found rows={shown} stops={standing} line={filter.line} onLine={onLine} /> : <>
          <h3>Behind the target</h3>
          <div className="tv-list">{!behind.length && <p>None</p>}{behind.slice(0, PAGE).map((l) => <button key={l.key} type="button" className="tv-wait" onClick={() => setFilter({ ...filter, line: l.key })}><span><strong>{l.line}</strong> {l.jobs.map((j) => displayJobNo(j.jobNo, j.buyer)).join(', ')}</span><span>{fmtNum(l.total.output - l.total.due)}</span><b className="is-due">{showPct(l.total.achievement)}</b></button>)}</div>
          <h3>To enter</h3>
          <div className="tv-list">{!open.length && <p>None</p>}{open.slice(0, PAGE).map((x) => <button key={x.id} type="button" className="tv-wait" onClick={() => onTodo(x)}><span><strong>{x.line}</strong> {TODO_NAME[x.kind]}</span><span>{fmtDate(x.date).slice(0, 5)}</span><b className="is-mid">Open</b></button>)}</div>
          <h3>Stoppages</h3>
          <Reasons stops={stops} />
        </>}</aside>
      </div>
    </div>
  );
}
function Reasons({ stops }: { stops: Stop[] }) {
  const top = topReasons(stops).slice(0, 5), best = top[0]?.lost || 1;
  return <div className="tv-list is-short">{!top.length && <p>None</p>}{top.map((d) => <div key={d.name} className="qc-defect"><span>{d.name}</span><b>{fmtNum(d.lost)} min</b><i style={{ width: `${(d.lost / best) * 100}%` }} /></div>)}</div>;
}
/** The jobs behind the filter, the one furthest behind its target first. */
function Found({ rows, stops, line, onLine }: { rows: Joined<Slice>[]; stops: Joined<Stop>[]; line: string; onLine?: (key: string) => void }) {
  const jobs = useMemo(() => byJob(rows, stops), [rows, stops]), [more, setMore] = useState({ rows, count: PAGE }), count = more.rows === rows ? more.count : PAGE;
  return <>
    <h3>{fmtNum(jobs.length)} {jobs.length === 1 ? 'job' : 'jobs'} found</h3>
    <div className="tv-list">
      {line && onLine && <button type="button" className="tv-more" onClick={() => onLine(line)}>People and target</button>}
      {!jobs.length && <p className="tv-none">Nothing found</p>}
      {jobs.slice(0, count).map((j) => <article key={j.id} className="tv-result">
        <div><strong>{displayJobNo(j.job.jobNo, j.job.buyer)}</strong> <span>{j.job.buyer}</span></div>
        <p>{[j.job.styleNo, j.job.ccd && `Ship ${fmtDate(j.job.ccd)}`, j.job.merchandiser].filter(Boolean).join(' · ')}</p>
        <div className="tv-item"><div><span>Line {j.lines.join(', ')}</span></div>
          <dl><div><dt>Output</dt><dd>{fmtNum(j.total.output)}</dd></div><div><dt>Due</dt><dd>{j.total.due ? fmtNum(j.total.due) : '—'}</dd></div><div><dt>Reached</dt><dd className={tone(toneOf(j.total.achievement))}>{showPct(j.total.achievement)}</dd></div><div><dt>Eff</dt><dd>{showPct(j.total.efficiency)}</dd></div></dl>
          <p>{[j.job.smv ? `SMV ${j.job.smv}${j.job.smvOk || j.job.source === 'MIS' ? '' : ' (not confirmed)'}` : 'No SMV', j.lost ? `${fmtNum(j.lost)} min stoppage` : ''].filter(Boolean).join(' · ')}</p></div>
      </article>)}
      {jobs.length > count && <button type="button" className="tv-more" onClick={() => setMore({ rows, count: count + PAGE })}>{fmtNum(jobs.length - count)} more</button>}
    </div>
  </>;
}
