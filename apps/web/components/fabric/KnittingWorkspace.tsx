'use client';
import React, { useMemo, useRef, useState } from 'react';
import { Bar as RBar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtDate } from '../../lib/format';
import { FX_BAR, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Button, Card, DataGrid, GridColumn, ToastProvider, useToast } from '../ui';
import { Tools, day, Facts, Field, kg, Kpis, LinePicker, LoadError, N, Num, Pick, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, useLists } from './kit';
import { knitTemplate, readKnitBook } from './knit-import';
import MachineBoard, { Plan, PlanLine } from './MachineBoard';

type Row = Record<string, any>;
const LINE: StatusMap = { NOT_STARTED: ['Not started', null], RUNNING: ['Running', 'blue'], LATE: ['Late', 'red'], ON_HOLD: ['On hold', 'amber'], DONE: ['Done', 'green'] };
const STEP: StatusMap = { PLAN: ['Choose machine', 'red'], REPORT: ['Yarn details', 'amber'], QTY: ['Approve quantity', 'amber'], ACTIVE: ['In production', 'blue'], DONE: ['Done', 'green'] };
const DECISION: StatusMap = { PASS: ['Pass', 'green'], HOLD: ['Hold', 'amber'], REJECT: ['Reject', 'red'] };
const DEFECTS = ['No defect', 'Hole', 'Needle line', 'Lycra out / drop', 'Oil spot', 'Thick & thin / slub', 'Barre / patta', 'Dia variation', 'GSM variation', 'Contamination / fly', 'Drop stitch', 'Yarn mixing'];
const DELAYS = ['Yarn not in store', 'Yarn quality', 'Machine breakdown', 'Machine not free', 'Approval pending', 'Power failure', 'Manpower', 'Other'];
type Open = { kind: 'production' | 'inspection' | 'import' | 'machines' } | { kind: 'job' | 'line'; row: Row };
type Tab = 'lines' | 'plan' | 'jobs' | 'quality';

export default function KnittingWorkspace() { return <Shell title="Knitting"><ToastProvider><Workspace /></ToastProvider></Shell>; }

function Workspace() {
  const { show } = useToast();
  const { data, ready, error, load } = useLists({ lines: '/knitting/lines', plan: '/knitting/plan', jobs: '/knitting/jobs', capacity: '/knitting/capacity', inspections: '/knitting/quality/inspections', quality: '/knitting/quality/summary', machines: '/knitting/machines' });
  const [tab, setTab] = useState<Tab>('lines');
  const [open, setOpen] = useState<Open | null>(null);
  const [moveError, setMoveError] = useState('');
  const lines: Row[] = data.lines || [], machines: Row[] = data.machines || [], inspections: Row[] = data.inspections || [], capacity: Row[] = data.capacity || [];
  const plan: Plan | undefined = data.plan;
  const sum = (rows: Row[], k: string) => rows.reduce((s, r) => s + N(r[k]), 0);
  const jobs: Row[] = useMemo(() => (data.jobs || []).map((j: Row) => {
    const own = lines.filter((l) => l.jobId === j.id);
    const stage = j.status === 'PENDING_PLANNING' ? 'PLAN' : own.some((l) => l.stage === 'REPORT') ? 'REPORT' : own.some((l) => l.stage === 'QTY') ? 'QTY' : own.length && own.every((l) => l.status === 'DONE') ? 'DONE' : 'ACTIVE';
    return { ...j, own, stage, finishKg: sum(j.lines, 'finishKg'), knitKg: sum(own, 'knitReqKg'), knitted: sum(own, 'knittedKg') };
  }), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const todo = jobs.filter((j) => ['PLAN', 'REPORT', 'QTY'].includes(j.stage)).length;
  const done = (text: string) => { show(text); setOpen(null); return load(); };
  const loading = !ready && !error;
  const openLines = lines.filter((l) => l.status !== 'DONE');
  const own = capacity.find((c) => c.factory === 'NFL (in-house)');

  const num = (key: string, header: string, width = 105): GridColumn<Row> => ({ key, header, width, numeric: true, total: true, unit: 'kg', value: (r) => Math.round(N(r[key])) });
  const text = (key: string, header: string, width = 120): GridColumn<Row> => ({ key, header, width, value: (r) => r[key] || '' });
  const date = (key: string, header: string): GridColumn<Row> => ({ key, header, width: 90, value: (r) => (r[key] ? fmtDate(day(r[key])) : '') });
  const stat = (key: string, header: string, map: StatusMap, width = 115): GridColumn<Row> => ({ key, header, width, value: (r) => statusText(map, r[key]), render: (r) => <Status map={map} value={r[key]} /> });
  const lineCols: GridColumn<Row>[] = [text('jobCode', 'Job', 130), text('buyerCode', 'Buyer', 90), text('colour', 'Colour', 140), text('fabric', 'Fabric', 170), text('gsm', 'GSM', 65), text('factory', 'Factory', 130), text('machineId', 'Machine', 90), num('knitReqKg', 'Required'), num('knittedKg', 'Knitted'), num('balanceKg', 'Balance'), num('deliveredKg', 'Delivered'), num('deliveryBalanceKg', 'To deliver'), num('rejectedKg', 'Rejected', 90), date('start', 'Start'), date('finish', 'Finish'), date('taClose', 'T&A close'), stat('status', 'Status', LINE), text('delayReason', 'Delay reason', 140)];
  const jobCols: GridColumn<Row>[] = [text('jobCode', 'Job', 140), text('buyer', 'Buyer', 140), text('style', 'Style', 140), text('merchandiser', 'Merchandiser', 130), date('approvedAt', 'Received'), num('finishKg', 'Finish fabric', 115), num('knitKg', 'To knit'), num('knitted', 'Knitted'), date('taClose', 'T&A close'), date('shipDate', 'Shipment'), stat('stage', 'Next step', STEP, 145)];
  const inspCols: GridColumn<Row>[] = [text('inspNo', 'No.', 110), date('date', 'Date'), text('jobCode', 'Job', 130), text('colour', 'Colour', 130), text('fabric', 'Fabric', 160), text('factory', 'Factory', 130), text('machine', 'Machine', 90), { key: 'rolls', header: 'Rolls', width: 75, numeric: true, value: (r) => r.rolls }, num('inspectedKg', 'Inspected'), text('defect', 'Defect', 150), num('defectKg', 'Defect kg'), num('rejectedKg', 'Rejected'), stat('decision', 'Result', DECISION, 95), text('remarks', 'Remarks', 160)];
  const axis = { fontSize: 11, fill: 'var(--nos-ink-3)' };
  const held = (plan?.lines || []).filter((l) => l.hold);
  const defects = Object.entries((data.quality?.byDefect || {}) as Record<string, number>).map(([name, v]) => ({ name, kg: v })).sort((a, b) => b.kg - a.kg).slice(0, 8);
  const openLine = (id: string) => { const row = lines.find((l) => l.id === id); if (row) setOpen({ kind: 'line', row }); };

  async function move(lineId: string, machineId: string, d: string) {
    setMoveError('');
    try { const r = await post('/knitting/plan/move', { lineId, machineId, date: d }); show(r.diaMatch ? 'Plan changed' : 'Plan changed. The machine diameter is different from the order'); await load(); } catch (e: any) { setMoveError(e.message); }
  }

  return (
    <div className="fl-page">
      <Tools>
        <Button variant="primary" onClick={() => setOpen({ kind: 'production' })}>+ Production</Button><Button onClick={() => setOpen({ kind: 'inspection' })}>+ Inspection</Button><Button onClick={() => setOpen({ kind: 'import' })}>Import</Button>
        <span className="spacer" />
        <Tabs<Tab> value={tab} onChange={setTab} items={[['lines', 'Program'], ['plan', 'Machine plan'], ['jobs', 'New jobs', todo], ['quality', 'Quality']]} />
      </Tools>
      <LoadError error={error} retry={load} />
      <Kpis items={[
        { label: 'To knit', value: sum(openLines, 'balanceKg'), unit: 'kg', tone: 'red' }, { label: 'Knitted', value: sum(lines, 'knittedKg'), unit: 'kg', tone: 'green' }, { label: 'To deliver to store', value: sum(lines, 'deliveryBalanceKg'), unit: 'kg', tone: 'amber' },
        { label: 'Late lines', value: lines.filter((l) => l.status === 'LATE').length, tone: 'red' }, { label: 'In-house load today', value: own?.bookedTons ? `${Math.round((own.loadedTons / own.bookedTons) * 100)}%` : '—', tone: 'blue' }, { label: 'Rejection', value: data.quality?.inspections ? `${N(data.quality.rejectionPct).toFixed(1)}%` : '—', tone: 'amber' }]} />
      {tab === 'lines' && <DataGrid storageKey="knit-lines" exportName="knitting-program" rows={lines} columns={lineCols} rowKey={(r) => r.id} loading={loading} emptyText="No knitting program yet" onRowClick={(row) => setOpen({ kind: 'line', row })} />}
      {tab === 'jobs' && <DataGrid storageKey="knit-jobs" exportName="knitting-jobs" rows={jobs} columns={jobCols} rowKey={(r) => r.id} loading={loading} emptyText="No jobs released to knitting" onRowClick={(row) => setOpen({ kind: 'job', row })} />}
      {tab === 'plan' && plan && <>
        <LoadError error={moveError} retry={() => setMoveError('')} />
        {plan.machines.length > 0 ? <MachineBoard plan={plan} onMove={move} onOpen={(l) => openLine(l.lineId)} /> : <Card title="Machines">No machines yet</Card>}
        <div className="fl-charts">
          <Card title="Factory load today (tons)" action={<Button size="sm" onClick={() => setOpen({ kind: 'machines' })}>Capacity</Button>}>
            <ResponsiveContainer width="100%" height={210}>
              <BarChart data={capacity} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="factory" tick={axis} tickLine={false} axisLine={false} /><YAxis tick={axis} tickLine={false} axisLine={false} /><Tooltip formatter={(v) => `${v} t`} /><Legend wrapperStyle={{ fontSize: 12 }} /><RBar {...FX_BAR} dataKey="bookedTons" name="Capacity" fill="#2563eb" maxBarSize={36} /><RBar {...FX_BAR} dataKey="loadedTons" name="Loaded" fill="#d97706" maxBarSize={36} /></BarChart>
            </ResponsiveContainer>
          </Card>
          <Card title={`On hold (${held.length})`}><div className="fl-hits" style={{ maxHeight: 210 }}>{held.map((l) => <button type="button" key={l.lineId} onClick={() => openLine(l.lineId)}><b>{l.jobCode} · {l.colour}</b><span>{l.machineId} · {String(l.position)}</span></button>)}{!held.length && <button type="button" disabled>Nothing on hold</button>}</div></Card>
        </div>
      </>}
      {tab === 'quality' && <>
        {defects.length > 0 && <Card title="Defects (kg)"><ResponsiveContainer width="100%" height={210}><BarChart data={defects} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} interval={0} /><YAxis tick={axis} tickLine={false} axisLine={false} /><Tooltip formatter={(v) => `${kg(v)} kg`} /><RBar {...FX_BAR} dataKey="kg" name="Defect" fill="#dc2626" maxBarSize={40} /></BarChart></ResponsiveContainer></Card>}
        <DataGrid storageKey="knit-quality" exportName="knitting-inspections" rows={inspections} columns={inspCols} rowKey={(r) => r.id} loading={loading} emptyText="No inspections yet" />
      </>}

      {open?.kind === 'production' && <ProductionPanel lines={openLines.concat(lines.filter((l) => l.status === 'DONE' && l.deliveryBalanceKg > 0))} machines={machines} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'inspection' && <InspectionPanel lines={lines.filter((l) => l.knittedKg > 0)} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'job' && <JobPanel job={open.row} machines={machines} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'line' && <LinePanel line={open.row} machines={machines} planned={plan?.lines.find((l) => l.lineId === open.row.id)} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'machines' && <CapacityPanel machines={machines} capacity={capacity} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'import' && <ImportPanel onClose={() => setOpen(null)} onDone={done} />}
    </div>
  );
}

type P = { onClose: () => void; onDone: (text: string) => Promise<void> };
const lineText = (r: Row) => `${r.jobCode} · ${r.colour}`;
const machineOptions = (ms: Row[]) => ms.filter((m) => m.active !== false).map((m) => [m.id, `${m.id} · ${m.dia} · ${kg(m.capKgDay)} kg/day`] as [string, string]);

function ProductionPanel({ lines, machines, onClose, onDone, initial }: P & { lines: Row[]; machines: Row[]; initial?: Row }) {
  const [l, setL] = useState<Row | null>(initial || null);
  const [f, setF] = useState({ date: todayDhaka(), machineId: initial?.machineId || '', knittedKg: '', deliveredKg: '', rejectedKg: '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <SidePanel title="Knitting production" onClose={onClose} disabled={!l} onSave={async () => { await post('/knitting/production', { lineId: l!.id, date: f.date, machineId: f.machineId || undefined, knittedKg: N(f.knittedKg), deliveredKg: N(f.deliveredKg), rejectedKg: N(f.rejectedKg) }); return onDone(`${lineText(l!)}: saved`); }}>
      <LinePicker rows={lines} value={l} onPick={(r) => { setL(r); if (r) set('machineId')(r.machineId || ''); }} id={(r) => r.id} text={lineText} sub={(r) => `${r.fabric} · ${kg(r.balanceKg)} kg to knit`} />
      {l && <>
        <Facts rows={[['Required', `${kg(l.knitReqKg)} kg`], ['Knitted', `${kg(l.knittedKg)} kg`], ['Balance', `${kg(l.balanceKg)} kg`], ['To deliver', `${kg(l.deliveryBalanceKg)} kg`]]} />
        <Field label="Date"><Text type="date" required max={todayDhaka()} value={f.date} onText={set('date')} /></Field>
        {l.mode === 'IN_HOUSE' && <Field label="Machine"><Pick value={f.machineId} onText={set('machineId')} empty="Select" options={machineOptions(machines)} /></Field>}
        <Field label="Knitted (kg)"><Num value={f.knittedKg} onText={set('knittedKg')} /></Field>
        <Field label="Delivered to store (kg)"><Num value={f.deliveredKg} onText={set('deliveredKg')} /></Field>
        <Field label="Rejected (kg)"><Num value={f.rejectedKg} onText={set('rejectedKg')} /></Field>
      </>}
    </SidePanel>
  );
}

function InspectionPanel({ lines, onClose, onDone }: P & { lines: Row[] }) {
  const [l, setL] = useState<Row | null>(null);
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
        <Field label="Main defect" wide><Pick value={f.defect} onText={set('defect')} options={DEFECTS} /></Field>
        {f.defect !== 'No defect' && <Field label="Defect (kg)"><Num required value={f.defectKg} onText={set('defectKg')} /></Field>}
        <Field label="Rejected (kg)"><Num value={f.rejectedKg} onText={set('rejectedKg')} /></Field>
        <Field label="Result"><Pick value={f.decision} onText={set('decision')} options={[['PASS', 'Pass'], ['HOLD', 'Hold'], ['REJECT', 'Reject']]} /></Field>
        <Field label="Remarks" wide><Text value={f.remarks} onText={set('remarks')} /></Field>
      </>}
    </SidePanel>
  );
}

/** The next step of a released job: machine or outside factory, then yarn details, then the knitting quantity. */
function JobPanel({ job, machines, onClose, onDone }: P & { job: Row; machines: Row[] }) {
  const stage: string = job.stage;
  const rows: Row[] = stage === 'PLAN' ? job.lines.map((l: Row, i: number) => ({ ...l, id: String(i) })) : stage === 'ACTIVE' || stage === 'DONE' ? job.own : job.own.filter((l: Row) => l.stage === stage);
  const [v, setV] = useState<Record<string, Row>>(() => Object.fromEntries(rows.map((r) => [r.id, stage === 'PLAN' ? { place: '' } : stage === 'REPORT' ? { yarnCount: r.yarnCount || '', brand: r.brand || '', yarnLot: r.yarnLot || '', programNo: r.programNo || '' } : { finalKg: String(Math.round(N(r.orderKg))) }])));
  const set = (id: string, k: string) => (x: string) => setV((o) => ({ ...o, [id]: { ...o[id], [k]: x } }));
  const save = async () => {
    if (stage === 'PLAN') { await post(`/knitting/jobs/${job.id}/plan`, { lines: rows.map((_, i) => { const p = v[String(i)].place; return p === 'OUT' ? { index: i, mode: 'OUTSOURCE' } : { index: i, mode: 'IN_HOUSE', machineId: p }; }) }); return onDone(`${job.jobCode} planned`); }
    if (stage === 'REPORT') { for (const r of rows) await post(`/knitting/lines/${r.id}/report`, v[r.id], 'PUT'); await post(`/knitting/jobs/${job.id}/report-complete`); return onDone(`${job.jobCode}: yarn details saved`); }
    await post(`/knitting/jobs/${job.id}/approve-qty`, { lines: rows.map((r) => ({ lineId: r.id, finalKg: N(v[r.id].finalKg) })) }); return onDone(`${job.jobCode}: quantity approved`);
  };
  const act = ['PLAN', 'REPORT', 'QTY'].includes(stage);
  return (
    <SidePanel title={`${job.jobCode} · ${STEP[stage][0]}`} onClose={onClose} onSave={act ? save : undefined} saveLabel={stage === 'QTY' ? 'Approve' : 'Save'}>
      <Facts rows={[['Buyer', job.buyer], ['Style', job.style], ['Finish fabric', `${kg(job.finishKg)} kg`], ['T&A close', job.taClose && fmtDate(day(job.taClose))]]} />
      {rows.map((r) => <React.Fragment key={r.id}>
        <h3 className="fb-h fl-wide">{r.colour}{r.part ? ` · ${r.part}` : ''} · {r.fabric} · {kg(r.finishKg)} kg</h3>
        {stage === 'PLAN' && <Field label="Machine" wide><Pick required value={v[r.id].place} onText={set(r.id, 'place')} empty="Select" options={[['OUT', 'Outside factory'], ...machineOptions(machines)]} /></Field>}
        {stage === 'REPORT' && <><Field label="Yarn count"><Text required value={v[r.id].yarnCount} onText={set(r.id, 'yarnCount')} /></Field><Field label="Yarn brand"><Text required value={v[r.id].brand} onText={set(r.id, 'brand')} /></Field><Field label="Yarn lot"><Text required value={v[r.id].yarnLot} onText={set(r.id, 'yarnLot')} /></Field><Field label="Program no."><Text value={v[r.id].programNo} onText={set(r.id, 'programNo')} /></Field></>}
        {stage === 'QTY' && <><Field label="Knitting quantity (kg)"><Num required value={v[r.id].finalKg} onText={set(r.id, 'finalKg')} /></Field><div className="fl-f">Over finish fabric<b style={{ fontSize: 15, padding: '8px 0' }}>{N(r.finishKg) ? `${((N(v[r.id].finalKg) / N(r.finishKg) - 1) * 100).toFixed(1)}%` : '—'}</b></div></>}
        {!act && <Facts rows={[['Factory', r.factory], ['Machine', r.machineId], ['Required', `${kg(r.knitReqKg)} kg`], ['Balance', `${kg(r.balanceKg)} kg`]]} />}
      </React.Fragment>)}
    </SidePanel>
  );
}

function LinePanel({ line, machines, planned, onClose, onDone }: P & { line: Row; machines: Row[]; planned?: PlanLine }) {
  const outside = line.mode === 'OUTSOURCE';
  const [mc, setMc] = useState(line.machineId || ''); const [from, setFrom] = useState('');
  const [hold, setHold] = useState(''); const [reason, setReason] = useState(line.delayReason || ''); const [note, setNote] = useState('');
  const [o, setO] = useState({ factory: line.outside?.factory || '', programNo: line.outside?.programNo || '', startDate: day(line.outside?.startDate), endDate: day(line.outside?.endDate) });
  const save = async () => {
    const said: string[] = [];
    if (outside && JSON.stringify(o) !== JSON.stringify({ factory: line.outside?.factory || '', programNo: line.outside?.programNo || '', startDate: day(line.outside?.startDate), endDate: day(line.outside?.endDate) })) { await post(`/knitting/lines/${line.id}/outside`, { ...o, programNo: o.programNo || undefined }, 'PUT'); said.push('factory saved'); }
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
      <Facts rows={[['Fabric', line.fabric], ['GSM', line.gsm], ['Required', `${kg(line.knitReqKg)} kg`], ['Knitted', `${kg(line.knittedKg)} kg`], ['Balance', `${kg(line.balanceKg)} kg`], ['Delivered', `${kg(line.deliveredKg)} kg`], ['Yarn', line.yarnCount], ['Yarn lot', line.yarnLot], ['Finish', line.finish && fmtDate(line.finish)], ['T&A close', line.taClose && fmtDate(day(line.taClose))]]} />
      {outside && <><h3 className="fb-h fl-wide">Outside factory</h3>
        <Field label="Factory"><Text required maxLength={60} value={o.factory} onText={(factory) => setO({ ...o, factory })} /></Field><Field label="Program no."><Text value={o.programNo} onText={(programNo) => setO({ ...o, programNo })} /></Field>
        <Field label="Start"><Text type="date" required value={o.startDate} onText={(startDate) => setO({ ...o, startDate })} /></Field><Field label="End"><Text type="date" required min={o.startDate} value={o.endDate} onText={(endDate) => setO({ ...o, endDate })} /></Field></>}
      {planned && <>
        <Field label="Machine"><Pick value={mc} onText={setMc} options={machineOptions(machines)} /></Field>
        {!planned.hold && <><Field label="Start on"><Text type="date" min={todayDhaka()} value={from} onText={setFrom} /></Field><Field label="Hold, reason" wide><Text maxLength={60} value={hold} onText={setHold} /></Field></>}
      </>}
      <Field label="Delay reason"><Pick value={reason} onText={setReason} empty="None" options={DELAYS} /></Field>
      <Field label="Remarks"><Text maxLength={500} value={note} onText={setNote} /></Field>
    </SidePanel>
  );
}

function CapacityPanel({ machines, capacity, onClose, onDone }: P & { machines: Row[]; capacity: Row[] }) {
  const [ms, setMs] = useState(() => [...machines.map((m) => ({ id: m.id, dia: m.dia, capKgDay: String(N(m.capKgDay)), active: m.active !== false })), { id: '', dia: '', capKgDay: '', active: true }]);
  const [fs, setFs] = useState(() => [...capacity.slice(1).map((c) => ({ factory: c.factory, tons: String(c.bookedTons) })), { factory: '', tons: '' }]);
  const editM = (i: number, p: Partial<(typeof ms)[number]>) => setMs((x) => x.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const editF = (i: number, p: Partial<(typeof fs)[number]>) => setFs((x) => x.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <SidePanel title="Knitting capacity" onClose={onClose} onSave={async () => {
      const changed = ms.filter((m) => { const w = machines.find((x) => x.id === m.id); return m.id.trim() && (!w || w.dia !== m.dia || N(w.capKgDay) !== N(m.capKgDay) || (w.active !== false) !== m.active); }).map((m) => ({ id: m.id.trim(), dia: m.dia, capKgDay: N(m.capKgDay), active: m.active }));
      if (changed.length) await post('/knitting/machines', { machines: changed }, 'PUT');
      for (const f of fs) if (f.factory.trim() && N(f.tons) !== N(capacity.find((c) => c.factory === f.factory)?.bookedTons)) await post('/knitting/factory-bookings', { factory: f.factory.trim(), tonsPerDay: N(f.tons) }, 'PUT');
      return onDone('Capacity saved');
    }}>
      <h3 className="fb-h fl-wide">Machines</h3>
      <div className="fb-lines fl-wide">{ms.map((m, i) => <div key={i} style={{ gridTemplateColumns: '80px 1fr 90px 28px' }}><Text aria-label="Machine" placeholder="No." value={m.id} readOnly={i < machines.length} onText={(id) => editM(i, { id })} /><Text aria-label="Dia x gauge" placeholder="Dia x gauge" value={m.dia} onText={(dia) => editM(i, { dia })} /><Num aria-label="Kg per day" placeholder="Kg/day" value={m.capKgDay} onText={(capKgDay) => editM(i, { capKgDay })} /><input type="checkbox" aria-label="Active" checked={m.active} onChange={(e) => editM(i, { active: e.target.checked })} /></div>)}</div>
      <h3 className="fb-h fl-wide">Outside factories (tons per day)</h3>
      <div className="fb-lines fl-wide">{fs.map((f, i) => <div key={i} style={{ gridTemplateColumns: '1fr 110px' }}><Text aria-label="Factory" placeholder="Factory" value={f.factory} onText={(factory) => editF(i, { factory })} /><Num aria-label="Tons per day" value={f.tons} onText={(tons) => editF(i, { tons })} /></div>)}</div>
    </SidePanel>
  );
}

function ImportPanel({ onClose, onDone }: P) {
  const [book, setBook] = useState<Awaited<ReturnType<typeof readKnitBook>> | null>(null); const [bad, setBad] = useState('');
  const asked = useRef(0);
  const pick = async (file?: File) => { const n = ++asked.current; setBook(null); setBad(''); if (!file) return; try { const b = await readKnitBook(file); if (n === asked.current) setBook(b); } catch (e: any) { if (n === asked.current) setBad(e.message); } };
  return (
    <SidePanel title="Import knitting program" onClose={onClose} disabled={!book} saveLabel={book ? `Save ${kg(book.program.length)} lines` : 'Save'} extra={<Button type="button" onClick={knitTemplate}>Blank sheet</Button>} onSave={async () => { const r = await post('/knitting/import', { machines: book!.machines, program: book!.program }); return onDone(`${kg(r.lines)} lines saved, ${kg(r.held)} on hold`); }}>
      <Field label="File" wide><input className="fl-input" type="file" accept=".xlsx,.xls" onChange={(e) => pick(e.target.files?.[0])} /></Field>
      {bad && <div className="fl-wide" style={{ color: 'var(--nos-balance)', fontSize: 13 }}>{bad}</div>}
      {book && <Facts rows={[['Machines', kg(book.machines.length)], ['Program lines', kg(book.program.length)], ['Order', `${kg(book.program.reduce((s, p) => s + p.order, 0))} kg`], ['Knitted', `${kg(book.program.reduce((s, p) => s + p.prod, 0))} kg`], ['Kg per day assumed for', book.assumed.join(', ')]]} />}
    </SidePanel>
  );
}
