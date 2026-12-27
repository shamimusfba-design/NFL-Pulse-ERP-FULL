'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../../lib/api';
import { barsBy } from '../../lib/bars';
import { toggle } from '../../lib/cross-filter';
import { cutDesks, cutPeople, Desk, deskTone, EntryData, NO_PICK, Person, State, stateOf, STATE_NAME } from '../../lib/entry-status';
import { fmtDate, fmtDay, fmtNum, fmtTime } from '../../lib/format';
import { Quick } from '../../lib/quick';
import { QualityFilter, startFilter } from '../../lib/quality';
import { sum } from '../../lib/yarn';
import { Kpis, LoadError, Tabs, Tools } from '../fabric/kit';
import { useFxScope } from '../fx';
import '../merch/merch.css';
import Shell from '../Shell';
import { Badge, BarItem, BarList, Card, DataGrid, FilterSelect, SkeletonTable, useCross, useFresh } from '../ui';
import { FilterBar } from '../yarnknit/shared';
import './mis.css';

const BADGE = { done: 'done', mid: 'info', due: 'balance', '': 'quiet' } as const, HINT = 'Department or person';
const time = fmtTime;

const DESK_QUICK: Quick<Desk>[] = [{ key: 'due', label: 'Behind', tone: 'red', test: (d) => deskTone(d) === 'due' }, ...([['NEVER', null], ['OK', 'amber'], ['TODAY', 'green']] as const).map(([key, tone]): Quick<Desk> => ({ key, label: STATE_NAME[key], tone, test: (d) => stateOf(d) === key }))];
const DESK_CARDS: Quick<Desk>[] = [{ key: 'daily', label: 'Daily departments, entered today', tone: 'green', card: true, test: (d) => d.daily && d.today > 0 }];
const PEOPLE_QUICK: Quick<Person>[] = [{ key: 'today', label: 'Entered today', tone: 'green', test: (p) => p.today > 0 }];
/** Which department enters its data and which does not. */
export default function MisWorkspace() {
  const router = useRouter(), [data, setData] = useState<EntryData | null>(null), [error, setError] = useState(''), [tab, setTab] = useState<'desks' | 'people'>('desks'), [filter, setFilter] = useState<QualityFilter>(startFilter);
  const load = useCallback(async () => { try { const d = await api('/management/reports/entry-status'); if (!Array.isArray(d?.people)) throw new Error('The ERP server is not connected'); setData(d); setError(''); } catch (e: any) { setError(e.message || 'The ERP server is not connected'); } }, []);
  useEffect(() => { load(); }, [load]); useFresh(load, 60_000);
  // The shared filter bar: "floor" is the section here and "line" is the state.
  const pick = useMemo(() => ({ ...NO_PICK, section: filter.floor, state: filter.line as State | '', q: filter.q }), [filter]), desks = useMemo(() => cutDesks(data?.desks || [], pick), [data, pick]), people = useMemo(() => cutPeople(data?.people || [], data?.desks || [], pick), [data, pick]);
  const x = useCross<Desk>([...DESK_QUICK, ...DESK_CARDS], { day: { of: (d) => d.days.filter((r) => r.entries).map((r) => r.date), name: fmtDate } }), sorted = useMemo(() => [...desks].sort((a, b) => Number(deskTone(b) === 'due') - Number(deskTone(a) === 'due')), [desks]);
  const select = (key: 'floor' | 'line', label: string, any: string, options: [string, string][]) => <FilterSelect aria-label={label} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}><option value="">{any}</option>{options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</FilterSelect>;
  const selects = <>{select('floor', 'Section', 'All sections', [...new Set((data?.desks || []).map((d) => d.section))].map((s) => [s, s]))}{select('line', 'Status', 'Every status', Object.entries(STATE_NAME))}</>;
  return (
    <Shell title="Entry Status">
      <div className="fl-page">
        <LoadError error={error} retry={load} />
        {!data && !error && <SkeletonTable rows={8} />}
        {data && <>
          <Tools><Tabs value={tab} onChange={setTab} items={[['desks', 'Departments', desks.length], ['people', 'People', people.length]]} /></Tools>
          <FilterBar filter={filter} setFilter={setFilter} hint={HINT}>{selects}</FilterBar>
          {tab === 'desks' && <Figures data={data} x={x} desks={desks} people={new Set(people.filter((p) => p.today).map((p) => p.name)).size} filter={filter} setFilter={setFilter} />}
          {tab === 'desks' && <DataGrid storageKey="mis-status" exportName="entry-status" {...x.table(sorted)} rowKey={(d) => d.name} emptyText="No department here" onRowClick={(d) => router.push(d.href)} columns={[
            { key: 'name', header: 'Department', width: 210, value: (d) => d.name }, { key: 'section', header: 'Section', width: 120, value: (d) => d.section }, { key: 'state', header: 'Status', width: 150, value: (d) => STATE_NAME[stateOf(d)], render: (d) => <Badge tone={BADGE[deskTone(d)]}>{STATE_NAME[stateOf(d)]}</Badge> }, { key: 'work', header: 'Entry', width: 130, value: (d) => (d.daily ? 'Every day' : 'When needed') },
            { key: 'today', header: 'Entries today', width: 130, numeric: true, total: true, value: (d) => d.today }, { key: 'week', header: 'Last 7 days', width: 130, numeric: true, total: true, value: (d) => d.week, render: (d) => fmtNum(d.week) }, { key: 'days', header: 'By day', width: 150, value: (d) => d.days.map((x) => x.entries).join(' '), render: (d) => <DayBars desk={d} /> }, { key: 'last', header: 'Last entry', width: 160, value: (d) => time(d.last) }, { key: 'by', header: 'By', width: 200, value: (d) => d.by || '' }, { key: 'idle', header: 'Days since', width: 115, numeric: true, value: (d) => d.idleDays },
          ]} />}
          {tab === 'people' && <DataGrid storageKey="mis-people" exportName="entries-by-person" rows={people} rowKey={(p) => p.id} emptyText="Nobody in 7 days" quick={PEOPLE_QUICK} columns={[
            { key: 'name', header: 'Name', width: 210, value: (p) => p.name }, { key: 'desk', header: 'Department', width: 210, value: (p) => p.desk }, { key: 'today', header: 'Entries today', width: 130, numeric: true, total: true, value: (p) => p.today }, { key: 'week', header: 'Last 7 days', width: 130, numeric: true, total: true, value: (p) => p.week, render: (p) => fmtNum(p.week) }, { key: 'last', header: 'Last entry', width: 160, value: (p) => time(p.last) },
          ]} />}
        </>}
      </div>
    </Shell>
  );
}

/** The last days of one department, a small bar for each. */
function DayBars({ desk }: { desk: Desk }) {
  const top = Math.max(1, ...desk.days.map((x) => x.entries));
  return <i className="mi-days" aria-hidden>{desk.days.map((x) => <i key={x.date} title={`${fmtDate(x.date)}: ${fmtNum(x.entries)}`} style={{ height: `${x.entries ? Math.max(14, (x.entries / top) * 100) : 0}%` }} />)}</i>;
}
function Figures({ data, x, desks, people, filter, setFilter }: { data: EntryData; x: ReturnType<typeof useCross<Desk>>; desks: Desk[]; /** who made an entry today */ people: number; filter: QualityFilter; setFilter: (f: QualityFilter) => void }) {
  const fx = useFxScope(), seen = x.rows(desks, 'cards'), byDay = x.rows(desks, 'day'), daily = seen.filter((d) => d.daily), late = seen.filter((d) => deskTone(d) === 'due').length;
  const sections = barsBy(x.rows(cutDesks(data.desks, { ...NO_PICK, state: filter.line as State | '', q: filter.q })).map((d) => ({ ...d, jobNo: d.name })), (d) => d.section, [['blue', (d) => d.week]], { unit: '', keep: filter.floor, sub: (l) => { const n = l.filter((d) => deskTone(d) === 'due').length; return n ? `${n} behind` : ''; } });
  const days = [...new Set(desks.flatMap((d) => d.days.map((x) => x.date)))].sort().slice(-7).map((date): BarItem => { const n = sum(byDay, (d) => d.days.find((r) => r.date === date)?.entries || 0); return { id: date, name: fmtDay(date), parts: [[n, 'blue']], value: fmtNum(n), sub: `${byDay.filter((d) => d.days.some((r) => r.date === date && r.entries)).length} departments` }; });
  return <>
    <Kpis {...x.cards} items={[{ label: 'Daily departments, entered today', value: daily.filter((d) => d.today).length, unit: `of ${daily.length}`, tone: 'green', pick: 'daily' }, { label: 'Behind', value: late, unit: `of ${seen.length} departments`, tone: 'red', pick: 'due' }, { label: 'Entries today', value: sum(seen, (d) => d.today), tone: 'blue', pick: 'TODAY' }, { label: 'People today', value: people, unit: `of ${fmtNum(data.users)} logins`, tone: 'blue' }]} />
    <div className="mh-two" {...fx}>
      <Card title="Entries in 7 days, by section"><BarList items={sections} picked={filter.floor} empty="No entry in 7 days" onPick={(id) => setFilter(toggle(filter, 'floor', id))} /></Card>
      <Card title="Entries by day"><BarList items={days} {...x.chart('day')} empty="No entry in 7 days" /></Card>
    </div>
  </>;
}
