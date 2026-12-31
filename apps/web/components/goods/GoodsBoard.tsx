'use client';
import { useScreenState } from '../../lib/screens';
import React, { useMemo, useState } from 'react';
import { Printer, Search, X } from 'lucide-react';
import { useBackLayer } from '../../lib/back-layers';
import { barsBy } from '../../lib/bars';
import { buyerName } from '../../lib/buyer';
import { toggle } from '../../lib/cross-filter';
import { demoMode } from '../../lib/demo-mode';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import { blocksOf, BlockLine, figures, filterGoods, GOODS, GoodsData, GoodsFilter, goodsChoices, GoodsJob, GoodsPo, GoodsState, inBlock, inMonth, jobsOf, MAIN_BUYERS, monthPlan, NO_GOODS_FILTER, numbersText, onBoard, onPlan, poName, readyPcs, sum, wip } from '../../lib/goods';
import { monthText } from '../../lib/week';
import { statusText } from '../fabric/kit';
import { useFxScope } from '../fx';
import { TickerLine } from '../../lib/trims-store';
import TvBoard from '../tv/TvBoard';
import TvTicker from '../trims/TvTicker';
import { BarKey, Columns, FilterSelect } from '../ui';
import type { GoodsPrint } from './GoodsPrints';

const TONE: Record<GoodsState, string> = { SEWING: '', PACKING: 'is-mid', READY: 'is-info', PASS: 'is-done', FAILED: 'is-due', SHIPPED: 'is-done' }, PAGE = 40;
const many = (n: number, one: string) => `${fmtNum(n)} ${n === 1 ? one : `${one}s`}`;
export const binLines = (l: GoodsPo[]): Extract<GoodsPrint, { kind: 'bin' }>['lines'] => l.flatMap((po) => [...new Set(po.places.map((x) => x.block))].map((block) => ({ block, line: inBlock([po], block)[0] })));
/** The papers of the jobs or orders that are shown. */
/** Overall, or one sewing floor. */
export const Floors = ({ floors, floor, onPick }: FloorPick) => <div className="fg-floors" role="group" aria-label="Sewing floor">{['', ...floors].map((f) => <button key={f} type="button" aria-pressed={floor === f} onClick={() => onPick(f)}>{f || 'Overall'}</button>)}</div>;
export type FloorPick = { floors: string[]; floor: string; onPick: (floor: string) => void };
export function PrintButtons({ jobs, onPrint, className }: { jobs: GoodsJob[]; onPrint: (p: GoodsPrint) => void; className?: string }) {
  const bins = binLines(jobs.flatMap((j) => j.hits)); if (!bins.length) return null;
  return <><button type="button" className={className} onClick={() => onPrint({ kind: 'location', jobs: jobs.filter((j) => j.hits.some((p) => p.cartons)) })}><Printer size={15} />Location sheet</button><button type="button" className={className} onClick={() => onPrint({ kind: 'bin', lines: bins })}><Printer size={15} />Bin cards</button></>;
}

/** The warehouse as it stands: figures and charts on top, the blocks with every purchase order below, the found jobs at the right. Made for a TV and a PC. */
export default function GoodsBoard({ data, floors, filter, setFilter, onPrint }: { /** of the chosen floor */ data: GoodsData; floors: FloorPick; filter: GoodsFilter; setFilter: (f: GoodsFilter) => void; onPrint: (p: GoodsPrint) => void }) {
  const [block, setBlock] = useScreenState('GoodsBoard.block', ''), fx = useFxScope<HTMLDivElement>(), on = Object.values(filter).some(Boolean);
  const change = (f: Partial<GoodsFilter>) => { setBlock(''); setFilter({ ...filter, ...f }); }, clear = () => { setBlock(''); setFilter(NO_GOODS_FILTER); };
  useBackLayer(Boolean(filter.q || block), () => (block ? setBlock('') : change({ q: '' })));
  const all = useMemo(() => data.pos.filter((p) => onBoard(data, p)), [data]), rows = useMemo(() => filterGoods(all, filter), [all, filter]), x = useMemo(() => figures(filterGoods(all, filter, 'state')), [all, filter]);
  // A search also finds the other orders of the month; the figures stay with the board.
  const found = useMemo(() => (on ? jobsOf(filter.q ? filterGoods(data.pos, filter) : rows, data.pos) : null), [on, data, filter, rows]);
  const plan = useMemo(() => filterGoods(data.pos.filter((p) => inMonth(data, p)), filter, 'day', 'state', 'q'), [data, filter]), m = useMemo(() => monthPlan(plan), [plan]), month = monthText(data.month[0].slice(0, 7));
  const buyers = useMemo(() => {
    const board = filterGoods(all, filter, 'buyer', 'state'), shipped = filterGoods(data.pos.filter((p) => inMonth(data, p)), filter, 'buyer', 'state', 'day', 'q');
    return [...new Set(board.map((p) => buyerName(p.buyer)))].map((name) => { const own = board.filter((p) => buyerName(p.buyer) === name), f = figures(own); return { name, f, shipped: sum(shipped.filter((p) => buyerName(p.buyer) === name), onPlan) }; }).sort((a, b) => b.f.cartons - a.f.cartons || b.f.jobs - a.f.jobs).filter((b, _, l) => MAIN_BUYERS.includes(b.name) || !l.some((x) => MAIN_BUYERS.includes(x.name))).slice(0, 7);
  }, [all, data, filter]);
  const days = useMemo(() => barsBy(filterGoods(all, filter, 'day').filter((p) => p.ccd && p.ccd >= data.week[0] && p.ccd <= data.week[1]), (p) => p.ccd, [['green', readyPcs], ['blue', (p) => Math.max(0, p.qty - p.shipped - readyPcs(p))]], { sort: 'id', top: 14, name: fmtDay }), [all, data, filter]);
  const blocks = useMemo(() => blocksOf(data).map((name) => ({ name, lines: inBlock(all, name) })), [data, all]), hit = useMemo(() => new Set((filter.q ? found!.flatMap((j) => j.hits) : rows).map((p) => p.id)), [filter.q, found, rows]), open = blocks.find((b) => b.name === block);
  const news = useMemo<TickerLine[]>(() => {
    const go = jobsOf(all.filter((p) => p.state !== 'SHIPPED' && p.ccd), all).slice(0, 14), line = (j: GoodsJob): TickerLine => ({ tone: j.head.ccd! < data.today ? 'due' : j.head.ccd === data.today ? 'mid' : 'info', label: j.head.ccd! < data.today ? 'Date passed' : j.head.ccd === data.today ? 'Ships today' : `Ships ${fmtDay(j.head.ccd!)}`, text: `${buyerName(j.head.buyer)} ${displayJobNo(j.head.jobNo)}, ${many(j.hits.length, 'PO')}, ${many(sum(j.hits, (p) => p.cartons), 'carton')}`, jobNo: displayJobNo(j.head.jobNo) } as TickerLine);
    return go.map(line);
  }, [all, data.today]);
  const cards: { label: string; value: number; unit: string; tone?: string; state?: GoodsState }[] = [
    { label: 'Jobs to ship', value: x.jobs, unit: many(x.pos, 'PO') }, { label: 'Sewing output', value: x.sewn, unit: 'pcs' }, { label: 'Packed', value: x.packed, unit: x.shipped ? `pcs · ${fmtNum(x.shipped)} shipped` : 'pcs' }, { label: 'Packing WIP', value: x.wip, unit: 'pcs', tone: 'is-mid' },
    { label: 'Ready for inspection', value: x.ready, unit: `pcs · ${many(x.readyPos, 'PO')}`, tone: 'is-info', state: 'READY' }, { label: 'Ready for shipment', value: x.pass, unit: `pcs · ${many(x.passPos, 'PO')} passed`, tone: 'is-done', state: 'PASS' },
    ...(x.failedPos ? [{ label: 'Inspection failed', value: x.failed, unit: `pcs · ${many(x.failedPos, 'PO')}`, tone: 'is-due', state: 'FAILED' as const }] : []), { label: 'Cartons', value: x.cartons, unit: `${fmtNum(x.pcs)} pcs${x.toPut ? ` · ${fmtNum(x.toPut)} loose` : ''}` },
  ];
  const select = (key: 'factory' | 'buyer' | 'mr' | 'state', label: string, any: string, name = (v: string) => v) => <FilterSelect aria-label={label} value={filter[key]} onChange={(e) => change({ [key]: e.target.value })}><option value="">{any}</option>{goodsChoices(all, filter, key).map((v) => <option key={v} value={v}>{name(v)}</option>)}</FilterSelect>;
  return (
    <TvBoard className="fg-tv" title="Finished Goods Warehouse" dayKey="nfl-goods-day" tools={<>
      <label className="tv-search"><Search size={20} aria-hidden /><input type="text" value={filter.q} onChange={(e) => change({ q: e.target.value })} placeholder="Job, style or PO" aria-label="Search job, style or PO" />{filter.q && <button type="button" onClick={() => change({ q: '' })} aria-label="Clear search"><X size={18} /></button>}</label>
      <div className="tv-filter">{select('buyer', 'Buyer', 'All buyers')}{select('state', 'Status', 'All statuses', (v) => statusText(GOODS, v))}{select('mr', 'Merchandiser', 'All merchandisers')}{select('factory', 'Factory', 'All factories')}{on && <button type="button" onClick={clear} aria-label="Clear filters"><X size={18} /></button>}</div>
      <Floors {...floors} onPick={(f) => { setBlock(''); floors.onPick(f); }} />
    </>}>
      <section className="tv-cards" style={{ '--n': cards.length } as React.CSSProperties}>{cards.map((c) => { const body = <><span>{c.label}</span><strong>{fmtNum(c.value)}</strong><small>{c.unit}</small></>, look = `tv-card ${c.tone || ''}`; return c.state ? <button key={c.label} type="button" className={look} aria-pressed={filter.state === c.state} onClick={() => { setBlock(''); setFilter(toggle(filter, 'state', c.state!)); }}>{body}</button> : <div key={c.label} className={look}>{body}</div>; })}</section>
      <section className="fg-band">
        <div className="fg-box">
          <h3>{month} shipment, pcs{m.over > 0 && <small>{fmtNum(m.over)} shipped over PO qty</small>}</h3>
          <dl>{([['Plan', m.plan, ''], ['Shipped', m.shipped, 'is-done'], ['Balance', m.balance, 'is-due'], ['Ready', m.ready, 'is-info'], ['Inspection pass', m.pass, 'is-done']] as const).map(([k, v, tone]) => <div key={k}><dt>{k}</dt><dd className={v ? tone : ''}>{fmtNum(v)}</dd></div>)}</dl>
          <div className="tv-bar" role="img" aria-label={`${m.plan ? Math.round((m.shipped / m.plan) * 100) : 0}% shipped`}>{m.shipped > 0 && <i className="is-done" style={{ flexGrow: m.shipped }} />}{m.ready > 0 && <i className="is-info" style={{ flexGrow: m.ready }} />}{m.balance - m.ready > 0 && <i className="is-rest" style={{ flexGrow: m.balance - m.ready }} />}</div>
        </div>
        <div className="fg-box"><h3>To ship by day, pcs<BarKey items={[['green', 'Packed'], ['blue', 'To pack']]} /></h3><Columns items={days} picked={filter.day} onPick={(id) => { setBlock(''); setFilter(toggle(filter, 'day', id)); }} empty="Nothing to ship" /></div>
      </section>
      <section className="tv-buyers" aria-label="Buyers" ref={fx.ref} data-fx={fx['data-fx']}>{buyers.map((b, i) => <button key={b.name} type="button" className={`tv-buyer ${filter.buyer && filter.buyer !== b.name ? 'is-pale' : ''}`} aria-pressed={filter.buyer === b.name} onClick={() => { setBlock(''); setFilter(toggle(filter, 'buyer', b.name)); }}>
        <span className="fg-name"><strong>{b.name}</strong><small>{many(b.f.jobs, 'job')} · {many(b.f.cartons, 'carton')}</small></span>
        <dl><div><dt>Shipped<span className="fg-wide">, {month}</span></dt><dd>{fmtNum(b.shipped)}</dd></div><div><dt>To inspect</dt><dd className={b.f.ready ? 'is-info' : ''}>{fmtNum(b.f.ready)}</dd></div><div><dt>Passed</dt><dd className={b.f.pass ? 'is-done' : ''}>{fmtNum(b.f.pass)}</dd></div></dl>
        <span className="tv-bar fx-hbar" style={{ '--fx-i': i } as React.CSSProperties}>{b.f.pass > 0 && <i className="is-done" style={{ flexGrow: b.f.pass }} />}{b.f.ready > 0 && <i className="is-info" style={{ flexGrow: b.f.ready }} />}{b.f.wip > 0 && <i className="is-mid" style={{ flexGrow: b.f.wip }} />}</span>
      </button>)}</section>
      <div className="tv-body">
        <section className="tv-map" aria-label="Warehouse layout">
          <div className="tv-racks fg-blocks">{blocks.map(({ name, lines }) => { const shine = on && lines.some((l) => hit.has(l.po.id)); return (
            <div key={name} className={`tv-rack ${name === block ? 'is-open' : ''} ${on ? (shine ? 'is-hit' : 'is-dim') : ''}`}>
              <button type="button" className="fg-head" aria-pressed={name === block} onClick={() => setBlock(name === block ? '' : name)}><strong>{name}</strong><span>{many(lines.length, 'PO')}<br />{many(sum(lines, (l) => l.cartons), 'carton')} · {fmtNum(sum(lines, (l) => l.pcs))} pcs</span></button>
              <div className={`fg-cells ${lines.length > 20 ? 'is-many' : ''}`}>{lines.map((l) => <button key={l.po.id} type="button" className={`fg-cell ${TONE[l.po.state]} ${on ? (hit.has(l.po.id) ? 'is-found' : 'is-pale') : ''}`} title={`${poName(l.po)}, job ${displayJobNo(l.po.jobNo)}, cartons ${numbersText(l.places)}, ${fmtNum(l.pcs)} pcs, ${statusText(GOODS, l.po.state)}`} onClick={() => change({ ...NO_GOODS_FILTER, q: displayJobNo(l.po.jobNo) })}><strong>{l.po.no || displayJobNo(l.po.jobNo)}</strong><span>{numbersText(l.places)}</span></button>)}{!lines.length && <p>Empty</p>}</div>
            </div>); })}</div>
          <div className="tv-legend">{(['PACKING', 'READY', 'PASS', 'FAILED'] as const).map((s) => <span key={s}><i className={`fg-cell ${TONE[s]}`} />{statusText(GOODS, s)}</span>)}{demoMode() === 'on' && <span className="fg-demo">Demo</span>}</div>
        </section>
        <aside className="tv-panel">{open ? <Block name={open.name} lines={open.lines} onJob={(q) => change({ ...NO_GOODS_FILTER, q })} onPrint={onPrint} onClose={() => setBlock('')} /> : found ? <Found jobs={found} onJob={(q) => change({ ...NO_GOODS_FILTER, q })} onPrint={onPrint} /> : <>
          <h3>Next to ship</h3>
          <div className="tv-list">{jobsOf(all, all).slice(0, PAGE).map((j) => { const late = !!j.head.ccd && j.head.ccd < data.today, at = [...new Set(j.pos.flatMap((p) => p.places.map((l) => l.block)))].sort().join(', '); return <button key={j.styleId} type="button" className="tv-wait" onClick={() => change({ q: displayJobNo(j.head.jobNo) })}><span>{buyerName(j.head.buyer)} <strong>{displayJobNo(j.head.jobNo)}</strong> · {many(j.pos.length, 'PO')}</span><span>{at ? `Block ${at}` : ''}</span><b className={late ? 'is-due' : j.head.ccd === data.today ? 'is-mid' : ''}>{fmtDay(j.head.ccd || '') || 'No date'}</b></button>; })}{!all.length && <p className="tv-none">Nothing to ship this week and next</p>}</div>
        </>}</aside>
      </div>
      {news.length > 0 && <TvTicker lines={news} label="Next shipments" onJob={(q) => change({ ...NO_GOODS_FILTER, q })} />}
    </TvBoard>
  );
}

/** Everything in one block, order by order. */
function Block({ name, lines, onJob, onPrint, onClose }: { name: string; lines: BlockLine[]; onJob: (job: string) => void; onPrint: (p: GoodsPrint) => void; onClose: () => void }) {
  return <>
    <div className="tv-rack-head"><h3>Block {name}</h3>{lines.length > 0 && <button type="button" className="fg-print" onClick={() => onPrint({ kind: 'bin', lines: lines.map((line) => ({ block: name, line })) })}><Printer size={15} />Bin cards</button>}<button type="button" onClick={onClose} aria-label="Close block"><X size={18} /></button></div>
    <p>{many(lines.length, 'PO')} · {many(sum(lines, (l) => l.cartons), 'carton')} · {fmtNum(sum(lines, (l) => l.pcs))} pcs</p>
    <div className="tv-list">{!lines.length ? <p className="tv-none">Empty</p> : <table className="tv-goods" data-no-export="true"><thead><tr><th>PO</th><th>Carton no.</th><th>Cartons</th><th>Pcs</th><th>Ship date</th></tr></thead><tbody>{lines.map((l) => <tr key={l.po.id}><td>{poName(l.po)} <small><button type="button" onClick={() => onJob(displayJobNo(l.po.jobNo))}>{buyerName(l.po.buyer)} {displayJobNo(l.po.jobNo)}</button> · {statusText(GOODS, l.po.state)}</small></td><td>{numbersText(l.places)}</td><td>{fmtNum(l.cartons)}</td><td>{fmtNum(l.pcs)}</td><td>{fmtDay(l.po.ccd || '')}</td></tr>)}</tbody></table>}</div>
  </>;
}
/** The jobs that a search or filter has found, each with all its orders: how far they are and where the cartons stand. */
function Found({ jobs, onJob, onPrint }: { jobs: GoodsJob[]; onJob: (job: string) => void; onPrint: (p: GoodsPrint) => void }) {
  const [more, setMore] = useState({ jobs, count: PAGE }), count = more.jobs === jobs ? more.count : PAGE, hits = jobs.flatMap((j) => j.hits);
  return <>
    <div className="tv-rack-head"><h3>{many(jobs.length, 'job')} · {many(hits.length, 'PO')} · {many(sum(hits, (p) => p.cartons), 'carton')}</h3></div>
    <div className="fg-prints"><PrintButtons jobs={jobs} onPrint={onPrint} className="fg-print" /></div>
    <div className="tv-list">{!jobs.length && <p className="tv-none">Nothing found</p>}{jobs.slice(0, count).map((j) => <article key={j.styleId} className="tv-result">
      <button type="button" onClick={() => onJob(displayJobNo(j.head.jobNo))}><span>{buyerName(j.head.buyer)}</span><strong>{displayJobNo(j.head.jobNo)}</strong><b>{fmtDate(j.head.ccd)}</b></button>
      <p>{[j.head.styleNo, j.head.item, `${fmtNum(sum(j.pos, (p) => p.qty))} pcs`, j.head.merchandiser].filter(Boolean).join(' · ')}</p>
      {(j.hits.length < j.pos.length ? [...j.hits, ...j.pos.filter((p) => !j.hits.includes(p))] : j.pos).map((p) => <div key={p.id} className={`tv-item ${j.hits.includes(p) ? '' : 'is-pale'}`}>
        <div><span>{poName(p)}{p.destination && <small>{p.destination}</small>}</span><b className={TONE[p.state]}>{statusText(GOODS, p.state)}</b></div>
        <dl>{([['Qty', p.qty], ['Sewing', p.sewn], ['Packed', p.packed], ['WIP', wip(p)], ['Shipped', p.shipped], ['Cartons', p.cartons]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd className={k === 'WIP' && v ? 'is-mid' : ''}>{fmtNum(v)}</dd></div>)}</dl>
        <ul className="fg-places">{p.places.map((l) => <li key={`${l.block}${l.from}`}><b>{l.block}</b>{numbersText([l])}<small>{many(l.cartons, 'carton')} · {fmtNum(l.pcs)} pcs</small></li>)}{p.takeOut > 0 && <li className="is-due">{fmtNum(p.takeOut)} pcs shipped, not taken out</li>}{p.toPut > 0 && <li className="is-mid">{fmtNum(p.toPut)} pcs not put away</li>}</ul>
      </div>)}
    </article>)}{jobs.length > count && <button type="button" className="tv-more" onClick={() => setMore({ jobs, count: count + PAGE })}>{fmtNum(jobs.length - count)} more jobs</button>}</div>
  </>;
}
