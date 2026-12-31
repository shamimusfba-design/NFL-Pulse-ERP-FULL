'use client';

import { useScreenState } from '../../lib/screens';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2, Search, X } from 'lucide-react';
import { useFxScope } from '../fx';
import { getMasterRackBuyerColor } from '../../data/trims-master-racks';
import { rackBuyer } from '../../lib/trims-buyer';
import { fmtDate, fmtNum } from '../../lib/format';
import {
  EMPTY_SHELF,
  buildShelfContents,
  checklistDue,
  daysToShip,
  findJob,
  inHouseState,
  isSuggested,
  itemPlace,
  localDay,
  rackGoods,
  shelfKey,
  shortItems,
  searchJobs,
  shownLines,
  storeSummary,
  tickerLines,
  type GatePass,
  type ShelfContent,
  type StoreFilter,
  type StoreRack,
  type TrimsItem,
  type TrimsJob,
} from '../../lib/trims-store';
import { useBackLayer } from '../../lib/back-layers';
import TvHeadline from '../tv/TvHeadline';
import TvStage from '../tv/TvStage';
import { useTvFull, useWidthStep } from '../tv/useTvFull';
import { FilterBar, NO_FILTER, isFiltered, shelfTone } from './shared';
import TvRack from './TvRack';
import TvResults, { ItemLine, STATES } from './TvResults';
import TvTicker from './TvTicker';
import './tv-board.css';

interface Props {
  allJobs: TrimsJob[];
  /** Jobs and goods left by the filter: the figures and the lights are about these. */
  jobs: TrimsJob[];
  filter: StoreFilter;
  setFilter: (f: StoreFilter) => void;
  racks: StoreRack[];
  contents: Map<string, ShelfContent>;
  gatePasses: GatePass[];
  /** Set while the server cannot be reached: the time of the data shown. */
  staleSince?: Date | null;
}

/** The board as it stands on a full HD TV. Other screens show the same picture, scaled. */
const DESIGN = { width: 1920, height: 1060 };
const SIZES = [[1240, 'is-s'], [1400, 'is-m'], [1700, 'is-l']] as const;
/** How much room a rack has for its 18 shelf numbers. */
const RACK_SIZES = [[850, 'is-tiny'], [1130, 'is-narrow'], [1260, 'is-tight']] as const;

export default function TrimsTvBoard({ allJobs, jobs, filter, setFilter, racks, contents, gatePasses, staleSince }: Props) {
  const boardRef = useRef<HTMLDivElement>(null);
  const racksRef = useRef<HTMLDivElement>(null);
  const tv = useTvFull(DESIGN);
  const size = useWidthStep(boardRef, SIZES, 'is-xl');
  const rackSize = useWidthStep(racksRef, RACK_SIZES, '');
  const fx = useFxScope<HTMLDivElement>();
  const [query, setQuery] = useScreenState('TrimsTvBoard.query', '');
  const [rackId, setRackId] = useScreenState<string | null>('TrimsTvBoard.rackId', null);
  /** A new search takes the side panel back from a chosen rack. */
  const search = (text: string) => { setQuery(text); setRackId(null); };
  // Back on the remote first closes the rack or job that is open, then the full screen.
  useBackLayer(Boolean(rackId || query), () => { search(''); });
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);
  const today = localDay(now);

  const filtered = isFiltered(filter);
  const passes = useMemo(() => { const shows = shownLines(jobs, Boolean(filter.item)); return gatePasses.filter((g) => shows(g, g.lines.map((l) => l.itemId))); }, [gatePasses, jobs, filter.item]);
  const s = useMemo(() => storeSummary(jobs, passes, today), [jobs, passes, today]);
  const news = useMemo(() => tickerLines(jobs, passes, today), [jobs, passes, today]);
  const waiting = useMemo(() => [...s.due7, ...s.urgent.filter((j) => !s.due7.includes(j))], [s]);
  const pending = s.merchandisers.filter((m) => m.pending > 0);

  const job = useMemo(() => findJob(allJobs, query), [allJobs, query]);
  // A search that is not one job number narrows the filter's result further, on the map and in the panel.
  const found = useMemo(() => (job || (!filtered && !query.trim()) ? null : searchJobs(jobs, query)), [job, filtered, jobs, query]);
  const lit = useMemo(() => (found ? buildShelfContents(found) : null), [found]);
  const places = useMemo(() => {
    if (!job) return null;
    const map = new Map<string, { location: string; suggested: boolean; items: TrimsItem[] }>();
    for (const it of job.items) {
      const key = it.rackNo ? shelfKey(it.rackNo, it.shelfNo) : '';
      if (!map.has(key)) map.set(key, { location: itemPlace(it) || 'No place', suggested: true, items: [] });
      const place = map.get(key)!;
      place.items.push(it);
      place.suggested &&= isSuggested(it);
    }
    return map;
  }, [job]);
  const rack = racks.find((r) => r.rackId === rackId) ?? null;
  const placeList = places
    ? [...places].sort(([a, x], [b, y]) => (a === '' ? 1 : b === '' ? -1 : x.location.localeCompare(y.location)))
    : [];

  const cards: { label: string; value: number; tone?: string; note?: string }[] = [
    { label: 'Total jobs', value: s.total, note: `${fmtNum(s.orderQty)} pcs` },
    { label: 'In-house', value: s.inHouse, tone: 'is-done' },
    { label: 'Partial in-house', value: s.partial, tone: 'is-mid' },
    { label: 'Not in-house', value: s.notReceived, tone: 'is-due' },
    { label: 'T&A late', value: s.late, tone: 'is-due' },
    { label: 'Due in 7 days', value: s.due7.length, tone: 'is-mid' },
    { label: 'Checklist due', value: s.checklistDue, tone: 'is-mid' },
    { label: 'Received today', value: s.receivedToday.length },
    { label: 'Issued today', value: new Set(s.issuedToday.map((g) => g.jobNo)).size },
  ];

  const clock = (
    <>
    <time>{fmtDate(now)} · {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' })}</time>
    <button type="button" className="tv-full" onClick={tv.toggle} aria-label={tv.full ? 'Leave full screen' : 'Full screen'} title={tv.full ? 'Leave full screen' : 'Full screen'}>
      {tv.full ? <Minimize2 size={22} /> : <Maximize2 size={22} />}
    </button>
    </>
  );
  return (
    <TvStage full={tv.full} className="ts">
    <div className={`tv-board ${size} ${tv.full ? 'is-full' : ''}`} style={tv.boardStyle} ref={boardRef} data-fx-ignore>
      {tv.full && <TvHeadline title="Trims & Accessories Store">{clock}</TvHeadline>}
      <header className="tv-head">
        {!tv.full && <h2>Trims Store</h2>}
        {staleSince && <span className="tv-stale" role="alert">Server not connected. Data of {staleSince.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>}
        <label className="tv-search">
          <Search size={20} aria-hidden />
          <input
            type="text"
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder="Job No or item"
            aria-label="Search job or item"
          />
          {query && (
            <button type="button" onClick={() => search('')} aria-label="Clear search"><X size={18} /></button>
          )}
        </label>
        <div className="tv-filter">
          <FilterBar jobs={allJobs} filter={filter} setFilter={setFilter} />
          {filtered && <button type="button" onClick={() => setFilter(NO_FILTER)} aria-label="Clear filters"><X size={18} /></button>}
        </div>
        {!tv.full && clock}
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

      <section className="tv-buyers" aria-label="Buyers" ref={fx.ref} data-fx={fx['data-fx']}>
        {s.buyers.map((b, i) => (
          <div key={b.name} className="tv-buyer">
            <header><strong>{b.name}</strong><span>{fmtNum(b.orderQty)} pcs</span></header>
            <dl>
              <div><dt>Jobs</dt><dd>{b.jobs}</dd></div>
              <div><dt>In-house</dt><dd className="is-done">{b.inHouse}</dd></div>
              <div><dt>Partial</dt><dd className={b.partial ? 'is-mid' : ''}>{b.partial}</dd></div>
              <div><dt>Not in</dt><dd className={b.notReceived ? 'is-due' : ''}>{b.notReceived}</dd></div>
            </dl>
            <div className="tv-bar fx-hbar" style={{ '--fx-i': i } as React.CSSProperties}>
              {b.inHouse > 0 && <i className="is-done" style={{ flexGrow: b.inHouse }} />}
              {b.partial > 0 && <i className="is-mid" style={{ flexGrow: b.partial }} />}
              {b.notReceived > 0 && <i className="is-due" style={{ flexGrow: b.notReceived }} />}
            </div>
          </div>
        ))}
      </section>

      <div className="tv-body">
        <section className="tv-map" aria-label="Store layout">
          {(['A', 'B'] as const).map((side) => (
            <div key={side} className="tv-side">
              <div className="tv-side-name">Side {side}</div>
              <div className={`tv-racks ${rackSize}`} ref={side === 'A' ? racksRef : undefined}>
                {racks.filter((r) => r.side === side).sort((a, b) => a.rackId.localeCompare(b.rackId)).map((r) => {
                  const light = (key: string) => lit?.get(key) ?? EMPTY_SHELF;
                  const isLit = !places && r.shelves.some((s) => light(shelfKey(r.rackId, s.shelfNo)).stored.length > 0);
                  const isDue = !places && r.shelves.some((s) => light(shelfKey(r.rackId, s.shelfNo)).due.length > 0);
                  const hit = places ? r.shelves.some((s) => places.has(shelfKey(r.rackId, s.shelfNo))) : false;
                  return (
                    <button key={r.rackId} type="button" aria-pressed={r.rackId === rackId} onClick={() => setRackId(r.rackId === rackId ? null : r.rackId)} className={`tv-rack ${r.rackId === rackId ? 'is-open' : ''} ${places ? (hit ? 'is-hit' : 'is-dim') : lit ? (isLit ? 'is-lit' : isDue ? '' : 'is-dim') : ''}`} style={{ '--buyer': getMasterRackBuyerColor(r.dedicatedBuyer) } as React.CSSProperties}>
                      <span className="tv-rack-name">{r.rackId.replace('RACK-', '')}</span>
                      <span className="tv-rack-buyer" title={r.dedicatedBuyer}>{rackBuyer(r.dedicatedBuyer)}</span>
                      <span className="tv-shelves">
                        {r.shelves.map((s) => {
                          const key = shelfKey(r.rackId, s.shelfNo);
                          const c = (places || !lit ? contents : lit).get(key) ?? EMPTY_SHELF;
                          const isHit = places?.has(key);
                          const state = isHit ? 'is-hit' : c.stored.length > 0 ? (lit && !places ? `is-lit ${shelfTone(c) === 'is-suggested' ? 'is-unsure' : ''}` : shelfTone(c)) : shelfTone(c);
                          return (
                            <span key={s.shelfNo} className={`tv-shelf ${state}`} title={`${r.rackId} shelf ${s.shelfNo}: ${c.stored.length} in stock, ${c.due.length} due`}>
                              {s.shelfNo}
                            </span>
                          );
                        })}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="tv-legend">
            <span><i className={`tv-shelf ${lit && !places ? 'is-lit' : 'is-stored'}`} />In stock</span>
            {(!lit || places) && <span><i className="tv-shelf is-suggested" />Suggested place</span>}
            <span><i className="tv-shelf is-waiting" />Goods due</span>
            <span><i className="tv-shelf" />Empty</span>
            {places && <span><i className="tv-shelf is-hit" />Job {job!.jobNo}</span>}
          </div>
        </section>

        <aside className="tv-panel">
          {rack ? <TvRack key={rack.rackId} rack={rack} shelves={rackGoods(rack, !job && lit ? lit : contents)} onJob={search} onClose={() => setRackId(null)} /> : job ? (
            <>
              <h3>{job.buyer} · Job {job.jobNo}</h3>
              <p>
                {job.styleNo} · {fmtNum(job.orderQty)} pcs
                {job.shipmentDate && <> · Ship {fmtDate(job.shipmentDate)}</>}
                {job.merchandiser && <> · {job.merchandiser}</>}
                {' · '}<b className={STATES[inHouseState(job)].tone}>{STATES[inHouseState(job)].label}</b>
              </p>
              <div className="tv-list">
                {placeList.map(([key, place]) => (
                  <div key={key || 'none'} className={`tv-place ${key ? '' : 'is-none'}`}>
                    <strong>{place.location}{key && place.suggested && <small>Suggested</small>}</strong>
                    {place.items.map((it) => <ItemLine key={it.id} item={it} />)}
                  </div>
                ))}
              </div>
            </>
          ) : found ? <TvResults jobs={found} onJob={search} /> : (
            <>
              <h3>Pending by merchandiser</h3>
              <div className="tv-merch">
                {pending.map((m) => (
                  <div key={m.name}>
                    <span>{m.name}</span>
                    <div><i style={{ width: `${(m.pending / pending[0].pending) * 100}%` }} /></div>
                    <b>{m.pending}</b>
                  </div>
                ))}
              </div>
              <h3>Shipment urgent</h3>
              <div className="tv-list">
                {waiting.map((j) => {
                  const days = daysToShip(j, today)!;
                  const short = shortItems(j).length;
                  return (
                    <button key={j.id} type="button" className="tv-wait" onClick={() => search(j.jobNo)}>
                      <span>{j.buyer} <strong>{j.jobNo}</strong></span>
                      <span>{short === 0 ? (checklistDue(j) ? 'No checklist' : 'No quantity') : `${short} ${short === 1 ? 'item' : 'items'} due`}</span>
                      <b className={days < 0 ? 'is-due' : 'is-mid'}>{days < 0 ? `${-days} days late` : days === 0 ? 'Today' : `${days} days left`}</b>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </aside>
      </div>
      <TvTicker lines={news} onJob={search} />
    </div>
    </TvStage>
  );
}
