'use client';
import React, { useMemo } from 'react';
import { jobWithBuyer } from '../../lib/display';
import { toggle } from '../../lib/cross-filter';
import { fmtNum } from '../../lib/format';
import { group } from '../../lib/ie';
import { byQueue, KnitCut, KnitData, KnitRow, machineTiles, MachineTile, placeOf, used } from '../../lib/knit';
import { LIMIT } from '../../lib/limits';
import { QualityFilter, showPct } from '../../lib/quality';
import { isPast, Quick } from '../../lib/quick';
import { sum } from '../../lib/yarn';
import { TaBars } from '../planning/TaSelect';
import { Kpis, Status, StatusMap, statusText } from '../fabric/kit';
import { useFxScope } from '../fx';
import { BarItem, Card, DataGrid, GridColumn, Ring, useCross } from '../ui';
import '../merch/merch.css';

const n = (v: number) => fmtNum(Math.round(v)), kgOf = (l: KnitRow[], f: (x: KnitRow) => number = (x) => x.balanceKg) => sum(l, f), programs = (v: number) => `${n(v)} ${v === 1 ? 'program' : 'programs'}`;
const kgLeft = (l: { balanceKg: number }) => l.balanceKg, left = (l: KnitRow[]) => l.filter((x) => x.balanceKg > 0 && x.status !== 'DONE');
const noPlace = (l: KnitRow) => l.factory === 'Not assigned' && !l.machineId;
/** The knitting program: kg to knit, with the T&A over, without a factory, knitted but still here; when it must be finished and who knits it; then every program. */
export default function KnitProgram({ rows, wide, today, filter, setFilter, columns, quick, onOpen }: { rows: KnitRow[]; /** the lines without one of the page's choices, for the chart of that choice */ wide: (without: Partial<QualityFilter>) => KnitRow[]; today: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; columns: GridColumn<any>[]; quick: Quick<KnitRow>[]; onOpen: (id: string) => void }) {
  const buttons = useMemo((): Quick<KnitRow>[] => [{ key: 'over', label: 'T&A overdue', tone: 'red', test: (l) => l.balanceKg > 0 && l.status !== 'DONE' && isPast(l.taClose, today) }, { key: 'free', label: 'No factory yet', tone: 'amber', card: true, test: (l) => l.balanceKg > 0 && l.status !== 'DONE' && noPlace(l) }, ...quick], [quick, today]), x = useCross<KnitRow>(buttons);
  const fx = useFxScope(), list = useMemo(() => [...rows].sort(byQueue), [rows]), seen = x.rows(list, 'cards'), open = left(seen), over = open.filter((l) => isPast(l.taClose, today)), free = open.filter(noPlace), store = seen.filter((l) => l.toDeliverKg > 0);
  const dated = left(x.rows(wide({ ta: null }))).map((l) => ({ ...l, taEnd: { end: l.taClose, done: false } })), places = [...group(left(x.rows(wide({ line: '' }))), placeOf)].map(([id, l]) => ({ id, l, kg: kgOf(l), late: kgOf(l.filter((x) => isPast(x.taClose, today))) })).sort((a, b) => b.kg - a.kg), first = places.filter((p, i) => i < 3 || p.id === filter.line), rest = places.filter((p) => !first.includes(p));
  // the largest on their own, the small ones together
  const ring = [...first.map((p) => ({ id: p.id, name: p.id, kg: p.kg, count: p.l.length, tone: p.id === 'Not assigned' ? 'amber' : 'blue' })), ...(rest.length ? [{ id: '', name: rest.length === 1 ? '1 other' : `${n(rest.length)} others`, kg: sum(rest, (p) => p.kg), count: sum(rest, (p) => p.l.length), tone: 'grey' }] : [])].map((p) => ({ id: p.id, name: p.name, parts: [[p.kg, p.tone]], value: `${n(p.kg)} kg`, sub: programs(p.count) }) as BarItem);
  return <>
    <Kpis {...x.cards} items={[
      { label: 'To knit', value: kgOf(open), unit: `kg · ${programs(open.length)}`, tone: 'blue' }, { label: 'T&A overdue', value: kgOf(over), unit: `kg · ${programs(over.length)}`, tone: 'red', pick: 'over' },
      { label: 'No factory yet', value: kgOf(free), unit: `kg · ${programs(free.length)}`, tone: 'amber', pick: 'free' }, { label: 'To deliver to store', value: kgOf(store, (l) => l.toDeliverKg), unit: `kg · ${programs(store.length)}`, tone: 'green', pick: 'store' },
    ]} />
    {(dated.length > 0 || places.length > 0) && <div className="sh-band" {...fx}>
      <TaBars title="To knit by T&A end" step="knitting" own rows={dated} left={kgLeft} unit="kg" filter={filter} setFilter={setFilter} />
      <Card title="To knit by machine or factory"><Ring items={ring} picked={filter.line} onPick={(id) => setFilter(toggle(filter, 'line', id))} /></Card>
    </div>}
    <DataGrid storageKey="knit-lines" exportName="knitting-program" {...x.table(list)} columns={columns} rowKey={(r) => r.id} frozenColumns={2} quickBase={(l) => l.status !== 'DONE'} emptyText="No knitting program here" onRowClick={(r) => onOpen(r.id)} />
  </>;
}

const STATE: StatusMap = { RUN: ['Running', 'green'], SOON: ['Available soon', 'amber'], LATE: ['Late', 'red'], HELD: ['All on hold', 'red'], NONE: ['No program', null] };
const stateOf = (t: MachineTile) => (!t.run ? (t.held ? 'HELD' : 'NONE') : t.run.late ? 'LATE' : t.loadDays < LIMIT.knitFree ? 'SOON' : 'RUN');
const text = (key: string, header: string, width: number, f: (t: MachineTile) => string): GridColumn<MachineTile> => ({ key, header, width, value: f }), num = (key: string, header: string, width: number, f: (t: MachineTile) => number, total = true): GridColumn<MachineTile> => ({ key, header, width, numeric: true, total, unit: total ? 'kg' : undefined, value: (t) => Math.round(f(t) * 10) / 10 || null });
const MACHINE_COLS: GridColumn<MachineTile>[] = [
  text('id', 'Machine', 95, (t) => t.id), { key: 'state', header: 'Status', width: 115, value: (t) => statusText(STATE, stateOf(t)), render: (t) => <Status map={STATE} value={stateOf(t)} /> }, text('buyer', 'Buyer', 110, (t) => t.run?.buyer || ''), text('job', 'Job now', 150, (t) => t.run?.jobNo || ''), text('colour', 'Colour', 130, (t) => t.run?.colour || ''), text('fabric', 'Fabric', 150, (t) => t.run?.fabric || ''),
  num('left', 'Left', 90, (t) => t.run?.balanceKg || 0), num('planned', 'Plan today', 105, (t) => t.planned), num('knitted', 'Knitted today', 120, (t) => t.knitted), num('days', 'Days of work', 110, (t) => t.loadDays, false), text('next', 'Next', 210, (t) => (t.next ? `${jobWithBuyer(t.next.jobNo, t.next.buyer)} · ${t.next.colour}` : '')), num('held', 'On hold', 85, (t) => t.held, false), text('dia', 'Diameter', 90, (t) => t.dia), num('cap', 'Capacity a day', 125, (t) => t.capKgDay),
];
const MACHINE_QUICK: Quick<MachineTile>[] = [['LATE', 'red'], ['HELD', 'red'], ['SOON', 'amber'], ['NONE', 'amber'], ['RUN', 'green']].map(([key, tone]) => ({ key, label: STATE[key][0], tone: tone as Quick<MachineTile>['tone'], test: (t) => stateOf(t) === key }));
const MACHINE_ALL: Quick<MachineTile>[] = [...MACHINE_QUICK, { key: 'busy', label: 'Machines with work', tone: 'green', card: true, test: (t) => !!t.run }];
/** Every knitting machine with its program, what comes next and for how many days it has work. */
export function KnitMachines({ data, cut, onLine }: { data: KnitData; cut: KnitCut; onLine: (l: KnitRow) => void }) {
  const tiles = useMemo(() => machineTiles(cut.machines, data.lines, data.dayPlan, data.flow, data.today), [cut, data]), x = useCross<MachineTile>(MACHINE_ALL), seen = x.rows(tiles, 'cards'), ids = new Set(seen.map((t) => t.id)), busy = seen.filter((t) => t.run), use = used(cut.flow.filter((r) => seen === tiles || ids.has(r.machineId || '')), cut.machines.filter((m) => seen === tiles || ids.has(m.id)), data.from, data.to);
  return <>
    <Kpis {...x.cards} items={[
      { label: 'Machines with work', value: `${busy.length} of ${seen.length}`, tone: 'green', pick: 'busy' }, { label: 'Late', value: seen.filter((t) => stateOf(t) === 'LATE').length, unit: 'machines', tone: 'red', pick: 'LATE' },
      { label: 'Knitted today', value: sum(seen, (t) => t.knitted), unit: `kg · plan ${n(sum(seen, (t) => t.planned))}`, tone: 'blue' }, { label: 'Capacity used', value: use === null ? '—' : showPct(use), tone: 'amber' },
    ]} />
    <DataGrid storageKey="knit-machines" exportName="knitting-machines" {...x.table(tiles)} columns={MACHINE_COLS} rowKey={(t) => t.id} frozenColumns={1} emptyText="No machine here" onRowClick={(t) => t.run && onLine(t.run)} />
  </>;
}
