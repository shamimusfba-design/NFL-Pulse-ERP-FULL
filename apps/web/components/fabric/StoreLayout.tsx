'use client';
import { useBackLayer } from '../../lib/back-layers';
import { buyerName } from '../../lib/buyer';
import { Search, X } from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { useFxScope } from '../fx';
import TvBoard from '../tv/TvBoard';
import { useWidthStep } from '../tv/useTvFull';
import '../trims/tv-board.css';
import { FabricFilterBar } from './StoreParts';
import { FabricFilter, filterRows, isFiltered, LeftOver, NO_FABRIC_FILTER, Rack, shelfKeys, shelfName } from './shelves';

type Row = Record<string, any>;
export type BoardCard = { label: string; value: number; unit?: string; tone?: 'is-done' | 'is-mid' | 'is-due' };
export type BoardList = { title: string; rows: { id: string; line: string; sub: string; right: string; tone?: string; row: Row }[] };
const COLORS = ['#2563eb', '#7c3aed', '#db2777', '#d97706', '#059669', '#0891b2', '#dc2626', '#65a30d', '#0f766e', '#c026d3'];
const colorOf = (name: string) => { let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
const sum = (rows: Row[], k: string) => rows.reduce((a, r) => a + (r[k] || 0), 0);
const PAGE = 40;

/** How much room a row of racks has for its shelf numbers. */
const RACK_SIZES = [[850, 'is-tiny'], [1130, 'is-narrow'], [1260, 'is-tight']] as const;

/** The store as it stands: racks and shelves, lit by the filter, with the fabric found on the right. Made for a TV and for the store PC. */
export default function StoreLayout({ title, all, filter, setFilter, racks, left = [], cards, lists, staleSince, onShelf, onLine }: {
  title: string; all: Row[]; filter: FabricFilter; setFilter: (f: FabricFilter) => void; racks: Rack[]; left?: LeftOver[]; cards: (rows: Row[]) => BoardCard[]; lists: BoardList[]; /** While the server does not answer: the time of the figures shown. */ staleSince?: Date | null; onShelf: (key: string) => void; onLine: (r: Row) => void;
}) {
  const fx = useFxScope<HTMLDivElement>(), racksRef = useRef<HTMLDivElement>(null), rackSize = useWidthStep(racksRef, RACK_SIZES, '');
  const on = isFiltered(filter), rows = useMemo(() => filterRows(all, filter), [all, filter]);
  // Back on the remote first clears the search, then leaves the full screen.
  useBackLayer(Boolean(filter.q), () => setFilter({ ...filter, q: '' }));
  const old = useMemo(() => filterRows(left, filter), [left, filter]);
  const full = useMemo(() => byShelf(all), [all]), kept = useMemo(() => new Set(left.flatMap((r) => r.keys)), [left]), lit = useMemo(() => (on ? new Set([...byShelf(rows).keys(), ...old.flatMap((r) => r.keys)]) : null), [on, rows, old]);
  const buyers = useMemo(() => {
    const m = new Map<string, Row[]>(); for (const r of rows) if (r.physical > 0.5 || r.balance > 0.5) { const b = buyerName(r.b); m.set(b, [...(m.get(b) || []), r]); }
    return [...m].map(([name, list]) => ({ name, stock: sum(list, 'physical'), required: sum(list, 'required'), received: sum(list, 'received'), balance: sum(list, 'balance') })).sort((a, b) => b.stock - a.stock).slice(0, 6);
  }, [rows]);
  const places = [...new Set(racks.map((r) => r.place))], spot = (place: string) => racks.filter((r) => r.place === place).every((r) => r.shelves === 1);
  // Places without racks stand together in one row.
  const sides = [...places.filter((x) => !spot(x)).map((x) => ({ name: x, spots: false, racks: racks.filter((r) => r.place === x) })), ...(places.some(spot) ? [{ name: 'Places', spots: true, racks: racks.filter((r) => spot(r.place)) }] : [])];
  const figures: BoardCard[] = [...cards(rows), ...(left.length ? [{ label: 'Left over', value: sum(old, 'kg'), tone: 'is-mid' as const }] : [])];
  return (
    <TvBoard className="fb-tv" title={title} tools={<>
        {staleSince && <span className="tv-stale" role="alert">Server not connected. Data of {staleSince.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>}
        <label className="tv-search"><Search size={20} aria-hidden /><input type="text" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} placeholder="Job, colour or shelf" aria-label="Search job, colour or shelf" />{filter.q && <button type="button" onClick={() => setFilter({ ...filter, q: '' })} aria-label="Clear search"><X size={18} /></button>}</label>
        <div className="tv-filter"><FabricFilterBar rows={all} filter={filter} setFilter={setFilter} />{on && <button type="button" onClick={() => setFilter(NO_FABRIC_FILTER)} aria-label="Clear filters"><X size={18} /></button>}</div>
      </>}>
      <section className="tv-cards" style={{ '--n': figures.length } as React.CSSProperties}>{figures.map((c) => <div key={c.label} className={`tv-card ${c.tone || ''}`}><span>{c.label}</span><strong>{fmtNum(Math.round(c.value))}</strong><small>{c.unit || 'kg'}</small></div>)}</section>
      <section className="tv-buyers" aria-label="Buyers" ref={fx.ref} data-fx={fx['data-fx']}>
        {buyers.map((b, i) => <div key={b.name} className="tv-buyer">
          <header><strong>{b.name}</strong><span>{b.required ? `${Math.min(100, Math.round((b.received / b.required) * 100))}% received` : ''}</span></header>
          <dl><div><dt>In store kg</dt><dd className="is-done">{fmtNum(Math.round(b.stock))}</dd></div><div><dt>To come kg</dt><dd className={b.balance > 0.5 ? 'is-due' : ''}>{fmtNum(Math.round(b.balance))}</dd></div></dl>
          <div className="tv-bar fx-hbar" style={{ '--fx-i': i } as React.CSSProperties}>{b.received > 0 && <i className="is-done" style={{ flexGrow: b.received }} />}{b.balance > 0.5 && <i className="is-due" style={{ flexGrow: b.balance }} />}</div>
        </div>)}
      </section>
      <div className="tv-body">
        <section className="tv-map" aria-label="Store layout">
          {sides.map((side) => <div key={side.name} className={`tv-side ${side.spots && sides.length > 1 ? 'is-spots' : ''}`}><div className="tv-side-name">{side.name}</div><div className={`tv-racks ${rackSize}`} ref={side === sides[0] ? racksRef : undefined}>
            {side.racks.map((r) => {
              const keys = shelfKeys(r), shine = lit ? keys.some((k) => lit.has(k)) : false;
              return <div key={r.id} className={`tv-rack ${lit ? (shine ? 'is-lit' : 'is-dim') : ''}`} style={{ '--buyer': r.buyer ? colorOf(r.buyer) : '#64748b' } as React.CSSProperties}>
                <div className="tv-rack-name">{side.spots ? r.place : r.id}</div>{r.buyer && <div className="tv-rack-buyer" title={r.buyer}>{r.buyer.replace(/^BS-/, '')}</div>}
                <div className={`tv-shelves ${keys.length <= 6 ? 'is-few' : ''}`}>{keys.map((k, x) => { const kg = full.get(k) || 0, n = left.filter((l) => l.keys.includes(k)).length; return <button type="button" key={k} onClick={() => onShelf(k)} aria-label={`Shelf ${shelfName(k)}`} className={`tv-shelf ${lit?.has(k) ? 'is-lit' : kg > 0.5 ? 'is-stored' : kept.has(k) ? 'is-waiting' : ''}`} title={`${shelfName(k)}: ${[kg > 0.5 && `${fmtNum(Math.round(kg))} kg`, n && `${n} left over`].filter(Boolean).join(', ') || 'empty'}`}>{side.spots ? [kg > 0.5 && `${fmtNum(Math.round(kg))} kg`, n && `${n} left over`].filter(Boolean).join(' · ') || 'Empty' : keys.length <= 6 ? x + 1 : String(x + 1).padStart(2, '0')}</button>; })}</div>
              </div>;
            })}
          </div></div>)}
          <div className="tv-legend">{lit && <span><i className="tv-shelf is-lit" />Found</span>}<span><i className="tv-shelf is-stored" />Fabric on shelf</span>{left.length > 0 && <span><i className="tv-shelf is-waiting" />Only left over</span>}<span><i className="tv-shelf" />Empty</span></div>
        </section>
        <aside className="tv-panel">{on ? <Found rows={rows} left={old} onShelf={onShelf} onJob={(q) => setFilter({ ...filter, q })} onLine={onLine} /> : lists.map((l) => <React.Fragment key={l.title}>
          <h3>{l.title}</h3>
          <div className="tv-list">{!l.rows.length && <p>None</p>}{l.rows.slice(0, PAGE).map((x) => <button key={x.id} type="button" className="tv-wait" onClick={() => onLine(x.row)}><span><strong>{x.line}</strong> {x.sub}</span><span /><b className={x.tone || ''}>{x.right}</b></button>)}</div>
        </React.Fragment>)}</aside>
      </div>
    </TvBoard>
  );
}
function byShelf(rows: Row[]) { const m = new Map<string, number>(); for (const r of rows) for (const x of r.at) m.set(x.k, (m.get(x.k) || 0) + x.kg); return m; }

/** The jobs a filter or search has found, fabric in the store first. */
function Found({ rows, left, onShelf, onJob, onLine }: { rows: Row[]; left: LeftOver[]; onShelf: (key: string) => void; onJob: (job: string) => void; onLine: (r: Row) => void }) {
  const jobs = useMemo(() => {
    const m = new Map<string, Row[]>(); for (const r of rows) { const k = `${r.b}|${r.j}|${r.sl || ''}`; m.set(k, [...(m.get(k) || []), r]); }
    return [...m].map(([k, list]) => ({ k, list, stock: sum(list, 'physical'), balance: sum(list, 'balance') })).sort((a, b) => Number(b.stock > 0.5) - Number(a.stock > 0.5) || (a.list[0].ship || '9').localeCompare(b.list[0].ship || '9'));
  }, [rows]);
  const [more, setMore] = useState({ rows, count: PAGE }), count = more.rows === rows ? more.count : PAGE;
  return <>
    {(jobs.length > 0 || !left.length) && <><h3>{fmtNum(jobs.length)} {jobs.length === 1 ? 'job' : 'jobs'} · {fmtNum(Math.round(sum(rows, 'physical')))} kg in store</h3>
    <div className="tv-list">
      {!jobs.length && !left.length && <p className="tv-none">Nothing found</p>}
      {jobs.slice(0, count).map(({ k, list, stock, balance }) => <article key={k} className="tv-result">
        <button type="button" onClick={() => onJob(list[0].j)}><strong>{list[0].j}</strong><span>{buyerName(list[0].b)}</span><b className={balance <= 0.5 ? 'is-done' : stock > 0.5 ? 'is-mid' : 'is-due'}>{balance <= 0.5 ? 'All received' : stock > 0.5 ? 'Partly received' : 'To come'}</b></button>
        <p>{[list[0].sl && `Lot ${list[0].sl}`, list[0].ship && `Ship ${fmtDate(list[0].ship)}`, list[0].mr].filter(Boolean).join(' · ')}</p>
        {list.map((r) => <div key={r.id} className="tv-item" role="button" tabIndex={0} onClick={() => onLine(r)} onKeyDown={(e) => e.key === 'Enter' && onLine(r)}>
          <div><span>{r.c} · {r.fabric}</span>{r.at.map((x: any) => <b key={x.k} className="is-place">{shelfName(x.k)}</b>)}{!r.at.length && r.physical > 0.5 && <b>No shelf</b>}</div>
          <dl style={{ gridTemplateColumns: 'repeat(5,minmax(min-content,1fr))' }}><div><dt>Required</dt><dd>{fmtNum(Math.round(r.required))}</dd></div><div><dt>Received</dt><dd>{fmtNum(Math.round(r.received))}</dd></div><div><dt>Issued</dt><dd>{fmtNum(Math.round(r.issued))}</dd></div><div><dt>In store</dt><dd className={r.physical > 0.5 ? 'is-done' : ''}>{fmtNum(Math.round(r.physical))}</dd></div><div><dt>To come</dt><dd className={r.balance > 0.5 ? 'is-due' : ''}>{fmtNum(Math.round(r.balance))}</dd></div></dl>
        </div>)}
      </article>)}
      {jobs.length > count && <button type="button" className="tv-more" onClick={() => setMore({ rows, count: count + PAGE })}>{fmtNum(jobs.length - count)} more jobs</button>}
    </div></>}
    {left.length > 0 && <><h3>Left over · {fmtNum(Math.round(sum(left, 'kg')))} kg</h3><div className="tv-list">{left.slice(0, PAGE).map((r) => <button key={r.id} type="button" className="tv-wait" disabled={!r.keys.length} onClick={() => onShelf(r.keys[0])}><span><strong>{r.j}</strong> {buyerName(r.b)} · {r.c} · {r.fabric}</span><span>{r.shelf}</span><b className="is-mid">{fmtNum(Math.round(r.kg))} kg</b></button>)}{left.length > PAGE && <p>{fmtNum(left.length - PAGE)} more</p>}</div></>}
  </>;
}
