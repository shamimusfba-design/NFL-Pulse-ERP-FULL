'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Search, X } from 'lucide-react';
import { useFxScope } from '../fx';
import { getMasterRackBuyerColor } from '../../data/trims-master-racks';
import { fmtDate, fmtNum } from '../../lib/format';
import {
  EMPTY_SHELF,
  daysToShip,
  findJob,
  inHouseState,
  inStockQty,
  itemLocation,
  localDay,
  shelfKey,
  tnaState,
  type GatePass,
  type InHouseState,
  type ShelfContent,
  type StoreRack,
  type TrimsItem,
  type TrimsJob,
} from '../../lib/trims-store';
import './tv-board.css';

const STATES: { key: InHouseState; label: string; className: string }[] = [
  { key: 'IN_HOUSE', label: 'In-house', className: 'is-done' },
  { key: 'PARTIAL', label: 'Partly in', className: 'is-mid' },
  { key: 'NOT_RECEIVED', label: 'Not received', className: 'is-due' },
];

interface Props {
  jobs: TrimsJob[];
  racks: StoreRack[];
  contents: Map<string, ShelfContent>;
  gatePasses: GatePass[];
}

export default function TrimsTvBoard({ jobs, racks, contents, gatePasses }: Props) {
  const boardRef = useRef<HTMLDivElement>(null);
  const fx = useFxScope<HTMLDivElement>();
  const [query, setQuery] = useState('');
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);
  const today = localDay(now);

  const stats = useMemo(() => {
    const buyers = new Map<string, Record<InHouseState, number>>();
    const states: Record<InHouseState, number> = { IN_HOUSE: 0, PARTIAL: 0, NOT_RECEIVED: 0 };
    let late = 0;
    let due7 = 0;
    let noDate = 0;
    for (const job of jobs) {
      const state = inHouseState(job);
      states[state]++;
      const b = buyers.get(job.buyer) ?? { IN_HOUSE: 0, PARTIAL: 0, NOT_RECEIVED: 0 };
      b[state]++;
      buyers.set(job.buyer, b);
      const tna = tnaState(job, today);
      if (tna === 'LATE') late++;
      if (tna === 'DUE_7') due7++;
      if (tna === 'NO_DATE') noDate++;
    }
    const total = (b: Record<InHouseState, number>) => b.IN_HOUSE + b.PARTIAL + b.NOT_RECEIVED;
    return {
      states,
      late,
      due7,
      noDate,
      buyers: [...buyers].map(([buyer, b]) => ({ buyer, ...b, total: total(b) })).sort((a, b) => b.total - a.total),
      receivedToday: jobs.filter((j) => j.items.some((it) => it.receivedQty > 0 && it.lastUpdated === today)).length,
      issuedToday: new Set(gatePasses.filter((g) => localDay(new Date(g.issuedAt)) === today).map((g) => g.jobNo)).size,
      waiting: jobs
        .filter((j) => ['LATE', 'DUE_7', 'LATER'].includes(tnaState(j, today)))
        .sort((a, b) => a.shipmentDate.localeCompare(b.shipmentDate) || a.jobNo.localeCompare(b.jobNo)),
    };
  }, [jobs, gatePasses, today]);

  const job = useMemo(() => findJob(jobs, query), [jobs, query]);
  const places = useMemo(() => {
    if (!job) return null;
    const map = new Map<string, { location: string; items: TrimsItem[] }>();
    for (const it of job.items) {
      const key = it.rackNo ? shelfKey(it.rackNo, it.shelfNo) : '';
      if (!map.has(key)) map.set(key, { location: itemLocation(it), items: [] });
      map.get(key)!.items.push(it);
    }
    return map;
  }, [job]);
  const placeList = places
    ? [...places].sort(([a, x], [b, y]) => (a === '' ? 1 : b === '' ? -1 : x.location.localeCompare(y.location)))
    : [];

  const cards: { label: string; value: number; tone?: string; note?: string }[] = [
    { label: 'Total jobs', value: jobs.length },
    { label: 'In-house', value: stats.states.IN_HOUSE, tone: 'is-done' },
    { label: 'Partly in', value: stats.states.PARTIAL, tone: 'is-mid' },
    { label: 'Not received', value: stats.states.NOT_RECEIVED, tone: 'is-due' },
    { label: 'T&A late', value: stats.late, tone: 'is-due', note: stats.noDate > 0 ? `${stats.noDate} without ship date` : undefined },
    { label: 'T&A due in 7 days', value: stats.due7, tone: 'is-mid' },
    { label: 'Received today', value: stats.receivedToday },
    { label: 'Issued today', value: stats.issuedToday },
  ];

  return (
    <div className="tv-board" ref={boardRef} data-fx-ignore>
      <header className="tv-head">
        <h2>Trims Store</h2>
        <label className="tv-search">
          <Search size={20} aria-hidden />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Job No"
            aria-label="Search job number"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear search"><X size={18} /></button>
          )}
        </label>
        <time>{fmtDate(now)} · {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</time>
        <button type="button" className="tv-full" onClick={() => { void boardRef.current?.requestFullscreen?.(); }} aria-label="Full screen">
          <Maximize2 size={18} />
        </button>
      </header>

      <section className="tv-cards">
        {cards.map((c) => (
          <div key={c.label} className={`tv-card ${c.tone ?? ''}`}>
            <span>{c.label}</span>
            <strong>{fmtNum(c.value)}</strong>
            <small>{c.note ?? 'jobs'}</small>
          </div>
        ))}
      </section>

      <div className="tv-body">
        <section className="tv-map" aria-label="Store layout">
          {(['A', 'B'] as const).map((side) => (
            <div key={side} className="tv-side">
              <div className="tv-side-name">Side {side}</div>
              <div className="tv-racks">
                {racks.filter((r) => r.side === side).sort((a, b) => a.rackId.localeCompare(b.rackId)).map((r) => {
                  const hit = places ? r.shelves.some((s) => places.has(shelfKey(r.rackId, s.shelfNo))) : false;
                  return (
                    <div key={r.rackId} className={`tv-rack ${places ? (hit ? 'is-hit' : 'is-dim') : ''}`} style={{ '--buyer': getMasterRackBuyerColor(r.dedicatedBuyer) } as React.CSSProperties}>
                      <div className="tv-rack-name">{r.rackId.replace('RACK-', '')}</div>
                      <div className="tv-rack-buyer" title={r.dedicatedBuyer}>{r.dedicatedBuyer.replace(/^BS-/, '')}</div>
                      <div className="tv-shelves">
                        {r.shelves.map((s) => {
                          const key = shelfKey(r.rackId, s.shelfNo);
                          const c = contents.get(key) ?? EMPTY_SHELF;
                          const isHit = places?.has(key);
                          const state = isHit ? 'is-hit' : c.stored.length > 0 ? 'is-stored' : c.due.length > 0 ? 'is-waiting' : '';
                          return (
                            <div key={s.shelfNo} className={`tv-shelf ${state}`} title={`${r.rackId} shelf ${s.shelfNo}: ${s.plannedItems.join(', ')} · ${c.stored.length} in stock, ${c.due.length} due`}>
                              {String(s.shelfNo).padStart(2, '0')}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="tv-legend">
            <span><i className="tv-shelf is-stored" />In stock</span>
            <span><i className="tv-shelf is-waiting" />Goods due</span>
            <span><i className="tv-shelf" />Empty</span>
            {places && <span><i className="tv-shelf is-hit" />Job {job!.jobNo}</span>}
          </div>
        </section>

        <aside className="tv-panel" ref={fx.ref} data-fx={fx['data-fx']}>
          {job ? (
            <>
              <h3>Job {job.jobNo}</h3>
              <p>
                {job.buyer} · {job.styleNo} · {fmtNum(job.orderQty)} pcs
                {job.shipmentDate && <> · Ship {fmtDate(job.shipmentDate)}</>}
                {' · '}{STATES.find((x) => x.key === inHouseState(job))!.label}
              </p>
              <div className="tv-list">
                {placeList.map(([key, place]) => (
                  <div key={key || 'none'} className={`tv-place ${key ? '' : 'is-none'}`}>
                    <strong>{place.location}</strong>
                    {place.items.map((it) => {
                      const stock = inStockQty(it);
                      return (
                        <div key={it.id} className="tv-line">
                          <span>{it.itemName}</span>
                          {it.qualityStatus === 'FAIL'
                            ? <b className="is-due">QC fail</b>
                            : stock > 0
                              ? <b className="is-done">{fmtNum(stock)} {it.unit}</b>
                              : it.receivedQty > 0
                                ? <b>Issued</b>
                                : <b className="is-mid">Due</b>}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              {query.trim() !== '' && <p className="tv-none">No job {query}</p>}
              <h3>Jobs by buyer</h3>
              <div className="tv-key">
                {STATES.map((x) => <span key={x.key}><i className={x.className} />{x.label}</span>)}
              </div>
              <div className="tv-bars">
                {stats.buyers.map((b, i) => (
                  <div key={b.buyer} className="tv-bar-row">
                    <span>{b.buyer}</span>
                    <div className="tv-bar fx-hbar" style={{ '--fx-i': i } as React.CSSProperties}>
                      {STATES.filter((x) => b[x.key] > 0).map((x) => (
                        <i key={x.key} className={x.className} style={{ flexGrow: b[x.key] }} title={`${b.buyer} · ${x.label}: ${b[x.key]} jobs`}>{b[x.key]}</i>
                      ))}
                    </div>
                    <b>{b.total}</b>
                  </div>
                ))}
              </div>
              <h3>Waiting for trims, by ship date</h3>
              <div className="tv-list">
                {stats.waiting.map((j) => {
                  const days = daysToShip(j, today)!;
                  const short = j.items.filter((it) => it.receivedQty < it.totalOrderQty).length;
                  return (
                    <button key={j.id} type="button" className="tv-wait" onClick={() => setQuery(j.jobNo)}>
                      <span><strong>{j.jobNo}</strong> {j.buyer}</span>
                      <span>{short} {short === 1 ? 'item' : 'items'} short</span>
                      <b className={days < 0 ? 'is-due' : days <= 7 ? 'is-mid' : ''}>{days < 0 ? `${-days} days late` : `${days} days left`}</b>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
