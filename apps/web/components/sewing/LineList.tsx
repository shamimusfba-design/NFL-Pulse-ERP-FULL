'use client';
import React, { useMemo } from 'react';
import { BarItem, BarList, Card, DataGrid, GridColumn, useCross } from '../ui';
import { toggle } from '../../lib/cross-filter';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { group, showPct, toneOf, totals } from '../../lib/ie';
import { LIMIT } from '../../lib/limits';
import { QualityFilter } from '../../lib/quality';
import { statusQuick } from '../../lib/quick';
import { Built, cut, dhuPct, hourText, isDry, lineTiles, SewData, sum, Tile } from '../../lib/sewing';
import { Kpis, Status, StatusMap, statusText } from '../fabric/kit';
import { useFxScope } from '../fx';
import '../merch/merch.css';

const STATE: StatusMap = { BEHIND: ['Behind target', 'red'], NEAR: ['Near target', 'amber'], REACHED: ['Target reached', 'green'], NO_TARGET: ['No target', 'amber'], WAIT: ['No output yet', null], EMPTY: ['No input', null] }, HAND = { due: 'red', mid: 'amber', done: 'green', '': 'blue' } as const, INK = { due: 'balance', mid: 'mid', done: 'done', '': 'ink' } as const;
const stateOf = (t: Tile) => (t.tone === 'due' ? 'BEHIND' : t.tone === 'mid' ? 'NEAR' : t.tone === 'done' ? 'REACHED' : t.total.output ? 'NO_TARGET' : t.wip ? 'WAIT' : 'EMPTY');
const jobText = (j: { jobNo: string; buyer: string }) => displayJobNo(j.jobNo, j.buyer), dayText = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
/** Every sewing line of the period: output against target, the input in hand, the hours that are not entered and the job that comes next. */
export default function LineList({ data, all, missing, filter, setFilter, onLine }: { data: SewData; /** without the filter: a chart is added up without its own choice */ all: Built; missing: Map<string, number[]>; filter: QualityFilter; setFilter: (f: QualityFilter) => void; onLine: (key: string) => void }) {
  const fx = useFxScope(), x = useCross<Tile>([...statusQuick<Tile>(STATE, stateOf, ['BEHIND']), { key: 'dry', label: 'Input critical', tone: 'red', test: isDry }, { key: 'hours', label: 'Hours not entered', tone: 'amber', test: (l) => l.missing.length > 0 }, ...statusQuick<Tile>(STATE, stateOf, ['NEAR', 'REACHED', 'EMPTY'])]);
  // every line of the factory; the floor and the line are chosen here, so that each chart can be added up without its own choice
  const wide = useMemo(() => cut(all, { ...filter, floor: '', line: '' }), [all, filter]), tiles = useMemo(() => lineTiles(data, wide, missing, true), [data, wide, missing]), every = useMemo(() => (filter.floor ? tiles.filter((t) => t.floor === filter.floor) : tiles), [tiles, filter.floor]), lines = useMemo(() => (filter.line ? every.filter((t) => t.key === filter.line) : every), [every, filter.line]);
  const seen = x.rows(lines, 'cards'), sewn = <T extends { lineId?: string | null; floor?: string | null }>(l: T[], of: Tile[]) => { const keys = of === lines ? null : new Set(of.map((t) => t.key)); return l.filter((r) => (keys ? keys.has(r.lineId || '') : (!filter.floor || r.floor === filter.floor) && (!filter.line || r.lineId === filter.line))); };
  const t = totals(sewn(wide.rows, seen)), dhu = dhuPct(sewn(wide.checks, seen)), behind = seen.filter((l) => l.tone === 'due'), dry = seen.filter(isDry);
  const ofFloor = x.rows(tiles), onFloor = ofFloor === tiles ? null : new Set(ofFloor.map((l) => l.key)), floors = [...group(onFloor ? wide.rows.filter((r) => onFloor.has(r.lineId || '')) : wide.rows, (r) => r.floor)].map(([floor, l]): BarItem => { const s = totals(l); return { id: floor, name: floor || 'No floor', parts: [[s.output, 'green'], [Math.max(0, s.due - s.output), 'amber']], value: `${fmtNum(s.output)} pcs`, sub: s.achievement === null ? 'No target' : showPct(s.achievement) }; }).sort((a, b) => a.name.localeCompare(b.name));
  const hand = x.rows(every).filter((l) => l.days !== null && l.wip > 0).sort((a, b) => a.days! - b.days! || a.wip - b.wip).slice(0, 7).map((l): BarItem => ({ id: l.key, name: l.line, parts: [[Math.max(0.05, l.days!), HAND[l.hand]]], value: dayText(l.days!), sub: `${fmtNum(l.wip)} pcs` }));
  const columns = useMemo<GridColumn<Tile>[]>(() => [
    { key: 'line', header: 'Line', width: 85, value: (l) => l.line }, { key: 'floor', header: 'Floor', width: 130, value: (l) => l.floor }, { key: 'state', header: 'Status', width: 135, value: (l) => statusText(STATE, stateOf(l)), render: (l) => <Status map={STATE} value={stateOf(l)} /> }, { key: 'jobs', header: 'Job on the line', width: 190, value: (l) => l.jobs.map(jobText).join(', ') },
    { key: 'output', header: 'Output', width: 95, numeric: true, total: true, value: (l) => l.total.output || '' }, { key: 'due', header: 'Target due', width: 105, numeric: true, total: true, value: (l) => l.total.due || '' }, { key: 'reached', header: 'Reached', width: 95, value: (l) => (l.total.achievement === null ? '' : showPct(l.total.achievement)), render: (l) => (l.total.achievement === null ? '' : <b style={{ color: `var(--nos-${INK[l.tone]})` }}>{showPct(l.total.achievement)}</b>) },
    { key: 'hours', header: 'By hour', width: 210, value: (l) => l.boxes.map((b) => b.label).join(' '), render: (l) => <span className="qc-hours qc-row-hours">{l.boxes.map((b) => <i key={b.label} className={b.tone ? `is-${b.tone}` : ''} title={b.title}>{b.label}</i>)}</span> }, { key: 'missing', header: 'Hours not entered', width: 145, value: (l) => hourText(l.missing) },
    { key: 'wip', header: 'On the line', width: 105, numeric: true, total: true, value: (l) => l.wip || '' }, { key: 'days', header: 'Days in hand', width: 115, numeric: true, decimals: 1, value: (l) => (l.wip ? l.days ?? '' : ''), render: (l) => (l.wip && l.days !== null ? <b style={{ color: `var(--nos-${INK[l.hand]})` }}>{l.days}</b> : '') }, { key: 'dhu', header: 'DHU', width: 80, value: (l) => (l.dhu === null ? '' : showPct(l.dhu)), render: (l) => (l.dhu === null ? '' : <b style={{ color: l.dhu >= data.dhuLimit ? 'var(--nos-balance)' : undefined }}>{showPct(l.dhu)}</b>) },
    { key: 'next', header: 'Next job', width: 120, value: (l) => (l.next ? jobText(l.next) : '') }, { key: 'nextBuyer', header: 'Next buyer', width: 120, value: (l) => l.next?.buyer || '' }, { key: 'nextStart', header: 'Next job starts', width: 125, value: (l) => fmtDate(l.next?.start) },
  ], [data.dhuLimit]);
  // lines without work stand at the end
  const listed = useMemo(() => [...lines].sort((a, b) => Number(stateOf(a) === 'EMPTY') - Number(stateOf(b) === 'EMPTY')), [lines]);
  return <>
    <Kpis {...x.cards} items={[
      { label: 'Output', value: t.output, unit: `pcs · target ${fmtNum(t.due)}`, tone: 'blue' }, { label: 'Target reached', value: showPct(t.achievement), unit: dhu === null ? undefined : `DHU ${showPct(dhu)}`, tone: toneOf(t.achievement) === 'due' ? 'red' : toneOf(t.achievement) === 'mid' ? 'amber' : 'green' },
      { label: 'Lines behind', value: behind.length, unit: `of ${fmtNum(t.lines)} sewing · under ${LIMIT.lineAmber}%`, tone: 'red', pick: 'BEHIND' }, { label: 'Input critical', value: dry.length, unit: `lines · ${fmtNum(sum(seen, (l) => l.wip))} pcs on the lines`, tone: 'amber', pick: 'dry' },
    ]} />
    {(floors.length > 0 || hand.length > 0) && <div className="mh-two" {...fx}>
      <Card title="Output against target by floor"><BarList items={floors} picked={filter.floor} empty="No output in this period" onPick={(id) => setFilter({ ...toggle(filter, 'floor', id), line: '' })} /></Card>
      <Card title="Input in hand, shortest first"><BarList items={hand} picked={filter.line} onPick={(id) => setFilter(toggle(filter, 'line', id))} /></Card>
    </div>}
    <DataGrid storageKey="sewing-lines" exportName="sewing-lines" {...x.table(listed)} columns={columns} rowKey={(l) => l.key} frozenColumns={2} emptyText="No line here" onRowClick={(l) => onLine(l.key)} />
  </>;
}
