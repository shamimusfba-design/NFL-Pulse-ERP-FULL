'use client';
import React, { useMemo, useState } from 'react';
import { fmtDate, fmtNum, fmtDay } from '../../lib/format';
import { statusQuick } from '../../lib/quick';
import { By, cutHr, Dept, HrData, HrDay, Paper, paperState, PointRow, Report, report, sums } from '../../lib/hr';
import { monthName } from '../../lib/merch';
import { isFiltered, QualityFilter, showPct, startFilter } from '../../lib/quality';
import { Kpis, LoadError, Status, StatusMap, statusText, Tabs, Tools } from '../fabric/kit';
import '../management/management.css';
import '../merch/merch.css';
import { AMBER, Chart, RED } from '../reports/charts';
import Shell from '../Shell';
import { Button, DataGrid, FactorySelect, FilterSelect, SkeletonTable, ToastProvider, useToast } from '../ui';
import { FilterBar, useDeskPeriod } from '../yarnknit/shared';
import DaySheet from './DaySheet';
import HrBoard, { HINT, hours } from './HrBoard';
import { DeptPanel, ImportPanel, KIND, PAPER, PaperPanel } from './HrPanels';
import './hr.css';

type Tab = 'board' | 'day' | 'papers' | 'points' | 'report';
type Open = { kind: 'dept'; id: string } | { kind: 'paper'; id: string | null } | { kind: 'import' };
const POINT: StatusMap = { OPEN: ['Open', 'amber'], LATE: ['Late', 'red'], DONE: ['Done', 'green'] }, stateOf = (x: PointRow) => (x.doneOn ? 'DONE' : x.late ? 'LATE' : 'OPEN');

export default function HrWorkspace() { return <Shell title="HR, Admin & Compliance"><ToastProvider><Workspace /></ToastProvider></Shell>; }
function Workspace() {
  const { show } = useToast(), { data, error, load, label, pick, dates } = useDeskPeriod<HrData>('/hr/board', (d) => Array.isArray(d?.days)), [tab, setTab] = useState<Tab>('board'), [filter, setFilter] = useState<QualityFilter>(startFilter), [open, setOpen] = useState<Open | null>(null);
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
        <span className="spacer" /><Tabs value={tab} onChange={setTab} items={[['board', 'Board'], ['day', 'Day entry'], ['papers', 'Licences and audits', shown.papers.length], ['points', 'Audit points', openPoints], ['report', 'Report']]} />
      </Tools>
      <FilterBar filter={filter} setFilter={setFilter} hint={HINT} after={(tab === 'board' || tab === 'report') && dates}>{(tab === 'board' || tab === 'report') && pick}{selects}</FilterBar>
      {tab === 'board' && <HrBoard data={data} {...shown} all={all} period={label} filter={filter} setFilter={setFilter} filters={selects} found={isFiltered(filter)} onDept={(d: Dept) => setOpen({ kind: 'dept', id: d.id })} onPaper={onPaper} />}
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
  const [by, setBy] = useState<By>('department'), list = useMemo(() => report(rows, by), [rows, by]), t = sums(rows), nameOf = (r: Report) => (by === 'day' ? fmtDate(r.id) : by === 'month' ? monthName(r.id) : r.id), time = by === 'day' || by === 'month', chart = (time ? list.slice(-60) : list.slice(0, 14)).map((r) => ({ name: by === 'day' ? fmtDay(r.id) : nameOf(r), present: Number((r.pct ?? 0).toFixed(1)), absent: Number((r.absentPct ?? 0).toFixed(1)), ot: r.ot }));
  const n = (key: 'onRoll' | 'present' | 'leave' | 'absent' | 'late' | 'ot' | 'joined' | 'quit', header: string, width = 95, total = false) => ({ key, header, width, numeric: true, total, value: (r: Report) => r[key], render: (r: Report) => fmtNum(r[key]) }), p = (key: 'pct' | 'absentPct' | 'turnover', header: string) => ({ key, header, width: 95, numeric: true, value: (r: Report) => (r[key] === null ? null : Number(r[key]!.toFixed(1))), render: (r: Report) => (r[key] === null ? '' : showPct(r[key])) });
  return <>
    <Kpis items={[{ label: 'Present', value: showPct(t.pct), unit: `${fmtNum(t.present)} a day`, tone: 'green' }, { label: 'Absent', value: showPct(t.absentPct), unit: `${fmtNum(t.absent)} a day`, tone: 'red' }, { label: 'Overtime', value: hours(t.otEach), unit: 'each, a day', tone: 'amber' }, { label: 'Joined', value: t.joined, unit: 'people', tone: 'blue' }, { label: 'Left', value: t.quit, unit: 'people', tone: 'red' }]} />
    <Tools><Tabs value={by} onChange={setBy} items={(Object.keys(NAME) as By[]).map((b) => [b, NAME[b]])} /></Tools>
    {chart.length > 0 && <div className="mg-two"><Chart title={`${time ? 'Absent' : 'Absent by ' + NAME[by].toLowerCase()} (%)`} line={time && chart.length > 1} data={chart} series={[['absent', 'Absent %', RED]]} /><Chart title="Overtime (hours)" data={chart} line={time && chart.length > 1} series={[['ot', 'Hours', AMBER]]} /></div>}
    <DataGrid storageKey={`hr-report-${by}`} exportName={`attendance-by-${by}`} rows={list} rowKey={(r) => r.id} emptyText="No attendance in this period" columns={[{ key: 'name', header: NAME[by], width: 180, value: nameOf }, { key: 'days', header: 'Days', width: 70, numeric: true, value: (r) => r.days }, n('onRoll', 'On roll'), n('present', 'Present'), p('pct', 'Present %'), n('absent', 'Absent'), p('absentPct', 'Absent %'), n('leave', 'Leave'), n('late', 'Late', 80, true), n('ot', 'Overtime, h', 115, true), { key: 'each', header: 'Hours each', width: 100, numeric: true, value: (r) => (r.otEach === null ? null : Number(r.otEach.toFixed(2))) }, n('joined', 'Joined', 85, true), n('quit', 'Left', 75, true), p('turnover', 'Left %')]} />
  </>;
}
