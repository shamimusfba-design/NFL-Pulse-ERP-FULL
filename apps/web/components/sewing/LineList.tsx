'use client';
import React, { useMemo } from 'react';
import { BarItem, BarList, Card, DataGrid, GridColumn } from '../ui';
import { toggle } from '../../lib/cross-filter';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { group, showPct, toneOf, totals } from '../../lib/ie';
import { LIMIT } from '../../lib/limits';
import { QualityFilter } from '../../lib/quality';
import { Quick, statusQuick } from '../../lib/quick';
import { Built, cut, dhuPct, hourText, isDry, lineTiles, SewData, sum, Tile } from '../../lib/sewing';
import { Kpis, Status, StatusMap, statusText } from '../fabric/kit';
import { useFxScope } from '../fx';
import '../merch/merch.css';

const STATE: StatusMap = { BEHIND: ['Behind target', 'red'], NEAR: ['Near target', 'amber'], REACHED: ['Target reached', 'green'], NO_TARGET: ['No target', 'amber'], WAIT: ['No output yet', null], EMPTY: ['No input', null] }, HAND = { due: 'red', mid: 'amber', done: 'green', '': 'blue' } as const, INK = { due: 'balance', mid: 'mid', done: 'done', '': 'ink' } as const;
const stateOf = (t: Tile) => (t.tone === 'due' ? 'BEHIND' : t.tone === 'mid' ? 'NEAR' : t.tone === 'done' ? 'REACHED' : t.total.output ? 'NO_TARGET' : t.wip ? 'WAIT' : 'EMPTY');
const jobText = (j: { jobNo: string; buyer: string }) => displayJobNo(j.jobNo, j.buyer), dayText = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
/** Every sewing line of the period: output against target, the input in hand, the hours that are not entered and the job that comes next. */
export default function LineList({ data, all, missing, filter, setFilter, onLine }: { data: SewData; /** without the filter: a chart is added up without its own choice */ all: Built; missing: Map<string, number[]>; filter: QualityFilter; setFilter: (f: QualityFilter) => void; onLine: (key: string) => void }) {
  const fx = useFxScope(), rows = useMemo(() => cut(all, filter), [all, filter]), wide = useMemo(() => cut(all, filter, 'line'), [all, filter]);
  const every = useMemo(() => lineTiles(data, wide, missing, true), [data, wide, missing]), lines = useMemo(() => (filter.line ? every.filter((t) => t.key === filter.line) : every), [every, filter.line]);
  const t = totals(rows.rows), dhu = dhuPct(rows.checks), behind = lines.filter((l) => l.tone === 'due'), dry = lines.filter(isDry);
  const floors = useMemo(() => [...group(cut(all, { ...filter, floor: '', line: '' }).rows, (r) => r.floor)].map(([floor, l]): BarItem => { const x = totals(l); return { id: floor, name: floor || 'No floor', parts: [[x.output, 'green'], [Math.max(0, x.due - x.output), 'amber']], value: `${fmtNum(x.output)} pcs`, sub: x.achievement === null ? 'No target' : showPct(x.achievement) }; }).sort((a, b) => a.name.localeCompare(b.name)), [all, filter]);
  const hand = useMemo(() => every.filter((l) => l.days !== null && l.wip > 0).sort((a, b) => a.days! - b.days! || a.wip - b.wip).slice(0, 7).map((l): BarItem => ({ id: l.key, name: l.line, parts: [[Math.max(0.05, l.days!), HAND[l.hand]]], value: dayText(l.days!), sub: `${fmtNum(l.wip)} pcs` })), [every]);
  const columns = useMemo<GridColumn<Tile>[]>(() => [
    { key: 'line', header: 'Line', width: 85, value: (l) => l.line }, { key: 'floor', header: 'Floor', width: 130, value: (l) => l.floor }, { key: 'state', header: 'Status', width: 135, value: (l) => statusText(STATE, stateOf(l)), render: (l) => <Status map={STATE} value={stateOf(l)} /> }, { key: 'jobs', header: 'Job on the line', width: 190, value: (l) => l.jobs.map(jobText).join(', ') },
    { key: 'output', header: 'Output', width: 95, numeric: true, total: true, value: (l) => l.total.output || '' }, { key: 'due', header: 'Target due', width: 105, numeric: true, total: true, value: (l) => l.total.due || '' }, { key: 'reached', header: 'Reached', width: 95, value: (l) => (l.total.achievement === null ? '' : showPct(l.total.achievement)), render: (l) => (l.total.achievement === null ? '' : <b style={{ color: `var(--nos-${INK[l.tone]})` }}>{showPct(l.total.achievement)}</b>) },
    { key: 'hours', header: 'By hour', width: 210, value: (l) => l.boxes.map((b) => b.label).join(' '), render: (l) => <span className="qc-hours qc-row-hours">{l.boxes.map((b) => <i key={b.label} className={b.tone ? `is-${b.tone}` : ''} title={b.title}>{b.label}</i>)}</span> }, { key: 'missing', header: 'Hours not entered', width: 145, value: (l) => hourText(l.missing) },
    { key: 'wip', header: 'On the line', width: 105, numeric: true, total: true, value: (l) => l.wip || '' }, { key: 'days', header: 'Days in hand', width: 115, numeric: true, decimals: 1, value: (l) => (l.wip ? l.days ?? '' : ''), render: (l) => (l.wip && l.days !== null ? <b style={{ color: `var(--nos-${INK[l.hand]})` }}>{l.days}</b> : '') }, { key: 'dhu', header: 'DHU', width: 80, value: (l) => (l.dhu === null ? '' : showPct(l.dhu)), render: (l) => (l.dhu === null ? '' : <b style={{ color: l.dhu >= data.dhuLimit ? 'var(--nos-balance)' : undefined }}>{showPct(l.dhu)}</b>) },
    { key: 'next', header: 'Next job', width: 120, value: (l) => (l.next ? jobText(l.next) : '') }, { key: 'nextBuyer', header: 'Next buyer', width: 120, value: (l) => l.next?.buyer || '' }, { key: 'nextStart', header: 'Next job starts', width: 125, value: (l) => fmtDate(l.next?.start) },
  ], [data.dhuLimit]);
  // lines without work stand at the end
  const listed = [...lines].sort((a, b) => Number(stateOf(a) === 'EMPTY') - Number(stateOf(b) === 'EMPTY'));
  const quick: Quick<Tile>[] = [...statusQuick<Tile>(STATE, stateOf, ['BEHIND']), { key: 'dry', label: 'Input critical', tone: 'red', test: isDry }, { key: 'hours', label: 'Hours not entered', tone: 'amber', test: (l) => l.missing.length > 0 }, ...statusQuick<Tile>(STATE, stateOf, ['NEAR', 'REACHED', 'EMPTY'])];
  return <>
    <Kpis items={[
      { label: 'Output', value: t.output, unit: `pcs · target ${fmtNum(t.due)}`, tone: 'blue' }, { label: 'Target reached', value: showPct(t.achievement), unit: dhu === null ? undefined : `DHU ${showPct(dhu)}`, tone: toneOf(t.achievement) === 'due' ? 'red' : toneOf(t.achievement) === 'mid' ? 'amber' : 'green' },
      { label: 'Lines behind', value: behind.length, unit: `of ${fmtNum(t.lines)} sewing · under ${LIMIT.lineAmber}%`, tone: 'red' }, { label: 'Input critical', value: dry.length, unit: `lines · ${fmtNum(sum(lines, (l) => l.wip))} pcs on the lines`, tone: 'amber' },
    ]} />
    {(floors.length > 0 || hand.length > 0) && <div className="mh-two" {...fx}>
      <Card title="Output against target by floor"><BarList items={floors} picked={filter.floor} empty="No output in this period" onPick={(id) => setFilter({ ...toggle(filter, 'floor', id), line: '' })} /></Card>
      <Card title="Input in hand, shortest first"><BarList items={hand} picked={filter.line} onPick={(id) => setFilter(toggle(filter, 'line', id))} /></Card>
    </div>}
    <DataGrid storageKey="sewing-lines" exportName="sewing-lines" rows={listed} columns={columns} rowKey={(l) => l.key} frozenColumns={2} quick={quick} emptyText="No line here" onRowClick={(l) => onLine(l.key)} />
  </>;
}
