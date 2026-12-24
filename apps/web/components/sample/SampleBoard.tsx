'use client';
import React, { useMemo } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { daysTo } from '../../lib/merch';
import { QualityFilter } from '../../lib/quality';
import { buyerTiles, byDue, isOpen, leftOf, lineTone, Need, needs, onTime, readyOf, stageTiles, stylesOf, Tile, waiting } from '../../lib/sample-room';
import { sum } from '../../lib/yarn';
import { statusText } from '../fabric/kit';
import { Board, CardT, Found, short, SideLine, SideList, tone } from '../yarnknit/shared';
import { HINT } from './parts';
import { KIND, SampleRow } from './sample';
import { DELIVERY, ScheduleRow } from './schedule';
import { LIMIT } from '../../lib/limits';

/** Red is kept for a group in which half of the lines are late, so that the worst ones stand out. */
const lateTone = (x: Tile) => tone(x.late * 2 >= x.lines ? 'due' : x.late ? 'mid' : 'done');
/** Every sample still to deliver: where it is, what is late, and the styles that wait for the design, the dates or the buyer. */
export default function SampleBoard({ rows, styles, today, period, filter, setFilter, filters, found, need, onLine, onStyle }: { /** the filtered lines */ rows: ScheduleRow[]; styles: SampleRow[]; today: string; period: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; found: boolean; need: Need | ''; onLine: (r: ScheduleRow) => void; onStyle: (r: SampleRow) => void }) {
  const open = useMemo(() => rows.filter(isOpen).sort(byDue), [rows]), of = (n: Need) => open.filter((r) => needs(r, n, today)), late = of('late'), soon = of('soon'), ready = of('ready'), wait = of('wait'), sewing = open.filter((r) => r.stage === 'Sewing running');
  const stage = useMemo(() => stageTiles(rows), [rows]), buyers = useMemo(() => buyerTiles(rows), [rows]), ask = styles.map((r) => ({ r, why: waiting(r) })).filter((x) => x.why), pct = onTime(rows), month = today.slice(0, 7), load = stylesOf(rows.filter((r) => r.dueOn?.startsWith(month) && r.delivery !== 'CANCELLED'));
  const pcs = (l: ScheduleRow[]) => fmtNum(sum(l, leftOf)), lines = (l: ScheduleRow[]) => `pcs · ${fmtNum(stylesOf(l))} styles`;
  const cards: CardT[] = [
    ['To deliver', pcs(open), lines(open), ''], ['Late', pcs(late), lines(late), late.length ? 'due' : 'done'], [`Due in ${LIMIT.sampleSoon} days`, pcs(soon), lines(soon), soon.length ? 'mid' : 'done'], ['Waiting', pcs(wait), 'pcs, fabric, trims or comments', wait.length ? 'mid' : 'done'],
    ['Sewing now', pcs(sewing), lines(sewing), sewing.length ? 'done' : ''], ['Sewn, not delivered', fmtNum(sum(ready, readyOf)), lines(ready), ready.length ? 'mid' : 'done'], ['Delivered on time', pct === null ? '—' : `${pct}%`, 'of delivered samples', pct === null ? '' : pct >= 90 ? 'done' : pct >= 70 ? 'mid' : 'due'], ['Due this month', fmtNum(load), `styles of ${fmtNum(LIMIT.sampleMonth)} possible`, load > LIMIT.sampleMonth ? 'due' : ''],
  ];
  const line = (r: ScheduleRow, mid: string, right: string) => <SideLine key={r.id} name={r.styleNo} sub={r.color} mid={mid} right={right} color={r.delivery === 'LATE' ? 'due' : 'mid'} onClick={() => onLine(r)} />;
  return (
    <Board name="Sample board" section="Sample Room" period={`${fmtDate(today)} · ${period}`} hint={HINT} filter={filter} setFilter={setFilter} filters={filters} cards={cards} legend={[['done', 'Nothing late'], ['mid', 'Some late'], ['due', 'Half or more late']]}
      side={found ? <FoundLines rows={rows} today={today} need={need} onLine={onLine} /> : <>
        <SideList title={`Due in ${LIMIT.sampleSoon} days`} items={soon.map((r) => line(r, `${fmtNum(leftOf(r))} pcs · ${r.stage}`, daysTo(r.dueOn, today) ? `${daysTo(r.dueOn, today)} d` : 'Today'))} />
        <SideList title="Late" items={late.map((r) => line(r, `${fmtNum(leftOf(r))} pcs · ${r.stage}`, `${fmtNum(-daysTo(r.dueOn, today)!)} d`))} />
        <SideList title="Sewn, not delivered" items={ready.map((r) => line(r, `${fmtNum(readyOf(r))} pcs`, r.dueOn ? short(r.dueOn) : 'No date'))} />
        <SideList title="Styles waiting" items={ask.map(({ r, why }) => <SideLine key={r.id} name={r.styleNo} sub={r.buyer} mid={`${r.kind ? `${KIND[r.kind]} · ` : ''}${why}`} right={r.dueDate ? short(r.dueDate) : ''} color={r.dueDate && r.dueDate < today && why !== 'With buyer' ? 'due' : 'mid'} onClick={() => onStyle(r)} />)} />
      </>}>
      <div><h3>Where the samples are</h3>{!stage.length && <p className="tv-none">No open sample here</p>}<div className="qc-lines dy-stages">
        {stage.map((x) => <button type="button" key={x.name} className={`qc-line ${lateTone(x)}`} aria-pressed={filter.line === x.name} onClick={() => setFilter({ ...filter, line: filter.line === x.name ? '' : x.name })}><span><strong className="ct-name">{x.name}</strong><em>{fmtNum(x.left)}</em></span><i className="ct-meter" title={`${fmtNum(x.late)} of ${fmtNum(x.lines)} late`}><i style={{ width: `${(x.late / x.lines) * 100}%` }} /></i><dl><span>Styles <b>{fmtNum(x.styles)}</b></span><span className={x.late * 2 >= x.lines ? 'is-bad' : ''}><b>{x.late ? `${fmtNum(x.late)} late` : 'On time'}</b></span></dl></button>)}
      </div></div>
      {buyers.length > 0 && <div><h3>Buyers</h3><div className="qc-lines">{buyers.slice(0, 24).map((b) => <button type="button" key={b.name} className={`qc-line ${lateTone(b)}`} aria-pressed={filter.buyer === b.name} onClick={() => setFilter({ ...filter, buyer: filter.buyer === b.name ? '' : b.name })}><span><strong className="ct-name">{b.name}</strong><em>{fmtNum(b.left)}</em></span><small>pcs to deliver</small><dl><span>Styles <b>{fmtNum(b.styles)}</b></span><span className={b.late * 2 >= b.lines ? 'is-bad' : ''}><b>{b.late ? `${fmtNum(b.late)} late` : ''}</b></span></dl></button>)}</div></div>}
    </Board>
  );
}

function FoundLines({ rows, today, need, onLine }: { rows: ScheduleRow[]; today: string; need: Need | ''; onLine: (r: ScheduleRow) => void }) {
  const list = useMemo(() => [...rows].sort((a, b) => Number(!isOpen(a)) - Number(!isOpen(b)) || (need === 'late' || !isOpen(a) ? byDue(b, a) : byDue(a, b))), [rows, need]);
  return <Found list={list} one="sample" many="samples">{(r) => <article key={r.id} className="tv-result">
    <button type="button" onClick={() => onLine(r)}><strong>{r.styleNo}</strong><span>{r.types.join(' + ')}</span><b className={tone(lineTone(r, today))}>{isOpen(r) && r.delivery !== 'LATE' ? r.stage : statusText(DELIVERY, r.delivery)}</b></button>
    <p>{[r.color, r.buyer, r.merchandiser || 'No merchandiser', isOpen(r) && r.delivery === 'LATE' ? r.stage : '', r.dueOn ? `Due ${fmtDate(r.dueOn)}` : 'No due date', isOpen(r) ? r.delayReason : ''].filter(Boolean).join(' · ')}</p>
    <div className="tv-item"><dl><div><dt>Order</dt><dd>{fmtNum(r.qty)}</dd></div><div><dt>Sewn</dt><dd>{fmtNum(r.sewnQty)}</dd></div><div><dt>Delivered</dt><dd>{fmtNum(r.deliveredQty)}</dd></div><div><dt>Left</dt><dd>{fmtNum(leftOf(r))}</dd></div></dl></div>
  </article>}</Found>;
}
