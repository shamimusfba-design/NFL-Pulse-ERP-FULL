'use client';
import React, { useMemo } from 'react';
import { toggle } from '../../lib/cross-filter';
import { fmtNum } from '../../lib/format';
import { group } from '../../lib/ie';
import { byQueue, KnitCut, KnitData, KnitRow, machineTiles, MachineTile, placeOf, used } from '../../lib/knit';
import { LIMIT } from '../../lib/limits';
import { QualityFilter, showPct } from '../../lib/quality';
import { isPast, Quick } from '../../lib/quick';
import { slotBars } from '../../lib/ta';
import { sum } from '../../lib/yarn';
import { Kpis, Status, StatusMap, statusText } from '../fabric/kit';
import { useFxScope } from '../fx';
import { BarItem, BarKey, BarList, Card, DataGrid, GridColumn } from '../ui';
import '../merch/merch.css';

const n = (v: number) => fmtNum(Math.round(v)), kgOf = (l: KnitRow[], f: (x: KnitRow) => number = (x) => x.balanceKg) => sum(l, f), programs = (v: number) => `${n(v)} ${v === 1 ? 'program' : 'programs'}`, jobs = (v: number) => `${n(v)} ${v === 1 ? 'job' : 'jobs'}`;
const noPlace = (l: KnitRow) => l.factory === 'Not assigned' && !l.machineId;
/** The knitting program: kg to knit, with the T&A over, without a factory, knitted but still here; when it must be finished and who knits it; then every program. */
export default function KnitProgram({ rows, wide, today, filter, setFilter, columns, quick, onOpen }: { rows: KnitRow[]; /** the lines without one of the page's choices, for the chart of that choice */ wide: (without: Partial<QualityFilter>) => KnitRow[]; today: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; columns: GridColumn<any>[]; quick: Quick<KnitRow>[]; onOpen: (id: string) => void }) {
  const fx = useFxScope(), left = (l: KnitRow[]) => l.filter((x) => x.balanceKg > 0 && x.status !== 'DONE'), open = left(rows), over = open.filter((l) => isPast(l.taClose, today)), free = open.filter(noPlace), store = rows.filter((l) => l.toDeliverKg > 0), list = useMemo(() => [...rows].sort(byQueue), [rows]);
  const slots = slotBars(left(wide({ ta: null })).map((l) => ({ ...l, taEnd: { end: l.taClose, done: false } })), (l) => l.balanceKg, today), places = [...group(left(wide({ line: '' })), placeOf)].map(([id, l]) => ({ id, l, kg: kgOf(l), late: kgOf(l.filter((x) => isPast(x.taClose, today))) })).sort((a, b) => b.kg - a.kg).slice(0, 7);
  return <>
    <Kpis items={[
      { label: 'To knit', value: kgOf(open), unit: `kg · ${programs(open.length)}`, tone: 'blue' }, { label: 'T&A over', value: kgOf(over), unit: `kg · ${programs(over.length)}`, tone: 'red' },
      { label: 'No factory yet', value: kgOf(free), unit: `kg · ${programs(free.length)}`, tone: 'amber' }, { label: 'To deliver to store', value: kgOf(store, (l) => l.toDeliverKg), unit: `kg · ${programs(store.length)}`, tone: 'green' },
    ]} />
    {(slots.length > 0 || places.length > 0) && <div className="mh-two" {...fx}>
      <Card title="To knit by T&A end"><BarList items={slots.map((s) => ({ id: s.id, name: s.name, parts: [[s.kg, s.late ? 'red' : 'blue']], value: `${n(s.kg)} kg`, sub: jobs(s.jobs) }))} picked={filter.ta?.pick} onPick={(id) => setFilter({ ...filter, ta: filter.ta?.pick === id ? null : { pick: id, today, ends: {} } })} /></Card>
      <Card title="To knit by machine or factory" action={<BarKey items={[['blue', 'In time'], ['red', 'T&A over']]} />}><BarList items={places.map((p) => ({ id: p.id, name: p.id, parts: [[p.kg - p.late, 'blue'], [p.late, 'red']] as BarItem['parts'], value: `${n(p.kg)} kg`, sub: programs(p.l.length) }))} picked={filter.line} onPick={(id) => setFilter(toggle(filter, 'line', id))} /></Card>
    </div>}
    <DataGrid storageKey="knit-lines" exportName="knitting-program" rows={list} columns={columns} rowKey={(r) => r.id} frozenColumns={2} quick={[{ key: 'over', label: 'T&A over', tone: 'red', test: (l: KnitRow) => l.balanceKg > 0 && l.status !== 'DONE' && isPast(l.taClose, today) }, ...quick]} quickBase={(l) => l.status !== 'DONE'} emptyText="No knitting program here" onRowClick={(r) => onOpen(r.id)} />
  </>;
}

const STATE: StatusMap = { RUN: ['Running', 'green'], SOON: ['Free soon', 'amber'], LATE: ['Late', 'red'], HELD: ['All on hold', 'red'], NONE: ['No program', null] };
const stateOf = (t: MachineTile) => (!t.run ? (t.held ? 'HELD' : 'NONE') : t.run.late ? 'LATE' : t.loadDays < LIMIT.knitFree ? 'SOON' : 'RUN');
const text = (key: string, header: string, width: number, f: (t: MachineTile) => string): GridColumn<MachineTile> => ({ key, header, width, value: f }), num = (key: string, header: string, width: number, f: (t: MachineTile) => number, total = true): GridColumn<MachineTile> => ({ key, header, width, numeric: true, total, unit: total ? 'kg' : undefined, value: (t) => Math.round(f(t) * 10) / 10 || null });
const MACHINE_COLS: GridColumn<MachineTile>[] = [
  text('id', 'Machine', 95, (t) => t.id), { key: 'state', header: 'Status', width: 115, value: (t) => statusText(STATE, stateOf(t)), render: (t) => <Status map={STATE} value={stateOf(t)} /> }, text('buyer', 'Buyer', 110, (t) => t.run?.buyer || ''), text('job', 'Job now', 150, (t) => t.run?.jobNo || ''), text('colour', 'Colour', 130, (t) => t.run?.colour || ''), text('fabric', 'Fabric', 150, (t) => t.run?.fabric || ''),
  num('left', 'Left', 90, (t) => t.run?.balanceKg || 0), num('planned', 'Plan today', 105, (t) => t.planned), num('knitted', 'Knitted today', 120, (t) => t.knitted), num('days', 'Days of work', 110, (t) => t.loadDays, false), text('next', 'Next', 210, (t) => (t.next ? `${t.next.jobNo} · ${t.next.colour}` : '')), num('held', 'On hold', 85, (t) => t.held, false), text('dia', 'Diameter', 90, (t) => t.dia), num('cap', 'Capacity a day', 125, (t) => t.capKgDay),
];
const MACHINE_QUICK: Quick<MachineTile>[] = [['LATE', 'red'], ['HELD', 'red'], ['SOON', 'amber'], ['NONE', 'amber'], ['RUN', 'green']].map(([key, tone]) => ({ key, label: STATE[key][0], tone: tone as Quick<MachineTile>['tone'], test: (t) => stateOf(t) === key }));
/** Every knitting machine with its program, what comes next and for how many days it has work. */
export function KnitMachines({ data, cut, onLine }: { data: KnitData; cut: KnitCut; onLine: (l: KnitRow) => void }) {
  const tiles = useMemo(() => machineTiles(cut.machines, data.lines, data.dayPlan, data.flow, data.today), [cut, data]), busy = tiles.filter((t) => t.run), use = used(cut.flow, cut.machines, data.from, data.to);
  return <>
    <Kpis items={[
      { label: 'Machines with work', value: `${busy.length} of ${tiles.length}`, tone: 'green' }, { label: 'Late', value: tiles.filter((t) => stateOf(t) === 'LATE').length, unit: 'machines', tone: 'red' },
      { label: 'Knitted today', value: sum(tiles, (t) => t.knitted), unit: `kg · plan ${n(sum(tiles, (t) => t.planned))}`, tone: 'blue' }, { label: 'Capacity used', value: use === null ? '—' : showPct(use), tone: 'amber' },
    ]} />
    <DataGrid storageKey="knit-machines" exportName="knitting-machines" rows={tiles} columns={MACHINE_COLS} quick={MACHINE_QUICK} rowKey={(t) => t.id} frozenColumns={1} emptyText="No machine here" onRowClick={(t) => t.run && onLine(t.run)} />
  </>;
}
