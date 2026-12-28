'use client';
import Link from 'next/link';
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { setList } from '../../lib/list-store';
import { LISTS } from '../../lib/lists';
import { Field, LoadError, post, SidePanel, Text, useLists } from '../fabric/kit';
import SubMenu from '../shell/SubMenu';
import { Badge, Button, DataGrid, GridColumn, SkeletonTable, useToast } from '../ui';
import BuyerPanel, { Buyer, OnOff } from './BuyerPanel';

type Value = { value: string; /** null: typed in records, not in the list */ active: boolean | null; fixed: boolean; used: number };
type Item = { key: string; name: string };
/** Lists that have a page of their own. */
const ELSEWHERE: [name: string, href: string][] = [['Lines and floors', '/modules/masters'], ['Quality defects', '/quality'], ['Trims items per buyer', '/modules/trims'], ['SMV and operations', '/modules/ie-smv-bank'], ['Users', '/modules/admin-access']];
const plain = (c: string) => { const t = c.replace(/_/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const state = (a: boolean | null) => (a === null ? 'Not in list' : a ? 'Active' : 'Off');
const State = ({ active }: { active: boolean | null }) => <Badge tone={active === null ? 'mid' : active ? 'done' : 'quiet'}>{state(active)}</Badge>;
/** A pasted Excel column: one name on each line. */
const lines = (t: string) => t.split(/\r?\n/).map((x) => x.split('\t')[0].trim()).filter(Boolean);

/** Everything that fills a drop-down: choose the list on the left, type a name, Enter. */
export default function Lists() {
  const [key, setKey] = useState('BUYER'), [imported, setImported] = useState<Item[]>([]);
  useEffect(() => { api('/masters/lists').then((r) => Array.isArray(r) && setImported(r.map((x: { key: string }) => ({ key: x.key, name: plain(x.key) })))).catch(() => {}); }, []);
  const groups = useMemo(() => {
    const own = new Map<string, Item[]>(); for (const [k, d] of Object.entries(LISTS)) own.set(d.group, [...(own.get(d.group) || []), { key: k, name: d.name }]);
    return [{ name: 'Orders', items: [{ key: 'BUYER', name: 'Buyers' }] }, ...[...own].map(([name, items]) => ({ name, items })), ...(imported.length ? [{ name: 'From Excel imports', items: imported }] : [])];
  }, [imported]);
  const group = groups.find((g) => g.items.some((i) => i.key === key))!, title = `${group.items.find((i) => i.key === key)!.name}${group.name === 'Suppliers' && key !== 'FORWARDER' ? ' suppliers' : ''}`;
  return (
    <SubMenu label="Lists" menu={<>{groups.map((g) => <React.Fragment key={g.name}><h2>{g.name}</h2>{g.items.map((i) => <button type="button" key={i.key} aria-current={i.key === key} onClick={() => setKey(i.key)}>{i.name}</button>)}</React.Fragment>)}<h2>On their own page</h2>{ELSEWHERE.map(([name, href]) => <Link key={href} className="st-away" href={href}>{name}</Link>)}</>}
      compact={<select className="fl-input" aria-label="List" value={key} onChange={(e) => setKey(e.target.value)}>{groups.map((g) => <optgroup key={g.name} label={g.name}>{g.items.map((i) => <option key={i.key} value={i.key}>{i.name}</option>)}</optgroup>)}</select>}>
      {key === 'BUYER' ? <Buyers /> : <Values key={key} list={key} title={title} />}
    </SubMenu>
  );
}

/** Type a name and press Enter; the box is empty again for the next one. */
function AddBar({ title, can, hint, onAdd }: { title: string; can: boolean; hint: string; onAdd: (names: string[]) => Promise<string> }) {
  const { show: toast } = useToast(), [name, setName] = useState(''), [busy, setBusy] = useState(false);
  const add = async (names: string[]) => { if (busy || !names.length) return; setBusy(true); try { toast(await onAdd(names)); setName(''); } catch (e: any) { toast(e.message || 'Could not save', 'err'); } finally { setBusy(false); } };
  return (
    <form className="st-add" onSubmit={(e) => { e.preventDefault(); void add(name.trim() ? [name] : []); }}><h2>{title}</h2><span className="spacer" />
      {can && <><Text aria-label={`New name for ${title}`} placeholder={hint} maxLength={120} value={name} onText={setName} onPaste={(e) => { const l = lines(e.clipboardData.getData('text')); if (l.length > 1) { e.preventDefault(); void add(l); } }} /><Button type="submit" variant="primary" disabled={busy || !name.trim()}>Add</Button></>}
    </form>
  );
}

const VALUE_COLUMNS: GridColumn<Value>[] = [
  { key: 'value', header: 'Name', width: 380, value: (r) => r.value }, { key: 'used', header: 'Used', width: 100, numeric: true, value: (r) => r.used || '' },
  { key: 'state', header: 'Status', width: 130, value: (r) => state(r.active), render: (r) => <State active={r.active} /> },
];
function Values({ list, title }: { list: string; title: string }) {
  const { show: toast } = useToast(), { data, ready, error, load } = useLists({ list: `/masters/lists/${list}` }), [open, setOpen] = useState<Value | null>(null);
  const rows: Value[] = data.list?.rows || [], can = !!data.list?.can, loose = rows.filter((r) => r.active === null), counted = rows.some((r) => r.used > 0), columns = useMemo(() => VALUE_COLUMNS.filter((c) => c.key !== 'used' || counted), [counted]);
  const saved = (r: any) => { if (!Array.isArray(r?.values)) throw new Error('The ERP server is not connected'); setList(list, r.values); load(); return r; };
  const add = async (values: string[]) => { const r = saved(await post(`/masters/lists/${list}`, { values })); return r.added === 1 ? `${values.length === 1 ? values[0].trim() : '1 name'} added` : `${r.added} names added`; };
  if (!ready) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <AddBar title={title} can={can} hint={list === 'CUTTING_TABLE' ? 'T7 · Sewing-02' : list === 'SIZE_SET' ? 'OVS, age: 5-6, 6-7, 7-8' : list === 'SEASON' ? 'OVS: Spring, Summer, Autumn, Winter' : 'New name'} onAdd={add} />
      <DataGrid storageKey="settings-list" exportName={title} rows={rows} columns={columns} rowKey={(r) => r.value} onRowClick={can ? (r) => !r.fixed && setOpen(r) : undefined} emptyText="No names yet"
        toolbarLeft={can && loose.length > 0 ? <Button size="sm" onClick={() => add(loose.slice(0, 1000).map((r) => r.value)).then((t) => toast(t)).catch((e) => toast(e.message, 'err'))}>Add all {Math.min(1000, loose.length)} not in the list</Button> : undefined} />
      {open && <ValuePanel row={open} onClose={() => setOpen(null)} onSave={async (value, active) => { saved(open.active === null ? await post(`/masters/lists/${list}`, { values: [value] }) : await post(`/masters/lists/${list}`, { was: open.value, value, active }, 'PUT')); toast(`${value.trim()} saved`); setOpen(null); }} />}
    </div>
  );
}
function ValuePanel({ row, onClose, onSave }: { row: Value; onClose: () => void; onSave: (value: string, active: boolean) => Promise<void> }) {
  const [value, setValue] = useState(row.value), [active, setActive] = useState(row.active ?? true);
  return <SidePanel title={row.value} onClose={onClose} saveLabel={row.active === null ? 'Add to the list' : 'Save'} onSave={() => onSave(value, active)}><Field label="Name" wide><Text required maxLength={120} value={value} onText={setValue} /></Field>{row.active !== null && <OnOff value={active} onChange={setActive} />}</SidePanel>;
}

const BUYER_COLUMNS: GridColumn<Buyer>[] = [
  { key: 'name', header: 'Buyer', width: 260, value: (r) => r.name }, { key: 'code', header: 'Code', width: 190, value: (r) => r.code }, { key: 'jobs', header: 'Jobs', width: 100, numeric: true, total: true, value: (r) => r.jobs },
  { key: 'state', header: 'Status', width: 130, value: (r) => state(r.active), render: (r) => <State active={r.active} /> },
];
function Buyers() {
  const { show: toast } = useToast(), { data, ready, error, load } = useLists({ setup: '/masters/setup' }), [open, setOpen] = useState<Buyer | null>(null), buyers: Buyer[] = data.setup?.buyers || [], can = !!data.setup?.can.buyers;
  if (!ready) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const add = async (names: string[]) => { let n = 0; try { for (const name of names) { const r = await post('/masters/buyers', { name }); if (!r?.id) throw new Error('The ERP server is not connected'); n++; } } finally { if (n) load(); } return n === 1 ? `${names[0].trim()} added` : `${n} buyers added`; };
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <AddBar title="Buyers" can={can} hint="New buyer" onAdd={add} />
      <DataGrid storageKey="masters-buyers" exportName="buyers" rows={buyers} columns={BUYER_COLUMNS} rowKey={(r) => r.id} onRowClick={can ? setOpen : undefined} emptyText="No buyers" />
      {open && <BuyerPanel row={open} buyers={buyers} onClose={() => setOpen(null)} onSaved={(t) => { toast(t); setOpen(null); load(); }} />}
    </div>
  );
}
