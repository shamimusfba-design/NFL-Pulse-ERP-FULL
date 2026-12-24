'use client';
import React, { useMemo } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { isFiltered, QualityFilter, Tone } from '../../lib/quality';
import { arrivals, countTone, isOpen, KnitRow, Lot, sum, toIssue, YarnCount, YarnCut, YarnData } from '../../lib/yarn';
import { Board, CardT, Found, short, SideLine, SideList, tone } from './shared';
import { LIMIT } from '../../lib/limits';

const kg = (n: number) => fmtNum(Math.round(n)), ORDER: Record<Tone, number> = { due: 0, mid: 1, done: 2, '': 3 };
type Props = { view: 'store' | 'purchase'; data: YarnData; cut: YarnCut; period: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; onIssue: (l: KnitRow) => void; onLot: (l: Lot) => void; onPipe: (id: string) => void; onReq: (id: string) => void; onOrder: (c: YarnCount) => void };

/** Yarn store: every count with stock, reserved and free yarn. Purchasing: what must be ordered, for jobs and for the safety stock apart, and what arrives in every slot. */
export default function YarnBoard({ view, data, cut, period, filter, setFilter, filters, onIssue, onLot, onPipe, onReq, onOrder }: Props) {
  const store = view === 'store', found = isFiltered(filter), { counts, lots, today } = { ...cut, today: data.today }, open = useMemo(() => cut.pipe.filter(isOpen), [cut]), slots = useMemo(() => arrivals(cut.pipe), [cut]), issue = useMemo(() => toIssue(cut.lines, data.lots), [cut, data.lots]);
  const stock = sum(lots, (l) => l.balanceKg), qc = lots.filter((l) => l.qcStatus !== 'PASSED'), late = open.filter((p) => p.overdue), onWay = sum(open, (p) => p.balanceKg), need = sum(cut.lines, (l) => l.yarnNeedKg), idle = lots.filter((l) => l.idleClass === 'DEAD'), moved = (k: string) => sum(cut.moves, (m) => (m.kind === k ? m.kg : 0));
  const reqs = cut.reqs.filter((r) => r.state === 'PENDING_STORE' || r.state === 'WITH_PURCHASE'), add = (f: (c: YarnCount) => number) => sum(counts, f), share = (n: number, target: number) => (found ? 'kg' : `kg · ${Math.round((n / target) * 100)}% of ${target / 1000} t`), byJob = add((c) => c.jobShort), byBase = add((c) => c.baseShort);
  const cards: CardT[] = store ? [
    ['Stock', kg(stock), share(stock, LIMIT.yarnStock * 1000), ''], ['Reserved', kg(add((c) => c.reserved)), 'kg for knitting', ''], ['Free', kg(add((c) => c.free)), 'kg', ''], ['QC not passed', kg(sum(qc, (l) => l.balanceKg)), `kg · ${qc.length} lots`, qc.length ? 'mid' : 'done'],
    ['Received', kg(moved('RECEIPT')), 'kg', 'done'], ['Issued', kg(moved('ISSUE')), 'kg', ''], ['To issue', kg(need), `kg · ${issue.length} programs`, issue.some((l) => l.cover < l.yarnNeedKg) ? 'mid' : ''], ['Dead stock', kg(sum(idle, (l) => l.balanceKg)), 'kg · 180+ days', idle.length ? 'due' : 'done'],
  ] : [
    ['Order for jobs', kg(byJob), 'kg', byJob ? 'due' : 'done'], ['Order for safety', kg(byBase), 'kg', byBase ? 'due' : 'done'], ['On order', kg(onWay), share(onWay, LIMIT.yarnPipe * 1000), ''], ['Overdue', kg(sum(late, (p) => p.balanceKg)), `kg · ${late.length} orders`, late.length ? 'due' : 'done'],
    ['Requisitions', kg(sum(reqs, (r) => Number(r.totalKg))), `kg · ${reqs.length}`, reqs.length ? 'mid' : 'done'], ['Stock', kg(stock), share(stock, LIMIT.yarnStock * 1000), ''], ['Knitting need', kg(need), 'kg', ''], ['Received', kg(moved('RECEIPT')), 'kg', 'done'],
  ];
  const tiles = [...counts].filter((c) => found || c.phys || c.need || c.pipe || c.moq).sort((a, b) => ORDER[countTone(a)] - ORDER[countTone(b)] || (store ? b.need - a.need || b.phys - a.phys : b.urgent - a.urgent) || a.code.localeCompare(b.code));
  const late1 = (d: string | null): Tone => (d && d <= today ? 'due' : 'mid'), purchaseLine = (p: (typeof open)[number]) => <SideLine key={p.id} name={p.poNo} sub={p.countCode} mid={`${kg(p.balanceKg)} kg`} right={p.eta ? short(p.eta) : 'No date'} color={p.overdue ? 'due' : 'mid'} onClick={() => onPipe(p.id)} />;
  const nextIn = [...open].sort((a, b) => (a.eta || '9').localeCompare(b.eta || '9'));
  return (
    <Board name={store ? 'Yarn Store' : 'Yarn Purchasing'} period={period} hint="Job, count, lot or PO" filter={filter} setFilter={setFilter} filters={filters} cards={cards}
      legend={store ? [['done', 'Safety stock is there'], ['mid', 'Low, on order'], ['due', 'Must be ordered'], ['', 'No safety stock set']] : [['due', 'Must be ordered'], ['mid', 'Low, on order'], ['done', 'Enough']]}
      side={found ? <FoundJobs cut={cut} onIssue={onIssue} canIssue={data.can.store} orders={nextIn.map(purchaseLine)} store={store} /> : store ? <>
        <SideList title="Programs waiting for yarn" items={issue.map((l) => <SideLine key={l.id} name={l.jobNo} sub={`${l.colour} · ${l.countCode || l.yarnCount || 'no count'}`} mid={`${kg(l.yarnNeedKg)} kg`} right={l.countCode ? (l.cover >= l.yarnNeedKg ? 'In stock' : l.cover > 0 ? `${kg(l.yarnNeedKg - l.cover)} short` : 'No stock') : 'No count'} color={l.cover >= l.yarnNeedKg ? 'done' : late1(l.start)} onClick={() => onIssue(l)} />)} />
        <SideList title="QC not passed" items={qc.map((l) => <SideLine key={l.id} name={l.lotNo} sub={l.yarnDesc} mid={`${kg(l.balanceKg)} kg`} right={l.qcStatus === 'PENDING' ? 'Pending' : l.qcStatus === 'HOLD' ? 'Hold' : 'Rejected'} color={l.qcStatus === 'REJECTED' ? 'due' : 'mid'} onClick={() => onLot(l)} />)} />
        <SideList title="To receive" items={nextIn.map(purchaseLine)} />
      </> : <>
        <SideList title="Requisitions to handle" items={reqs.map((r) => <SideLine key={r.id} name={r.reqNo} sub={r.styleNo || r.buyerName || 'Safety stock'} mid={`${kg(Number(r.totalKg))} kg`} right={r.state === 'PENDING_STORE' ? 'Store review' : 'To order'} color={r.state === 'PENDING_STORE' ? 'mid' : 'due'} onClick={() => onReq(r.id)} />)} />
        <SideList title="Overdue deliveries" items={late.map(purchaseLine)} />
        <SideList title="Arriving next" items={nextIn.filter((p) => !p.overdue).map(purchaseLine)} />
      </>}>
      {!store && <div><h3>Arrivals by slot</h3>{!slots.length && <p className="tv-none">Nothing on order</p>}<div className="qc-lines">{slots.map((s) => <button type="button" disabled key={s.key} className={`qc-line ${tone(s.key === 'late' ? 'due' : s.key === 'none' ? 'mid' : '')}`}><span><strong className="ct-name">{s.key === 'late' ? 'Overdue' : s.from ? `${short(s.from)}–${short(s.to)}` : 'No date'}</strong><em>{kg(s.kg)}</em></span><small>{s.orders} {s.orders === 1 ? 'order' : 'orders'} · {s.counts} {s.counts === 1 ? 'count' : 'counts'}</small></button>)}</div></div>}
      <div><h3>{store ? 'Counts · stock in kg' : 'Counts · to order in kg'}</h3>{!tiles.length && <p className="tv-none">No yarn count{found ? ' found' : ' yet'}</p>}<div className="qc-lines">
        {tiles.map((c) => <button type="button" key={c.code} className={`qc-line ${tone(countTone(c))}`} aria-pressed={filter.floor === c.code} onClick={() => setFilter({ ...filter, floor: filter.floor === c.code ? '' : c.code })} onDoubleClick={() => !store && c.urgent > 0 && onOrder(c)}>
          <span><strong className="ct-name">{c.code}</strong><em>{kg(store ? c.phys : c.urgent)}</em></span>
          {store ? <><dl><span>Reserved <b>{kg(c.reserved)}</b></span><span>Free <b>{kg(c.free)}</b></span></dl><dl><span>On order <b>{kg(c.pipe)}</b></span><span>MOQ <b>{kg(c.moq)}</b></span></dl>{c.holdKg > 0 && <small>{kg(c.holdKg)} kg QC not passed</small>}</>
            : <><dl><span>Jobs <b>{kg(c.jobShort)}</b></span><span>Safety <b>{kg(c.baseShort)}</b></span></dl><dl><span>Stock <b>{kg(c.phys)}</b></span><span>On order <b>{kg(c.pipe)}</b></span></dl>{c.overduePipe > 0 && <small className="is-bad"><b>{kg(c.overduePipe)} kg overdue</b></small>}</>}
        </button>)}
      </div></div>
    </Board>
  );
}

function FoundJobs({ cut, onIssue, canIssue, orders, store }: { orders: React.ReactNode[]; store: boolean; cut: YarnCut; onIssue: (l: KnitRow) => void; canIssue: boolean }) {
  const list = useMemo(() => [...cut.lines].sort((a, b) => Number(!a.yarnNeedKg) - Number(!b.yarnNeedKg) || (a.start || '9').localeCompare(b.start || '9')), [cut]), lots = useMemo(() => [...cut.lots].sort((a, b) => b.balanceKg - a.balanceKg).slice(0, 12), [cut]);
  const coming = orders.length > 0 && <SideList title="Purchase orders" items={orders} />;
  return <>{!store && coming}{(store || list.length > 0 || !orders.length) && <Found list={list} one="program" many="programs">{(l) => <article key={l.id} className="tv-result">
    <button type="button" disabled={!canIssue || l.yarnNeedKg <= 0 || l.stage !== 'ACTIVE'} onClick={() => onIssue(l)}><strong>{l.jobNo}</strong><span>{l.colour}</span><b className={tone(l.yarnNeedKg <= 0 ? 'done' : l.yarnIssuedKg > 0 ? 'mid' : 'due')}>{l.yarnNeedKg <= 0 ? 'Yarn given' : `${kg(l.yarnNeedKg)} kg to give`}</b></button>
    <p>{[l.fabric, l.countCode || l.yarnCount, l.factory, l.start && `Start ${short(l.start)}`, l.ccd && `Ship ${fmtDate(l.ccd)}`, l.merchandiser].filter(Boolean).join(' · ')}</p>
    <div className="tv-item"><dl><div><dt>To knit</dt><dd>{kg(l.reqKg)}</dd></div><div><dt>Yarn given</dt><dd>{kg(l.yarnIssuedKg)}</dd></div><div><dt>Knitted</dt><dd>{kg(l.knittedKg)}</dd></div></dl></div>
  </article>}</Found>}
    {store && coming}
    {lots.length > 0 && <SideList title="Where the yarn is" items={lots.map((l) => <SideLine key={l.id} name={l.lotNo} sub={l.yarnDesc} mid={`${kg(l.balanceKg)} kg`} right={l.location || '—'} color="" />)} />}</>;
}
