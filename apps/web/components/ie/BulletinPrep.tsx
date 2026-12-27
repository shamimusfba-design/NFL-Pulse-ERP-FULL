'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { findBulletins, ITEMS, LibraryRow, suggestion, suitable, Want } from '../../lib/bulletin';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { isSoon } from '../../lib/quick';
import { todayDhaka } from '../production/floor';
import { Bulletin } from '../../lib/ie';
import { Field, Kpis, LoadError, Pick, Status, StatusMap, statusText, Tabs, Tools } from '../fabric/kit';
import Shell from '../Shell';
import { Badge, Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useCross, useToast } from '../ui';
import BulletinEditor, { nameOf, Picked } from './BulletinEditor';
import { useFilters } from './Registers';
import './ie.css';

const STATUS: StatusMap = { MISSING: ['No bulletin', 'red'], DRAFT: ['Not confirmed', 'amber'], RELEASED: ['Released', 'green'] };
const wantOf = (r: Bulletin): Want => ({ itemGroup: r.itemGroup, subItem: r.subItem, buyer: r.buyer, wear: r.wear, garment: r.garment || r.item || '', jobNo: r.jobNo, styleNo: r.styleNo });
type Row = Bulletin & { best: LibraryRow | null };

export default function BulletinPrep() { return <Shell title="Bulletin Preparation"><ToastProvider><Prep /></ToastProvider></Shell>; }

/** The job first, then a bulletin of the same item and sub item to start from. */
function Prep() {
  const { show: toast } = useToast(), [rows, setRows] = useState<Bulletin[] | null>(null), [library, setLibrary] = useState<LibraryRow[]>([]), [me, setMe] = useState<{ name: string; ie: boolean } | null>(null), [error, setError] = useState(''), [open, setOpen] = useState<string | null>(null), [tab, setTab] = useState<'open' | 'all'>('open');
  const load = useCallback(async () => { try { const [r, l] = await Promise.all([api('/ie-bulletins'), api('/ie-bulletins/library')]); if (!Array.isArray(r)) throw new Error('The ERP server is not connected'); setLibrary(Array.isArray(l) ? l : []); setRows(r); setError(''); } catch (e: any) { setError(e.message); } }, []);
  useEffect(() => { load(); api('/auth/me').then((u) => setMe({ name: u?.user?.name || '', ie: (u?.user?.roles || []).some((r: string) => ['ADMIN', 'IE'].includes(r)) })).catch(() => setMe({ name: '', ie: false })); }, [load]);
  // The open job is in the address, so that Back closes it and a link opens it.
  useEffect(() => { const move = () => { const q = new URLSearchParams(window.location.search); setOpen(q.get('sheet') || (q.has('new') ? 'new' : null)); }; move(); window.addEventListener('popstate', move); return () => window.removeEventListener('popstate', move); }, []);
  const go = (id: string | null) => { window.history.pushState(null, '', window.location.pathname + (id === 'new' ? '?new=1' : id ? `?sheet=${id}` : '')); setOpen(id); window.scrollTo(0, 0); };
  const all = useMemo(() => (rows || []).map((r): Row => ({ ...r, best: r.operations.length ? null : suggestion(library, wantOf(r)) })), [rows, library]), listed = useMemo(() => all.filter((r) => tab === 'all' || r.status !== 'RELEASED'), [all, tab]);
  const { shown, bar } = useFilters(listed, [['buyer', 'Buyer', (r) => r.buyer], ['item', 'Item', (r) => r.itemGroup], ['sub', 'Sub item', (r) => r.subItem]], (r) => `${r.jobNo} ${displayJobNo(r.jobNo, r.buyer)} ${r.styleNo} ${r.item || ''} ${r.garment}`);
  const isOpen = (r: Row) => r.status !== 'RELEASED', x = useCross<Row>([{ key: 'soon', label: 'Sewing within 14 days', tone: 'red', test: (r) => isOpen(r) && isSoon(r.start, todayDhaka(-30), 44) }, { key: 'best', label: 'With a suggested bulletin', tone: 'green', test: (r) => isOpen(r) && !!r.best }, { key: 'none', label: 'Nothing to start from', tone: 'amber', test: (r) => r.status === 'MISSING' && !r.best && !r.operations.length }]);
  const job = open && open !== 'new' ? all.find((r) => r.styleId === open) : undefined;
  if (open && rows && me && (job || open === 'new')) return <Sheet key={open} job={job} library={library} me={me} onClose={() => go(null)} onDone={(text) => { toast(text); go(null); load(); }} />;
  const columns: GridColumn<Row>[] = [
    { key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: (r) => displayJobNo(r.jobNo, r.buyer) }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo }, { key: 'item', header: 'Description', width: 240, value: (r) => r.item || r.garment }, { key: 'itemGroup', header: 'Item', width: 130, value: (r) => r.itemGroup }, { key: 'subItem', header: 'Sub item', width: 190, value: (r) => r.subItem },
    { key: 'best', header: 'Suggested bulletin', width: 190, value: (r) => (r.best ? nameOf(r.best) : '') }, { key: 'smv', header: 'SMV', width: 80, numeric: true, decimals: 2, value: (r) => r.smv ?? r.best?.smv ?? '' }, { key: 'status', header: 'Bulletin', width: 135, value: (r) => statusText(STATUS, r.status), render: (r) => <Status map={STATUS} value={r.status} /> },
    { key: 'orderQty', header: 'Order', width: 90, numeric: true, total: true, value: (r) => r.orderQty }, { key: 'ccd', header: 'Ship date', width: 95, value: (r) => (r.ccd ? fmtDate(r.ccd) : '') }, { key: 'start', header: 'Sewing from', width: 105, value: (r) => (r.start ? fmtDate(r.start) : '') }, { key: 'wait', header: 'Waiting days', width: 110, numeric: true, value: (r) => r.wait ?? '' }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
  ];
  const left = x.rows(shown, 'cards').filter(isOpen);
  return <div className="fl-page">
    <Tools>{me?.ie && <Button variant="primary" onClick={() => go('new')}>+ Bulletin</Button>}<span className="spacer" /><Tabs value={tab} onChange={setTab} items={[['open', 'To make', all.filter((r) => r.status !== 'RELEASED').length], ['all', 'All jobs']]} /></Tools>{bar}
    <LoadError error={error} retry={load} />
    {!rows ? !error && <SkeletonTable rows={8} /> : <>
      <Kpis {...x.cards} items={[{ label: 'To make', value: left.length, unit: 'jobs', tone: 'amber' }, { label: 'With a suggested bulletin', value: left.filter((r) => r.best).length, unit: 'jobs', tone: 'green', pick: 'best' }, { label: 'Bulletins to start from', value: library.length, tone: 'blue' }, { label: 'Standard bulletins', value: library.filter((r) => typeof r.standard === 'string').length, tone: 'blue' }]} />
      <DataGrid storageKey="ie-bulletin-prep" exportName="bulletin-preparation" {...x.table(shown)} columns={columns} rowKey={(r) => r.styleId} emptyText="No job found" onRowClick={(r) => go(r.styleId)} />
    </>}
  </div>;
}

/** One job: item and sub item, the bulletins of that kind, and the form with the chosen one. */
function Sheet({ job, library, me, onClose, onDone }: { job?: Row; library: LibraryRow[]; me: { name: string; ie: boolean }; onClose: () => void; onDone: (text: string) => void }) {
  const own = useMemo((): Want => (job ? wantOf(job) : { itemGroup: '', subItem: '' }), [job]), best = me.ie ? job?.best || null : null;
  const [item, setItem] = useState(own.itemGroup === 'Other' ? '' : own.itemGroup), [sub, setSub] = useState(own.subItem), [applied, setApplied] = useState<Want | null>(best || (me.ie && job && !job.operations.length && own.itemGroup && own.itemGroup !== 'Other') ? own : null), [picked, setPicked] = useState<Picked | null>(best ? { row: best, want: own } : null), [more, setMore] = useState(false);
  const lists = useMemo(() => findBulletins(library, { buyer: '', itemGroup: item, subItem: '', q: '' }), [library, item]), counts = new Map(lists.items), subs = new Map(lists.subItems);
  const found = useMemo(() => (applied ? suitable(library, { ...own, ...applied }) : []), [library, applied, own]), same = found.filter((x) => x.same), list = same.length ? same : found, cards = list.slice(0, more ? 60 : 6);
  const apply = () => { const want = { itemGroup: item, subItem: sub }, first = suitable(library, { ...own, ...want })[0]; setApplied(want); setMore(false); if (first?.same) setPicked({ row: first.row, want }); };
  const top = <section className="ie-prep">
    {job && <dl className="ie-prep-job">{([['Buyer', job.buyer], ['Style', job.styleNo], ['Description', job.item || job.garment], ['Order', `${fmtNum(job.orderQty)} pcs`], ['Ship date', job.ccd ? fmtDate(job.ccd) : '']] as const).map(([k, v]) => v && <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
    {me.ie && <form className="ie-edit-set" onSubmit={(e) => { e.preventDefault(); apply(); }}>
      <Field label="Item"><Pick value={item} empty="Choose" onText={(v) => { setItem(v); setSub(''); }} options={ITEMS.map((v): [string, string] => [v, counts.get(v) ? `${v} (${counts.get(v)})` : v])} /></Field>
      <Field label="Sub item"><Pick value={sub} empty="Choose" disabled={!item} onText={setSub} options={[...new Set([...subs.keys(), ...(item === own.itemGroup && own.subItem ? [own.subItem] : [])])].sort().map((v): [string, string] => [v, `${v} (${subs.get(v) || 0})`])} /></Field>
      <Button type="submit" variant="primary" disabled={!item || (!sub && subs.size > 0)}>Apply</Button>
    </form>}
    {applied && !same.length && <p className="ie-prep-none">{found.length ? 'No bulletin of this sub item yet. The nearest:' : 'No bulletin of this item yet'}</p>}
    {cards.length > 0 && <div className="ie-prep-list">{cards.map(({ row }) => <button key={row.id} type="button" aria-pressed={picked?.row.id === row.id} onClick={() => setPicked({ row, want: { itemGroup: applied!.itemGroup, subItem: applied!.subItem } })}>
      <span><b>{nameOf(row)}</b><small>{[row.buyer, row.wear === 'CHILD' ? 'Children' : 'Men & women', !same.length && row.subItem].filter(Boolean).join(' · ')}</small><small>{row.garment}</small>{row.id === best?.id && <Badge tone="done">Suggested</Badge>}</span>
      <span className="n"><b>{row.smv.toFixed(2)}</b><small>{row.processes} processes</small><small>{row.manpower} people</small></span></button>)}</div>}
    {list.length > 6 && <Button type="button" size="sm" variant="quiet" onClick={() => setMore(!more)}>{more ? 'Show less' : `${list.length - 6} more`}</Button>}
  </section>;
  return <BulletinEditor job={job} library={library} me={me.name} canWrite={me.ie} back="Jobs" top={top} picked={picked} onClose={onClose} onDone={onDone} />;
}
