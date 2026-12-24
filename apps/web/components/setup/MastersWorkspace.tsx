'use client';
import React, { useMemo, useState } from 'react';
import { Field, Kpis, LoadError, N, Num, Pick, post, SidePanel, Tabs, Text, Tools, useLists } from '../fabric/kit';
import Shell from '../Shell';
import { Badge, Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';

type Buyer = { id: string; code: string; name: string; active: boolean; jobs: number };
type Line = { id: string; name: string; active: boolean; floorId: string; floor: string; factory: string; machineCount: number; lineType: string };
type Ref = { id: string; category: string; value: string; active: boolean };
type Factory = { id: string; code: string; name: string; floors: { id: string; name: string; active: boolean }[] };
type Tab = 'LINES' | 'BUYERS' | 'LISTS';

const LINE_TYPE: [string, string][] = [['GENERAL', 'General shift'], ['SHIFTING', 'Two shifts (A + B)']];
const listName = (c: string) => { const t = c.replace(/_/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const status = <T extends { active: boolean }>(): GridColumn<T> => ({ key: 'active', header: 'Status', width: 95, value: (r) => (r.active ? 'Active' : 'Off'), render: (r) => <Badge tone={r.active ? 'done' : 'quiet'}>{r.active ? 'Active' : 'Off'}</Badge> });
const OnOff = ({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) => <Field label="Status"><Pick value={value ? '1' : ''} onText={(v) => onChange(!!v)} options={[['1', 'Active'], ['', 'Off']]} /></Field>;

export default function MastersWorkspace() {
  return <Shell title="Masters"><ToastProvider><Workspace /></ToastProvider></Shell>;
}

function Workspace() {
  const { show: toast } = useToast();
  const { data, ready, error, load } = useLists({ setup: '/masters/setup' });
  const [tab, setTab] = useState<Tab>('LINES');
  const [line, setLine] = useState<Line | 'new' | null>(null); const [floor, setFloor] = useState(false);
  const [buyer, setBuyer] = useState<Buyer | 'new' | null>(null); const [ref, setRef] = useState<Ref | 'new' | null>(null);
  const s = data.setup; const lines: Line[] = s?.lines || []; const buyers: Buyer[] = s?.buyers || []; const refs: Ref[] = s?.references || []; const factories: Factory[] = s?.factories || [];
  const lineColumns = useMemo<GridColumn<Line>[]>(() => [
    { key: 'factory', header: 'Factory', width: 95, value: (r) => r.factory }, { key: 'floor', header: 'Floor', width: 130, value: (r) => r.floor }, { key: 'name', header: 'Line', width: 90, value: (r) => r.name },
    { key: 'machineCount', header: 'Machines', width: 110, numeric: true, total: true, value: (r) => r.machineCount },
    { key: 'lineType', header: 'Shift', width: 170, value: (r) => LINE_TYPE.find(([k]) => k === r.lineType)?.[1] || r.lineType }, status<Line>(),
  ], []);
  const buyerColumns = useMemo<GridColumn<Buyer>[]>(() => [{ key: 'name', header: 'Buyer', width: 240, value: (r) => r.name }, { key: 'code', header: 'Code', width: 180, value: (r) => r.code }, { key: 'jobs', header: 'Jobs', width: 90, numeric: true, total: true, value: (r) => r.jobs }, status<Buyer>()], []);
  const refColumns = useMemo<GridColumn<Ref>[]>(() => [{ key: 'category', header: 'List', width: 220, value: (r) => listName(r.category) }, { key: 'value', header: 'Value', width: 320, value: (r) => r.value }, status<Ref>()], []);
  if (!ready) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const done = (text: string) => { toast(text); setLine(null); setFloor(false); setBuyer(null); setRef(null); load(); };
  const active = lines.filter((l) => l.active);
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Kpis items={[
        { label: 'Active lines', value: active.length, tone: 'green' }, { label: 'Machines', value: active.reduce((a, l) => a + l.machineCount, 0), tone: 'blue' },
        { label: 'Lines without machines', value: active.filter((l) => !l.machineCount).length, tone: 'red' }, { label: 'Active buyers', value: buyers.filter((b) => b.active).length, tone: 'blue' },
      ]} />
      <Tools>
        <Tabs value={tab} onChange={setTab} items={[['LINES', 'Floors & lines', lines.length], ['BUYERS', 'Buyers', buyers.length], ['LISTS', 'Lists', refs.length]]} /><span className="spacer" />
        {tab === 'LINES' && s.can.lines && <><Button onClick={() => setFloor(true)}>+ Floor</Button><Button variant="primary" onClick={() => setLine('new')}>+ Line</Button></>}
        {tab === 'BUYERS' && s.can.buyers && <Button variant="primary" onClick={() => setBuyer('new')}>+ Buyer</Button>}
        {tab === 'LISTS' && s.can.references && <Button variant="primary" onClick={() => setRef('new')}>+ Value</Button>}
      </Tools>
      {tab === 'LINES' && <DataGrid storageKey="masters-lines" exportName="lines" rows={lines} columns={lineColumns} rowKey={(r) => r.id} onRowClick={s.can.lines ? setLine : undefined} emptyText="No lines" />}
      {tab === 'BUYERS' && <DataGrid storageKey="masters-buyers" exportName="buyers" rows={buyers} columns={buyerColumns} rowKey={(r) => r.id} onRowClick={s.can.buyers ? setBuyer : undefined} emptyText="No buyers" />}
      {tab === 'LISTS' && <DataGrid storageKey="masters-lists" exportName="lists" rows={refs} columns={refColumns} rowKey={(r) => r.id} onRowClick={s.can.references ? setRef : undefined} emptyText="No values" />}
      {line && <LinePanel row={line === 'new' ? null : line} factories={factories} onClose={() => setLine(null)} onSaved={done} />}
      {floor && <FloorPanel factories={factories} onClose={() => setFloor(false)} onSaved={done} />}
      {buyer && <BuyerPanel row={buyer === 'new' ? null : buyer} buyers={buyers} onClose={() => setBuyer(null)} onSaved={done} />}
      {ref && <RefPanel row={ref === 'new' ? null : ref} categories={[...new Set(refs.map((r) => r.category))]} onClose={() => setRef(null)} onSaved={done} />}
    </div>
  );
}

type PanelProps = { onClose: () => void; onSaved: (t: string) => void };

function LinePanel({ row, factories, onClose, onSaved }: { row: Line | null; factories: Factory[] } & PanelProps) {
  const [f, setF] = useState({ floorId: row?.floorId || '', name: row?.name || '', machineCount: String(row?.machineCount ?? ''), lineType: row?.lineType || 'GENERAL', active: row?.active ?? true });
  const floors = factories.flatMap((x) => x.floors.filter((y) => (y.active && y.name !== 'TNA-2026') || y.id === row?.floorId).map((y): [string, string] => [y.id, `${x.code} · ${y.name}`]));
  return (
    <SidePanel title={row ? `Line ${row.name}` : 'New line'} onClose={onClose} onSave={async () => { await post(`/masters/lines${row ? `/${row.id}` : ''}`, { ...f, machineCount: Math.round(N(f.machineCount)) }, row ? 'PUT' : 'POST'); onSaved('Line saved'); }}>
      <Field label="Floor" wide><Pick required value={f.floorId} onText={(floorId) => setF({ ...f, floorId })} options={floors} empty="" /></Field>
      <Field label="Line"><Text required maxLength={30} value={f.name} onText={(name) => setF({ ...f, name })} /></Field>
      <Field label="Machines"><Num required step={1} max={500} value={f.machineCount} onText={(machineCount) => setF({ ...f, machineCount })} /></Field>
      <Field label="Shift"><Pick value={f.lineType} onText={(lineType) => setF({ ...f, lineType })} options={LINE_TYPE} /></Field>
      {row && <OnOff value={f.active} onChange={(active) => setF({ ...f, active })} />}
    </SidePanel>
  );
}

function FloorPanel({ factories, onClose, onSaved }: { factories: Factory[] } & PanelProps) {
  const [f, setF] = useState({ factoryId: '', name: '' });
  return (
    <SidePanel title="New sewing floor" onClose={onClose} onSave={async () => { await post('/masters/floors', f); onSaved('Floor added'); }}>
      <Field label="Factory" wide><Pick required value={f.factoryId} onText={(factoryId) => setF({ ...f, factoryId })} options={factories.map((x): [string, string] => [x.id, `${x.code} · ${x.name}`])} empty="" /></Field>
      <Field label="Floor" wide><Text required maxLength={60} value={f.name} onText={(name) => setF({ ...f, name })} /></Field>
    </SidePanel>
  );
}

function BuyerPanel({ row, buyers, onClose, onSaved }: { row: Buyer | null; buyers: Buyer[] } & PanelProps) {
  const [f, setF] = useState({ code: row?.code || '', name: row?.name || '', active: row?.active ?? true });
  const [into, setInto] = useState('');
  return (
    <SidePanel title={row ? row.name : 'New buyer'} onClose={onClose} saveLabel={into ? 'Merge' : 'Save'} tone={into ? 'danger' : 'primary'}
      onSave={async () => {
        if (into) { const r = await post(`/masters/buyers/${row!.id}/merge`, { intoId: into }); onSaved(`${r.jobs} jobs moved`); return; }
        await post(`/masters/buyers${row ? `/${row.id}` : ''}`, f, row ? 'PUT' : 'POST'); onSaved('Buyer saved');
      }}>
      <Field label="Buyer" wide><Text required maxLength={120} value={f.name} disabled={!!into} onText={(name) => setF({ ...f, name })} /></Field>
      <Field label="Code"><Text required maxLength={30} value={f.code} disabled={!!into} onText={(code) => setF({ ...f, code })} /></Field>
      {row && <OnOff value={f.active} onChange={(active) => setF({ ...f, active })} />}
      {row && <Field label={`Same buyer as (moves ${row.jobs} jobs)`} wide><Pick value={into} onText={setInto} empty="—" options={buyers.filter((b) => b.active && b.id !== row.id).map((b): [string, string] => [b.id, `${b.name} · ${b.code} · ${b.jobs} jobs`])} /></Field>}
    </SidePanel>
  );
}

function RefPanel({ row, categories, onClose, onSaved }: { row: Ref | null; categories: string[] } & PanelProps) {
  const [f, setF] = useState({ category: row?.category || '', value: row?.value || '', active: row?.active ?? true });
  return (
    <SidePanel title={row ? row.value : 'New value'} onClose={onClose} onSave={async () => { await post(`/masters/references${row ? `/${row.id}` : ''}`, f, row ? 'PUT' : 'POST'); onSaved('Value saved'); }}>
      <Field label="List" wide><Text required maxLength={60} list="ref-lists" value={f.category} onText={(category) => setF({ ...f, category })} /><datalist id="ref-lists">{categories.map((c) => <option key={c} value={c}>{listName(c)}</option>)}</datalist></Field>
      <Field label="Value" wide><Text required maxLength={200} value={f.value} onText={(value) => setF({ ...f, value })} /></Field>
      {row && <OnOff value={f.active} onChange={(active) => setF({ ...f, active })} />}
    </SidePanel>
  );
}
