'use client';
import React, { useMemo, useState } from 'react';
import { Field, Kpis, LoadError, N, Num, Pick, post, SidePanel, Text, Tools, useLists } from '../fabric/kit';
import { OnOff } from '../settings/BuyerPanel';
import Shell from '../Shell';
import { Badge, Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast, useFresh } from '../ui';

type Line = { id: string; name: string; active: boolean; floorId: string; floor: string; factory: string; machineCount: number; lineType: string };
type Factory = { id: string; code: string; name: string; floors: { id: string; name: string; active: boolean }[] };

const LINE_TYPE: [string, string][] = [['GENERAL', 'General shift'], ['SHIFTING', 'Two shifts (A + B)']];
const status = <T extends { active: boolean }>(): GridColumn<T> => ({ key: 'active', header: 'Status', width: 95, value: (r) => (r.active ? 'Active' : 'Off'), render: (r) => <Badge tone={r.active ? 'done' : 'quiet'}>{r.active ? 'Active' : 'Off'}</Badge> });

export default function MastersWorkspace() {
  return <Shell title="Lines and floors"><ToastProvider><Workspace /></ToastProvider></Shell>;
}

function Workspace() {
  const { show: toast } = useToast();
  const { data, ready, error, load } = useLists({ setup: '/masters/setup' });
  useFresh(load);
  const [line, setLine] = useState<Line | 'new' | null>(null); const [floor, setFloor] = useState(false);
  const s = data.setup; const lines: Line[] = s?.lines || []; const factories: Factory[] = s?.factories || [];
  const lineColumns = useMemo<GridColumn<Line>[]>(() => [
    { key: 'factory', header: 'Factory', width: 95, value: (r) => r.factory }, { key: 'floor', header: 'Floor', width: 130, value: (r) => r.floor }, { key: 'name', header: 'Line', width: 90, value: (r) => r.name },
    { key: 'machineCount', header: 'Machines', width: 110, numeric: true, total: true, value: (r) => r.machineCount },
    { key: 'lineType', header: 'Shift', width: 170, value: (r) => LINE_TYPE.find(([k]) => k === r.lineType)?.[1] || r.lineType }, status<Line>(),
  ], []);
  if (!ready) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const done = (text: string) => { toast(text); setLine(null); setFloor(false); load(); };
  const active = lines.filter((l) => l.active);
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Kpis items={[
        { label: 'Active lines', value: active.length, tone: 'green' }, { label: 'Machines', value: active.reduce((a, l) => a + l.machineCount, 0), tone: 'blue' },
        { label: 'Lines without machines', value: active.filter((l) => !l.machineCount).length, tone: 'red' },
      ]} />
      <Tools>
        <span className="spacer" />
        {s.can.lines && <><Button onClick={() => setFloor(true)}>+ Floor</Button><Button variant="primary" onClick={() => setLine('new')}>+ Line</Button></>}
      </Tools>
      <DataGrid storageKey="masters-lines" exportName="lines" rows={lines} columns={lineColumns} rowKey={(r) => r.id} onRowClick={s.can.lines ? setLine : undefined} emptyText="No lines" />
      {line && <LinePanel row={line === 'new' ? null : line} factories={factories} onClose={() => setLine(null)} onSaved={done} />}
      {floor && <FloorPanel factories={factories} onClose={() => setFloor(false)} onSaved={done} />}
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
