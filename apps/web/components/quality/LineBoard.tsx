'use client';
import { Maximize2, Search, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { byJob, byLine, Check, dhuTone, FollowUp, isFiltered, Limits, NO_FILTER, oqlTone, QualityFilter, showPct, topDefects, kpis, isLine } from '../../lib/quality';
import { PagePath } from '../PagePath';
import '../trims/tv-board.css';

const PAGE = 40, HOURS = Array.from({ length: 10 }, (_, i) => i + 1);
const tone = (t: string) => (t ? `is-${t}` : '');

/** Every sewing line with its DHU by hour, and on the right the jobs that the filter or the pressed line has found. Made for a TV and for the PC. */
export default function LineBoard({ rows, follow, limits, period, filter, setFilter, filters, onJob, onFollow }: {
  rows: Check[]; follow: FollowUp[]; limits: Limits; period: React.ReactNode; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; onJob: (styleId: string) => void; onFollow: (f: FollowUp) => void;
}) {
  const board = useRef<HTMLDivElement>(null), [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  // A pressed line filters the right side and the figures; the other lines stay on the board.
  const shown = useMemo(() => (filter.line ? rows.filter((r) => r.lineId === filter.line) : rows), [rows, filter.line]);
  const lines = useMemo(() => byLine(rows), [rows]), floors = useMemo(() => [...new Set(lines.map((l) => l.floor))], [lines]), k = useMemo(() => kpis(shown, limits), [shown, limits]);
  const open = follow.filter((f) => f.state !== 'DONE' && (!filter.line || f.lineId === filter.line)), hours = useMemo(() => HOURS.concat([...new Set(rows.flatMap((r) => (r.hour && r.hour > 10 ? [r.hour] : [])))].sort((a, b) => a - b)), [rows]);
  const cards: [string, string, string, string][] = [
    ['DHU', showPct(k.dhu), `limit ${limits.dhu}%`, dhuTone(k.dhu, limits.dhu)], ['OQL', showPct(k.oql), `limit ${limits.oql}%`, oqlTone(k.oql, limits.oql)], ['Checked', fmtNum(k.checked), 'pcs', ''], ['Defective', fmtNum(k.defective), 'pcs', ''],
    ['Lines over the limit', String(k.linesOver), `of ${byLine(shown).length}`, k.linesOver ? 'due' : 'done'], ['Audits passed', String(k.passed), `of ${k.audits}`, k.audits && k.passed === k.audits ? 'done' : ''],
    ['Audits failed', String(k.audits - k.passed), 'audits', k.audits > k.passed ? 'due' : ''], ['Follow-up open', String(open.length), `${open.filter((f) => f.state === 'LATE').length} late`, open.length ? 'mid' : 'done'],
  ];
  return (
    <div className="tv-board qc-tv" ref={board} data-fx-ignore>
      <header className="tv-head">
        <div><PagePath section={{ name: 'Garments Quality' }} /><h2>Quality by line</h2></div>
        <label className="tv-search"><Search size={20} aria-hidden /><input type="text" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} placeholder="Job or line" aria-label="Search job or line on the board" /></label>
        <div className="tv-filter">{filters}{isFiltered(filter) && <button type="button" onClick={() => setFilter(NO_FILTER)} aria-label="Clear board filters"><X size={18} /></button>}</div>
        <time>{period} · {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' })}</time>
        <button type="button" className="tv-full" onClick={() => { void board.current?.requestFullscreen?.(); }} aria-label="Full screen"><Maximize2 size={18} /></button>
      </header>
      <section className="tv-cards">{cards.map(([label, value, unit, t]) => <div key={label} className={`tv-card ${tone(t)}`}><span>{label}</span><strong>{value}</strong><small>{unit}</small></div>)}</section>
      <div className="tv-body">
        <section className="qc-map" aria-label="Sewing lines">
          {!lines.length && <p className="tv-none">No line check in this period</p>}
          {floors.map((floor) => <div key={floor}><h3>{floor}</h3><div className="qc-lines">
            {lines.filter((l) => l.floor === floor).map((l) => <button type="button" key={l.lineId} className={`qc-line ${tone(dhuTone(l.dhu, limits.dhu))}`} aria-pressed={filter.line === l.lineId} onClick={() => setFilter({ ...filter, line: filter.line === l.lineId ? '' : l.lineId })}>
              <span><strong>{l.line}</strong><em>{showPct(l.dhu)}</em></span>
              <span className="qc-hours">{hours.map((h) => { const v = l.hours.get(h); return <i key={h} className={v === undefined ? '' : tone(dhuTone(v, limits.dhu))} title={`Hour ${h}: ${showPct(v)}`}>{v === undefined ? '' : h}</i>; })}</span>
              <small>{l.jobs.map((j) => displayJobNo(j.jobNo, j.buyer)).join(', ')}</small><small>{l.top || 'No defect'}</small>
            </button>)}
          </div></div>)}
          <div className="tv-legend"><span><i style={{ background: 'var(--tv-done)' }} />In control</span><span><i style={{ background: 'var(--tv-mid)' }} />{limits.dhu * 0.75}% or more</span><span><i style={{ background: 'var(--tv-due)' }} />{limits.dhu}% or more</span><span>Small boxes: DHU by hour</span></div>
        </section>
        <aside className="tv-panel">{isFiltered(filter) ? <Found rows={shown} limits={limits} onJob={onJob} /> : <>
          <h3>Needs action</h3>
          <div className="tv-list">{!open.length && <p>None</p>}{open.slice(0, PAGE).map((f) => <button key={f.refKey} type="button" className="tv-wait" onClick={() => onFollow(f)}><span><strong>{f.kind === 'LINE' ? `Line ${f.lineName}` : 'Final audit'}</strong> {f.jobs.join(', ')} {f.top}</span><span>{fmtDate(f.date).slice(0, 5)}</span><b className={f.state === 'OPEN' ? 'is-mid' : 'is-due'}>{f.value === null ? (f.state === 'LATE' ? 'Late' : 'Open') : showPct(f.value)}</b></button>)}</div>
          <h3>Top defects</h3>
          <Defects rows={rows.filter(isLine)} />
        </>}</aside>
      </div>
    </div>
  );
}
function Defects({ rows }: { rows: Check[] }) {
  const top = topDefects(rows).slice(0, 6), best = top[0]?.qty || 1;
  return <div className="tv-list is-short">{!top.length && <p>None</p>}{top.map((d) => <div key={d.name} className="qc-defect"><span>{d.name}</span><b>{fmtNum(d.qty)}</b><i style={{ width: `${(d.qty / best) * 100}%` }} /></div>)}</div>;
}
/** The jobs behind the filter, worst DHU first. */
function Found({ rows, limits, onJob }: { rows: Check[]; limits: Limits; onJob: (styleId: string) => void }) {
  const jobs = useMemo(() => byJob(rows), [rows]), [more, setMore] = useState({ rows, count: PAGE }), count = more.rows === rows ? more.count : PAGE;
  return <>
    <h3>{fmtNum(jobs.length)} {jobs.length === 1 ? 'job' : 'jobs'} found</h3>
    <div className="tv-list">
      {!jobs.length && <p className="tv-none">Nothing found</p>}
      {jobs.slice(0, count).map((j) => <article key={j.styleId} className="tv-result">
        <button type="button" onClick={() => onJob(j.styleId)}><strong>{displayJobNo(j.job.jobNo, j.job.buyer)}</strong><span>{j.job.buyer}</span><b className={j.audit ? (j.audit.result === 'PASS' ? 'is-done' : j.audit.releasedAt ? 'is-mid' : 'is-due') : ''}>{j.audit ? (j.audit.result === 'PASS' ? 'Audit passed' : j.audit.releasedAt ? 'Released' : 'Audit failed') : 'No audit'}</b></button>
        <p>{[j.job.styleNo, j.job.ccd && `Ship ${fmtDate(j.job.ccd)}`, j.job.merchandiser].filter(Boolean).join(' · ')}</p>
        <div className="tv-item"><div><span>{j.lines.length ? `Line ${j.lines.join(', ')}` : 'No line check'}</span></div>
          <dl><div><dt>DHU</dt><dd className={tone(dhuTone(j.dhu, limits.dhu))}>{showPct(j.dhu)}</dd></div><div><dt>OQL</dt><dd className={tone(oqlTone(j.oql, limits.oql))}>{showPct(j.oql)}</dd></div><div><dt>Checked</dt><dd>{fmtNum(j.checked)}</dd></div><div><dt>Defects</dt><dd>{fmtNum(j.list.filter(isLine).reduce((a, r) => a + r.totalDefects, 0))}</dd></div></dl>
          {j.top.length > 0 && <p>{j.top.map((d) => `${d.name} ${d.qty}`).join(' · ')}</p>}</div>
      </article>)}
      {jobs.length > count && <button type="button" className="tv-more" onClick={() => setMore({ rows, count: count + PAGE })}>{fmtNum(jobs.length - count)} more</button>}
    </div>
  </>;
}
