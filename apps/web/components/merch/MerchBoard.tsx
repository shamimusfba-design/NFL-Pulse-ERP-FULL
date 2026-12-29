'use client';
import React, { useMemo } from 'react';
import { jobWithBuyer } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { buyerTiles, byShip, daysTo, isComing, isPassed, isShipped, jobTone, MerchRow, Need, needs, STAGES, stageTiles, trimsOf, valueOf } from '../../lib/merch';
import { QualityFilter, Tone } from '../../lib/quality';
import { sum } from '../../lib/yarn';
import { statusText } from '../fabric/kit';
import { Board, CardT, Found, short, SideLine, SideList, tone } from '../yarnknit/shared';
import { jobText, TRIMS } from './parts';
import { LIMIT } from '../../lib/limits';

const money = (v: number) => (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e4 ? `$${Math.round(v / 1000)}k` : `$${fmtNum(Math.round(v))}`), pcs = (l: MerchRow[]) => fmtNum(sum(l, (r) => r.qty));
const big = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : fmtNum(v)), GAP: [Need, string][] = [['size', 'colour/size'], ['fob', 'FOB'], ['mr', 'merchandiser']], gaps = (r: MerchRow, today: string) => GAP.filter(([n]) => needs(r, n, today)).map(([, name]) => name);
/** Every order in hand: its stage, what stops it, and the ship dates that come close. Orders whose ship date has passed are counted apart. */
export default function MerchBoard({ rows, today, period, filter, setFilter, filters, found, need, onJob }: { /** the filtered jobs */ rows: MerchRow[]; today: string; period: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; found: boolean; need: Need | ''; onJob: (r: MerchRow) => void }) {
  const coming = useMemo(() => rows.filter((r) => isComing(r, today)).sort(byShip), [rows, today]), of = (n: Need) => coming.filter((r) => needs(r, n, today)), passed = useMemo(() => rows.filter((r) => isPassed(r, today)).sort(byShip), [rows, today]);
  const near = of('near'), dip = of('dip'), trims = of('trims'), missing = coming.filter((r) => gaps(r, today).length), made = coming.filter((r) => r.stage === 'In production'), base = coming.length ? coming : passed;
  const stage = useMemo(() => stageTiles(base, today), [base, today]), buyers = useMemo(() => buyerTiles(base, today), [base, today]), jobs = (l: MerchRow[]) => `${pcs(l)} pcs`;
  const cards: CardT[] = [
    ['Orders', big(sum(rows, (r) => r.qty)), `pcs · ${fmtNum(rows.length)} jobs`, ''], ['Order value', valueOf(rows) ? money(valueOf(rows)) : '—', `${fmtNum(rows.filter((r) => r.orderValue !== null).length)} jobs with FOB`, ''],
    ['Balance to ship', fmtNum(coming.length), jobs(coming), 'mid'], ['In production', fmtNum(made.length), jobs(made), made.length ? 'done' : ''],
    ['Ship soon', fmtNum(near.length), `${jobs(near)}, not in production`, near.length ? 'due' : 'done'], ['Ship date passed', fmtNum(passed.length), jobs(passed), passed.length ? 'due' : 'done'],
    ['Lab dip to approve', fmtNum(dip.length), 'jobs', dip.length ? 'mid' : 'done'], ['Trims to order', fmtNum(trims.length), 'jobs', trims.length ? 'mid' : 'done'],
  ];
  const line = (r: MerchRow, mid: string, right: string, c: Tone) => <SideLine key={r.styleId} name={jobWithBuyer(r.jobNo, r.buyer)} sub={r.styleNo} mid={mid} right={right} color={c} onClick={() => onJob(r)} />, ship = (r: MerchRow) => (r.shipDate ? short(r.shipDate) : 'No date'), t = (r: MerchRow): Tone => (needs(r, 'near', today) ? 'due' : 'mid');
  return (
    <Board name="Order board" section="Sales & Merchandising" period={period} hint="Job, style, PO or buyer" filter={filter} setFilter={setFilter} filters={filters} cards={cards} legend={[['done', 'In production'], ['mid', 'Work before production'], ['due', `Ship date in ${LIMIT.nearDays} days or passed`]]}
      side={found ? <FoundJobs rows={rows} today={today} need={need} onJob={onJob} /> : <>
        <SideList title={`Ship in ${LIMIT.nearDays} days, not in production`} items={near.map((r) => line(r, `${fmtNum(r.qty)} pcs · ${r.stage}`, `${daysTo(r.shipDate, today)} d`, 'due'))} />
        <SideList title="Lab dip to approve" items={dip.map((r) => line(r, r.labDip === 'REJECTED' ? 'Rejected' : r.labDip.includes('/') ? `${r.labDip.replace('_APPROVED', '')} approved` : r.labDip === 'NOT_STARTED' ? 'Not sent' : 'With buyer', ship(r), r.labDip === 'REJECTED' ? 'due' : t(r)))} />
        <SideList title="Trims to order" items={trims.map((r) => line(r, statusText(TRIMS, trimsOf(r)), ship(r), trimsOf(r) === 'SENT_BACK' ? 'due' : t(r)))} />
        <SideList title="Data missing" items={missing.map((r) => line(r, gaps(r, today).join(', '), ship(r), t(r)))} />
      </>}>
      <div><h3>Where the orders are</h3>{!stage.length && <p className="tv-none">No open order here</p>}<div className="qc-lines dy-stages mb-stages">
        {STAGES.filter((s) => stage.some((x) => x.name === s)).map((s) => { const x = stage.find((y) => y.name === s)!; return <button type="button" key={s} className={`qc-line ${tone(s === 'In production' ? 'done' : x.near ? 'due' : 'mid')}`} aria-pressed={filter.line === s} onClick={() => setFilter({ ...filter, line: filter.line === s ? '' : s })}><span><strong className="ct-name">{s}</strong><em>{fmtNum(x.jobs)}</em></span><i className="ct-meter" title={`${fmtNum(x.near)} of ${fmtNum(x.jobs)} ship soon`}><i style={{ width: `${(x.near / x.jobs) * 100}%` }} /></i><dl><span>Pcs <b>{fmtNum(x.qty)}</b></span><span className={x.near ? 'is-bad' : ''}><b>{x.near ? `${fmtNum(x.near)} ship soon` : ''}</b></span></dl></button>; })}
      </div></div>
      {buyers.length > 0 && <div><h3>Buyers</h3><div className="qc-lines">{buyers.slice(0, 24).map((b) => <button type="button" key={b.name} className={`qc-line ${tone(b.near ? 'due' : 'mid')}`} aria-pressed={filter.buyer === b.name} onClick={() => setFilter({ ...filter, buyer: filter.buyer === b.name ? '' : b.name })}><span><strong className="ct-name">{b.name}</strong><em>{fmtNum(b.qty)}</em></span><small>pcs{b.value ? ` · ${money(b.value)}` : ''}</small><dl><span>Jobs <b>{fmtNum(b.jobs)}</b></span><span className={b.near ? 'is-bad' : ''}><b>{b.near ? `${fmtNum(b.near)} ship soon` : ''}</b></span></dl></button>)}</div></div>}
    </Board>
  );
}

function FoundJobs({ rows, today, need, onJob }: { rows: MerchRow[]; today: string; need: Need | ''; onJob: (r: MerchRow) => void }) {
  const list = useMemo(() => [...rows].sort((a, b) => Number(!isComing(a, today)) - Number(!isComing(b, today)) || Number(isShipped(a)) - Number(isShipped(b)) || (need === 'passed' || !isPassed(a, today) ? byShip(a, b) : byShip(b, a))), [rows, today, need]);
  return <Found list={list} one="job" many="jobs">{(r) => { const c = jobTone(r, today), days = daysTo(r.shipDate, today); return <article key={r.styleId} className="tv-result">
    <button type="button" onClick={() => onJob(r)}><strong>{jobWithBuyer(r.jobNo, r.buyer)}</strong><span>{r.styleNo}</span><b className={tone(c)}>{isShipped(r) ? 'Shipped' : r.stage}</b></button>
    <p>{[r.itemDescription || r.item, r.buyer, r.merchandiser || 'No merchandiser', r.pos.length ? `PO ${r.pos.slice(0, 3).join(', ')}${r.pos.length > 3 ? ` +${r.pos.length - 3}` : ''}` : 'No PO', r.shipDate && `Ship ${fmtDate(r.shipDate)}${isShipped(r) || days === null ? '' : days < 0 ? `, ${fmtNum(-days)} days ago` : `, ${fmtNum(days)} days`}`].filter(Boolean).join(' · ')}</p>
    <div className="tv-item"><dl><div><dt>Order</dt><dd>{fmtNum(r.qty)}</dd></div><div><dt>Colours</dt><dd>{r.colors || '—'}</dd></div><div><dt>Trims</dt><dd>{statusText(TRIMS, trimsOf(r))}</dd></div><div><dt>Shipped</dt><dd>{r.shipped ? fmtNum(r.shipped) : '—'}</dd></div></dl></div>
  </article>; }}</Found>;
}
