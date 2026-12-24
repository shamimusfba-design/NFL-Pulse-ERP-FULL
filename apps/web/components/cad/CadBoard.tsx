'use client';
import React, { useMemo } from 'react';
import { buyerTiles, byUrgent, CadRow, cadTone, isComing, isDue, merchTiles, Need, needs, overPct, STATE_TEXT, Tile, useAgainst, usedKgDz, waitDays } from '../../lib/cad';
import { fmtDate, fmtNum } from '../../lib/format';
import { daysTo } from '../../lib/merch';
import { QualityFilter } from '../../lib/quality';
import { sum } from '../../lib/yarn';
import { jobText } from '../merch/parts';
import { Board, CardT, Found, short, SideLine, SideList, tone } from '../yarnknit/shared';
import { LIMIT } from '../../lib/limits';

export const HINT = 'Job, style, PO, fabric or buyer';
const signed = (v: number) => `${v > 0 ? '+' : ''}${v}%`;
/** What CAD has to work out, for whom, and whether cutting keeps to it. */
export default function CadBoard({ rows, today, filter, setFilter, filters, found, need, onJob }: { /** the filtered styles */ rows: CadRow[]; today: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; found: boolean; need: Need | ''; onJob: (r: CadRow) => void }) {
  const coming = useMemo(() => rows.filter((r) => isComing(r, today)).sort(byUrgent), [rows, today]), of = (n: Need) => coming.filter((r) => needs(r, n, today)), todo = of('todo'), again = of('recheck'), late = of('late'), sheet = of('sheet'), old = of('none'), done = coming.filter((r) => r.state === 'DONE');
  const over = useMemo(() => rows.filter((r) => needs(r, 'over', today)).sort((a, b) => overPct(b)! - overPct(a)!), [rows, today]), use = useAgainst(rows), month = rows.filter((r) => r.doneOn?.slice(0, 7) === today.slice(0, 7)), buyers = useMemo(() => buyerTiles(coming, today), [coming, today]), people = useMemo(() => merchTiles(coming, today), [coming, today]);
  const pcs = (l: CadRow[]) => `styles · ${fmtNum(sum(l, (r) => r.qty))} pcs`;
  const cards: CardT[] = [
    ['To do', fmtNum(todo.length), pcs(todo), todo.length ? 'mid' : 'done'], ['Check again', fmtNum(again.length), pcs(again), again.length ? 'mid' : 'done'], [`Over ${LIMIT.cadDays} days`, fmtNum(late.length), pcs(late), late.length ? 'due' : 'done'], ['Confirmed', fmtNum(done.length), pcs(done), 'done'],
    ['Fabric needed', fmtNum(Math.round(sum(done, (r) => r.finishKg || 0))), 'kg finished fabric', ''], ['Confirmed this month', fmtNum(month.length), 'styles', ''], ['Cutting against CAD', use.pct === null ? '—' : signed(use.pct), 'fabric used', use.pct === null ? '' : use.pct > 2 ? 'due' : use.pct > 0 ? 'mid' : 'done'], ['Old jobs', fmtNum(old.length), 'styles without consumption', ''],
  ];
  const line = (r: CadRow, mid: string, right: string, c = cadTone(r, today)) => <SideLine key={r.styleId} name={jobText(r)} sub={r.styleNo} mid={mid} right={right} color={c} onClick={() => onJob(r)} />, ship = (r: CadRow) => (r.shipDate ? short(r.shipDate) : 'No date'), wait = (r: CadRow) => { const d = waitDays(r, today); return d === null ? '' : d < 1 ? ' · today' : ` · ${fmtNum(d)} d`; };
  const tiles = (list: Tile[], key: 'buyer' | 'mr') => <div className="qc-lines">{list.slice(0, 24).map((b) => <button type="button" key={b.name} className={`qc-line ${tone(b.late ? 'due' : b.todo ? 'mid' : 'done')}`} aria-pressed={filter[key] === b.name} onClick={() => setFilter({ ...filter, [key]: filter[key] === b.name ? '' : b.name })}><span><strong className="ct-name">{b.name}</strong><em>{b.todo ? fmtNum(b.todo) : '✓'}</em></span><i className="ct-meter" title={`${fmtNum(b.done)} of ${fmtNum(b.styles)} confirmed`}><i style={{ width: `${(b.done / b.styles) * 100}%` }} /></i><dl><span>Done <b>{fmtNum(b.done)}/{fmtNum(b.styles)}</b></span><span className={b.late ? 'is-bad' : ''}><b>{b.late ? `${fmtNum(b.late)} urgent` : b.kg ? `${fmtNum(Math.round(b.kg))} kg` : ''}</b></span></dl></button>)}</div>;
  return (
    <Board name="Consumption board" section="CAD" period={fmtDate(today)} hint={HINT} filter={filter} setFilter={setFilter} filters={filters} cards={cards} legend={[['done', 'All confirmed'], ['mid', 'Work at CAD'], ['due', 'Late or ships soon']]}
      side={found ? <FoundStyles rows={rows} today={today} need={need} onJob={onJob} /> : <>
        <SideList title="To do" items={todo.map((r) => line(r, `${fmtNum(r.qty)} pcs${wait(r)}`, ship(r)))} />
        <SideList title="Check again" items={again.map((r) => line(r, `${r.note || 'Changed'}${wait(r)}`, ship(r)))} />
        <SideList title="Fabric sheet has the old kg" items={sheet.map((r) => line(r, `${fmtNum(r.sheetKg)} → ${fmtNum(r.finishKg)} kg`, ship(r), 'due'))} />
        <SideList title="Cutting uses more" items={over.map((r) => line(r, `${fmtNum(usedKgDz(r), 2)} of ${fmtNum(r.kgDz, 2)} kg / dz`, signed(overPct(r)!), 'due'))} />
      </>}>
      <div><h3>Buyers</h3>{!buyers.length && <p className="tv-none">No open style here</p>}{tiles(buyers, 'buyer')}</div>
      {people.length > 0 && <div><h3>Waiting for CAD, by merchandiser</h3>{tiles(people, 'mr')}</div>}
    </Board>
  );
}

function FoundStyles({ rows, today, need, onJob }: { rows: CadRow[]; today: string; need: Need | ''; onJob: (r: CadRow) => void }) {
  const list = useMemo(() => [...rows].sort((a, b) => (need === 'over' ? overPct(b)! - overPct(a)! : Number(!isComing(a, today)) - Number(!isComing(b, today)) || Number(!isDue(a)) - Number(!isDue(b)) || (isComing(a, today) ? byUrgent(a, b) : byUrgent(b, a)))), [rows, today, need]);
  return <Found list={list} one="style" many="styles">{(r) => { const d = daysTo(r.shipDate, today), o = overPct(r); return <article key={r.styleId} className="tv-result">
    <button type="button" onClick={() => onJob(r)}><strong>{jobText(r)}</strong><span>{r.styleNo}</span><b className={tone(cadTone(r, today))}>{STATE_TEXT[r.state]}</b></button>
    <p>{[r.item, r.buyer, r.merchandiser || 'No merchandiser', r.fabric, r.shipDate && `Ship ${fmtDate(r.shipDate)}${d === null ? '' : d < 0 ? `, ${fmtNum(-d)} days ago` : `, ${fmtNum(d)} days`}`, r.note].filter(Boolean).join(' · ')}</p>
    <div className="tv-item"><dl><div><dt>Order</dt><dd>{fmtNum(r.qty)}</dd></div><div><dt>Kg / dozen</dt><dd>{r.kgDz ? fmtNum(r.kgDz, 2) : '—'}</dd></div><div><dt>Fabric kg</dt><dd>{r.finishKg ? fmtNum(Math.round(r.finishKg)) : '—'}</dd></div><div><dt>Cutting</dt><dd className={o !== null && o > 2 ? 'is-due' : ''}>{o === null ? '—' : signed(o)}</dd></div></dl></div>
  </article>; }}</Found>;
}
