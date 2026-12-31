'use client';
import { useScreenState } from '../../lib/screens';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bar as RBar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts';
import { jobWithBuyer } from '../../lib/display';
import { fmtDate, fmtDay } from '../../lib/format';
import { group } from '../../lib/ie';
import { cutKnit, Inspection, KnitBy, knitChoices, KnitCut, knitKey, KnitData, KnitFlow, KnitReport, knitReport, JobRow, KnitRow, Machine, placeOf, yarnState } from '../../lib/knit';
import { isFiltered, QualityFilter, showPct, startFilter } from '../../lib/quality';
import { Quick, statusQuick } from '../../lib/quick';
import { sum } from '../../lib/yarn';
import { FX_BAR, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { useList } from '../../lib/list-store';
import { Button, Card, Choice, DataGrid, GridColumn, SkeletonTable, ToastProvider, useCross, useToast } from '../ui';
import KnitProgram, { KnitMachines } from '../yarnknit/KnitProgram';
import KnitSheet, { EMPTY_SHEET, Sheet } from '../yarnknit/KnitSheet';
import { CorrectPanel, FilterBar, KgChart, Selects, useDeskPeriod } from '../yarnknit/shared';
import { Tools, day, Facts, Field, kg, Kpis, LinePicker, LoadError, N, Num, Pick, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, newId } from './kit';
import { knitTemplate, readKnitBook } from './knit-import';
import { LOSS_EXTRAS, LOSS_ROWS, lossKey } from '../../../api/src/fabric-loss';
import { jobLoss } from '../../../api/src/yarn-knit/loss.rules';
import MachineBoard, { Plan, PlanLine } from './MachineBoard';

type Row = Record<string, any>;
const LINE: StatusMap = { NOT_STARTED: ['Not started', null], RUNNING: ['Running', 'blue'], LATE: ['Plan ends late', 'red'], ON_HOLD: ['On hold', 'amber'], DONE: ['Done', 'green'] };
const STEP: StatusMap = { PLAN: ['Choose machine', 'red'], REPORT: ['Yarn details', 'amber'], QTY: ['Approve quantity', 'amber'], ACTIVE: ['In production', 'blue'], DONE: ['Done', 'green'] };
const YARN: StatusMap = { NONE: ['Not issued', 'red'], PART: ['Partly issued', 'amber'], OK: ['Issued', 'green'] };
const DECISION: StatusMap = { PASS: ['Pass', 'green'], HOLD: ['Hold', 'amber'], REJECT: ['Reject', 'red'] };
const ENTRY: StatusMap = { SAVED: ['Saved', 'green'], CORRECTION: ['Correction', 'amber'], REVERSED: ['Reversed', null] };
type Open = { kind: 'production' | 'inspection' | 'import' | 'machines' } | { kind: 'job' | 'line' | 'inspectionRow' | 'entry'; id: string };
type Tab = 'lines' | 'machines' | 'plan' | 'sheet' | 'jobs' | 'entries' | 'quality' | 'report';
const entryState = (r: KnitFlow) => (r.reversalOfId ? 'CORRECTION' : r.reversed ? 'REVERSED' : 'SAVED');
const col = (key: string, header: string, width = 120, value?: (r: any) => string): GridColumn<any> => ({ key, header, width, value: value || ((r) => r[key] || '') });
const kgCol = (key: string, header: string, width = 105, f?: (r: any) => number): GridColumn<any> => ({ key, header, width, numeric: true, total: true, unit: 'kg', value: (r) => Math.round(f ? f(r) : N(r[key])) });
const dateCol = (key: string, header: string): GridColumn<any> => ({ key, header, width: 90, value: (r) => (r[key] ? fmtDate(day(r[key])) : '') });
const statCol = (key: string, header: string, map: StatusMap, width = 115, f?: (r: any) => string): GridColumn<any> => ({ key, header, width, value: (r) => statusText(map, f ? f(r) : r[key]), render: (r) => <Status map={map} value={f ? f(r) : r[key]} /> });

export default function KnittingWorkspace() { return <Shell title="Knitting"><ToastProvider><Workspace /></ToastProvider></Shell>; }

function Workspace() {
  const { show } = useToast(), desk = useDeskPeriod<KnitData>('/knitting/desk', (d) => Array.isArray(d?.lines) && Array.isArray(d?.machines)), { data, load } = desk;
  const [tab, setTab] = useScreenState<Tab>('KnittingWorkspace.tab', 'lines'), [open, setOpen] = useState<Open | null>(null), [moveError, setMoveError] = useState(''), [filter, setFilter] = useScreenState<QualityFilter>('KnittingWorkspace.filter', startFilter), [sheet, setSheet] = useState<Sheet>(EMPTY_SHEET);
  const cut = useMemo(() => (data ? cutKnit(data, filter) : null), [data, filter]), pool = useMemo(() => (data ? knitChoices(data) : []), [data]), hit = useMemo(() => (cut && isFiltered(filter) ? new Set(cut.lines.map((l) => l.id)) : null), [cut, filter]);
  const dated = !['lines', 'plan', 'jobs', 'sheet'].includes(tab);
  const typing = Object.values(sheet.typed).some((t) => Object.values(t).some(Boolean));
  useEffect(() => { if (!typing) return; const stay = (e: BeforeUnloadEvent) => e.preventDefault(); window.addEventListener('beforeunload', stay); return () => window.removeEventListener('beforeunload', stay); }, [typing]);
  const done = (text: string) => { show(text); setOpen(null); return load(); }, close = () => setOpen(null), openLine = (id: string) => setOpen({ kind: 'line', id });
  const bar = <Selects ta={{ step: 'knitting', own: true }} pool={pool} filter={filter} setFilter={setFilter} extra={[['floor', 'Fabric type', 'All fabrics'], ['line', 'Machine or factory', 'All machines']]} />;
  const plan: Plan | undefined = data?.plan, can = data?.can, machines = data?.machines || [];
  async function move(lineId: string, machineId: string, d: string) {
    setMoveError('');
    try { const r = await post('/knitting/plan/move', { lineId, machineId, date: d }); show(r.diaMatch ? 'Plan changed' : 'Plan changed. The machine diameter is different from the order'); await load(); } catch (e: any) { setMoveError(e.message); }
  }
  const line = open?.kind === 'line' ? data?.lines.find((l) => l.id === open.id) : undefined, job = open?.kind === 'job' ? cut?.jobs.find((j) => j.id === open.id) : undefined, entry = open?.kind === 'entry' ? cut?.flow.find((x) => x.id === open.id) : undefined, insp = open?.kind === 'inspectionRow' ? data?.inspections.find((x) => x.id === open.id) : undefined;
  return (
    <div className="fl-page">
      <Tools>
        {can?.report && <Button variant="primary" onClick={() => setOpen({ kind: 'production' })}>+ Production</Button>}{can?.quality && <Button onClick={() => setOpen({ kind: 'inspection' })}>+ Inspection</Button>}{can?.import && <Button onClick={() => setOpen({ kind: 'import' })}>Import</Button>}
        <span className="spacer" />
        <Tabs<Tab> value={tab} onChange={setTab} items={([['lines', 'Program'], ['sheet', 'Day entry'], ['machines', 'Machines'], ['plan', 'Machine plan'], ['jobs', 'New jobs', cut?.jobs.filter((j) => ['PLAN', 'REPORT', 'QTY'].includes(j.step)).length], ['entries', 'Entries'], ['quality', 'Quality'], ['report', 'Report']] as [Tab, string, number?][]).filter(([id]) => id !== 'sheet' || can?.report)} />
      </Tools>
      <FilterBar filter={filter} setFilter={setFilter} hint="Job, colour, fabric or lot" after={dated && desk.dates}>{dated && desk.pick}{bar}</FilterBar>
      <LoadError error={desk.error} retry={load} />
      {!data || !cut ? !desk.error && <SkeletonTable rows={8} /> : <>
        {tab === 'sheet' && can?.report && <KnitSheet rows={cut.lines} data={data} sheet={sheet} setSheet={setSheet} onSaved={(t) => { show(t); load(); }} />}
        {tab === 'lines' && <KnitProgram rows={cut.lines} wide={(x) => cutKnit(data, { ...filter, ...x }).lines} today={data.today} filter={filter} setFilter={setFilter} columns={LINE_COLS} quick={LINE_QUICK} onOpen={openLine} />}
        {tab === 'machines' && <KnitMachines data={data} cut={cut} onLine={(l) => openLine(l.id)} />}
        {tab === 'jobs' && <DataGrid storageKey="knit-jobs" exportName="knitting-jobs" rows={cut.jobs} columns={JOB_COLS} rowKey={(r) => r.id} quick={JOB_QUICK} emptyText="No jobs released to knitting" onRowClick={(row) => setOpen({ kind: 'job', id: row.id })} />}
        {tab === 'plan' && plan && <>
          <LoadError error={moveError} retry={() => setMoveError('')} />
          {plan.machines.length > 0 ? <MachineBoard plan={hit ? { ...plan, machines: plan.machines.filter((m) => cut.machines.some((x) => x.id === m.id)) } : plan} hit={hit} locked={!can?.plan} onMove={move} onOpen={(l) => openLine(l.lineId)} /> : <Card title="Machines">No machines yet</Card>}
          <Card title="Factory load today (tons)" action={(can?.incharge || can?.plan) && <Button size="sm" onClick={() => setOpen({ kind: 'machines' })}>Capacity</Button>}>
            <ResponsiveContainer width="100%" height={210}>
              <BarChart data={data.capacity} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="factory" tick={axis} tickLine={false} axisLine={false} /><YAxis tick={axis} tickLine={false} axisLine={false} /><Tooltip formatter={(v) => `${v} t`} /><Legend wrapperStyle={{ fontSize: 12 }} /><RBar {...FX_BAR} dataKey="bookedTons" name="Capacity" fill="#2563eb" maxBarSize={36} /><RBar {...FX_BAR} dataKey="loadedTons" name="Loaded" fill="#d97706" maxBarSize={36} /></BarChart>
            </ResponsiveContainer>
          </Card>
        </>}
        {tab === 'entries' && <DataGrid storageKey="knit-entries" exportName="knitting-entries" rows={cut.flow} columns={ENTRY_COLS} rowKey={(r) => r.id} emptyText="No entry in this period" onRowClick={(r) => setOpen({ kind: 'entry', id: r.id })} />}
        {tab === 'quality' && <Quality rows={cut.inspections} onOpen={(id) => setOpen({ kind: 'inspectionRow', id })} />}
        {tab === 'report' && <Report cut={cut} />}

        {open?.kind === 'production' && <ProductionPanel lines={data.lines.filter((l) => l.stage === 'ACTIVE' && (l.balanceKg > 0 || l.toDeliverKg > 0))} machines={machines} onClose={close} onDone={done} />}
        {open?.kind === 'inspection' && <InspectionPanel lines={data.lines.filter((l) => l.knittedKg > 0)} onClose={close} onDone={done} />}
        {job && <JobPanel key={job.id + job.step} job={job} loss={data.loss} can={data.can} machines={machines} onClose={close} onDone={done} />}
        {line && <LinePanel key={line.id} line={line} can={data.can} machines={machines} planned={plan?.lines.find((l) => l.lineId === line.id)} onClose={close} onDone={done} />}
        {open?.kind === 'machines' && <CapacityPanel machines={machines} capacity={data.capacity} loss={data.loss} can={data.can} onClose={close} onDone={done} />}
        {open?.kind === 'import' && <ImportPanel onClose={close} onDone={done} />}
        {entry && <CorrectPanel title={lineText(entry.line)} path={`/knitting/production/${entry.id}/reverse`} fixed={!can?.report || entryState(entry) !== 'SAVED'} note={entry.reason} onClose={close} onDone={done} rows={[['Date', fmtDate(entry.date)], ['Machine', entry.machineId || entry.line.factory], ['Knitted', `${kg(entry.knittedKg)} kg`], ['Rejected', `${kg(entry.rejectedKg)} kg`], ['Delivered', `${kg(entry.deliveredKg)} kg`], ['Entered by', entry.by], ['Status', statusText(ENTRY, entryState(entry))]]} />}
        {insp && <CorrectPanel title={insp.inspNo} path={`/knitting/quality/inspections/${insp.id}/void`} fixed={!can?.quality} onClose={close} onDone={done} rows={[['Job', `${insp.jobCode} · ${insp.colour}`], ['Date', fmtDate(insp.date)], ['Fabric', insp.fabric], ['Factory', insp.machine || insp.factory], ['Inspected', `${kg(insp.inspectedKg)} kg`], ['Defect', insp.defect], ['Defect kg', kg(insp.defectKg)], ['Rejected', `${kg(insp.rejectedKg)} kg`], ['Result', statusText(DECISION, insp.decision)], ['Remarks', insp.remarks]]} />}
      </>}
    </div>
  );
}

const axis = { fontSize: 11, fill: 'var(--nos-ink-3)' };
const LINE_COLS = [col('buyer', 'Buyer', 90), col('jobNo', 'Job', 150), statCol('status', 'Status', LINE), col('colour', 'Colour', 130), col('styleNo', 'Style', 120), col('fabric', 'Fabric', 160), col('gsm', 'GSM', 65), col('place', 'Machine', 120, placeOf), col('position', 'Queue', 75, (r) => (r.position === 'RUN' ? 'Running' : String(r.position || ''))), kgCol('reqKg', 'Required'), kgCol('knittedKg', 'Knitted'), kgCol('balanceKg', 'Balance'), kgCol('rejectedKg', 'Rejected', 90), kgCol('deliveredKg', 'Delivered'), kgCol('toDeliverKg', 'To deliver'), dateCol('start', 'Start'), dateCol('finish', 'Finish'), dateCol('taClose', 'T&A close'), dateCol('ccd', 'Shipment'), statCol('yarn', 'Yarn', YARN, 105, (r) => (r.balanceKg > 0 ? yarnState(r) : '')), col('yarnCount', 'Yarn count', 120, (r) => r.countCode || r.yarnCount || ''), col('yarnLot', 'Yarn lot', 90), col('programNo', 'Program', 90), col('merchandiser', 'Merchandiser', 130), col('delayReason', 'Delay reason', 140)];
const JOB_COLS = [col('buyer', 'Buyer', 110), col('jobNo', 'Job', 140), statCol('step', 'Next step', STEP, 145), col('styleNo', 'Style', 140), col('merchandiser', 'Merchandiser', 130), dateCol('approvedAt', 'Received'), kgCol('finishKg', 'Finish fabric', 115), kgCol('knitKg', 'To knit'), kgCol('knittedKg', 'Knitted'), dateCol('taClose', 'T&A close'), dateCol('ccd', 'Shipment')];
const ENTRY_COLS = [col('buyer', 'Buyer', 110, (r) => r.line.buyer), col('jobNo', 'Job', 150, (r) => r.line.jobNo), dateCol('date', 'Date'), col('place', 'Machine', 120, (r) => r.machineId || r.line.factory), col('colour', 'Colour', 130, (r) => r.line.colour), col('fabric', 'Fabric', 160, (r) => r.line.fabric), kgCol('knittedKg', 'Knitted'), kgCol('rejectedKg', 'Rejected'), kgCol('deliveredKg', 'Delivered'), col('by', 'Entered by', 130), statCol('state', 'Status', ENTRY, 110, entryState), col('reason', 'Reason', 180)];
const INSP_COLS = [col('buyer', 'Buyer', 110), col('jobCode', 'Job', 150), col('inspNo', 'No.', 110), dateCol('date', 'Date'), col('colour', 'Colour', 130), col('fabric', 'Fabric', 160), col('factory', 'Factory', 130), col('machine', 'Machine', 90), { key: 'rolls', header: 'Rolls', width: 75, numeric: true, value: (r: any) => r.rolls } as GridColumn<any>, kgCol('inspectedKg', 'Inspected'), col('defect', 'Defect', 150), kgCol('defectKg', 'Defect kg'), kgCol('rejectedKg', 'Rejected'), statCol('decision', 'Result', DECISION, 95), col('remarks', 'Remarks', 160)];

/** Without a button the list holds the open programs; Done is one click away. */
const LINE_QUICK: Quick<KnitRow>[] = [
  ...statusQuick<KnitRow>(LINE, (r) => r.status, ['LATE', 'ON_HOLD', 'NOT_STARTED', 'RUNNING']),
  { key: 'store', label: 'To deliver to store', tone: 'amber', test: (r) => r.toDeliverKg > 0 },
  ...statusQuick<KnitRow>(LINE, (r) => r.status, ['DONE']),
];
const JOB_QUICK = statusQuick<JobRow>(STEP, (r) => r.step, ['PLAN', 'REPORT', 'QTY', 'ACTIVE', 'DONE']);
const INSP_QUICK: Quick<Inspection>[] = [{ key: 'reject', label: 'Rejected', tone: 'red', test: (r) => r.rejectedKg > 0 }, { key: 'hold', label: 'On hold', tone: 'amber', test: (r) => r.decision === 'HOLD' }, { key: 'defect', label: 'With a defect', tone: 'amber', test: (r) => r.defectKg > 0 }];
function Quality({ rows, onOpen }: { rows: Inspection[]; onOpen: (id: string) => void }) {
  const x = useCross<Inspection>(INSP_QUICK, { defect: { of: (r) => r.defect }, factory: { of: (r) => r.factory } }), seen = x.rows(rows, 'cards');
  const checked = sum(seen, (r) => r.inspectedKg), share = (f: (r: Inspection) => number) => (checked ? `${((sum(seen, f) / checked) * 100).toFixed(1)}%` : '—'), defects = [...group(x.rows(rows, 'defect').filter((r) => r.defect !== 'No defect'), (r) => r.defect)].map(([name, l]) => ({ name, kg: sum(l, (r) => r.defectKg) })).sort((a, b) => b.kg - a.kg).slice(0, 8);
  const factories = [...group(x.rows(rows, 'factory'), (r) => r.factory)].map(([name, l]) => ({ name, rejected: sum(l, (r) => r.rejectedKg), hold: sum(l, (r) => (r.decision === 'HOLD' ? r.inspectedKg : 0)) })).slice(0, 8);
  return <>
    <Kpis {...x.cards} items={[{ label: 'Inspected', value: checked, unit: `kg · ${kg(seen.length)} inspections`, tone: 'blue' }, { label: 'Rejected', value: share((r) => r.rejectedKg), unit: `${kg(sum(seen, (r) => r.rejectedKg))} kg`, tone: 'red', pick: 'reject' }, { label: 'On hold', value: share((r) => (r.decision === 'HOLD' ? r.inspectedKg : 0)), tone: 'amber', pick: 'hold' }, { label: 'Defects', value: sum(seen, (r) => r.defectKg), unit: 'kg', tone: 'amber', pick: 'defect' }]} />
    {rows.length > 0 && <div className="ct-charts"><KgChart title="Defects (kg)" rows={defects} x="name" bars={[['kg', 'Defect', '#dc2626']]} {...x.chart('defect')} /><KgChart title="By factory (kg)" rows={factories} x="name" bars={[['rejected', 'Rejected', '#dc2626'], ['hold', 'On hold', '#d97706']]} {...x.chart('factory')} /></div>}
    <DataGrid storageKey="knit-quality" exportName="knitting-inspections" {...x.table(rows)} columns={INSP_COLS} rowKey={(r) => r.id} emptyText="No inspection in this period" onRowClick={(r) => onOpen(r.id)} />
  </>;
}
const BY: [KnitBy, string][] = [['date', 'Day'], ['place', 'Machine'], ['job', 'Job'], ['buyer', 'Buyer'], ['fabric', 'Fabric']];
type Made = KnitCut['flow'][number] | Inspection;
const MADE_QUICK: Quick<Made>[] = ([['knitted', 'Knitted', (r) => 'knittedKg' in r && r.knittedKg > 0], ['delivered', 'Delivered', (r) => 'deliveredKg' in r && r.deliveredKg > 0], ['rejected', 'Rejected', (r) => r.rejectedKg > 0], ['inspected', 'Inspected', (r) => 'inspectedKg' in r]] as [string, string, (r: Made) => boolean][]).map(([key, label, test]) => ({ key, label, tone: null, card: true, test }));
function Report({ cut }: { cut: KnitCut }) {
  const [by, setBy] = useScreenState<KnitBy>('KnittingWorkspace.Report.by', 'date'), at = useMemo(() => new Map(cut.lines.map((l) => [l.id, l])), [cut]), x = useCross<Made>(MADE_QUICK, Object.fromEntries(BY.map(([k]) => [k, { of: (r: Made) => { const l = at.get(r.lineId); return l ? knitKey(l, r.date, 'machine' in r ? r.machine : r.machineId, k) : ''; }, name: (id: string) => (k === 'date' ? fmtDate(id) : id === 'none' ? '—' : id) }])));
  const of = (k: KnitBy, skip: string = k) => knitReport({ lines: cut.lines, flow: x.rows(cut.flow, skip), inspections: x.rows(cut.inspections, skip) }, k), list = of(by), days = of('date').reverse(), buyers = of('buyer').filter((r, i) => i < 12 || r.id === x.chart('buyer').picked), seen = of('date', 'cards'), all = (f: (r: KnitReport) => number) => sum(seen, f), knitted = all((r) => r.knitted);
  const columns = [by === 'date' ? dateCol('date', 'Date') : col('name', BY.find(([k]) => k === by)![1], 170), kgCol('knitted', 'Knitted'), kgCol('rejected', 'Rejected'), { key: 'rejectPct', header: 'Reject %', width: 90, align: 'right', value: (r: KnitReport) => (r.rejectPct === null ? '' : showPct(r.rejectPct)) } as GridColumn<any>, kgCol('delivered', 'Delivered'), kgCol('inspected', 'Inspected'), kgCol('qcReject', 'QC rejected', 110)];
  return <>
    <Kpis {...x.cards} items={[{ label: 'Knitted', value: knitted, unit: 'kg', tone: 'blue', pick: 'knitted' }, { label: 'Delivered', value: all((r) => r.delivered), unit: 'kg', tone: 'green', pick: 'delivered' }, { label: 'Rejected', value: knitted ? showPct((all((r) => r.rejected) / knitted) * 100) : '—', unit: `${kg(all((r) => r.rejected))} kg`, tone: 'red', pick: 'rejected' }, { label: 'Inspected', value: all((r) => r.inspected), unit: 'kg', tone: 'amber', pick: 'inspected' }]} />
    {days.length > 0 && <div className="ct-charts"><KgChart title="By day (kg)" rows={days} x="date" name={(v) => fmtDay(v)} bars={[['knitted', 'Knitted', '#2563eb'], ['delivered', 'Delivered', '#16a34a']]} {...x.chart('date')} /><KgChart title="By buyer (kg)" rows={buyers} x="id" bars={[['knitted', 'Knitted', '#2563eb'], ['delivered', 'Delivered', '#16a34a']]} {...x.chart('buyer')} /></div>}
    <Tools><Tabs<KnitBy> value={by} onChange={setBy} items={BY} /></Tools>
    <DataGrid key={by} storageKey={`knit-report-${by}`} exportName={`knitting-by-${by}`} rows={list} columns={columns} rowKey={(r) => r.id} chips={x.chips} selectedRowKey={x.chart(by).picked || undefined} onRowClick={(r) => x.chart(by).onPick(r.id)} emptyText="Nothing in this period" />
  </>;
}

type P = { onClose: () => void; onDone: (text: string) => Promise<void> };
type Can = KnitData['can'];
const lineText = (r: Row) => `${jobWithBuyer(r.jobNo, r.buyer)} · ${r.colour}`;
const machineOptions = (ms: Row[]) => ms.filter((m) => m.active !== false).map((m) => [m.id, `${m.id} · ${m.dia} · ${kg(m.capKgDay)} kg/day`] as [string, string]);

function ProductionPanel({ lines, machines, onClose, onDone }: P & { lines: KnitRow[]; machines: Machine[] }) {
  const [l, setL] = useState<KnitRow | null>(null), [ref] = useState(newId);
  const [f, setF] = useState({ date: todayDhaka(), machineId: '', knittedKg: '', deliveredKg: '', rejectedKg: '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <SidePanel title="Knitting production" onClose={onClose} disabled={!l} onSave={async () => { await post('/knitting/production/sheet', { date: f.date, clientRef: ref, rows: [{ lineId: l!.id, machineId: f.machineId || undefined, knittedKg: N(f.knittedKg), deliveredKg: N(f.deliveredKg), rejectedKg: N(f.rejectedKg) }] }); return onDone(`${lineText(l!)}: saved`); }}>
      <LinePicker rows={lines} value={l} onPick={(r) => { setL(r); if (r) set('machineId')(r.machineId || ''); }} id={(r) => r.id} text={lineText} sub={(r) => `${r.fabric} · ${kg(r.balanceKg)} kg to knit`} />
      {l && <>
        <Facts rows={[['Required', `${kg(l.reqKg)} kg`], ['Knitted', `${kg(l.knittedKg)} kg`], ['Balance', `${kg(l.balanceKg)} kg`], ['To deliver', `${kg(l.toDeliverKg)} kg`]]} />
        <Field label="Date"><Text type="date" required max={todayDhaka()} value={f.date} onText={set('date')} /></Field>
        {l.mode === 'IN_HOUSE' && <Field label="Machine"><Pick value={f.machineId} onText={set('machineId')} empty="Select" options={machineOptions(machines)} /></Field>}
        <Field label="Knitted (kg)"><Num value={f.knittedKg} onText={set('knittedKg')} /></Field>
        <Field label="Rejected (kg)"><Num value={f.rejectedKg} onText={set('rejectedKg')} /></Field>
        <Field label="Delivered to store (kg)"><Num value={f.deliveredKg} onText={set('deliveredKg')} /></Field>
      </>}
    </SidePanel>
  );
}

function InspectionPanel({ lines, onClose, onDone }: P & { lines: Row[] }) {
  const [l, setL] = useState<Row | null>(null);
  const defects = useList('KNIT_DEFECT');
  const [f, setF] = useState({ date: todayDhaka(), machine: '', rolls: '', inspectedKg: '', defect: 'No defect', defectKg: '', rejectedKg: '', decision: 'PASS', remarks: '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <SidePanel title="Greige inspection" onClose={onClose} disabled={!l} onSave={async () => { const r = await post('/knitting/quality/inspections', { lineId: l!.id, date: f.date, machine: f.machine || undefined, rolls: f.rolls ? N(f.rolls) : undefined, inspectedKg: N(f.inspectedKg), defect: f.defect, defectKg: f.defect === 'No defect' ? 0 : N(f.defectKg), rejectedKg: N(f.rejectedKg), decision: f.decision, remarks: f.remarks || undefined }); return onDone(`Inspection ${r.inspNo} saved`); }}>
      <LinePicker rows={lines} value={l} onPick={(r) => { setL(r); if (r) set('machine')(r.machineId || ''); }} id={(r) => r.id} text={lineText} sub={(r) => `${r.fabric} · ${kg(r.knittedKg)} kg knitted`} />
      {l && <>
        <Field label="Date"><Text type="date" required max={todayDhaka()} value={f.date} onText={set('date')} /></Field>
        <Field label="Machine"><Text value={f.machine} onText={set('machine')} /></Field>
        <Field label="Rolls"><Num step={1} value={f.rolls} onText={set('rolls')} /></Field>
        <Field label="Inspected (kg)"><Num required value={f.inspectedKg} onText={set('inspectedKg')} /></Field>
        <Field label="Main defect" wide><Pick value={f.defect} onText={set('defect')} options={defects} /></Field>
        {f.defect !== 'No defect' && <Field label="Defect (kg)"><Num required value={f.defectKg} onText={set('defectKg')} /></Field>}
        <Field label="Rejected (kg)"><Num value={f.rejectedKg} onText={set('rejectedKg')} /></Field>
        <Field label="Result"><Pick value={f.decision} onText={set('decision')} options={[['PASS', 'Pass'], ['HOLD', 'Hold'], ['REJECT', 'Reject']]} /></Field>
        <Field label="Remarks" wide><Text value={f.remarks} onText={set('remarks')} /></Field>
      </>}
    </SidePanel>
  );
}

/** The next step of a released job: machine or outside factory, then yarn details, then the knitting quantity. */
function JobPanel({ job, loss, can, machines, onClose, onDone }: P & { job: JobRow; loss: KnitData['loss']; can: Can; machines: Machine[] }) {
  const stage: string = job.step;
  const rows: Row[] = stage === 'PLAN' ? job.lines.map((l, i) => ({ ...l, id: String(i) })) : stage === 'ACTIVE' || stage === 'DONE' ? job.own : job.own.filter((l) => l.stage === stage);
  const [v, setV] = useState<Record<string, Row>>(() => Object.fromEntries(rows.map((r) => [r.id, stage === 'PLAN' ? { place: '' } : stage === 'REPORT' ? { yarnCount: r.yarnCount || '', brand: r.brand || '', yarnLot: r.yarnLot || '', programNo: r.programNo || '' } : { finalKg: String(Math.round(N(r.orderKg))) }])));
  const set = (id: string, k: string) => (x: string) => setV((o) => ({ ...o, [id]: { ...o[id], [k]: x } }));
  const save = async () => {
    if (stage === 'PLAN') { await post(`/knitting/jobs/${job.id}/plan`, { lines: rows.map((_, i) => { const p = v[String(i)].place; return p === 'OUT' ? { index: i, mode: 'OUTSOURCE' } : { index: i, mode: 'IN_HOUSE', machineId: p }; }) }); return onDone(`${job.jobNo} planned`); }
    if (stage === 'REPORT') { for (const r of rows) await post(`/knitting/lines/${r.id}/report`, v[r.id], 'PUT'); await post(`/knitting/jobs/${job.id}/report-complete`); return onDone(`${job.jobNo}: yarn details saved`); }
    await post(`/knitting/jobs/${job.id}/approve-qty`, { lines: rows.map((r) => ({ lineId: r.id, finalKg: N(v[r.id].finalKg) })) }); return onDone(`${job.jobNo}: quantity approved`);
  };
  const act = stage === 'PLAN' ? can.plan : stage === 'REPORT' ? can.report : stage === 'QTY' && can.incharge, losses = jobLoss(job.lines, Object.fromEntries(loss.map((x) => [x.fabricType, x.lossPct]))), lossOf = (r: Row) => losses[job.lines.findIndex((l) => l.colour === r.colour && l.fabric === r.fabric && (l.part || '') === (r.part || ''))];
  return (
    <SidePanel title={`${jobWithBuyer(job.jobNo, job.buyer)} · ${STEP[stage][0]}`} onClose={onClose} onSave={act ? save : undefined} saveLabel={stage === 'QTY' ? 'Approve' : 'Save'}>
      <Facts rows={[['Buyer', job.buyer], ['Style', job.styleNo], ['Merchandiser', job.merchandiser], ['Shipment', job.ccd && fmtDate(job.ccd)], ['Finish fabric', `${kg(job.finishKg)} kg`], ['T&A close', job.taClose && fmtDate(job.taClose)]]} />
      {rows.map((r) => <React.Fragment key={r.id}>
        <h3 className="fb-h fl-wide">{r.colour}{r.part ? ` · ${r.part}` : ''} · {r.fabric} · {kg(r.finishKg)} kg</h3>
        {act && stage === 'PLAN' && <Field label="Machine" wide><Pick required value={v[r.id].place} onText={set(r.id, 'place')} empty="Select" options={[['OUT', 'Outside factory'], ...machineOptions(machines)]} /></Field>}
        {act && stage === 'REPORT' && <><Field label="Yarn count"><Text required value={v[r.id].yarnCount} onText={set(r.id, 'yarnCount')} /></Field><Field label="Yarn brand"><Text required value={v[r.id].brand} onText={set(r.id, 'brand')} /></Field><Field label="Yarn lot"><Text required value={v[r.id].yarnLot} onText={set(r.id, 'yarnLot')} /></Field><Field label="Program no."><Text value={v[r.id].programNo} onText={set(r.id, 'programNo')} /></Field></>}
        {act && stage === 'QTY' && <><Field label="Knitting quantity (kg)"><Num required value={v[r.id].finalKg} onText={set(r.id, 'finalKg')} /></Field><div className="fl-f">Over finish fabric<b style={{ fontSize: 15, padding: '8px 0' }}>{N(r.finishKg) ? `${((N(v[r.id].finalKg) / N(r.finishKg) - 1) * 100).toFixed(1)}%` : '—'}</b></div>{lossOf(r) && <div className="fl-f fl-wide">Process loss {lossOf(r).pct}%<small>{lossOf(r).parts.map((p) => `${p.name} ${p.pct}%`).join(' · ')}{lossOf(r).assumed.length ? ` · assumed: ${lossOf(r).assumed.join(', ')}` : ''}</small></div>}</>}
        {!act && r.factory && <Facts rows={[['Factory', r.factory], ['Machine', r.machineId], ['Required', `${kg(r.reqKg)} kg`], ['Balance', `${kg(r.balanceKg)} kg`]]} />}
      </React.Fragment>)}
    </SidePanel>
  );
}

function LinePanel({ line, can, machines, planned, onClose, onDone }: P & { line: KnitRow; can: Can; machines: Machine[]; planned?: PlanLine }) {
  const outside = line.mode === 'OUTSOURCE';
  const [mc, setMc] = useState(line.machineId || ''); const [from, setFrom] = useState('');
  const [hold, setHold] = useState(''); const [reason, setReason] = useState(line.delayReason || ''), delays = useList('KNIT_DELAY', [line.delayReason]); const [note, setNote] = useState('');
  const [o, setO] = useState({ factory: line.outside?.factory || '', programNo: line.outside?.programNo || '', startDate: line.outside?.startDate || '', endDate: line.outside?.endDate || '' });
  const save = async () => {
    const said: string[] = [];
    if (outside && JSON.stringify(o) !== JSON.stringify({ factory: line.outside?.factory || '', programNo: line.outside?.programNo || '', startDate: line.outside?.startDate || '', endDate: line.outside?.endDate || '' })) { await post(`/knitting/lines/${line.id}/outside`, { ...o, programNo: o.programNo || undefined }, 'PUT'); said.push('factory saved'); }
    if (planned?.hold && mc) { await post(`/knitting/lines/${line.id}/release`, { machineId: mc }); said.push('back in the plan'); }
    else if (planned && !planned.hold && (mc !== line.machineId || from)) { await post('/knitting/plan/move', { lineId: line.id, machineId: mc, date: from || undefined }); said.push('plan changed'); }
    if (planned && !planned.hold && hold.trim()) { await post(`/knitting/lines/${line.id}/hold`, { reason: hold.trim() }); said.push('on hold'); }
    if (reason && (reason !== line.delayReason || note.trim())) { await post(`/knitting/lines/${line.id}/remarks`, { dept: 'Knitting', type: 'DELAY_REASON', reason, text: note.trim() || undefined }); said.push('delay reason saved'); }
    else if (note.trim()) { await post(`/knitting/lines/${line.id}/remarks`, { dept: 'Knitting', type: 'NOTE', text: note.trim() }); said.push('remark saved'); }
    if (!said.length) throw new Error('Nothing changed');
    return onDone(`${lineText(line)}: ${said.join(', ')}`);
  };
  return (
    <SidePanel title={lineText(line)} onClose={onClose} onSave={save} saveLabel={planned?.hold ? 'Release' : 'Save'}>
      <Facts rows={[['Buyer', line.buyer], ['Style', line.styleNo], ['Merchandiser', line.merchandiser], ['Shipment', line.ccd && fmtDate(line.ccd)], ['Fabric', line.fabric], ['GSM', line.gsm], ['Finish width', line.finishWidth], ['Stitch length', line.stitchLength], ['Required', `${kg(line.reqKg)} kg`], ['Knitted', `${kg(line.knittedKg)} kg`], ['Balance', `${kg(line.balanceKg)} kg`], ['Delivered', `${kg(line.deliveredKg)} kg`], ['Rejected', line.rejectedKg ? `${kg(line.rejectedKg)} kg` : ''], ['Yarn', line.countCode || line.yarnCount], ['Yarn lot', line.yarnLot], ['Yarn issued', line.yarnIssuedKg ? `${kg(line.yarnIssuedKg)} kg` : ''], ['Program', line.programNo], ['Start', line.start && fmtDate(line.start)], ['Finish', line.finish && fmtDate(line.finish)], ['T&A close', line.taClose && fmtDate(line.taClose)], ['Note', line.remarks]]} />
      {outside && can.incharge && <><h3 className="fb-h fl-wide">Outside factory</h3>
        <Field label="Factory"><Choice list="SUPPLIER_KNITTING" required maxLength={60} value={o.factory} onText={(factory) => setO({ ...o, factory })} /></Field><Field label="Program no."><Text value={o.programNo} onText={(programNo) => setO({ ...o, programNo })} /></Field>
        <Field label="Start"><Text type="date" required value={o.startDate} onText={(startDate) => setO({ ...o, startDate })} /></Field><Field label="End"><Text type="date" required min={o.startDate} value={o.endDate} onText={(endDate) => setO({ ...o, endDate })} /></Field></>}
      {planned && can.plan && <>
        <Field label="Machine"><Pick value={mc} onText={setMc} options={machineOptions(machines)} /></Field>
        {!planned.hold && <><Field label="Start on"><Text type="date" min={todayDhaka()} value={from} onText={setFrom} /></Field><Field label="Hold, reason" wide><Text maxLength={60} value={hold} onText={setHold} /></Field></>}
      </>}
      <Field label="Delay reason"><Pick value={reason} onText={setReason} empty="None" options={delays} /></Field>
      <Field label="Remarks"><Text maxLength={500} value={note} onText={setNote} /></Field>
    </SidePanel>
  );
}

const LOSS_GRID = 'minmax(0, 1fr) repeat(3, 64px)';
function CapacityPanel({ machines, capacity, loss, can, onClose, onDone }: P & { machines: Machine[]; capacity: Row[]; loss: KnitData['loss']; can: Can }) {
  const [ls, setLs] = useState(() => loss.map((x) => ({ ...x, lossPct: String(x.lossPct) })));
  const [ms, setMs] = useState(() => [...machines.map((m) => ({ id: m.id, dia: m.dia, capKgDay: String(N(m.capKgDay)), active: m.active !== false })), { id: '', dia: '', capKgDay: '', active: true }]);
  const [fs, setFs] = useState(() => [...capacity.slice(1).map((c) => ({ factory: c.factory, tons: String(c.bookedTons) })), { factory: '', tons: '' }]);
  const lossBox = (key: string, name: string) => <Num key={key} aria-label={`${name} loss`} min={-20} readOnly={!can.incharge} value={ls.find((x) => x.fabricType === key)?.lossPct ?? ''} onText={(lossPct) => setLs((o) => o.map((r) => (r.fabricType === key ? { ...r, lossPct } : r)))} />;
  const editM = (i: number, p: Partial<(typeof ms)[number]>) => setMs((x) => x.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const editF = (i: number, p: Partial<(typeof fs)[number]>) => setFs((x) => x.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <SidePanel title="Knitting capacity" onClose={onClose} onSave={async () => {
      const changed = ms.filter((m) => { const w = machines.find((x) => x.id === m.id); return m.id.trim() && (!w || w.dia !== m.dia || N(w.capKgDay) !== N(m.capKgDay) || (w.active !== false) !== m.active); }).map((m) => ({ id: m.id.trim(), dia: m.dia, capKgDay: N(m.capKgDay), active: m.active }));
      if (changed.length) await post('/knitting/machines', { machines: changed }, 'PUT');
      for (const f of fs) if (f.factory.trim() && N(f.tons) !== N(capacity.find((c) => c.factory === f.factory)?.bookedTons)) await post('/knitting/factory-bookings', { factory: f.factory.trim(), tonsPerDay: N(f.tons) }, 'PUT');
      const rules = ls.filter((x) => N(x.lossPct) !== loss.find((y) => y.fabricType === x.fabricType)?.lossPct).map((x) => ({ fabricType: x.fabricType, lossPct: N(x.lossPct) })); if (rules.length) await post('/knitting/loss-rules', { rules }, 'PUT');
      return onDone('Capacity saved');
    }}>
      <h3 className="fb-h fl-wide">Machines</h3>
      <div className="fb-lines fl-wide">{ms.map((m, i) => <div key={i} style={{ gridTemplateColumns: '80px 1fr 90px 28px' }}><Text aria-label="Machine" placeholder="No." value={m.id} readOnly={i < machines.length || !can.import} onText={(id) => editM(i, { id })} /><Text aria-label="Dia x gauge" placeholder="Dia x gauge" readOnly={!can.import} value={m.dia} onText={(dia) => editM(i, { dia })} /><Num aria-label="Kg per day" placeholder="Kg/day" readOnly={!can.import} value={m.capKgDay} onText={(capKgDay) => editM(i, { capKgDay })} /><input type="checkbox" aria-label="Active" disabled={!can.import} checked={m.active} onChange={(e) => editM(i, { active: e.target.checked })} /></div>)}</div>
      <h3 className="fb-h fl-wide">Outside factories (tons per day)</h3>
      <div className="fb-lines fl-wide">{fs.map((f, i) => <div key={i} style={{ gridTemplateColumns: '1fr 110px' }}><Choice list="SUPPLIER_KNITTING" cell aria-label="Factory" placeholder="Factory" value={f.factory} onText={(factory) => editF(i, { factory })} /><Num aria-label="Tons per day" value={f.tons} onText={(tons) => editF(i, { tons })} /></div>)}</div>
      <h3 className="fb-h fl-wide">Process loss (%)</h3>
      <div className="fb-lines fl-wide"><div style={{ gridTemplateColumns: LOSS_GRID, alignItems: 'center' }}><span>Fabric</span><span>White</span><span>Average</span><span>Black</span></div>
        {LOSS_ROWS.map((r) => <div key={r.key} style={{ gridTemplateColumns: LOSS_GRID, alignItems: 'center' }}><span>{r.name}</span>{r.pct.map((_, i) => lossBox(lossKey(r.key, i), `${r.name}${r.pct.length > 1 ? ` ${['white', 'average', 'black'][i]}` : ''}`))}</div>)}
        {LOSS_EXTRAS.map((x) => <div key={x.key} style={{ gridTemplateColumns: LOSS_GRID, alignItems: 'center' }}><span>{x.name}, added</span>{lossBox(x.key, x.name)}</div>)}</div>
    </SidePanel>
  );
}

function ImportPanel({ onClose, onDone }: P) {
  const [book, setBook] = useState<Awaited<ReturnType<typeof readKnitBook>> | null>(null); const [bad, setBad] = useState('');
  const asked = useRef(0), [name, setName] = useState('');
  const pick = async (file?: File) => { const n = ++asked.current; setBook(null); setBad(''); setName(file?.name || ''); if (!file) return; try { const b = await readKnitBook(file); if (n === asked.current) setBook(b); } catch (e: any) { if (n === asked.current) setBad(e.message); } };
  return (
    <SidePanel title="Import knitting program" onClose={onClose} disabled={!book} saveLabel={book ? `Save ${kg(book.program.length)} lines` : 'Save'} extra={<Button type="button" onClick={knitTemplate}>Blank sheet</Button>} onSave={async () => { const r = await post('/knitting/import', { machines: book!.machines, program: book!.program, file: name }); return onDone(`${kg(r.added)} new, ${kg(r.lines - r.added)} updated, ${kg(r.held)} on hold${r.missing ? `. ${kg(r.missing)} open lines are not in the file` : ''}`); }}>
      <Field label="File" wide><input className="fl-input" type="file" accept=".xlsx,.xls" onChange={(e) => pick(e.target.files?.[0])} /></Field>
      {bad && <div className="fl-wide" style={{ color: 'var(--nos-balance)', fontSize: 13 }}>{bad}</div>}
      {book && <Facts rows={[['Machines', kg(book.machines.length)], ['Program lines', kg(book.program.length)], ['Order', `${kg(book.program.reduce((s, p) => s + p.order, 0))} kg`], ['Knitted', `${kg(book.program.reduce((s, p) => s + p.prod, 0))} kg`], ['Kg per day assumed for', book.assumed.join(', ')]]} />}
    </SidePanel>
  );
}
