'use client';
import { weekName } from '../../lib/week';
import React, { useMemo } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { buyerTiles, isOpen, isWhen, JobRow, jobTone, stageName, stageTiles, Tile, toShip, weekTiles } from '../../lib/jobs';
import { QualityFilter } from '../../lib/quality';
import { sum } from '../../lib/yarn';
import { jobText } from '../merch/parts';
import { Board, CardT, Found, short, SideLine, SideList, tone } from '../yarnknit/shared';

export const HINT = 'Job, style, item or buyer';
const load = (t: Tile) => tone(t.late * 2 >= t.jobs ? 'due' : t.late ? 'mid' : 'done');
const days = (r: JobRow) => (r.daysLeft === null ? '' : r.daysLeft < 0 ? `${fmtNum(-r.daysLeft)} d ago` : r.daysLeft === 0 ? 'Today' : `${fmtNum(r.daysLeft)} d`);
/** Where every open job stands, for the owner and the planning room. */
export default function JobsBoard({ rows, today, filter, setFilter, filters, found, onJob }: { /** the filtered jobs, nearest shipment first */ rows: JobRow[]; today: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; found: boolean; onJob: (r: JobRow) => void }) {
  const live = useMemo(() => rows.filter(isOpen), [rows]), stages = useMemo(() => stageTiles(rows), [rows]), buyers = useMemo(() => buyerTiles(rows), [rows]), weeks = useMemo(() => weekTiles(rows, today), [rows, today]);
  const at = (...s: string[]) => live.filter((r) => s.includes(r.stage)), late = live.filter((r) => isWhen(r, 'late')), soon = live.filter((r) => isWhen(r, '14')), idle = soon.filter((r) => r.CUT === 0), pcs = (l: JobRow[]) => fmtNum(sum(l, toShip)), jobs = (l: JobRow[]) => `pcs · ${fmtNum(l.length)} jobs`;
  const cards: CardT[] = [
    ['To ship', pcs(live), jobs(live), ''], ['Ships in 14 days', pcs(soon), jobs(soon), soon.length ? 'mid' : 'done'], ['Not cut, 14 days left', pcs(idle), jobs(idle), idle.length ? 'due' : 'done'], ['Ship date passed', pcs(late), jobs(late), late.length ? 'due' : 'done'],
    ['Not started', pcs(at('NOT_STARTED')), jobs(at('NOT_STARTED')), ''], ['In fabric', pcs(at('DYEING', 'FABRIC_READY')), jobs(at('DYEING', 'FABRIC_READY')), ''], ['In production', pcs(at('CUTTING', 'SEWING', 'FINISHING', 'PACKING')), jobs(at('CUTTING', 'SEWING', 'FINISHING', 'PACKING')), ''], ['Shipped', fmtNum(sum(rows, (r) => r.SHIP)), 'pcs', 'done'],
  ];
  const tiles = (list: Tile[], key: 'line' | 'buyer' | 'week') => <div className="qc-lines dy-stages">{list.slice(0, 16).map((x) => <button type="button" key={x.name} className={`qc-line ${load(x)}`} aria-pressed={filter[key] === x.name} onClick={() => setFilter({ ...filter, [key]: filter[key] === x.name ? '' : x.name })}>
    <span><strong className="ct-name">{key === 'week' ? weekName(x.name) : x.name}</strong><em>{fmtNum(x.jobs)}</em></span><i className="ct-meter" title={`${fmtNum(x.late)} of ${fmtNum(x.jobs)} past the ship date`}><i style={{ width: `${(x.late / x.jobs) * 100}%` }} /></i>
    <dl><span>To ship <b>{fmtNum(x.left)}</b></span><span className={x.late ? 'is-bad' : ''}><b>{x.late ? `${fmtNum(x.late)} late` : ''}</b></span></dl>
  </button>)}</div>;
  const line = (r: JobRow) => <SideLine key={r.id} name={jobText(r)} sub={r.styleNo} mid={`${stageName(r)} · ${fmtNum(toShip(r))} pcs`} right={days(r)} color={jobTone(r)} onClick={() => onJob(r)} />;
  return (
    <Board name="Job board" section="Management" period={fmtDate(today)} hint={HINT} filter={filter} setFilter={setFilter} filters={filters} cards={cards} legend={[['done', 'None late'], ['mid', 'Some past the ship date'], ['due', 'Half or more']]}
      side={found ? <FoundJobs rows={rows} onJob={onJob} /> : <>
        <SideList title="Not cut, 14 days left" items={idle.map(line)} />
        <SideList title="Ships in 14 days" items={soon.filter((r) => r.CUT > 0).map(line)} />
        <SideList title="Ship date passed" items={[...late].reverse().map(line)} />
      </>}>
      <div><h3>Where the jobs are</h3>{!stages.length && <p className="tv-none">No open job here</p>}{tiles(stages, 'line')}</div>
      {buyers.length > 0 && <div><h3>Buyers</h3>{tiles(buyers, 'buyer')}</div>}
      {weeks.length > 0 && <div><h3>Shipment weeks</h3>{tiles(weeks, 'week')}</div>}
    </Board>
  );
}

const STEPS: [keyof JobRow, string][] = [['CUT', 'Cut'], ['INPUT', 'Input'], ['SEW', 'Sewn'], ['PACK', 'Packed'], ['SHIP', 'Shipped']];
function FoundJobs({ rows, onJob }: { rows: JobRow[]; onJob: (r: JobRow) => void }) {
  return <Found list={rows} one="job" many="jobs">{(r) => <article key={r.id} className="tv-result">
    <button type="button" onClick={() => onJob(r)}><strong>{jobText(r)}</strong><span>{r.styleNo}</span><b className={tone(jobTone(r))}>{stageName(r)}</b></button>
    <p>{[r.buyer, r.item, r.merchandiser || 'No merchandiser', r.ccd ? `Ships ${fmtDate(r.ccd)}` : 'No ship date', r.line && `Line ${r.line}`, r.fabricPct !== null && `Fabric ${r.fabricPct}%`].filter(Boolean).join(' · ')}</p>
    <div className="tv-item"><dl><div><dt>Order</dt><dd>{fmtNum(r.orderQty)}</dd></div>{STEPS.map(([k, name]) => <div key={k}><dt>{name}</dt><dd>{fmtNum(Number(r[k]))}</dd></div>)}</dl></div>
  </article>}</Found>;
}
