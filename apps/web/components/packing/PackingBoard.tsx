'use client';
import { Maximize2, Search, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { atStage, audited, ColorRow, Cut, dayText, dueTone, made, notPacked, onTime, PackData, pct, PoRow, rejectPct, shipWeeks, Stage, StageJob, sum } from '../../lib/packing';
import { isFiltered, isWeek, NO_FILTER, QualityFilter, showPct, weekEnd } from '../../lib/quality';
import { PagePath } from '../PagePath';
import { LIMIT } from '../../lib/limits';
import '../trims/tv-board.css';
import '../quality/quality.css';
import '../ie/ie.css';
import '../cutting/cutting.css';
import './packing.css';

const PAGE = 40, TILES = 60, tone = (t: string) => (t ? `is-${t}` : ''), jobText = (j: { jobNo: string; buyer: string }) => displayJobNo(j.jobNo, j.buyer), short = (d: string | null) => fmtDate(d).slice(0, 5), days = (n: number | null) => (n === null ? '' : `${n} ${n === 1 ? 'day' : 'days'}`);
type CardT = [string, string, string, string];

/** Finishing: what waits at every step, the first ship date first. Shipment: coming ship weeks and the goods that may leave. On the right what needs a look, or what the filter has found. For a TV and for the PC. */
export default function PackingBoard({ desk, data, cut, weekPos, period, filter, setFilter, filters, onJob }: {
  desk: 'finishing' | 'shipment'; data: PackData; cut: Cut; /** without the week filter */ weekPos: PoRow[]; period: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; onJob: (styleId: string) => void;
}) {
  const board = useRef<HTMLDivElement>(null), [now, setNow] = useState(() => new Date()), { today, pace } = data, ship = desk === 'shipment', name = ship ? 'Shipment' : 'Finishing & Packing';
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  const s = useMemo(() => {
    const c = cut.colors, at = (stage: Stage, only?: (r: ColorRow) => boolean) => atStage(c, stage, today, only);
    return { finish: at('toFinish'), pack: at('toPack'), stock: at('stock'), audit: at('stock', (r) => !audited(r)), ready: at('stock', audited), failed: at('stock', (r) => r.audit === 'FAILED') };
  }, [cut, today]);
  const weeks = useMemo(() => shipWeeks(weekPos, today), [weekPos, today]), risk = useMemo(() => notPacked(cut.pos, today), [cut, today]), found = isFiltered(filter), pcs = (l: StageJob[]) => sum(l, (j) => j.qty);
  const load = (step: 'FINISH' | 'PACK', qty: number) => (pace[step] && !found ? ` · ${days(Math.round((qty / pace[step]!) * 10) / 10)} of work` : '');
  const open = cut.pos.filter((p) => p.left > 0), soon = open.filter((p) => p.state !== 'PASSED' && ['due', 'mid'].includes(dueTone(p.ccd, today))), passed = open.filter((p) => p.state === 'PASSED'), late = passed.filter((p) => p.ready > 0).sort((a, b) => a.ccd!.localeCompare(b.ccd!)), reject = rejectPct(cut.flow), time = onTime(cut.parts), left = sum(soon, (p) => p.left);
  const longest = [...s.finish.map((j) => ({ j, step: 'finishing' })), ...s.pack.map((j) => ({ j, step: 'packing' }))].filter((x) => (x.j.days || 0) >= LIMIT.packLong).sort((a, b) => b.j.days! - a.j.days!);
  const riskCard: CardT = [`Ships in ${LIMIT.shipAmber} days`, fmtNum(left), `pcs · ${pct(sum(soon, (p) => p.ready), left) ?? 0}% ready`, soon.some((p) => p.ready < p.left) ? 'due' : soon.length ? 'mid' : 'done'];
  const cards: CardT[] = ship ? [
    riskCard, ['Ready to ship', fmtNum(pcs(s.ready)), `pcs · ${s.ready.length} jobs`, s.ready.length ? 'done' : ''], ['Not audited', fmtNum(pcs(s.audit) - pcs(s.failed)), 'pcs packed', pcs(s.audit) > pcs(s.failed) ? 'mid' : 'done'], ['Audit failed', fmtNum(pcs(s.failed)), 'pcs stopped', s.failed.length ? 'due' : 'done'],
    ['Shipped', fmtNum(made(cut.flow, 'SHIP')), `pcs · ${fmtNum(made(cut.flow, 'SHIP', 'cartons'))} cartons`, ''], ['On time', showPct(time), 'of shipped pcs', time === null ? '' : time >= 95 ? 'done' : time >= 80 ? 'mid' : 'due'], ['Date passed', fmtNum(passed.length), 'orders open', passed.length ? 'due' : 'done'], ['Packed stock', fmtNum(pcs(s.stock)), `pcs · ${fmtNum(sum(cut.colors, (c) => Math.max(0, c.cartons)))} cartons`, ''],
  ] : [
    ['To finish', fmtNum(pcs(s.finish)), `pcs${load('FINISH', pcs(s.finish))}`, s.finish.length ? 'mid' : 'done'], ['Finished', fmtNum(made(cut.flow, 'FINISH')), `pcs · sewn ${fmtNum(made(cut.flow, 'SEW'))}`, ''], ['Reject', showPct(reject), `${fmtNum(made(cut.flow, 'FINISH', 'reject'))} pcs`, ''], ['To pack', fmtNum(pcs(s.pack)), `pcs${load('PACK', pcs(s.pack))}`, s.pack.length ? 'mid' : 'done'],
    ['Packed', fmtNum(made(cut.flow, 'PACK')), `pcs · ${fmtNum(made(cut.flow, 'PACK', 'cartons'))} cartons`, ''], ['Packed stock', fmtNum(pcs(s.stock)), 'pcs', ''], ['Audit open', fmtNum(pcs(s.audit)), `pcs · ${s.audit.length} jobs`, s.failed.length ? 'due' : s.audit.length ? 'mid' : 'done'], riskCard,
  ];
  const tiles = (title: string, list: StageJob[], none: string, audit = false) => <div><h3>{title} · {fmtNum(pcs(list))} pcs</h3>{!list.length && <p className="tv-none">{none}</p>}<div className="qc-lines">
    {list.slice(0, TILES).map((j) => <button type="button" key={j.styleId} className={`qc-line ${tone(audit && j.failed ? 'due' : dueTone(j.due, today))}`} onClick={() => onJob(j.styleId)}>
      <span><strong className="ct-name">{jobText(j)}</strong><em>{fmtNum(j.qty)}</em></span>
      <dl><span>{j.due ? `Ship ${short(j.due)}` : 'No ship date'}</span><span className={dueTone(j.due, today) === 'due' ? 'is-bad' : ''}><b>{j.due ? dayText(j.due, today) : ''}</b></span></dl>
      <small>{audit && j.failed ? 'Final audit failed' : `${j.colors} ${j.colors === 1 ? 'colour' : 'colours'} · ${j.days ? days(j.days) : 'since today'}`}</small>
      <small>{[j.lineName && `Line ${j.lineName}`, j.buyer].filter(Boolean).join(' · ')}</small>
    </button>)}
  </div>{list.length > TILES && <p className="pk-more">{fmtNum(list.length - TILES)} more jobs under Jobs</p>}</div>;
  const line = (id: string, j: { jobNo: string; buyer: string; styleId: string }, sub: string, mid: string, right: string, c: string) => <button key={id} type="button" className="tv-wait" onClick={() => onJob(j.styleId)}><span><strong>{jobText(j)}</strong> {sub}</span><span>{mid}</span><b className={`is-${c}`}>{right}</b></button>;
  const list = (title: string, items: React.ReactNode[]) => <><h3>{title}</h3><div className="tv-list">{items.length ? items.slice(0, PAGE) : <p>None</p>}</div></>;
  const riskList = list(ship ? 'Ships soon, not ready' : 'Ships soon, not packed', risk.map((p) => line(p.id, p, p.no && `PO ${p.no}`, `${fmtNum(p.left - p.ready)} short`, dayText(p.ccd, today), dueTone(p.ccd, today))));
  const failedList = list('Final audit failed', s.failed.map((j) => line(j.styleId, j, j.buyer, `${fmtNum(j.qty)} pcs`, j.due ? short(j.due) : '—', 'due')));
  return (
    <div className="tv-board qc-tv ie-tv ct-tv pk-tv" ref={board} data-fx-ignore>
      <header className="tv-head">
        <div><PagePath section={{ name: 'Sewing & Finishing' }} /><h2>{name}</h2></div>
        <label className="tv-search"><Search size={20} aria-hidden /><input type="text" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} placeholder="Job, style or PO" aria-label="Search job, style or PO on the board" /></label>
        <div className="tv-filter">{filters}{found && <button type="button" onClick={() => setFilter(NO_FILTER)} aria-label="Clear board filters"><X size={18} /></button>}</div>
        <time>{period} · {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' })}</time>
        <button type="button" className="tv-full" onClick={() => { void board.current?.requestFullscreen?.(); }} aria-label="Full screen"><Maximize2 size={18} /></button>
      </header>
      <section className="tv-cards">{cards.map(([label, value, unit, c]) => <div key={label} className={`tv-card ${tone(c)}`}><span>{label}</span><strong>{value}</strong><small>{unit}</small></div>)}</section>
      <div className="tv-body">
        <section className="qc-map" aria-label={name}>
          {ship ? <>
            {tiles('Ready to ship', s.ready, 'No packed goods with a passed audit')}
            <div><h3>Ship weeks · pieces to ship</h3>{!weeks.length && <p className="tv-none">No coming shipment</p>}<div className="qc-lines">
              {weeks.slice(0, 18).map((w) => <button type="button" key={w.week} className={`qc-line ${tone(w.tone)}`} aria-pressed={filter.week === w.week} onClick={() => setFilter({ ...filter, week: filter.week === w.week ? '' : w.week })}>
                <span><strong className="pk-week">{isWeek(w.week) ? `${short(w.week)}–${short(weekEnd(w.week))}` : 'No date'}</strong><em>{fmtNum(w.left)}</em></span>
                <i className="ct-meter"><i style={{ width: `${w.left ? (w.ready / w.left) * 100 : 0}%` }} /></i>
                <dl><span>Orders <b>{w.pos}</b></span><span>Packed <b>{pct(w.ready, w.left) ?? 0}%</b></span></dl>
              </button>)}
            </div></div>
          </> : <>{tiles('To finish', s.finish, 'Nothing waits')}{tiles('To pack', s.pack, 'Nothing waits')}{tiles('Packed, final audit open', s.audit, 'Nothing waits', true)}</>}
          <div className="tv-legend"><span><i style={{ background: 'var(--tv-done)' }} />Ships after more than {LIMIT.shipAmber} days</span><span><i style={{ background: 'var(--tv-mid)' }} />Within {LIMIT.shipAmber} days</span><span><i style={{ background: 'var(--tv-due)' }} />Within {LIMIT.shipRed} days, late, or audit failed</span></div>
        </section>
        <aside className="tv-panel">{found ? <Found cut={cut} today={today} onJob={onJob} /> : ship ? <>
          {riskList}{failedList}
          {list('Date passed, goods are packed', late.map((p) => line(p.id, p, p.no && `PO ${p.no}`, `${fmtNum(p.ready)} pcs`, dayText(p.ccd, today), 'due')))}
        </> : <>
          {riskList}{failedList}
          {list('Waiting longest', longest.map(({ j, step }) => line(j.styleId + step, j, step, `${fmtNum(j.qty)} pcs`, `${j.days} d`, j.days! > LIMIT.packLong * 2 ? 'due' : 'mid')))}
        </>}</aside>
      </div>
    </div>
  );
}


/** The jobs behind the filter: first the ones with goods in the hall. */
function Found({ cut, today, onJob }: { cut: Cut; today: string; onJob: (id: string) => void }) {
  const list = useMemo(() => {
    const pos = new Map<string, PoRow[]>(); for (const p of cut.pos) pos.set(p.styleId, [...(pos.get(p.styleId) || []), p]);
    return cut.jobs.map((j) => { const own = pos.get(j.styleId) || [], open = own.filter((p) => p.left > 0), c = j.colors, add = (k: Stage | 'shipped') => sum(c, (x) => x[k]); return { ...j, own, due: open[0]?.ccd || null, toFinish: add('toFinish'), toPack: add('toPack'), stock: add('stock'), shipped: add('shipped'), failed: c.some((x) => x.stock > 0 && x.audit === 'FAILED') }; })
      .sort((a, b) => Number(!(a.toFinish + a.toPack + a.stock)) - Number(!(b.toFinish + b.toPack + b.stock)) || Number(a.shippedAll) - Number(b.shippedAll) || (a.due || '9').localeCompare(b.due || '9'));
  }, [cut]);
  const [more, setMore] = useState({ list, count: PAGE }), count = more.list === list ? more.count : PAGE;
  return <>
    <h3>{fmtNum(list.length)} {list.length === 1 ? 'job' : 'jobs'} found</h3>
    <div className="tv-list">
      {!list.length && <p className="tv-none">Nothing found</p>}
      {list.slice(0, count).map((j) => <article key={j.styleId} className="tv-result">
        <button type="button" onClick={() => onJob(j.styleId)}><strong>{jobText(j)}</strong><span>{j.buyer}</span><b className={tone(j.failed ? 'due' : j.shippedAll ? 'done' : dueTone(j.due, today))}>{j.failed ? 'Audit failed' : j.shippedAll ? 'Shipped' : dayText(j.due, today)}</b></button>
        <p>{[j.styleNo, j.due && `Ship ${fmtDate(j.due)}`, j.merchandiser].filter(Boolean).join(' · ')}</p>
        <div className="tv-item"><dl><div><dt>To finish</dt><dd>{fmtNum(j.toFinish)}</dd></div><div><dt>To pack</dt><dd>{fmtNum(j.toPack)}</dd></div><div><dt>Packed</dt><dd>{fmtNum(j.stock)}</dd></div><div><dt>Shipped</dt><dd>{fmtNum(j.shipped)}</dd></div></dl>
          <p>{j.own.slice(0, 4).map((p) => `${p.no ? `PO ${p.no}: ` : ''}${fmtNum(p.shipped)} of ${fmtNum(p.qty)} shipped`).join(' · ')}</p></div>
      </article>)}
      {list.length > count && <button type="button" className="tv-more" onClick={() => setMore({ list, count: count + PAGE })}>{fmtNum(list.length - count)} more</button>}
    </div>
  </>;
}
