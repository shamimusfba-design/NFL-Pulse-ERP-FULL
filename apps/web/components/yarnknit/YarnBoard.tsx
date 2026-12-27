'use client';
import React, { useMemo } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { isFiltered, QualityFilter, Tone } from '../../lib/quality';
import { countTone, isOpen, KnitRow, Lot, sum, toIssue, YarnCount, YarnCut, YarnData } from '../../lib/yarn';
import { Board, CardT, Found, short, SideLine, SideList, tone } from './shared';
import { LIMIT } from '../../lib/limits';

const kg = (n: number) => fmtNum(Math.round(n)), ORDER: Record<Tone, number> = { due: 0, mid: 1, done: 2, '': 3 };
type Props = { data: YarnData; cut: YarnCut; period: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; onIssue: (l: KnitRow) => void; onLot: (l: Lot) => void; onPipe: (id: string) => void; };

/** Every count with stock, reserved and free yarn. */
export default function YarnBoard({ data, cut, period, filter, setFilter, filters, onIssue, onLot, onPipe }: Props) {
  const found = isFiltered(filter), { counts, lots, today } = { ...cut, today: data.today }, open = useMemo(() => cut.pipe.filter(isOpen), [cut]), issue = useMemo(() => toIssue(cut.lines, data.lots), [cut, data.lots]);
  const stock = sum(lots, (l) => l.balanceKg), qc = lots.filter((l) => l.qcStatus !== 'PASSED'), onWay = sum(open, (p) => p.balanceKg), need = sum(cut.lines, (l) => l.yarnNeedKg), idle = lots.filter((l) => l.idleClass === 'DEAD'), moved = (k: string) => sum(cut.moves, (m) => (m.kind === k ? m.kg : 0));
  const add = (f: (c: YarnCount) => number) => sum(counts, f), share = (n: number, target: number) => (found ? 'kg' : `kg · ${Math.round((n / target) * 100)}% of ${target / 1000} t`);
  const cards: CardT[] = [
    ['Stock', kg(stock), share(stock, LIMIT.yarnStock * 1000), ''], ['Reserved', kg(add((c) => c.reserved)), 'kg for knitting', ''], ['Free', kg(add((c) => c.free)), 'kg', ''], ['QC not passed', kg(sum(qc, (l) => l.balanceKg)), `kg · ${qc.length} lots`, qc.length ? 'mid' : 'done'],
    ['Received', kg(moved('RECEIPT')), 'kg', 'done'], ['Issued', kg(moved('ISSUE')), 'kg', ''], ['To issue', kg(need), `kg · ${issue.length} programs`, issue.some((l) => l.cover < l.yarnNeedKg) ? 'mid' : ''], ['Dead stock', kg(sum(idle, (l) => l.balanceKg)), 'kg · 180+ days', idle.length ? 'due' : 'done'],
  ];
  const tiles = [...counts].filter((c) => found || c.phys || c.need || c.pipe || c.moq).sort((a, b) => ORDER[countTone(a)] - ORDER[countTone(b)] || b.need - a.need || b.phys - a.phys || a.code.localeCompare(b.code));
  const late1 = (d: string | null): Tone => (d && d <= today ? 'due' : 'mid'), purchaseLine = (p: (typeof open)[number]) => <SideLine key={p.id} name={p.poNo} sub={p.countCode} mid={`${kg(p.balanceKg)} kg`} right={p.eta ? short(p.eta) : 'No date'} color={p.overdue ? 'due' : 'mid'} onClick={() => onPipe(p.id)} />;
  const nextIn = [...open].sort((a, b) => (a.eta || '9').localeCompare(b.eta || '9'));
  return (
    <Board name="Yarn Store" period={period} hint="Job, count, lot or PO" filter={filter} setFilter={setFilter} filters={filters} cards={cards}
      legend={[['done', 'Safety stock is there'], ['mid', 'Low, on order'], ['due', 'Must be ordered'], ['', 'No safety stock set']]}
      side={found ? <FoundJobs cut={cut} onIssue={onIssue} canIssue={data.can.store} orders={nextIn.map(purchaseLine)} /> : <>
        <SideList title="Programs waiting for yarn" items={issue.map((l) => <SideLine key={l.id} name={l.jobNo} sub={`${l.colour} · ${l.countCode || l.yarnCount || 'no count'}`} mid={`${kg(l.yarnNeedKg)} kg`} right={l.countCode ? (l.cover >= l.yarnNeedKg ? 'In stock' : l.cover > 0 ? `${kg(l.yarnNeedKg - l.cover)} short` : 'No stock') : 'No count'} color={l.cover >= l.yarnNeedKg ? 'done' : late1(l.start)} onClick={() => onIssue(l)} />)} />
        <SideList title="QC not passed" items={qc.map((l) => <SideLine key={l.id} name={l.lotNo} sub={l.yarnDesc} mid={`${kg(l.balanceKg)} kg`} right={l.qcStatus === 'PENDING' ? 'Pending' : l.qcStatus === 'HOLD' ? 'Hold' : 'Rejected'} color={l.qcStatus === 'REJECTED' ? 'due' : 'mid'} onClick={() => onLot(l)} />)} />
        <SideList title="To receive" items={nextIn.map(purchaseLine)} />
      </>}>
      <div><h3>Counts · stock in kg</h3>{!tiles.length && <p className="tv-none">No yarn count{found ? ' found' : ' yet'}</p>}<div className="qc-lines">
        {tiles.map((c) => <button type="button" key={c.code} className={`qc-line ${tone(countTone(c))}`} aria-pressed={filter.floor === c.code} onClick={() => setFilter({ ...filter, floor: filter.floor === c.code ? '' : c.code })}>
          <span><strong className="ct-name">{c.code}</strong><em>{kg(c.phys)}</em></span>
          <dl><span>Reserved <b>{kg(c.reserved)}</b></span><span>Free <b>{kg(c.free)}</b></span></dl><dl><span>On order <b>{kg(c.pipe)}</b></span><span>MOQ <b>{kg(c.moq)}</b></span></dl>{c.holdKg > 0 && <small>{kg(c.holdKg)} kg QC not passed</small>}
        </button>)}
      </div></div>
    </Board>
  );
}

function FoundJobs({ cut, onIssue, canIssue, orders }: { orders: React.ReactNode[]; cut: YarnCut; onIssue: (l: KnitRow) => void; canIssue: boolean }) {
  const list = useMemo(() => [...cut.lines].sort((a, b) => Number(!a.yarnNeedKg) - Number(!b.yarnNeedKg) || (a.start || '9').localeCompare(b.start || '9')), [cut]), lots = useMemo(() => [...cut.lots].sort((a, b) => b.balanceKg - a.balanceKg).slice(0, 12), [cut]);
  const coming = orders.length > 0 && <SideList title="Purchase orders" items={orders} />;
  return <><Found list={list} one="program" many="programs">{(l) => <article key={l.id} className="tv-result">
    <button type="button" disabled={!canIssue || l.yarnNeedKg <= 0 || l.stage !== 'ACTIVE'} onClick={() => onIssue(l)}><strong>{l.jobNo}</strong><span>{l.colour}</span><b className={tone(l.yarnNeedKg <= 0 ? 'done' : l.yarnIssuedKg > 0 ? 'mid' : 'due')}>{l.yarnNeedKg <= 0 ? 'Yarn given' : `${kg(l.yarnNeedKg)} kg to give`}</b></button>
    <p>{[l.fabric, l.countCode || l.yarnCount, l.factory, l.start && `Start ${short(l.start)}`, l.ccd && `Ship ${fmtDate(l.ccd)}`, l.merchandiser].filter(Boolean).join(' · ')}</p>
    <div className="tv-item"><dl><div><dt>To knit</dt><dd>{kg(l.reqKg)}</dd></div><div><dt>Yarn given</dt><dd>{kg(l.yarnIssuedKg)}</dd></div><div><dt>Knitted</dt><dd>{kg(l.knittedKg)}</dd></div></dl></div>
  </article>}</Found>
    {coming}
    {lots.length > 0 && <SideList title="Where the yarn is" items={lots.map((l) => <SideLine key={l.id} name={l.lotNo} sub={l.yarnDesc} mid={`${kg(l.balanceKg)} kg`} right={l.location || '—'} color="" />)} />}</>;
}
