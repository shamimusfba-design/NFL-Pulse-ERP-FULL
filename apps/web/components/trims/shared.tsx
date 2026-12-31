'use client';
import { focusFirst } from '../shell/keyboard';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Search, X } from 'lucide-react';
import { Badge, Button, FilterSelect, type GridColumn } from '../ui';
import { fmtDate, fmtNum } from '../../lib/format';
import type { ChangeKind } from '../../lib/trims-sync';
import type { About } from '../../lib/trims-correct';
import { NO_FILTER, daysToShip, filterOptions, inHouseState, isSuggested, itemPlace, shelfNumber, shownLines, tnaState, monthLabel, weekLabel, type InHouseState, type ShelfContent, type StoreData, type StoreFilter, type StoreRack, type TrimsItem, type TrimsJob } from '../../lib/trims-store';
import { TYPE_NAME, placeItemText } from '../../lib/trims-places';
import type { TrimsCategory } from '../../lib/trims-workbook-parser';

export type Update = (change: (d: StoreData) => StoreData, kind?: ChangeKind, about?: About) => Promise<boolean>;

export interface ViewProps {
  data: StoreData;
  /** Jobs left by the page's search and filters. */
  jobs: TrimsJob[];
  /** Whether a gate pass or movement belongs to those jobs and goods. */
  shows: ReturnType<typeof shownLines>;
  today: string;
  update: Update;
  /** False for staff who may look but not enter. */
  canWrite: boolean;
  openJob: (id: string) => void;
  /** Opens the bin cards of these goods for printing. `none`: to be ticked in the list first. */
  printBin: (goods: { jobId: string; itemId: string }[], none?: boolean) => void;
  notify: (text: string, tone?: 'ok' | 'err' | 'info') => void;
}

export const STATE: Record<InHouseState, { label: string; tone: 'done' | 'mid' | 'balance'; color: string }> = {
  IN_HOUSE: { label: 'In-house', tone: 'done', color: 'var(--nos-done)' },
  PARTIAL: { label: 'Partial in-house', tone: 'mid', color: 'var(--nos-mid)' },
  NOT_RECEIVED: { label: 'Not in-house', tone: 'balance', color: 'var(--nos-balance)' },
};

export const CHECKLIST = {
  ACCEPTED: { label: 'Received', tone: 'done' },
  REVIEW_REQUESTED: { label: 'Returned', tone: 'balance' },
  PENDING_REVIEW: { label: 'Due', tone: 'mid' },
} as const;

export const QC = {
  PASS: { label: 'Pass', tone: 'done' },
  FAIL: { label: 'Fail', tone: 'balance' },
} as const;

/** The inspection result; a fail carries its reason. */
export function QcBadge({ item }: { item: TrimsItem }) {
  const qc = QC[item.qualityStatus];
  return <><Badge tone={qc.tone}>{qc.label}</Badge>{item.qualityStatus === 'FAIL' && item.failRemarks && <small title={item.failRemarks}>{item.failRemarks}</small>}</>;
}

export function InHouseBadge({ job }: { job: TrimsJob }) {
  const s = STATE[inHouseState(job)];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function shipText(job: TrimsJob, today: string): string {
  const days = daysToShip(job, today);
  const state = tnaState(job, today);
  if (days === null) return 'No date';
  if (state === 'DONE') return 'Done';
  return days < 0 ? `${-days} days late` : days === 0 ? 'Today' : `${days} days left`;
}

export function ShipBadge({ job, today }: { job: TrimsJob; today: string }) {
  const tone = ({ DONE: 'done', LATE: 'balance', DUE_7: 'mid', LATER: 'quiet', NO_DATE: 'quiet' } as const)[tnaState(job, today)];
  return <Badge tone={tone}>{shipText(job, today)}</Badge>;
}

export const dateCell = (v?: string) => (v ? fmtDate(v) : '—');

/** The job number column opens the job's own panel, so it never leaves the store. */
export function jobColumn<T>(jobOf: (r: T) => string): GridColumn<T> {
  return { key: 'jobNo', header: 'Job', width: 125, value: jobOf, render: (r) => <strong>{jobOf(r)}</strong> };
}

/** Shipment month and week, merchandiser, item and buyer. The same choice applies to every tab and the TV. */
export function FilterBar({ jobs, filter, setFilter }: { jobs: TrimsJob[]; filter: StoreFilter; setFilter: (f: StoreFilter) => void }) {
  const options = useMemo(() => filterOptions(jobs, filter), [jobs, filter]);
  const select = (key: keyof StoreFilter, label: string, all: string, children: React.ReactNode) => (
    <FilterSelect aria-label={label} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}><option value="">{all}</option>{children}</FilterSelect>
  );
  return (
    <>
      {select('month', 'Shipment month', 'All shipment months', options.months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>))}
      {select('week', 'Shipment week', 'All shipment weeks', options.weeks.map((w) => <option key={w} value={w}>{weekLabel(w)}</option>))}
      {select('merchandiser', 'Merchandiser', 'All merchandisers', options.merchandisers.map((m) => <option key={m}>{m}</option>))}
      {select('item', 'Item', 'All items', options.types.map(({ type, items }) => (
        <optgroup key={type} label={TYPE_NAME[type as TrimsCategory] ?? type}>
          <option value={`type:${type}`}>{placeItemText(`type:${type}`)}</option>
          {items.map((i) => <option key={i.key} value={i.key}>{i.name}</option>)}
        </optgroup>
      )))}
      {select('buyer', 'Buyer', 'All buyers', options.buyers.map((b) => <option key={b}>{b}</option>))}
    </>
  );
}

/** Buttons of which one is on; `small`: a row of them beside a list, such as what it is grouped by. */
export function Choice<K extends string>({ label, value, onChange, options, small }: { label: string; value: K; onChange: (k: K) => void; options: { key: K; label: string; count?: number }[]; small?: boolean }) {
  return (
    <div className={`ts-chips ${small ? 'is-small' : ''}`} role="group" aria-label={label}>
      {small && <span>{label}</span>}
      {options.map((o) => <button key={o.key} type="button" className={o.key === value ? 'is-on' : ''} aria-pressed={o.key === value} onClick={() => onChange(o.key)}>{o.label}{o.count !== undefined && <b>{fmtNum(o.count)}</b>}</button>)}
    </div>
  );
}

/** Who is signed in on this computer. The server checks every save again. */
export function me(): { name: string; roles: string[] } {
  try { const u = JSON.parse(localStorage.getItem('nfl_user') || 'null'); return { name: u?.name ?? '', roles: u?.roles ?? [] }; } catch { return { name: '', roles: [] }; }
}
export const isStoreHead = () => me().roles.some((r) => r === 'ADMIN' || r === 'TRIMS_HEAD');

export const isFiltered = (f: StoreFilter) => Object.values(f).some(Boolean);
export { NO_FILTER };

/** Job search box with a pick list; works by typing, by keyboard and with a barcode scanner that ends in Enter. */
export function JobPicker({ jobs, onPick, placeholder = 'Job No' }: { jobs: TrimsJob[]; onPick: (job: TrimsJob) => void; placeholder?: string }) {
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const hits = useMemo(() => {
    const q = text.replace(/#/g, '').trim().toLowerCase();
    if (!q) return [];
    // The exact number comes first, so a scanned 485 never opens 4851.
    const starts = jobs.filter((j) => j.jobNo.toLowerCase().startsWith(q)).sort((a, b) => Number(b.jobNo.toLowerCase() === q) - Number(a.jobNo.toLowerCase() === q));
    const others = jobs.filter((j) => !j.jobNo.toLowerCase().startsWith(q) && `${j.jobNo} ${j.buyer} ${j.styleNo}`.toLowerCase().includes(q));
    return [...starts, ...others].slice(0, 8);
  }, [jobs, text]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const pick = (job?: TrimsJob) => {
    if (!job) return;
    onPick(job);
    setText('');
    setOpen(false);
  };
  return (
    <div className="ts-picker" ref={boxRef}>
      <Search size={16} aria-hidden />
      <input
        type="text"
        value={text}
        placeholder={placeholder}
        aria-label={placeholder}
        onFocus={() => setOpen(true)}
        onChange={(e) => { setText(e.target.value); setActive(0); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.max(0, Math.min(a + 1, hits.length - 1))); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          if (e.key === 'Enter') { e.preventDefault(); if (open) pick(hits[active]); }
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open && text.trim() !== '' && (
        <div className="ts-picker-list" role="listbox">
          {hits.map((j, i) => (
            <button key={j.id} type="button" role="option" aria-selected={i === active} className={i === active ? 'is-active' : ''} onClick={() => pick(j)}>
              <span>{j.buyer}</span><strong>{j.jobNo}</strong><span>{j.styleNo}</span>
            </button>
          ))}
          {hits.length === 0 && <p>No job found</p>}
        </div>
      )}
    </div>
  );
}

/** Slide-in panel from the right; a full screen sheet on phones. */
/** All items of some jobs, for their bin cards. */
export const goodsOf = (jobs: TrimsJob[]) => jobs.flatMap((j) => j.items.map((it) => ({ jobId: j.id, itemId: it.id })));

/** Ticks in front of the items of a job. Nothing is ticked until a person does it. `box()` is the one in the heading, for all. */
export function useTicks(items: TrimsItem[], onUntick?: (gone: TrimsItem[]) => void) {
  const [ids, setIds] = useState<Set<string>>(new Set());
  const ticked = items.filter((it) => ids.has(it.id));
  const change = (list: TrimsItem[], on: boolean) => { setIds((was) => { const next = new Set(was); for (const it of list) if (on) next.add(it.id); else next.delete(it.id); return next; }); if (!on) onUntick?.(list); };
  const box = (it?: TrimsItem) => (it
    ? <input type="checkbox" aria-label={`Select ${it.itemName}`} checked={ids.has(it.id)} onChange={(e) => change([it], e.target.checked)} />
    : <input type="checkbox" aria-label="Select all items" checked={items.length > 0 && ticked.length === items.length} onChange={(e) => change(items, e.target.checked)} />);
  return { ticked, box, untick: () => setIds(new Set()) };
}

export function SidePanel({ title, subtitle, onClose, footer, children, wide = false, popup = false, action }: { /** a button beside the title */ action?: React.ReactNode; /** a small window in the middle */ popup?: boolean; title: React.ReactNode; subtitle?: React.ReactNode; onClose: () => void; footer?: React.ReactNode; children: React.ReactNode; wide?: boolean }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!panelRef.current?.contains(before)) { panelRef.current?.focus(); focusFirst(panelRef.current?.querySelector('.ts-panel-body')); }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && [...document.querySelectorAll('.ts-panel')].pop() === panelRef.current) closeRef.current(); }; // only the panel on top
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('keydown', esc); before?.focus?.(); };
  }, []);
  return (
    <div className={`ts-backdrop ${popup ? 'is-popup' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`ts-panel ${wide ? 'is-wide' : ''}`} role="dialog" aria-modal="true" tabIndex={-1} ref={panelRef} data-nos>
        <header>
          <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
          {action}
          <button type="button" className="ts-icon" aria-label="Close" onClick={onClose}><X size={18} /></button>
        </header>
        <div className="ts-panel-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

export function PlaceSelect({ racks, rackNo, shelfNo, onChange }: { racks: StoreRack[]; rackNo: string; shelfNo: string; onChange: (rackNo: string, shelfNo: string) => void }) {
  const rack = racks.find((r) => r.rackId === rackNo);
  return (
    <span className="ts-place">
      <select aria-label="Rack" value={rackNo} onChange={(e) => onChange(e.target.value, '')}>
        <option value="">Rack</option>
        {racks.map((r) => <option key={r.rackId} value={r.rackId}>{r.rackId.replace('RACK-', '')} {r.dedicatedBuyer}</option>)}
      </select>
      <select aria-label="Shelf" value={rack ? shelfNumber(shelfNo) || '' : ''} disabled={!rack} onChange={(e) => onChange(rackNo, e.target.value ? `S-${e.target.value.padStart(2, '0')}` : '')}>
        <option value="">Shelf</option>
        {rack?.shelves.map((s) => <option key={s.shelfNo} value={s.shelfNo}>{s.shelfNo}</option>)}
      </select>
    </span>
  );
}

export function Place({ item }: { item: TrimsItem }) {
  if (!item.rackNo) return <Badge tone="quiet">No place</Badge>;
  return <span className={`ts-loc ${isSuggested(item) ? 'is-suggested' : ''}`}>{itemPlace(item)}{isSuggested(item) && <small>Suggested</small>}</span>;
}

export const countText = (n: number, one: string) => `${fmtNum(n)} ${n === 1 ? one : `${one}s`}`;

/** The place of a job's goods on its folded row: the shelf itself when there is one, else how many. */
export function foldedPlace(items: TrimsItem[]) {
  const places = new Map(items.map((it) => [placeText(it), it]));
  return places.size === 1 ? <Place item={items[0]} /> : `${places.size} places`;
}

export const placeText = (it: TrimsItem) => (isSuggested(it) ? `${itemPlace(it)} suggested` : itemPlace(it));

/** What a shelf holds: goods seen there, goods only suggested there, goods still to come, or nothing. */
export const shelfTone = (c: ShelfContent) => (c.stored.some((l) => !isSuggested(l.item)) ? 'is-stored' : c.stored.length > 0 ? 'is-suggested' : c.due.length > 0 ? 'is-waiting' : '');

/** Asks why, before something is cancelled or removed. Enter in the reason does it; without a reason nothing happens. */
export function AskReason({ action, busy, onDone, onClose }: { action: string; busy?: boolean; onDone: (reason: string) => void; onClose: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <div className="ts-inline" data-enter-area>
      <input type="text" autoFocus maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" aria-label="Reason" />
      <Button size="sm" onClick={onClose}>Close</Button>
      <Button size="sm" variant="danger" data-enter="save" disabled={!reason.trim() || busy} onClick={() => onDone(reason.trim())}>{action}</Button>
    </div>
  );
}

export function BackButton({ onClick }: { onClick: () => void }) {
  return <button type="button" className="ts-icon" aria-label="Back to the list" onClick={onClick}><ArrowLeft size={16} /></button>;
}

/** What still has to come in, or with a plus what came in above the required quantity. */
export function Balance({ item: it }: { item: TrimsItem }) {
  const more = it.totalOrderQty > 0 ? it.receivedQty - it.totalOrderQty : 0, show = (v: number) => fmtNum(v, Number.isInteger(v) ? 0 : 2);
  return more > 0.004 ? <span className="is-done" title="More than required">+{show(more)}</span> : <span className={it.balanceQty > 0 ? 'is-balance' : ''}>{show(it.balanceQty)}</span>;
}

export function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="ts-facts">
      {items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}
    </dl>
  );
}

export function Progress({ done, total }: { done: number; total: number }) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return <span className="ts-progress" title={`${fmtNum(done)} of ${fmtNum(total)}`}><i style={{ width: `${pct}%` }} /><b>{pct}%</b></span>;
}
