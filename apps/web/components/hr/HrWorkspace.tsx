'use client';
import React, { useMemo, useState } from 'react';
import { toggle } from '../../lib/cross-filter';
import { fmtDate, fmtNum, fmtDay } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { Quick, statusQuick } from '../../lib/quick';
import { absentTone, By, cutHr, Dept, HrData, HrDay, isHoliday, Paper, paperState, paperTone, PointRow, Report, report, sewingCheck, Sums, sums } from '../../lib/hr';
import { monthName } from '../../lib/merch';
import { QualityFilter, showPct, startFilter } from '../../lib/quality';
import { Kpis, LoadError, Status, StatusMap, statusText, Tabs, Tools } from '../fabric/kit';
import '../management/management.css';
import '../merch/merch.css';
import { AMBER, Chart, RED } from '../reports/charts';
import { useFxScope } from '../fx';
import Shell from '../Shell';
import { Badge, BarItem, BarList, Button, Card, DataGrid, FactorySelect, FilterSelect, SkeletonTable, ToastProvider, useCross, useToast } from '../ui';
import { FilterBar, useDeskPeriod } from '../yarnknit/shared';
import DaySheet from './DaySheet';
import { DeptPanel, hours, ImportPanel, KIND, PAPER, PaperPanel } from './HrPanels';
import './hr.css';

const HINT = 'Department, licence or point';
type Tab = 'people' | 'day' | 'papers' | 'points' | 'report';
type Open = { kind: 'dept'; id: string } | { kind: 'paper'; id: string | null } | { kind: 'import' };
const POINT: StatusMap = { OPEN: ['Open', 'amber'], LATE: ['Late', 'red'], DONE: ['Done', 'green'] }, stateOf = (x: PointRow) => (x.doneOn ? 'DONE' : x.late ? 'LATE' : 'OPEN');

export default function HrWorkspace() { return <Shell title="HR, Admin & Compliance"><ToastProvider><Workspace /></ToastProvider></Shell>; }
function Workspace() {
  const { show } = useToast(), { data, error, load, pick, dates } = useDeskPeriod<HrData>('/hr/board', (d) => Array.isArray(d?.days)), [tab, setTab] = useState<Tab>('people'), [filter, setFilter] = useState<QualityFilter>(startFilter), [open, setOpen] = useState<Open | null>(null);
  const shown = useMemo(() => (data ? cutHr(data, filter) : null), [data, filter]);
  if (!data || !shown) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const inPeriod = shown.days.filter((x) => x.date >= data.from && x.date <= data.to), all = sums(inPeriod), close = () => setOpen(null), done = (t: string) => { show(t); close(); load(); }, changed = (t: string) => { show(t); load(); };
  const names = (key: 'buyer' | 'floor') => [...new Set([...data.days.filter((x) => key === 'buyer' || !filter.buyer || x.factory === filter.buyer).map((x) => (key === 'buyer' ? x.factory : x.department)), ...(key === 'buyer' ? data.records.map((x) => x.factoryCode) : data.records.flatMap((x) => x.findings.map((f) => f.department))), filter[key]])].filter(Boolean).sort();
  const select = (key: 'buyer' | 'floor', name: string, any: string) => { const l = names(key); return l.length < 2 && !filter[key] ? null : <FilterSelect aria-label={name} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}><option value="">{any}</option>{l.map((v) => <option key={v}>{v}</option>)}</FilterSelect>; };
  const selects = <><FactorySelect value={filter.buyer} onPick={(buyer) => setFilter({ ...filter, buyer, floor: '' })} />{select('floor', 'Department', 'All departments')}</>, departments = names('floor'), openPoints = shown.points.filter((x) => !x.doneOn).length, dept = open?.kind === 'dept' ? shown.depts.find((x) => x.id === open.id) : null, onPaper = (p: Paper) => setOpen({ kind: 'paper', id: p.id });
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Tools>
        {data.can && <><Button variant="primary" onClick={() => setTab('day')}>+ Attendance</Button><Button onClick={() => setOpen({ kind: 'import' })}>Import Excel</Button><Button onClick={() => setOpen({ kind: 'paper', id: null })}>+ Licence or audit</Button></>}
        <span className="spacer" /><Tabs value={tab} onChange={setTab} items={[['people', 'Attendance'], ['day', 'Day entry'], ['papers', 'Licences and audits', shown.papers.filter((p) => paperTone(p) !== 'done').length], ['points', 'Audit points', openPoints], ['report', 'Report']]} />
      </Tools>
      <FilterBar filter={filter} setFilter={setFilter} hint={HINT} after={(tab === 'people' || tab === 'report') && dates}>{(tab === 'people' || tab === 'report') && pick}{selects}</FilterBar>
      {tab === 'people' && <Attendance data={data} depts={shown.depts} papers={shown.papers} days={inPeriod} filter={filter} setFilter={setFilter} onDept={(d) => setOpen({ kind: 'dept', id: d.id })} />}
      {tab === 'day' && <DaySheet factories={data.factories} factory={filter.buyer} department={filter.floor} q={filter.q} onSaved={changed} />}
      {tab === 'papers' && <Papers rows={shown.papers} onOpen={onPaper} />}
      {tab === 'points' && <Points rows={shown.points} onOpen={(x) => onPaper(x.paper)} />}
      {tab === 'report' && <ReportTab rows={inPeriod} />}
      {open?.kind === 'import' && <ImportPanel factories={data.factories} onClose={close} onDone={done} />}
      {dept && <DeptPanel dept={dept} days={data.days} onClose={close} />}
      {open?.kind === 'paper' && <PaperPanel key={open.id || 'new'} paper={data.records.find((x) => x.id === open.id) || null} factories={data.factories} departments={departments} can={data.can} onClose={close} onDone={done} onChanged={changed} />}
    </div>
  );
}

const TONE = { done: 'done', mid: 'mid', due: 'balance', '': 'quiet' } as const, INK = { done: 'green', mid: 'amber', due: 'red', '': 'blue' } as const, stateName = (x: Dept) => (x.pct === null ? 'Not entered' : absentTone(x.absentPct) === 'done' ? 'In order' : `Absent ${absentTone(x.absentPct) === 'due' ? LIMIT.absentRed : LIMIT.absentAmber}% or more`);
/** Who is there, who is absent and how long they stay, department by department. */
function Attendance({ data, depts, papers, days, filter, setFilter, onDept }: { data: HrData; depts: Dept[]; papers: Paper[]; days: HrDay[]; filter: QualityFilter; setFilter: (f: QualityFilter) => void; onDept: (d: Dept) => void }) {
  const late = (r: Dept) => !r.entered && !isHoliday(data.to), quick: Quick<Dept>[] = [{ key: 'none', label: 'Not entered', tone: 'red', test: late }, { key: 'red', label: `Absent ${LIMIT.absentRed}% or more`, tone: 'red', test: (r) => absentTone(r.absentPct) === 'due' }, { key: 'amber', label: `Absent ${LIMIT.absentAmber}% to ${LIMIT.absentRed}%`, tone: 'amber', test: (r) => absentTone(r.absentPct) === 'mid' }, { key: 'ot', label: `Overtime over ${LIMIT.otHours} h`, tone: 'amber', test: (r) => (r.otEach ?? 0) > LIMIT.otHours }];
  const x = useCross<Dept>(quick), seen = x.rows(depts, 'cards'), ids = new Set(seen.map((r) => `${r.factory}#${r.name}`)), all = sums(seen === depts ? days : days.filter((r) => ids.has(`${r.factory}#${r.department}`)));
  const fx = useFxScope(), wide = useMemo(() => cutHr(data, { ...filter, floor: '' }).depts.filter((r) => r.days), [data, filter]), rows = x.rows(wide), due = papers.filter((p) => paperTone(p) !== 'done'), over = due.filter((p) => p.state === 'EXPIRED').length, many = new Set(rows.map((x) => x.factory)).size > 1, name = (x: Dept) => (many ? `${x.name}, ${x.factory}` : x.name), pick = (id: string) => setFilter(toggle(filter, 'floor', id));
  const absent = [...rows].filter((x) => x.absent > 0).sort((a, b) => b.absentPct! - a.absentPct!).slice(0, 7).map((x): BarItem => ({ id: x.name, name: name(x), parts: [[x.absentPct!, INK[absentTone(x.absentPct)]]], value: showPct(x.absentPct), sub: `${fmtNum(x.absent)} of ${fmtNum(x.onRoll)}` }));
  const time = [...rows].filter((x) => x.ot > 0).sort((a, b) => b.ot - a.ot).slice(0, 7).map((x): BarItem => ({ id: x.name, name: name(x), parts: [[x.ot, (x.otEach ?? 0) > LIMIT.otHours ? 'red' : 'amber']], value: `${fmtNum(x.ot)} h`, sub: `${hours(x.otEach)} each` }));
  /** People on the lines as IE counted them, beside the people of HR in sewing. */
  const ie = (x: Dept) => (/sew/i.test(x.name) ? sewingCheck(data, x.factory)?.ie ?? null : null);
  const n = (key: 'onRoll' | 'present' | 'leave' | 'absent' | 'late' | 'ot', header: string, width = 95) => ({ key, header, width, numeric: true, total: true, value: (x: Dept) => (x.days ? x[key] : null) }), p = (key: 'pct' | 'absentPct', header: string) => ({ key, header, width: 100, numeric: true, value: (x: Dept) => (x[key] === null ? null : Number(x[key]!.toFixed(1))), render: (x: Dept) => (x[key] === null ? '' : showPct(x[key])) });
  return <>
    <Kpis {...x.cards} items={[{ label: 'Present', value: all.days ? all.present : '—', unit: all.days ? `of ${fmtNum(all.onRoll)} · ${showPct(all.pct)}` : undefined, tone: 'green' }, { label: 'Absent', value: all.days ? all.absent : '—', unit: all.days ? `${showPct(all.absentPct)} · ${fmtNum(all.leave)} on leave` : undefined, tone: 'red', pick: 'red' }, { label: 'Overtime', value: all.ot, unit: `hours · ${hours(all.otEach)} each`, tone: 'amber', pick: 'ot' }, { label: 'Licences to renew', value: due.length, unit: over ? `${fmtNum(over)} expired` : undefined, tone: over ? 'red' : 'amber' }]} />
    <div className="mh-two" {...fx}>
      <Card title="Absent by department"><BarList items={absent} picked={filter.floor} empty="Nobody absent in this period" onPick={pick} /></Card>
      <Card title="Overtime by department"><BarList items={time} picked={filter.floor} empty="No overtime in this period" onPick={pick} /></Card>
    </div>
    <DataGrid storageKey="hr-departments" exportName="attendance" {...x.table(depts)} rowKey={(r) => r.id} frozenColumns={1} emptyText="No attendance yet" onRowClick={onDept} columns={[
      { key: 'name', header: 'Department', width: 170, value: (x) => x.name }, { key: 'factory', header: 'Factory', width: 85, value: (x) => x.factory }, { key: 'state', header: 'Status', width: 170, value: stateName, render: (x) => <Badge tone={TONE[absentTone(x.absentPct)]}>{stateName(x)}</Badge> }, { key: 'roll', header: 'On roll', width: 90, numeric: true, total: true, value: (x) => x.roll }, n('present', 'Present'), p('pct', 'Present %'), n('absent', 'Absent'), p('absentPct', 'Absent %'), n('leave', 'Leave'), n('late', 'Late arrival', 105), n('ot', 'Overtime, h', 115), { key: 'each', header: 'Hours each', width: 105, numeric: true, value: (x) => (x.otEach === null ? null : Number(x.otEach.toFixed(1))) },
      { key: 'ie', header: 'On the lines by IE', width: 150, numeric: true, value: ie, render: (x) => { const v = ie(x); return v === null ? '' : <span style={v > x.present ? { color: 'var(--nos-balance)' } : undefined}>{fmtNum(v)}</span>; } }, { key: 'last', header: 'Last entry', width: 105, value: (x) => fmtDate(x.last), order: (x) => x.last, render: (x) => (late(x) ? <span style={{ color: 'var(--nos-mid)' }}>{fmtDate(x.last)}</span> : fmtDate(x.last)) }, { key: 'remarks', header: 'Remarks', width: 220, value: (x) => x.remarks },
    ]} />
  </>;
}
function Papers({ rows, onOpen }: { rows: Paper[]; onOpen: (p: Paper) => void }) {
  const kind = new Map(KIND);
  return <DataGrid storageKey="hr-papers" exportName="licences" rows={rows} rowKey={(r) => r.id} frozenColumns={1} emptyText="No licences or audits" quick={statusQuick<Paper>(PAPER, paperState, ['EXPIRED', 'SOON', 'APPLIED', 'VALID'])} onRowClick={onOpen} columns={[
    { key: 'name', header: 'Name', width: 230, value: (r) => r.name }, { key: 'kind', header: 'Kind', width: 100, value: (r) => kind.get(r.kind) || r.kind }, { key: 'factoryCode', header: 'Factory', width: 85, value: (r) => r.factoryCode }, { key: 'state', header: 'Status', width: 120, value: (r) => statusText(PAPER, paperState(r)), render: (r) => <Status map={PAPER} value={paperState(r)} /> }, { key: 'expiresOn', header: 'Expires', width: 95, value: (r) => r.expiresOn, render: (r) => fmtDate(r.expiresOn) }, { key: 'daysLeft', header: 'Days left', width: 95, numeric: true, value: (r) => r.daysLeft }, { key: 'points', header: 'Open points', width: 105, numeric: true, value: (r) => r.findings.filter((x) => !x.doneOn).length || null },
    { key: 'authority', header: 'Issued by', width: 180, value: (r) => r.authority }, { key: 'referenceNo', header: 'Number', width: 140, value: (r) => r.referenceNo }, { key: 'issuedOn', header: 'Issued', width: 95, value: (r) => r.issuedOn, render: (r) => fmtDate(r.issuedOn) }, { key: 'appliedOn', header: 'Applied', width: 95, value: (r) => r.appliedOn, render: (r) => fmtDate(r.appliedOn) }, { key: 'responsible', header: 'Responsible', width: 140, value: (r) => r.responsible }, { key: 'note', header: 'Note', width: 200, value: (r) => r.note },
  ]} />;
}
function Points({ rows, onOpen }: { rows: PointRow[]; onOpen: (p: PointRow) => void }) {
  return <DataGrid storageKey="hr-points" exportName="audit-points" rows={rows} rowKey={(r) => r.id} frozenColumns={1} emptyText="No audit points" quick={statusQuick<PointRow>(POINT, stateOf, ['LATE', 'OPEN', 'DONE'])} onRowClick={onOpen} columns={[
    { key: 'department', header: 'Department', width: 140, value: (r) => r.department }, { key: 'point', header: 'Point', width: 300, value: (r) => r.point }, { key: 'state', header: 'Status', width: 95, value: (r) => statusText(POINT, stateOf(r)), render: (r) => <Status map={POINT} value={stateOf(r)} /> }, { key: 'due', header: 'Due', width: 95, value: (r) => r.dueOn, render: (r) => fmtDate(r.dueOn) }, { key: 'who', header: 'Responsible', width: 140, value: (r) => r.responsible }, { key: 'paper', header: 'Audit', width: 200, value: (r) => r.paper.name }, { key: 'factory', header: 'Factory', width: 85, value: (r) => r.paper.factoryCode }, { key: 'done', header: 'Done', width: 95, value: (r) => r.doneOn, render: (r) => fmtDate(r.doneOn) }, { key: 'note', header: 'What was done', width: 240, value: (r) => r.doneNote },
  ]} />;
}

const NAME: Record<By, string> = { department: 'Department', factory: 'Factory', day: 'Day', month: 'Month' };
function ReportTab({ rows }: { rows: HrDay[] }) {
  const [by, setBy] = useState<By>('department'), x = useCross<HrDay>([], { department: { of: (r) => r.department }, factory: { of: (r) => r.factory }, day: { of: (r) => r.date, name: fmtDate }, month: { of: (r) => r.date.slice(0, 7), name: monthName } }), list = report(x.rows(rows, by), by), t = sums(x.rows(rows)), nameOf = (r: Report) => (by === 'day' ? fmtDate(r.id) : by === 'month' ? monthName(r.id) : r.id), time = by === 'day' || by === 'month', chart = (time ? list.slice(-60) : list.slice(0, 14)).map((r) => ({ id: r.id, name: by === 'day' ? fmtDay(r.id) : nameOf(r), present: Number((r.pct ?? 0).toFixed(1)), absent: Number((r.absentPct ?? 0).toFixed(1)), ot: r.ot }));
  const n = (key: 'onRoll' | 'present' | 'leave' | 'absent' | 'late' | 'ot' | 'joined' | 'quit', header: string, width = 95, total = false) => ({ key, header, width, numeric: true, total, value: (r: Report) => r[key], render: (r: Report) => fmtNum(r[key]) }), p = (key: 'pct' | 'absentPct' | 'turnover', header: string) => ({ key, header, width: 95, numeric: true, value: (r: Report) => (r[key] === null ? null : Number(r[key]!.toFixed(1))), render: (r: Report) => (r[key] === null ? '' : showPct(r[key])) });
  return <>
    <Kpis items={[{ label: 'Present', value: showPct(t.pct), unit: `${fmtNum(t.present)} a day`, tone: 'green' }, { label: 'Absent', value: showPct(t.absentPct), unit: `${fmtNum(t.absent)} a day`, tone: 'red' }, { label: 'Overtime', value: hours(t.otEach), unit: 'each, a day', tone: 'amber' }, { label: 'Joined', value: t.joined, unit: `people · ${fmtNum(t.quit)} left`, tone: 'blue' }]} />
    <Tools><Tabs value={by} onChange={setBy} items={(Object.keys(NAME) as By[]).map((b) => [b, NAME[b]])} /></Tools>
    {chart.length > 0 && <div className="mg-two"><Chart title={`${time ? 'Absent' : 'Absent by ' + NAME[by].toLowerCase()} (%)`} line={time && chart.length > 1} data={chart} series={[['absent', 'Absent %', RED]]} {...x.chart(by)} /><Chart title="Overtime (hours)" data={chart} line={time && chart.length > 1} series={[['ot', 'Hours', AMBER]]} {...x.chart(by)} /></div>}
    <DataGrid storageKey={`hr-report-${by}`} exportName={`attendance-by-${by}`} rows={list} rowKey={(r) => r.id} chips={x.chips} selectedRowKey={x.chart(by).picked || undefined} onRowClick={(r) => x.chart(by).onPick(r.id)} emptyText="No attendance in this period" columns={[{ key: 'name', header: NAME[by], width: 180, value: nameOf }, { key: 'days', header: 'Days', width: 70, numeric: true, value: (r) => r.days }, n('onRoll', 'On roll'), n('present', 'Present'), p('pct', 'Present %'), n('absent', 'Absent'), p('absentPct', 'Absent %'), n('leave', 'Leave'), n('late', 'Late', 80, true), n('ot', 'Overtime, h', 115, true), { key: 'each', header: 'Hours each', width: 100, numeric: true, value: (r) => (r.otEach === null ? null : Number(r.otEach.toFixed(2))) }, n('joined', 'Joined', 85, true), n('quit', 'Left', 75, true), p('turnover', 'Left %')]} />
  </>;
}
