'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../../lib/api';
import { behind, cutDesks, cutPeople, Desk, deskTone, EntryData, NO_PICK, Person, State, stateOf, STATE_NAME } from '../../lib/entry-status';
import { fmtDate, fmtNum, fmtTime } from '../../lib/format';
import { Quick } from '../../lib/quick';
import { group } from '../../lib/ie';
import { QualityFilter, Tone, startFilter } from '../../lib/quality';
import { sum } from '../../lib/yarn';
import { LoadError, Tabs, Tools } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Badge, DataGrid, FilterSelect, SkeletonTable } from '../ui';
import { Board, CardT, FilterBar, SideLine, SideList, tone } from '../yarnknit/shared';
import './mis.css';

const BADGE = { done: 'done', mid: 'info', due: 'balance', '': 'quiet' } as const, HINT = 'Department or person';
const time = fmtTime;
const idle = (d: Desk) => (d.idleDays === null ? 'Never' : d.idleDays === 0 ? 'Today' : `${fmtNum(d.idleDays)} d ago`);

const DESK_QUICK: Quick<Desk>[] = ([['IDLE', 'red'], ['NEVER', 'red'], ['OK', 'amber'], ['TODAY', 'green']] as const).map(([key, tone]) => ({ key, label: STATE_NAME[key], tone, test: (d) => stateOf(d) === key }));
/** Which department enters its data and which does not. */
export default function MisWorkspace() {
  const router = useRouter(), [data, setData] = useState<EntryData | null>(null), [error, setError] = useState(''), [tab, setTab] = useState<'board' | 'desks' | 'people'>('board'), [filter, setFilter] = useState<QualityFilter>(startFilter);
  const load = useCallback(async () => { try { const d = await api('/management/reports/entry-status'); if (!Array.isArray(d?.people)) throw new Error('The ERP server is not connected'); setData(d); setError(''); } catch (e: any) { setError(e.message || 'The ERP server is not connected'); } }, []);
  useEffect(() => { load(); const t = setInterval(load, 60_000); return () => clearInterval(t); }, [load]);
  // The shared filter bar: "floor" is the section here and "line" is the state.
  const pick = useMemo(() => ({ ...NO_PICK, section: filter.floor, state: filter.line as State | '', q: filter.q }), [filter]), desks = useMemo(() => cutDesks(data?.desks || [], pick), [data, pick]), people = useMemo(() => cutPeople(data?.people || [], data?.desks || [], pick), [data, pick]);
  const select = (key: 'floor' | 'line', label: string, any: string, options: [string, string][]) => <FilterSelect aria-label={label} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}><option value="">{any}</option>{options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</FilterSelect>;
  const selects = <>{select('floor', 'Section', 'All sections', [...new Set((data?.desks || []).map((d) => d.section))].map((s) => [s, s]))}{select('line', 'Status', 'Every status', Object.entries(STATE_NAME))}</>;
  return (
    <Shell title="Entry Status">
      <div className="fl-page">
        <LoadError error={error} retry={load} />
        {!data && !error && <SkeletonTable rows={8} />}
        {data && <>
          <Tools><Tabs value={tab} onChange={setTab} items={[['board', 'Board'], ['desks', 'Departments', desks.length], ['people', 'People', people.length]]} /></Tools>
          <FilterBar filter={filter} setFilter={setFilter} hint={HINT}>{selects}</FilterBar>
          {tab === 'board' && <StatusBoard data={data} desks={desks} people={people} filter={filter} setFilter={setFilter} filters={selects} onDesk={(d) => router.push(d.href)} />}
          {tab === 'desks' && <DataGrid storageKey="mis-status" exportName="entry-status" rows={desks} rowKey={(d) => d.name} emptyText="No department here" quick={DESK_QUICK} onRowClick={(d) => router.push(d.href)} columns={[
            { key: 'name', header: 'Department', width: 210, value: (d) => d.name }, { key: 'section', header: 'Section', width: 120, value: (d) => d.section }, { key: 'state', header: 'Status', width: 150, value: (d) => STATE_NAME[stateOf(d)], render: (d) => <Badge tone={BADGE[deskTone(d)]}>{STATE_NAME[stateOf(d)]}</Badge> }, { key: 'work', header: 'Entry', width: 130, value: (d) => (d.daily ? 'Every day' : 'When needed') },
            { key: 'today', header: 'Entries today', width: 130, numeric: true, total: true, value: (d) => d.today }, { key: 'week', header: 'Last 7 days', width: 130, numeric: true, total: true, value: (d) => d.week, render: (d) => fmtNum(d.week) }, { key: 'last', header: 'Last entry', width: 160, value: (d) => time(d.last) }, { key: 'by', header: 'By', width: 200, value: (d) => d.by || '' }, { key: 'idle', header: 'Days since', width: 115, numeric: true, value: (d) => d.idleDays },
          ]} />}
          {tab === 'people' && <DataGrid storageKey="mis-people" exportName="entries-by-person" rows={people} rowKey={(p) => p.id} emptyText="Nobody in 7 days" columns={[
            { key: 'name', header: 'Name', width: 210, value: (p) => p.name }, { key: 'desk', header: 'Department', width: 210, value: (p) => p.desk }, { key: 'today', header: 'Entries today', width: 130, numeric: true, total: true, value: (p) => p.today }, { key: 'week', header: 'Last 7 days', width: 130, numeric: true, total: true, value: (p) => p.week, render: (p) => fmtNum(p.week) }, { key: 'last', header: 'Last entry', width: 160, value: (p) => time(p.last) },
          ]} />}
        </>}
      </div>
    </Shell>
  );
}

const count = (n: number, one: string, many: string) => `${fmtNum(n)} ${n === 1 ? one : many}`;
function StatusBoard({ data, desks, people, filter, setFilter, filters, onDesk }: { data: EntryData; desks: Desk[]; people: Person[]; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; onDesk: (d: Desk) => void }) {
  const late = useMemo(() => behind(desks), [desks]), of = (s: State) => desks.filter((d) => stateOf(d) === s).length, daily = desks.filter((d) => d.daily), done = daily.filter((d) => d.today).length, now = people.filter((p) => p.today);
  const cards: CardT[] = [
    ['Entered today', fmtNum(of('TODAY')), `of ${count(desks.length, 'department', 'departments')}`, 'done'], ['Daily departments', `${done}/${daily.length}`, 'entered today', done === daily.length ? 'done' : 'mid'], ['Behind', fmtNum(late.length), 'departments', late.length ? 'due' : 'done'], ['Entries today', fmtNum(sum(desks, (d) => d.today)), 'saved', ''],
    ['Entries, 7 days', fmtNum(sum(desks, (d) => d.week)), 'saved', ''], ['People today', fmtNum(new Set(now.map((p) => p.name)).size), 'made an entry', ''], ['People, 7 days', fmtNum(new Set(people.map((p) => p.name)).size), 'made an entry', ''], ['Active users', fmtNum(data.users), 'logins', ''],
  ];
  return (
    <Board name="Entry status" section="MIS & IT" period={fmtDate(todayDhaka())} hint={HINT} filter={filter} setFilter={setFilter} filters={filters} cards={cards} legend={[['done', 'Entered today'], ['mid', 'Entered lately'], ['due', 'Behind'], ['', 'No entry yet']] as [Tone, string][]}
      side={<><SideList title="Behind" items={late.map((d) => <SideLine key={d.name} name={d.name} sub="" mid={d.by || 'No entry yet'} right={idle(d)} color="due" onClick={() => onDesk(d)} />)} /><SideList title="People today" items={now.map((p) => <SideLine key={p.id} name={p.name} sub="" mid={`${p.desk} · ${time(p.last).slice(-5)}`} right={fmtNum(p.today)} color="done" />)} /></>}>
      {!desks.length && <p className="tv-none">No department here</p>}
      {[...group(desks, (d) => d.section)].map(([section, list]) => <div key={section}><h3>{section}</h3><div className="qc-lines">{list.map((d) => { const top = Math.max(1, ...d.days.map((x) => x.entries)); return <button type="button" key={d.name} className={`qc-line ${tone(deskTone(d))}`} onClick={() => onDesk(d)}>
        <span><strong className="ct-name">{d.name}</strong><em>{fmtNum(d.today)}</em></span>
        <i className="mi-days" aria-hidden>{d.days.map((x) => <i key={x.date} title={`${fmtDate(x.date)}: ${fmtNum(x.entries)}`} style={{ height: `${x.entries ? Math.max(14, (x.entries / top) * 100) : 0}%` }} />)}</i>
        <dl><span>7 days <b>{fmtNum(d.week)}</b></span><span className={deskTone(d) === 'due' ? 'is-bad' : ''}><b>{idle(d)}</b></span></dl>
      </button>; })}</div></div>)}
    </Board>
  );
}
