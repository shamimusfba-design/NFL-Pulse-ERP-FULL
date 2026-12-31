'use client';
import { TaList } from '../planning/TaSelect';
import React, { useMemo, useState } from 'react';
import { buyerName } from '../../lib/buyer';
import { fmtDate } from '../../lib/format';
import { todayDhaka } from '../production/floor';
import { Button, FilterSelect } from '../ui';
import { Facts, Field, kg, LinePicker, N, newId, Num, Pick, SidePanel, Text, useDesk } from './kit';
import { FabricFilter, filterOptions, filterRows, taRow, LeftOver, Rack, shelfKeys, shelfName, StoreKind, suggestTake, Take, monthName, weekName } from './shelves';

type Row = Record<string, any>;
type Desk = ReturnType<typeof useDesk<Record<string, Row[]>>>;
export const storeRole = (kind: StoreKind) => (kind === 'greige' ? 'Greige Store' : 'Finished Fabric Store');

export function FabricFilterBar({ rows, filter, setFilter, className }: { rows: Row[]; filter: FabricFilter; setFilter: (f: FabricFilter) => void; className?: string }) {
  const o = useMemo(() => filterOptions(rows, filter), [rows, filter]);
  const due = useMemo(() => filterRows(rows, filter, 'ta').map(taRow), [rows, filter]);
  const select = (key: 'month' | 'week' | 'mr' | 'fabric' | 'buyer', label: string, all: string, name: (v: string) => string = (v) => v) => <FilterSelect aria-label={label} className={className} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}><option value="">{all}</option>{o[key].map((v) => <option key={v} value={v}>{name(v)}</option>)}</FilterSelect>;
  return <>{select('month', 'Shipment month', 'All shipment months', monthName)}{select('week', 'Shipment week', 'All shipment weeks', weekName)}<TaList step="" own className={className} rows={due} value={filter.ta} onPick={(ta) => setFilter({ ...filter, ta })} />{select('mr', 'Merchandiser', 'All merchandisers')}{select('fabric', 'Fabric', 'All fabrics')}{select('buyer', 'Buyer', 'All buyers')}</>;
}

/** Rack, then shelf. An empty choice means the fabric has no shelf yet. */
export function ShelfPick({ racks, value, onChange, used, required }: { racks: Rack[]; value: string; onChange: (k: string) => void; used?: Map<string, number>; required?: boolean }) {
  const [rack, setRack] = useState(value.replace(/-S\d+$/, '')), r = racks.find((x) => x.id === rack);
  const choose = (id: string) => { const next = racks.find((x) => x.id === id); setRack(id); onChange(next?.shelves === 1 ? shelfKeys(next)[0] : ''); };
  return <>
    <Field label="Rack"><Pick value={rack} required={required} empty={required ? 'Select' : 'No shelf yet'} onText={choose} options={racks.map((x) => [x.id, `${x.id}${x.place === x.id ? '' : ` · ${x.place}`}${x.buyer ? ` · ${x.buyer}` : ''}`])} /></Field>
    {r?.shelves !== 1 && <Field label="Shelf"><Pick value={value} required={Boolean(rack)} disabled={!r} empty="Select" onText={onChange} options={r ? shelfKeys(r).map((k) => [k, `${shelfName(k)}${used?.get(k) ? ` · ${kg(used.get(k))} kg` : ''}`]) : []} /></Field>}
  </>;
}

/** Where an issue is taken from. It is filled in shelf order and can be changed. */
export function useTake(row: Row | null, total: number) {
  const [own, setOwn] = useState<Record<string, string> | null>(null);
  const plan = useMemo(() => suggestTake(row?.at || [], total), [row, total]);
  const at: Take[] = row?.at || [], value = own || Object.fromEntries(plan.map((x) => [x.k, String(x.kg)]));
  const from = at.map((x) => ({ k: x.k, kg: N(value[x.k]) })).filter((x) => x.kg > 0), rest = Math.round((total - from.reduce((a, x) => a + x.kg, 0)) * 100) / 100;
  const field = at.length ? <div className="fl-f fl-wide">Taken from<div className="fb-lines">{at.map((x) => <div key={x.k} className="fb-take"><b>{shelfName(x.k)}</b><span>{kg(x.kg)} kg</span><Num aria-label={`Kg from ${shelfName(x.k)}`} max={x.kg} value={value[x.k] || ''} onText={(v) => setOwn({ ...value, [x.k]: v })} /></div>)}{(rest > 0.01 || row!.noShelf > 0) && <div className="fb-take"><b>No shelf</b><span>{kg(row!.noShelf)} kg</span><output>{kg(Math.max(0, rest))}</output></div>}</div></div> : null;
  const check = () => { if (rest < -0.5) throw new Error('More taken from the shelves than issued'); if (rest > (row?.noShelf || 0) + 0.5) throw new Error('Choose the shelves the fabric is taken from'); };
  return { from, field, check, reset: () => setOwn(null) };
}

type P = { kind: StoreKind; desk: Desk; racks: Rack[]; onClose: () => void; onDone: (t: string) => void };
const by = (kind: StoreKind) => ({ d: todayDhaka(), by: storeRole(kind) });

/** One shelf: what lies on it, put fabric on it, move fabric away. */
export function ShelfPanel({ kind, desk, racks, rows, left = [], shelf, onClose, onDone }: P & { rows: Row[]; left?: LeftOver[]; shelf: string }) {
  const can = desk.can(storeRole(kind)), old = left.filter((l) => l.keys.includes(shelf)), here = rows.flatMap((r) => r.at.filter((x: Take) => x.k === shelf).map((x: Take) => ({ r, kg: x.kg })));
  const [l, setL] = useState<Row | null>(null), [q, setQ] = useState(''), [out, setOut] = useState<{ r: Row; kg: number } | null>(null), [to, setTo] = useState(''), rack = racks.find((r) => shelfKeys(r).includes(shelf));
  const save = async () => {
    const m = out ? { i: out.r.i, from: shelf, ...(to ? { to } : {}), kg: N(q) } : { i: l!.i, to: shelf, kg: N(q) };
    await desk.save((s) => ({ mv: [...s.mv, { id: `m${newId()}`, ...m, ...by(kind) }] }));
    onDone(out ? `${kg(q)} kg moved to ${to ? shelfName(to) : 'no shelf'}` : `${kg(q)} kg put on ${shelfName(shelf)}`);
  };
  return (
    <SidePanel title={`Shelf ${shelfName(shelf)}`} onClose={onClose} onSave={can && (l || out) ? save : undefined} saveLabel={out ? 'Move' : 'Put here'} extra={out && <Button type="button" onClick={() => setOut(null)}>Back</Button>}>
      <Facts rows={[['Place', rack?.place], ['Buyer', rack?.buyer], ['On this shelf', `${kg(here.reduce((a, x) => a + x.kg, 0))} kg`]]} />
      {out ? <><Facts rows={[['Buyer', buyerName(out.r.b)], ['Job', out.r.j], ['Colour', out.r.c], ['On this shelf', `${kg(out.kg)} kg`]]} /><Field label="Move (kg)" wide><Num required max={out.kg} value={q} onText={setQ} /></Field><ShelfPick racks={racks} value={to} onChange={setTo} /></> : <>
        {here.length > 0 && <div className="fl-wide fb-lines">{here.map((x) => <div key={x.r.id} className="fb-here"><span><b>{buyerName(x.r.b)} {x.r.j}</b><br />{x.r.c} · {x.r.fabric}</span><b>{kg(x.kg)} kg</b>{can && <Button type="button" size="sm" onClick={() => { setOut(x); setL(null); setQ(String(x.kg)); setTo(''); }}>Move</Button>}</div>)}</div>}
        {old.length > 0 && <><h3 className="fb-h fl-wide">Left over · {old[0].src}</h3><div className="fl-wide fb-lines">{old.map((x) => <div key={x.id} className="fb-here"><span><b>{buyerName(x.b)} {x.j}</b><br />{x.c} · {x.fabric}{x.keys.length > 1 && <><br />On {x.shelf} together</>}</span><b>{kg(x.kg)} kg</b></div>)}</div></>}
        {can && <><LinePicker label="Put fabric here" rows={rows.filter((r) => r.noShelf > 0)} value={l} onPick={(r) => { setL(r); setQ(r ? String(Math.round(r.noShelf * 100) / 100) : ''); }} id={(r) => r.id} text={(r) => `${buyerName(r.b)} ${r.j} · ${r.c}`} sub={(r) => `${r.fabric || ''} · ${kg(r.noShelf)} kg without a shelf`} />{l && <Field label="Quantity (kg)" wide><Num required max={l.noShelf} value={q} onText={setQ} /></Field>}</>}
      </>}
    </SidePanel>
  );
}

/** The parts of a line's panel that both stores share: put on a shelf, and correct the stock after counting it. */
export function LineStoreFields({ desk, kind, row, racks, form, set }: { desk: Desk; kind: StoreKind; row: Row; racks: Rack[]; form: LineForm; set: (p: Partial<LineForm>) => void }) {
  if (!desk.can(storeRole(kind))) return null;
  return <>
    {row.noShelf > 0 && <><h3 className="fb-h fl-wide">Put on a shelf</h3><Field label="Quantity (kg)" wide><Num max={row.noShelf} value={form.put} onText={(put) => set({ put })} /></Field><ShelfPick racks={racks} value={form.to} onChange={(to) => set({ to })} /></>}
    <h3 className="fb-h fl-wide">Stock count</h3><Field label="Counted (kg)"><Num value={form.count} placeholder={kg(row.physical)} onText={(count) => set({ count })} /></Field><Field label="Reason"><Text required={form.count !== ''} value={form.why} onText={(why) => set({ why })} /></Field>
  </>;
}
export type LineForm = { put: string; to: string; count: string; why: string };
export const lineForm = (r: Row): LineForm => ({ put: r.noShelf > 0 ? String(Math.round(r.noShelf * 100) / 100) : '', to: '', count: '', why: '' });
/** Changes for the store's records, or nothing when these fields were left as they were. */
export function lineChanges(kind: StoreKind, row: Row, f: LineForm, s: Row, said: string[]): Row {
  const out: Row = {};
  if (f.count !== '') {
    const diff = Math.round((N(f.count) - row.booked) * 100) / 100; // a line that was below zero is first brought back to zero
    if (Math.abs(diff) < 0.01) throw new Error('The count is the same as the stock');
    // Less than expected: the goods without a shelf go first, then the shelves.
    const short = diff < 0 ? Math.max(0, -diff - row.noShelf) : 0;
    out.adj = [...s.adj, { id: `a${newId()}`, i: row.i, kg: diff, why: f.why.trim(), ...(short > 0.01 ? { from: suggestTake(row.at, short).map((x) => ({ k: x.k, kg: -x.kg })) } : {}), ...by(kind) }]; said.push(`stock is ${kg(f.count)} kg`);
  } else if (f.to && N(f.put) > 0) { out.mv = [...s.mv, { id: `m${newId()}`, i: row.i, to: f.to, kg: N(f.put), ...by(kind) }]; said.push(`${kg(f.put)} kg put on ${shelfName(f.to)}`); }
  return out;
}

/** Several lines at once whose fabric has left the store but was never entered. */
export function EmptyPanel({ kind, desk, rows, onClose, onDone }: Omit<P, 'racks'> & { rows: Row[] }) {
  const [why, setWhy] = useState(''), total = rows.reduce((a, r) => a + r.physical, 0);
  return <SidePanel title={`${rows.length} ${rows.length === 1 ? 'line' : 'lines'} no longer in the store`} saveLabel="Set to 0 kg" tone="danger" onClose={onClose} onSave={async () => { await desk.save((s) => ({ adj: [...s.adj, ...rows.map((r) => ({ id: `a${newId()}`, i: r.i, kg: -Math.round(r.physical * 100) / 100, why: why.trim(), ...(r.at.length ? { from: r.at.map((x: Take) => ({ k: x.k, kg: -x.kg })) } : {}), ...by(kind) }))] })); onDone(`${kg(total)} kg taken out of the stock`); }}>
    <Facts rows={[['Jobs', new Set(rows.map((r) => `${r.b}|${r.j}`)).size], ['Quantity', `${kg(total)} kg`]]} /><Field label="Reason" wide><Text required value={why} onText={setWhy} placeholder="Cut and shipped" /></Field>
  </SidePanel>;
}

/** Racks of the store: name, place, number of shelves and the buyer they are kept for. */
export function LayoutPanel({ kind, desk, racks, buyers, places, onClose, onDone }: P & { buyers: string[]; places: string[] }) {
  const [list, setList] = useState(() => racks.map((r) => ({ ...r, shelves: String(r.shelves), buyer: r.buyer || '' })));
  const set = (k: number, p: Row) => setList(list.map((r, i) => (i === k ? { ...r, ...p } : r)));
  const add = () => { const last = list[list.length - 1], m = /^(.*?)(\d+)$/.exec(last?.id || 'R00')!, no = m ? `${m[1]}${String(+m[2] + 1).padStart(m[2].length, '0')}` : ''; setList([...list, { id: no, place: last?.place || places[0], shelves: last?.shelves || '10', buyer: '' }]); };
  return <SidePanel title="Racks" onClose={onClose} onSave={async () => { await desk.save(() => ({ racks: list.map((r) => ({ id: r.id.trim(), place: r.place.trim(), shelves: Math.round(N(r.shelves)), ...(r.buyer ? { buyer: r.buyer } : {}) })) })); onDone('Racks saved'); }} extra={<Button type="button" onClick={add}>+ Rack</Button>}>
    <datalist id="fb-places">{places.map((p) => <option key={p} value={p} />)}</datalist>
    <div className="fl-wide fb-racks"><div><span>Rack</span><span>Place</span><span>Shelves</span><span>Buyer</span><span /></div>{list.map((r, k) => <div key={k}><Text aria-label="Rack" required maxLength={12} value={r.id} onText={(id) => set(k, { id })} /><Text aria-label="Place" required list="fb-places" value={r.place} onText={(place) => set(k, { place })} /><Num aria-label="Shelves" required min={1} max={40} step={1} value={r.shelves} onText={(shelves) => set(k, { shelves })} /><Pick aria-label="Buyer" value={r.buyer} empty="All" onText={(buyer) => set(k, { buyer })} options={buyers} /><Button type="button" variant="quiet" size="sm" aria-label={`Remove rack ${r.id}`} onClick={() => setList(list.filter((_, i) => i !== k))}>✕</Button></div>)}</div>
  </SidePanel>;
}

/** Every entry of one line, newest first. A wrong issue is cancelled here. */
export function History({ items, onCancel }: { items: { id: string; d: string; text: string; kg: number; note?: string; cancel?: boolean }[]; onCancel?: (id: string, why: string) => Promise<void> }) {
  const [open, setOpen] = useState(''), [why, setWhy] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  if (!items.length) return null;
  const go = async (id: string) => { if (!why.trim()) return setError('Write the reason'); setBusy(true); setError(''); try { await onCancel!(id, why.trim()); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  return <><h3 className="fb-h fl-wide">History</h3><div className="fl-wide fb-hist">{items.map((x) => <div key={x.id}><span>{fmtDate(x.d)}</span><span>{x.text}{x.note && <small>{x.note}</small>}</span><b>{x.kg > 0 ? '+' : ''}{kg(x.kg)} kg</b>{x.cancel && onCancel ? <Button type="button" size="sm" variant="quiet" onClick={() => { setOpen(open === x.id ? '' : x.id); setWhy(''); setError(''); }}>Cancel</Button> : <span />}{open === x.id && <div className="fb-why" data-enter-area><Text autoFocus aria-label="Reason" placeholder="Reason" value={why} onText={setWhy} /><Button type="button" size="sm" variant="danger" data-enter="save" disabled={busy || !why.trim()} onClick={() => go(x.id)}>Cancel this entry</Button>{error && <small role="alert">{error}</small>}</div>}</div>)}</div></>;
}
