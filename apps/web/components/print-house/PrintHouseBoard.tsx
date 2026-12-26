'use client';
import { Search, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { sum } from '../../lib/cutting';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { startTone } from '../../lib/outside';
import { approvals, byPlace, PrintHouse, PrintRow, toHand } from '../../lib/print-desk';
import { isFiltered, NO_FILTER, QualityFilter, showPct } from '../../lib/quality';
import TvBoard from '../tv/TvBoard';
import { PRINT_STATE } from './states';
import '../trims/tv-board.css';
import '../quality/quality.css';
import '../ie/ie.css';
import '../cutting/cutting.css';

const PAGE = 40, tone = (t: string) => (t ? `is-${t}` : ''), pcs = (r: { printed: number; reject: number }) => (r.printed + r.reject > 0 ? Math.round((r.reject / (r.printed + r.reject)) * 1000) / 10 : null);

/** The own print house: every table and machine with its production, target and work, and what can be printed now. For a TV and for the PC. */
export default function PrintHouseBoard({ house, rows, period, filter, setFilter, filters, onPart }: { house: PrintHouse; rows: PrintRow[]; period: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; onPart: (id: string) => void }) {
  const [place, setPlace] = useState(''), ids = useMemo(() => new Set(rows.map((r) => r.id)), [rows]), runs = useMemo(() => house.runs.filter((r) => ids.has(r.programId)), [house.runs, ids]);
  const all = useMemo(() => byPlace(house.places, rows, runs), [house.places, rows, runs]), at = place ? all.filter((p) => p.place === place) : all, mine = useMemo(() => (place ? rows.filter((r) => r.places.includes(place)) : rows), [rows, place]);
  const due = approvals(mine, house.today), hand = toHand(rows).filter((r) => !place || r.places.includes(place)), now = mine.filter((r) => r.now > 0).sort((a, b) => (a.sewingStart || '9').localeCompare(b.sewingStart || '9'));
  const made = { printed: sum(at, (p) => p.printed), reject: sum(at, (p) => p.reject) }, own = runs.filter((r) => (!place || r.place === place) && r.target), target = sum(own, (r) => r.target!), pct = target > 0 ? Math.round((sum(own, (r) => r.qty) / target) * 100) : null, reject = pcs(made), found = isFiltered(filter) || !!place;
  const hours = at.filter((p) => p.hours !== null);
  const cards: [string, string, string, string][] = [
    ['Printed', fmtNum(made.printed), 'panels', ''], ['Target', pct === null ? '—' : `${pct}%`, target > 0 ? `of ${fmtNum(target)} panels` : 'No target', pct === null ? '' : pct >= LIMIT.lineGreen ? 'done' : pct >= LIMIT.lineAmber ? 'mid' : 'due'], ['Reject', showPct(reject), `${fmtNum(made.reject)} panels`, reject === null ? '' : reject > LIMIT.outReject ? 'due' : 'done'], ['To print now', fmtNum(sum(now, (r) => r.now)), 'panels in hand', now.length ? 'mid' : ''],
    ['Work left', fmtNum(sum(at, (p) => p.left)), 'panels', ''], ['Hours of work', hours.length ? fmtNum(Math.round(sum(hours, (p) => p.hours!))) : '—', 'at the target', ''], ['Approval due', String(due.length), 'parts', due.some((r) => r.tone === 'due') ? 'due' : due.length ? 'mid' : 'done'], ['To hand over', fmtNum(sum(hand, (r) => r.ready)), 'garments', hand.length ? 'mid' : ''],
  ];
  const line = (r: PrintRow, figure: string, t: string, key = r.id) => <button key={key} type="button" className="tv-wait" onClick={() => onPart(r.id)}><span><strong>{displayJobNo(r.jobNo, r.buyer)}</strong> {r.color}</span><span>{figure}</span><b className={tone(t)}>{r.sewingStart ? fmtDate(r.sewingStart).slice(0, 5) : '—'}</b></button>;
  return (
    <TvBoard className="qc-tv ie-tv ct-tv" section="Printing" title="In-house printing" period={period} tools={<>
        <label className="tv-search"><Search size={20} aria-hidden /><input type="text" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} placeholder="Job or style" aria-label="Search job or style on the board" /></label>
        <div className="tv-filter">{filters}{found && <button type="button" onClick={() => { setFilter(NO_FILTER); setPlace(''); }} aria-label="Clear board filters"><X size={18} /></button>}</div>
      </>}>
      <section className="tv-cards">{cards.map(([label, value, unit, c]) => <div key={label} className={`tv-card ${tone(c)}`}><span>{label}</span><strong>{value}</strong><small>{unit}</small></div>)}</section>
      <div className="tv-body">
        <section className="qc-map" aria-label="Tables, machines and work in hand">
          <div><h3>Tables and machines · panels printed</h3><div className="qc-lines">
            {all.map((p) => { const bad = pcs(p); return <button type="button" key={p.place} className={`qc-line ${tone(p.tone)}`} aria-pressed={place === p.place} onClick={() => setPlace(place === p.place ? '' : p.place)}>
              <span><strong className="ct-name">{p.place}</strong><em>{fmtNum(p.printed)}</em></span>
              <i className="ct-meter"><i style={{ width: `${Math.min(100, p.pct || 0)}%` }} /></i>
              <dl><span>Target <b>{p.pct === null ? '—' : `${p.pct}%`}</b></span><span className={bad !== null && bad > LIMIT.outReject ? 'is-bad' : ''}>Reject <b>{showPct(bad)}</b></span></dl>
              <small>{p.left ? `${fmtNum(p.left)} panels left${p.hours ? ` · ${fmtNum(p.hours)} h` : ''}` : 'No work planned'}</small>
              <small>{[...new Set(p.parts.map((r) => displayJobNo(r.jobNo, r.buyer)))].join(', ')}</small>
            </button>; })}
          </div></div>
          <div><h3>To print now</h3>{!now.length && <p className="tv-none">Nothing is waiting</p>}<div className="qc-lines">
            {now.slice(0, PAGE).map((r) => <button type="button" key={r.id} className={`qc-line ${tone(startTone(r.sewingStart, house.today))}`} onClick={() => onPart(r.id)}>
              <span><strong className="ct-name">{displayJobNo(r.jobNo, r.buyer)}</strong><em>{fmtNum(r.now)}</em></span>
              <i className="ct-meter"><i style={{ width: `${r.panels ? Math.min(100, (r.printed / r.panels) * 100) : 0}%` }} /></i>
              <dl><span>{r.color}</span><span>{r.sewingStart ? `Sewing ${fmtDate(r.sewingStart).slice(0, 5)}` : 'No sewing date'}</span></dl>
              <small>{[r.part, r.places.join(' + ')].filter(Boolean).join(' · ')}</small>
            </button>)}
          </div></div>
          <div className="tv-legend"><span><i style={{ background: 'var(--tv-done)' }} />Target reached, or in time</span><span><i style={{ background: 'var(--tv-mid)' }} />From {LIMIT.lineAmber}% of the target, or sewing in 3 days</span><span><i style={{ background: 'var(--tv-due)' }} />Below, or sewing has started</span></div>
        </section>
        <aside className="tv-panel">{found ? <>
          <h3>{fmtNum(mine.length)} {mine.length === 1 ? 'part' : 'parts'} found</h3>
          <div className="tv-list">{!mine.length && <p className="tv-none">Nothing found</p>}{mine.slice(0, PAGE).map((r) => <article key={r.id} className="tv-result">
            <button type="button" onClick={() => onPart(r.id)}><strong>{displayJobNo(r.jobNo, r.buyer)}</strong><span>{r.buyer}</span><b className={r.state === 'DONE' ? 'is-done' : r.state === 'PANELS' ? '' : 'is-mid'}>{PRINT_STATE[r.state][0]}</b></button>
            <p>{[r.color, r.part, r.places.join(' + '), r.sewingStart && `Sewing ${fmtDate(r.sewingStart)}`].filter(Boolean).join(' · ')}</p>
            <div className="tv-item"><dl><div><dt>Panels</dt><dd>{fmtNum(r.panels)}</dd></div><div><dt>From cutting</dt><dd>{fmtNum(r.came)}</dd></div><div><dt>Printed</dt><dd>{fmtNum(r.printed)}</dd></div><div><dt>Reject</dt><dd>{fmtNum(r.reject)}</dd></div></dl></div>
          </article>)}</div>
        </> : <>
          <h3>Approval and wash test due</h3>
          <div className="tv-list">{!due.length && <p>None</p>}{due.slice(0, PAGE).map((r) => line(r, r.state === 'WASH' ? 'Wash test' : r.state === 'WASH_FAILED' ? 'Wash failed' : 'Approval', r.tone))}</div>
          <h3>Printed, to hand over</h3>
          <div className="tv-list">{!hand.length && <p>None</p>}{hand.slice(0, PAGE).map((r) => line(r, `${fmtNum(r.ready)} pcs`, startTone(r.sewingStart, house.today), `${r.styleId}${r.color}`))}</div>
        </>}</aside>
      </div>
    </TvBoard>
  );
}
