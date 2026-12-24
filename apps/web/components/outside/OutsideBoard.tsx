'use client';
import { Maximize2, Search, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { daysSince, sum } from '../../lib/cutting';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { bySupplier, byStyle, dueOf, Holding, isLate, OutFlow, OutJob, OutsideData, Placed, rejectPct, startTone, waiting } from '../../lib/outside';
import { isFiltered, NO_FILTER, QualityFilter, showPct } from '../../lib/quality';
import { PagePath } from '../PagePath';
import { LIMIT } from '../../lib/limits';
import '../trims/tv-board.css';
import '../quality/quality.css';
import '../ie/ie.css';
import '../cutting/cutting.css';

const PAGE = 40, tone = (t: string) => (t ? `is-${t}` : '');

/** Suppliers with the goods they hold, and cut pieces that wait to be sent; on the right what is late, or the jobs that the filter or the pressed supplier has found. For a TV and for the PC. */
export default function OutsideBoard({ name, data, jobs, holding, flow, period, filter, setFilter, party, setParty, filters, onJob }: {
  name: string; data: OutsideData; jobs: OutJob[]; holding: (Placed & Holding)[]; flow: (Placed & OutFlow)[]; period: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; party: string; setParty: (p: string) => void; filters: React.ReactNode; onJob: (styleId: string) => void;
}) {
  const board = useRef<HTMLDivElement>(null), [now, setNow] = useState(() => new Date()), { today } = data;
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  const suppliers = useMemo(() => bySupplier(holding, data.pace, today).filter((s) => s.out || s.sent), [holding, data.pace, today]);
  // A pressed supplier filters the figures and the right side; the other suppliers stay on the board.
  const held = useMemo(() => (party ? holding.filter((h) => h.partyKey === party) : holding), [holding, party]), moved = party ? flow.filter((f) => f.partyKey === party) : flow;
  const shown = useMemo(() => { if (!party) return jobs; const ids = new Set(held.map((h) => h.styleId)); return jobs.filter((j) => ids.has(j.styleId)); }, [jobs, held, party]);
  const out = held.filter((h) => h.out > 0), late = out.filter((h) => isLate(h, today)).sort((a, b) => dueOf(a)!.localeCompare(dueOf(b)!)), wait = useMemo(() => waiting(shown, today), [shown, today]), risky = useMemo(() => byStyle(shown).filter((j) => j.out > 0 && ['due', 'mid'].includes(startTone(j.sewingStart, today))).sort((a, b) => a.sewingStart!.localeCompare(b.sewingStart!)), [shown, today]);
  const t = { back: sum(moved, (f) => f.back), reject: sum(moved, (f) => f.reject) }, pct = rejectPct(t), found = isFiltered(filter) || !!party;
  const cards: [string, string, string, string][] = [
    ['To send', fmtNum(sum(wait, (j) => j.toSend)), `${fmtNum(wait.length)} jobs`, wait.some((j) => j.tone === 'due') ? 'due' : wait.length ? 'mid' : 'done'], ['Sent', fmtNum(sum(moved, (f) => f.sent)), 'pcs', ''], ['With suppliers', fmtNum(sum(out, (h) => h.out)), 'pcs', out.length ? 'mid' : 'done'], ['Late', fmtNum(sum(late, (h) => h.out)), 'pcs overdue', late.length ? 'due' : 'done'],
    ['Back', fmtNum(t.back), 'good pcs', ''], ['Reject', showPct(pct), `${fmtNum(t.reject)} pcs`, pct === null ? '' : pct > LIMIT.outReject ? 'due' : 'done'], ['Sewing waits', String(risky.length), 'jobs outside', risky.length ? 'due' : 'done'], ['Not cut yet', fmtNum(sum(shown.filter((j) => j.needed), (j) => Math.max(0, j.orderQty - j.cut))), 'pcs', ''],
  ];
  return (
    <div className="tv-board qc-tv ie-tv ct-tv" ref={board} data-fx-ignore>
      <header className="tv-head">
        <div><PagePath section={{ name }} /><h2>{name}</h2></div>
        <label className="tv-search"><Search size={20} aria-hidden /><input type="text" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} placeholder="Job or style" aria-label="Search job or style on the board" /></label>
        <div className="tv-filter">{filters}{found && <button type="button" onClick={() => { setFilter(NO_FILTER); setParty(''); }} aria-label="Clear board filters"><X size={18} /></button>}</div>
        <time>{period} · {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' })}</time>
        <button type="button" className="tv-full" onClick={() => { void board.current?.requestFullscreen?.(); }} aria-label="Full screen"><Maximize2 size={18} /></button>
      </header>
      <section className="tv-cards">{cards.map(([label, value, unit, c]) => <div key={label} className={`tv-card ${tone(c)}`}><span>{label}</span><strong>{value}</strong><small>{unit}</small></div>)}</section>
      <div className="tv-body">
        <section className="qc-map" aria-label="Suppliers and jobs to send">
          <div><h3>Suppliers · pieces they hold</h3>{!suppliers.length && <p className="tv-none">Nothing was sent</p>}<div className="qc-lines">
            {suppliers.map((s) => <button type="button" key={s.key} className={`qc-line ${s.out ? tone(s.tone) : ''}`} aria-pressed={party === s.key} onClick={() => setParty(party === s.key ? '' : s.key)}>
              <span><strong className="ct-name">{s.party}</strong><em>{fmtNum(s.out)}</em></span>
              <i className="ct-meter"><i style={{ width: `${Math.min(100, s.returned || 0)}%` }} /></i>
              <dl><span>Back <b>{s.returned === null ? '—' : `${s.returned}%`}</b></span><span className={s.rejectPct !== null && s.rejectPct > LIMIT.outReject ? 'is-bad' : ''}>Reject <b>{showPct(s.rejectPct)}</b></span></dl>
              <small>{s.late ? `${fmtNum(s.late)} pcs late` : s.next ? `Next due ${fmtDate(s.next)}` : 'Nothing outside'}{s.days ? ` · ${s.days} ${s.days === 1 ? 'day' : 'days'} of work` : ''}</small>
              <small>{s.jobs.map((j) => displayJobNo(j.jobNo, j.buyer)).join(', ')}</small>
            </button>)}
          </div></div>
          <div><h3>Cut and waiting to be sent</h3>{!wait.length && <p className="tv-none">Nothing is waiting</p>}<div className="qc-lines">
            {wait.slice(0, PAGE).map((j) => <button type="button" key={j.styleId} className={`qc-line ${tone(j.tone)}`} onClick={() => onJob(j.styleId)}>
              <span><strong className="ct-name">{displayJobNo(j.jobNo, j.buyer)}</strong><em>{fmtNum(j.toSend)}</em></span>
              <dl><span>{j.colors.length === 1 ? j.colors[0] : `${j.colors.length} colours`}</span><span>{j.sewingStart ? `Sewing ${fmtDate(j.sewingStart).slice(0, 5)}` : 'No sewing date'}</span></dl>
              <small>{j.artwork || j.styleNo}</small>
            </button>)}
          </div></div>
          <div className="tv-legend"><span><i style={{ background: 'var(--tv-done)' }} />In time</span><span><i style={{ background: 'var(--tv-mid)' }} />Due by tomorrow, or sewing in 3 days</span><span><i style={{ background: 'var(--tv-due)' }} />Late, or sewing has started</span></div>
        </section>
        <aside className="tv-panel">{found ? <Found jobs={shown} holding={held} today={today} onJob={onJob} /> : <>
          <h3>Late at suppliers</h3>
          <div className="tv-list">{!late.length && <p>None</p>}{late.slice(0, PAGE).map((h) => <button key={`${h.styleId}${h.color}${h.partyKey}`} type="button" className="tv-wait" onClick={() => onJob(h.styleId)}><span><strong>{displayJobNo(h.jobNo, h.buyer)}</strong> {h.party}</span><span>{fmtNum(h.out)} pcs</span><b className="is-due">{daysSince(dueOf(h), today)} d</b></button>)}</div>
          <h3>Sewing waits for these</h3>
          <div className="tv-list">{!risky.length && <p>None</p>}{risky.slice(0, PAGE).map((j) => <button key={j.styleId} type="button" className="tv-wait" onClick={() => onJob(j.styleId)}><span><strong>{displayJobNo(j.jobNo, j.buyer)}</strong> {j.lineName ? `line ${j.lineName}` : j.buyer}</span><span>{fmtNum(j.out)} pcs</span><b className={`is-${startTone(j.sewingStart, today)}`}>{fmtDate(j.sewingStart).slice(0, 5)}</b></button>)}</div>
        </>}</aside>
      </div>
    </div>
  );
}

function Found({ jobs, holding, today, onJob }: { jobs: OutJob[]; holding: Holding[]; today: string; onJob: (id: string) => void }) {
  const list = useMemo(() => byStyle(jobs), [jobs]), [more, setMore] = useState({ jobs, count: PAGE }), count = more.jobs === jobs ? more.count : PAGE;
  return <>
    <h3>{fmtNum(list.length)} {list.length === 1 ? 'job' : 'jobs'} found</h3>
    <div className="tv-list">
      {!list.length && <p className="tv-none">Nothing found</p>}
      {list.slice(0, count).map((j) => { const at = holding.filter((h) => h.styleId === j.styleId && h.out > 0), late = at.some((h) => isLate(h, today)); return <article key={j.styleId} className="tv-result">
        <button type="button" onClick={() => onJob(j.styleId)}><strong>{displayJobNo(j.jobNo, j.buyer)}</strong><span>{j.buyer}</span><b className={late ? 'is-due' : j.out || j.toSend ? 'is-mid' : 'is-done'}>{late ? 'Late' : j.out ? 'Outside' : j.toSend ? 'To send' : j.cut ? 'Back' : 'Not cut'}</b></button>
        <p>{[j.styleNo, j.sewingStart && `Sewing ${fmtDate(j.sewingStart)}`, j.ccd && `Ship ${fmtDate(j.ccd)}`, j.merchandiser].filter(Boolean).join(' · ')}</p>
        <div className="tv-item"><dl><div><dt>To send</dt><dd>{fmtNum(j.toSend)}</dd></div><div><dt>Outside</dt><dd className={late ? 'is-due' : ''}>{fmtNum(j.out)}</dd></div><div><dt>Back</dt><dd>{fmtNum(j.back)}</dd></div><div><dt>Reject</dt><dd>{fmtNum(j.reject)}</dd></div></dl>
          {at.length > 0 && <p>{at.map((h) => `${h.party} ${fmtNum(h.out)} pcs, due ${fmtDate(dueOf(h))}`).join(' · ')}</p>}</div>
      </article>; })}
      {list.length > count && <button type="button" className="tv-more" onClick={() => setMore({ jobs, count: count + PAGE })}>{fmtNum(list.length - count)} more</button>}
    </div>
  </>;
}
