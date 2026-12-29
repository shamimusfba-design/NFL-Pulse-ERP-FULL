'use client';
import React, { useMemo } from 'react';
import { toggle } from '../../lib/cross-filter';
import { displayJobNo } from '../../lib/display';
import { fmtDay, fmtNum } from '../../lib/format';
import { byLine, counted, group, IeData, Joined, showPct, Slice, Stop, ToDo, TODO_NAME, toneOf, topReasons, totals } from '../../lib/ie';
import { LIMIT } from '../../lib/limits';
import { filterQuality, QualityFilter } from '../../lib/quality';
import { statusQuick } from '../../lib/quick';
import { Kpis, Status, StatusMap, statusText } from '../fabric/kit';
import { useFxScope } from '../fx';
import { BarItem, BarKey, Card, DataGrid, GridColumn, LineMap, Share, useCross } from '../ui';
import '../merch/merch.css';

const STATE: StatusMap = { due: ['Behind target', 'red'], mid: ['Near target', 'amber'], done: ['Target reached', 'green'], '': ['No target', 'amber'], none: ['Nothing yet', null] }, INK = { due: 'balance', mid: 'mid', done: 'done', '': 'ink' } as const;
const HAND = { due: 'red', mid: 'amber', done: 'green', '': 'grey' } as const;
type Line = Omit<ReturnType<typeof byLine>[number], 'boxes'> & { boxes: ReturnType<typeof byLine>[number]['boxes']; lost: number; todo: ToDo[] };
const stateOf = (l: Line) => (l.total.lines || l.total.due ? toneOf(l.total.achievement) : 'none');
/** Every sewing line with target, output, efficiency, stopped minutes and what is still to enter. */
export default function IeLines({ data, days, stops, todo, filter, setFilter, onLine, onTodo }: { data: IeData; /** without the filter: a chart is added up without its own choice */ days: Joined<Slice>[]; stops: Joined<Stop>[]; todo: ToDo[]; filter: QualityFilter; setFilter: (f: QualityFilter) => void; onLine?: (key: string) => void; onTodo: (t: ToDo) => void }) {
  const fx = useFxScope(), rows = useMemo(() => filterQuality(days, filter), [days, filter]), standing = useMemo(() => filterQuality(stops, filter), [stops, filter]);
  const lines = useMemo(() => {
    const made = new Map(byLine(rows, data.plans).map((l) => [l.key, l])), lost = group(counted(standing), (s) => s.key), open = group(todo, (x) => x.key), jobOnly = !!(filter.month || filter.week || filter.ta || filter.mr || filter.buyer || filter.q);
    const extra = (key: string) => ({ lost: Math.round((lost.get(key) || []).reduce((n, s) => n + s.lost, 0)), todo: open.get(key) || [] }), names = new Set(data.lines.map((l) => l.key));
    // A line without output still stands here when something is to enter; a filter on jobs asks for the lines of those jobs only.
    const place = new Set(filterQuality(data.lines.map((l) => ({ floor: l.floor, lineId: l.key, lineName: l.line, id: l.key })), { ...filter, month: '', week: '', ta: null, mr: '', buyer: '', q: '' }).map((l) => l.id));
    return data.lines.flatMap((l): Line[] => { const m = made.get(l.key), x = extra(l.key); return m ? [{ ...m, ...x }] : place.has(l.key) && !jobOnly && (x.lost || x.todo.length) ? [{ key: l.key, line: l.line, floor: l.floor, total: totals([]), boxes: [], jobs: [], ...x }] : []; }).concat([...made.values()].filter((m) => !names.has(m.key)).map((m) => ({ ...m, ...extra(m.key) }))); // output on a line that is no longer in the list counts too
  }, [rows, standing, todo, data, filter]);
  const why = useMemo(() => { const m = new Map<string, string[]>(); for (const s of counted(standing)) m.set(s.key, [...(m.get(s.key) || []), s.type]); return m; }, [standing]);
  const x = useCross<Line>([...statusQuick<Line>(STATE, stateOf, ['due', 'mid', 'done']), { key: 'lost', label: 'Stopped', tone: 'red', test: (l) => l.lost > 0 }, { key: 'todo', label: 'To enter', tone: 'amber', test: (l) => l.todo.length > 0 }], { reason: { of: (l) => why.get(l.key) } });
  // the sewing output and the stoppages of the lines that are left
  const of = <T extends { key: string }>(list: T[], skip: string) => { const l = x.rows(lines, skip), keys = l === lines ? null : new Set(l.map((r) => r.key)); return keys ? list.filter((r) => keys.has(r.key)) : list; };
  const seen = x.rows(lines, 'cards'), t = totals(of(rows, 'cards')), lostAll = Math.round(counted(of(standing, 'cards')).reduce((n, s) => n + s.lost, 0)), behind = seen.filter((l) => stateOf(l) === 'due').length, tasks = seen.reduce((n, l) => n + l.todo.length, 0);
  const wide = useMemo(() => { const l = byLine(filterQuality(days, filter, 'line'), data.plans), lost = group(counted(filterQuality(stops, filter, 'line')), (s) => s.key), open = group(todo, (r) => r.key); return l.map((r): Line => ({ ...r, lost: (lost.get(r.key) || []).reduce((n, s) => n + s.lost, 0), todo: open.get(r.key) || [] })); }, [days, stops, todo, filter, data.plans]);
  const bars = x.rows(wide).filter((l) => l.total.due > 0).sort((a, b) => a.line.localeCompare(b.line, undefined, { numeric: true })).map((l): BarItem => ({ id: l.key, name: l.line, parts: [[1, HAND[toneOf(l.total.achievement)]]], value: showPct(l.total.achievement), sub: `${fmtNum(l.total.against)} of ${fmtNum(l.total.due)}` }));
  const reasons = topReasons(of(standing, 'reason')).slice(0, 7).map((r): BarItem => ({ id: r.name, name: r.name, parts: [[r.lost, 'red']], value: `${fmtNum(r.lost)} min`, sub: `${r.times} ${r.times === 1 ? 'time' : 'times'}` }));
  const columns: GridColumn<Line>[] = [
    { key: 'line', header: 'Line', width: 85, value: (l) => l.line }, { key: 'floor', header: 'Floor', width: 130, value: (l) => l.floor }, { key: 'state', header: 'Status', width: 135, value: (l) => statusText(STATE, stateOf(l)), render: (l) => <Status map={STATE} value={stateOf(l)} /> }, { key: 'buyer', header: 'Buyer', width: 120, value: (l) => [...new Set(l.jobs.map((j) => j.buyer))].join(', ') }, { key: 'jobs', header: 'Job', width: 180, value: (l) => l.jobs.map((j) => displayJobNo(j.jobNo)).join(', ') },
    { key: 'due', header: 'Target due', width: 105, numeric: true, total: true, value: (l) => l.total.due || '' }, { key: 'output', header: 'Output', width: 95, numeric: true, total: true, value: (l) => l.total.output || '' }, { key: 'reached', header: 'Reached', width: 95, value: (l) => (l.total.achievement === null ? '' : showPct(l.total.achievement)), order: (l) => l.total.achievement ?? -1, render: (l) => (l.total.achievement === null ? '' : <b style={{ color: `var(--nos-${INK[toneOf(l.total.achievement)]})` }}>{showPct(l.total.achievement)}</b>) },
    { key: 'eff', header: 'Efficiency', width: 105, value: (l) => (l.total.efficiency === null ? '' : showPct(l.total.efficiency)), order: (l) => l.total.efficiency ?? -1 }, { key: 'smv', header: 'SMV', width: 80, numeric: true, decimals: 2, value: (l) => l.total.smv ?? '' }, { key: 'people', header: 'People', width: 90, numeric: true, value: (l) => Math.round(l.total.people) || '' },
    { key: 'hours', header: 'By hour', width: 220, value: (l) => l.boxes.map((b) => b.label).join(' '), render: (l) => <span className="qc-hours qc-row-hours">{l.boxes.map((b) => <i key={b.label} className={b.tone ? `is-${b.tone}` : ''} title={b.title}>{b.label}</i>)}</span> }, { key: 'lost', header: 'Stopped min', width: 115, numeric: true, total: true, value: (l) => l.lost || '' },
    { key: 'todo', header: 'To enter', width: 260, value: (l) => l.todo.map((x) => TODO_NAME[x.kind]).join(', '), render: (l) => <span className="ie-todo">{l.todo.slice(0, 3).map((x) => <button key={x.id} type="button" title={fmtDay(x.date)} onClick={(e) => { e.stopPropagation(); onTodo(x); }}>{TODO_NAME[x.kind]}</button>)}{l.todo.length > 3 && `+${l.todo.length - 3}`}</span> },
  ];
  return <>
    <Kpis {...x.cards} items={[
      { label: 'Efficiency', value: showPct(t.efficiency), unit: t.smv ? `SMV ${t.smv} · ${fmtNum(Math.round(t.people))} people` : undefined, tone: 'blue' }, { label: 'Target reached', value: showPct(t.achievement), unit: `${fmtNum(t.against)} of ${fmtNum(t.due)} pcs`, tone: toneOf(t.achievement) === 'due' ? 'red' : toneOf(t.achievement) === 'mid' ? 'amber' : 'green' },
      { label: 'Lines behind', value: behind, unit: `of ${t.lines} · under ${LIMIT.lineAmber}%`, tone: 'red', pick: 'due' }, { label: 'Stopped', value: lostAll, unit: `minutes · ${fmtNum(tasks)} to enter`, tone: 'amber', pick: 'lost' },
    ]} />
    {(bars.length > 0 || reasons.length > 0) && <div className="sh-band" {...fx}>
      {bars.length > 0 && <Card title="Lines, target reached" className="is-wide" action={<BarKey items={[['red', 'Behind'], ['amber', 'Near'], ['green', 'Reached']]} />}><LineMap items={bars} picked={filter.line} onPick={(id) => setFilter(toggle(filter, 'line', id))} /></Card>}
      {reasons.length > 0 && <Card title="Stopped minutes by cause"><Share items={reasons} {...x.chart('reason')} /></Card>}
    </div>}
    <DataGrid storageKey="ie-lines" exportName="ie-lines" {...x.table(lines)} columns={columns} rowKey={(l) => l.key} frozenColumns={2} emptyText="No target and no sewing output in this period" onRowClick={onLine ? (l) => onLine(l.key) : undefined} />
  </>;
}
