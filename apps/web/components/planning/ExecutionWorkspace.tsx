'use client';
import { useScreenState } from '../../lib/screens';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../../lib/api';
import { toggle } from '../../lib/cross-filter';
import { displayJobNo } from '../../lib/display';
import { cutExec, ExecBy, execChoices, ExecData, ExecFilter, execMonths, ExecRow, leftOf, monthText, NO_EXEC, pace, SectionId, SECTIONS, slotText, summaries, summary, Summary, TaState, taState } from '../../lib/execution';
import { fmtDate, fmtNum, fmtDay } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { isSoon, Quick, statusQuick } from '../../lib/quick';
import { Kpis, LoadError, PickList, Status, StatusMap, statusText, Tabs, Text, Tools } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import { useFxScope } from '../fx';
import Shell from '../Shell';
import { BarItem, BarKey, Button, Card, Columns, DataGrid, Ring, FactorySelect, FilterSelect, GridColumn, SkeletonTable, FilterRow, useFresh } from '../ui';
import '../management/management.css';
import '../quality/quality.css';

const STATE: StatusMap = { LATE: ['Late', 'red'], OPEN: ['Open', 'blue'], LATE_DONE: ['Completed late', 'amber'], PASS: ['Completed in time', 'green'], DONE: ['Completed', 'green'] };
const BY: [ExecBy, string][] = [['slot', 'Slot'], ['month', 'Month'], ['buyer', 'Buyer'], ['mr', 'Merchandiser'], ['factory', 'Factory']];
const NONE: ExecRow[] = [], round = (v: number) => fmtNum(Math.round(v)), pctText = (v: number | null) => (v === null ? '—' : `${v}%`);
const Red = ({ on, children }: { on: boolean; children: React.ReactNode }) => <span style={on ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{children}</span>;

export default function ExecutionPage() { return <Shell title="Execution Summary"><Workspace /></Shell>; }
function Workspace() {
  const router = useRouter(), today = todayDhaka(), [section, setSection] = useScreenState<SectionId>('ExecutionWorkspace.section', 'knitting'), [on, setOn] = useScreenState('ExecutionWorkspace.on', today), [data, setData] = useState<ExecData | null>(null), [error, setError] = useState(''), asked = useRef(0);
  const [f, setF] = useState<ExecFilter>(NO_EXEC), [by, setBy] = useScreenState<ExecBy>('ExecutionWorkspace.by', 'slot'), [view, setView] = useScreenState<'summary' | 'jobs'>('ExecutionWorkspace.view', 'summary');
  const load = useCallback(async () => {
    const n = ++asked.current;
    try { const d = await api(`/management/reports/execution?section=${section}&date=${on}`); if (!Array.isArray(d?.rows)) throw new Error('The ERP server is not connected'); if (n === asked.current) { setData(d); setError(''); } } catch (e: any) { if (n === asked.current) setError(e.message); }
  }, [section, on]);
  useEffect(() => { load(); }, [load]); useFresh(load);
  const all = data?.section === section ? data.rows : null, unit = data?.unit || 'pcs', rows = useMemo(() => cutExec(all || NONE, f, today), [all, f, today]), total = useMemo(() => summary('all', rows, today), [rows, today]), p = useMemo(() => pace(rows, today, f.slot), [rows, today, f.slot]), months = useMemo(() => execMonths(all || NONE), [all]);
  const set = (k: keyof ExecFilter) => (v: string) => setF({ ...f, [k]: v }), floor = section !== 'knitting' && section !== 'dyeing', factory = floor ? 'Floor' : 'Factory', changed = JSON.stringify(f) !== JSON.stringify(NO_EXEC);
  const name = (id: string, b: ExecBy = by) => (b === 'slot' ? slotText(id) : b === 'month' ? monthText(id) : id || 'Not written');
  const pick = (k: 'slot' | 'buyer' | 'mr' | 'factory', label: string, any: string) => <FilterSelect aria-label={label} value={f[k]} onChange={(e) => set(k)(e.target.value)}><option value="">{any}</option>{execChoices(all || NONE, f, today, k).map((v) => <option key={v} value={v}>{k === 'slot' ? slotText(v) : v}</option>)}</FilterSelect>;
  // a click on a column or a line chooses it for the figures and the jobs; the summary keeps the others in sight
  const wide = (g: ExecFilter) => summaries(cutExec(all || NONE, g, today), by, today), now = wide(by === 'month' ? { ...f, period: 'now' } : { ...f, [by]: '' }), chosen = by === 'month' ? (['now', 'all'].includes(f.period) ? '' : f.period) : f[by], list = by !== 'month' || now.some((s) => s.id === chosen) ? now : wide({ ...f, period: f.period === 'now' ? 'now' : 'all' });
  const choose = (id: string) => id && setF(by === 'month' ? { ...f, period: chosen === id ? 'now' : id } : toggle(f, by, id));
  const fx = useFxScope(), shownBars = (() => { const l = by === 'slot' || by === 'month' ? list.slice(-12) : list.slice(0, 12), one = list.find((s) => s.id === chosen); return one && chosen && !l.includes(one) ? [...l.slice(0, 11), one] : l; })().map((s): BarItem => ({ id: s.id, name: name(s.id).replace(' slot', ''), value: `${round(s.left)} ${unit} left`, parts: [[Math.round(s.order - s.left), 'green'], [Math.round(s.left), 'blue']] }));
  // the ring keeps its other parts in sight when one is chosen
  const states = useMemo(() => cutExec(all || NONE, f, today, 'state').map((r) => taState(r, today)), [all, f, today]), ring = (Object.keys(STATE) as TaState[]).map((k): BarItem => { const n = states.filter((s) => s === k).length; return { id: k, name: STATE[k][0], parts: [[n, STATE[k][1] as any]], value: fmtNum(n) }; });
  const num = (key: keyof Summary, header: string, width = 105): GridColumn<Summary> => ({ key, header, width, numeric: true, total: true, value: (r) => Math.round(r[key] as number) || '' });
  const columns: GridColumn<Summary>[] = [
    { key: 'id', header: BY.find(([k]) => k === by)![0] === 'factory' ? factory : BY.find(([k]) => k === by)![1], width: 170, value: (r) => name(r.id) }, num('jobs', floor ? 'Jobs' : 'Lines', 80), num('complete', 'Completed', 100), num('open', 'Open', 80), num('order', `Order ${unit}`, 115), num('made', `Made ${unit}`, 115), num('left', `Balance ${unit}`, 125),
    { key: 'achieved', header: 'Achieved', width: 95, align: 'right', value: (r) => pctText(r.achieved) }, num('pass', 'T&A passed', 105), { ...num('late', 'T&A failed', 100), render: (r) => <Red on={r.late > 0}>{r.late || ''}</Red> }, { key: 'passPct', header: 'Passed %', width: 95, align: 'right', value: (r) => pctText(r.passPct) }, num('day', `${on === today ? 'Today' : fmtDate(on)} ${unit}`, 120),
  ];
  return (
    <div className="fl-page">
      <Tools><Tabs<SectionId> value={section} onChange={(s) => { setSection(s); setF({ ...NO_EXEC, period: f.period === 'all' ? 'all' : 'now' }); }} items={SECTIONS} /></Tools>
      <LoadError error={error} retry={load} />
      {!all ? !error && <SkeletonTable rows={8} /> : <>
        <Kpis items={[{ label: 'Achieved', value: pctText(total.achieved), unit: `${round(total.made)} of ${round(total.order)} ${unit}`, tone: 'green' }, { label: 'Balance', value: total.left, unit: `${unit} · ${fmtNum(total.open)} open`, tone: 'amber' }, total.passPct === null ? { label: 'Late', value: total.late, unit: floor ? 'jobs past their T&A end' : 'lines past their T&A end', tone: total.late ? 'red' : 'green' } : { label: 'T&A passed', value: pctText(total.passPct), unit: `${fmtNum(total.late)} failed`, tone: total.passPct >= 90 ? 'green' : total.passPct >= 70 ? 'amber' : 'red' }, { label: `Needed a day to ${fmtDay(p.end)}`, value: round(p.need), unit: p.now ? `${unit} · ${round(p.now)} a day made now` : unit, tone: p.now >= p.need ? 'green' : 'red' }]} />
        <div className="sh-band" {...fx}>
          {shownBars.length > 0 && <div className="is-wide"><Card title={`${BY.find(([k]) => k === by)![1] === 'Factory' ? factory : BY.find(([k]) => k === by)![1]}, ${unit}`} action={<BarKey items={[['green', 'Made'], ['blue', 'Balance']]} />}><Columns items={shownBars} picked={chosen} onPick={choose} /></Card></div>}
          <Card title={`Against the T&A, ${floor ? 'jobs' : 'lines'}`}><Ring items={ring} picked={f.state} onPick={(id) => setF({ ...f, state: f.state === id ? '' : id })} /></Card>
        </div>
        <FilterRow>
          <Text aria-label="Search job, style or colour" placeholder="Job, style or colour" className={f.q ? 'is-on' : ''} value={f.q} onText={set('q')} />
          <PickList aria-label="T&A month" value={f.period} onText={(period) => setF({ ...f, period, slot: '' })} options={[['now', 'This month and open'], ...months.map((m) => [m, monthText(m)] as [string, string]), ['all', 'All months']]} />
          {floor && <FactorySelect value={f.plant} onPick={(plant) => setF({ ...f, plant, factory: '' })} />}{pick('slot', 'Slot', 'All slots')}{pick('mr', 'Merchandiser', 'All merchandisers')}{pick('buyer', 'Buyer', 'All buyers')}{pick('factory', factory, floor ? 'All floors' : 'All factories')}
          <FilterSelect aria-label="Status" value={f.state} onChange={(e) => set('state')(e.target.value)}><option value="">All status</option>{Object.entries(STATE).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</FilterSelect>
          <Text type="date" aria-label="Day" max={today} value={on} onText={(v) => v && setOn(v)} />
          {changed && <Button size="sm" variant="quiet" onClick={() => setF(NO_EXEC)}>Clear</Button>}
        </FilterRow>
        <Tools><Tabs value={view} onChange={setView} items={[['summary', 'Summary'], ['jobs', floor ? 'Jobs' : 'Lines', rows.length]]} /><span className="spacer" />{view === 'summary' && <Tabs<ExecBy> value={by} onChange={setBy} items={BY.map(([k, l]) => [k, k === 'factory' ? factory : l])} />}</Tools>
        {view === 'summary' ?
          <DataGrid key={by} storageKey={`execution-${by}`} exportName={`${section}-execution-by-${by}`} rows={list} columns={columns} rowKey={(r) => r.id || 'none'} frozenColumns={1} selectedRowKey={chosen || undefined} onRowClick={(r) => choose(r.id)} emptyText="Nothing in this period" />
        : <Lines section={section} rows={rows} floor={floor} unit={unit} on={on} today={today} onOpen={(r) => router.push(`/jobs/${encodeURIComponent(r.jobNo)}`)} />}
      </>}
    </div>
  );
}

function Lines({ section, rows, floor, unit, on, today, onOpen }: { section: SectionId; rows: ExecRow[]; floor: boolean; unit: string; on: string; today: string; onOpen: (r: ExecRow) => void }) {
  const list = useMemo(() => [...rows].sort((a, b) => Number(a.done) - Number(b.done) || (a.due || '9').localeCompare(b.due || '9')), [rows]);
  const kg = (key: string, header: string, f: (r: ExecRow) => number, width = 105): GridColumn<ExecRow> => ({ key, header, width, numeric: true, total: true, value: (r) => Math.round(f(r)) || '' });
  const columns: GridColumn<ExecRow>[] = [
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 120, value: (r) => displayJobNo(r.jobNo) }, { key: 'state', header: 'Status', width: 150, value: (r) => statusText(STATE, taState(r, today)), render: (r) => <Status map={STATE} value={taState(r, today) as TaState} /> }, { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo || '' },
    ...(floor ? [] : [{ key: 'color', header: 'Colour', width: 140, value: (r: ExecRow) => r.color || '' }, { key: 'item', header: 'Fabric', width: 150, value: (r: ExecRow) => r.item || '' }]),
    { key: 'due', header: 'T&A end', width: 95, value: (r) => fmtDate(r.due), render: (r) => <Red on={taState(r, today) === 'LATE'}>{fmtDate(r.due)}</Red> }, { key: 'doneOn', header: 'Completed', width: 100, value: (r) => fmtDate(r.doneOn) }, kg('order', `Order ${unit}`, (r) => r.order), kg('day', on === today ? 'Today' : fmtDate(on), (r) => r.day, 95), kg('made', `Made ${unit}`, (r) => r.made), kg('left', `Balance ${unit}`, leftOf, 120),
    ...(floor ? [{ key: 'plant', header: 'Factory', width: 85, value: (r: ExecRow) => r.plant || '' }] : []), { key: 'factory', header: floor ? 'Floor' : 'Factory', width: 120, value: (r) => r.factory || '' }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
  ];
  const status = (...keys: TaState[]) => statusQuick<ExecRow>(STATE, (r) => taState(r, today), keys), quick: Quick<ExecRow>[] = [...status('LATE'), { key: 'soon', label: `T&A ends in ${LIMIT.stepDue} days`, tone: 'amber', test: (r) => !r.done && isSoon(r.due, today, LIMIT.stepDue) }, ...status('OPEN', 'LATE_DONE', 'PASS')];
  return <DataGrid key={String(floor)} storageKey={`execution-lines-${floor ? 'floor' : 'fabric'}`} exportName={`${section}-execution`} rows={list} columns={columns} rowKey={(r) => r.id} frozenColumns={2} onRowClick={onOpen} emptyText="Nothing in this period" quick={quick} />;
}
