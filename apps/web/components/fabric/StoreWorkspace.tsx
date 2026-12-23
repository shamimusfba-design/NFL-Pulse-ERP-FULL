'use client';
import React, { useMemo, useState } from 'react';
import { Bar as RBar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtDate } from '../../lib/format';
import { FX_BAR, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Button, Card, DataGrid, GridColumn, ToastProvider, useToast } from '../ui';
import { FINISHED_LOCATIONS, finishedRows, GREIGE_LOCATIONS, greigeRows, requestLeft, tri } from './desk';
import { Tools, docNo, Facts, Field, kg, Kpis, LinePicker, LoadError, N, newId, Num, Pick, SidePanel, Status, StatusMap, statusText, Tabs, Text, useDesk } from './kit';

type Row = Record<string, any>;
type Desk = ReturnType<typeof useDesk<Record<string, Row[]>>>;
type P = { desk: Desk; onClose: () => void; onDone: (text: string) => void };
const STOCK: StatusMap = { Negative: ['Negative stock', 'red'], 'QC hold': ['QC hold', 'amber'], 'Partly received': ['Partly received', 'blue'], 'In stock': ['In stock', 'green'], 'Knitting balance': ['Knitting balance', 'amber'], 'Not received': ['Not received', null], Issued: ['Issued', null], 'Sent to reuse': ['Sent to reuse', 'blue'] };
const CHALLAN: StatusMap = { Pending: ['To receive', 'amber'], 'QC pending': ['QC pending', 'amber'], Accepted: ['Received', 'green'], Rejected: ['Rejected', 'red'] };
const REQUEST: StatusMap = { Open: ['Open', 'amber'], Done: ['Delivered', 'green'], Closed: ['Closed', null] };
const lineText = (r: Row) => `${r.b} ${r.j} · ${r.c}`;
const num = (key: string, header: string, f?: (r: Row) => number, width = 100): GridColumn<Row> => ({ key, header, width, numeric: true, total: true, unit: 'kg', value: (r) => Math.round(f ? f(r) : N(r[key])) });
const text = (key: string, header: string, width = 110, f?: (r: Row) => string): GridColumn<Row> => ({ key, header, width, value: f || ((r) => r[key] || '') });
const date = (key: string, header: string, f?: (r: Row) => string): GridColumn<Row> => ({ key, header, width: 90, value: (r) => { const v = f ? f(r) : r[key]; return v ? fmtDate(v) : ''; } });
const stat = (map: StatusMap, key = 'status', header = 'Status', width = 130): GridColumn<Row> => ({ key, header, width, value: (r) => statusText(map, r[key]), render: (r) => <Status map={map} value={r[key]} /> });
const axis = { fontSize: 11, fill: 'var(--nos-ink-3)' };
const sum = (rows: Row[], f: (r: Row) => number) => rows.reduce((s, r) => s + f(r), 0);
const top = (rows: Row[], f: (r: Row) => number) => { const m = new Map<string, number>(); for (const r of rows) if (f(r) > 0.5) m.set(r.b, (m.get(r.b) || 0) + f(r)); return [...m].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name, v]) => ({ name, kg: Math.round(v) })); };
function Columns({ title, data, color }: { title: string; data: { name: string; kg: number }[]; color: string }) {
  return <Card title={title}><ResponsiveContainer width="100%" height={210}><BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} /><YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={kg} width={54} /><Tooltip formatter={(v) => `${kg(v)} kg`} /><RBar {...FX_BAR} dataKey="kg" name="Stock" fill={color} maxBarSize={44} /></BarChart></ResponsiveContainer></Card>;
}

// ==================== greige store ====================
export function GreigeWorkspace() { return <Shell title="Greige Fabric Store"><ToastProvider><Greige /></ToastProvider></Shell>; }
type GreigeOpen = { kind: 'challan' | 'request' } | { kind: 'receive' | 'deliver' | 'line'; row: Row };
function Greige() {
  const { show } = useToast();
  const desk: Desk = useDesk('/stores/greige');
  const [tab, setTab] = useState<'stock' | 'in' | 'out'>('stock');
  const [open, setOpen] = useState<GreigeOpen | null>(null);
  const s = useMemo(() => Object.fromEntries(Object.entries(desk.state).map(([k, v]) => [k, v.data])), [desk.state]);
  const rows = useMemo(() => (desk.boot ? greigeRows(desk.boot.lines.G, s, desk.boot.asOf, todayDhaka()) : []), [desk.boot, s]);
  const challans: Row[] = useMemo(() => (s.kdel || []).map((d: Row) => ({ ...rows[d.i], ...d, status: d.st })).reverse(), [s, rows]);
  const requests: Row[] = useMemo(() => (s.req || []).map((q: Row) => ({ ...rows[q.i], ...q, status: q.st, open: q.st === 'Open' ? Math.max(0, requestLeft(q, s)) : 0 })).reverse(), [s, rows]);
  const pending = challans.filter((d) => d.st === 'Pending' || d.st === 'QC pending'), openReq = requests.filter((q) => q.st === 'Open');
  const loading = !desk.boot && !desk.error;
  const age = useMemo(() => [['0 to 15 days', 0, 15], ['16 to 30', 16, 30], ['31 to 60', 31, 60], ['61 to 90', 61, 90], ['Over 90', 91, 1e9]].map(([name, a, b]) => ({ name: name as string, kg: Math.round(sum(rows.filter((r) => r.age !== null && r.age >= a && r.age <= b), (r) => r.stock)) })), [rows]);
  const done = (t: string) => { show(t); setOpen(null); };
  const stock: GridColumn<Row>[] = [text('b', 'Buyer', 110), text('j', 'Job', 100), text('sl', 'Lot', 60), text('c', 'Colour', 170), text('ft', 'Fabric', 150), text('gsm', 'GSM', 65), text('dia', 'Dia', 65), text('kc', 'Knitted by', 110), num('required', 'Required'), num('received', 'Received'), num('balance', 'Knitting balance', undefined, 125), num('issued', 'Issued'), num('stock', 'Stock'), num('qc', 'QC hold', undefined, 90), { key: 'age', header: 'Age (days)', width: 95, numeric: true, value: (r) => r.age }, date('de', 'Dyeing end'), text('sdf', 'Dyeing at', 100), stat(STOCK)];
  const inCols: GridColumn<Row>[] = [text('ch', 'Challan', 110), date('d', 'Date'), text('src', 'Knitted by', 120), text('b', 'Buyer', 110), text('j', 'Job', 100), text('c', 'Colour', 170), text('ft', 'Fabric', 150), num('kg', 'Challan qty', undefined, 110), num('got', 'Weighed', (r) => N(r.acc?.kg)), num('diff', 'Difference', (r) => (r.acc ? N(r.acc.kg) - N(r.kg) : 0)), text('loc', 'Location', 140, (r) => [r.acc?.loc, r.acc?.rack].filter(Boolean).join(' · ')), text('rej', 'Remarks', 170, (r) => r.rej || r.acc?.n || ''), stat(CHALLAN)];
  const outCols: GridColumn<Row>[] = [text('no', 'Request', 100), date('d', 'Date'), text('type', 'For', 130), text('ref', 'Batch / work order', 150), text('fac', 'Factory', 100), text('b', 'Buyer', 110), text('j', 'Job', 100), text('c', 'Colour', 170), num('kg', 'Requested'), num('del', 'Delivered', (r) => sum((s.giss || []).filter((x: Row) => x.req === r.id), (x) => N(x.kg))), num('open', 'Balance'), stat(REQUEST)];
  return (
    <div className="fl-page">
      <Tools>
        {desk.can('Knitting') && <Button variant="primary" onClick={() => setOpen({ kind: 'challan' })}>+ Knitting challan</Button>}
        {desk.can('Dyeing Planner') && <Button onClick={() => setOpen({ kind: 'request' })}>+ Dyeing request</Button>}
        <span className="spacer" />
        <Tabs value={tab} onChange={setTab} items={[['stock', 'Stock'], ['in', 'Receive', pending.length], ['out', 'Deliver', openReq.length]]} />
      </Tools>
      <LoadError error={desk.error} retry={desk.load} />
      <Kpis items={[{ label: 'Stock', value: sum(rows, (r) => Math.max(0, r.stock)), unit: 'kg', tone: 'green' }, { label: 'Challans to receive', value: sum(challans.filter((d) => d.st === 'Pending'), (d) => N(d.kg)), unit: 'kg', tone: 'amber' }, { label: 'QC hold', value: sum(rows, (r) => r.qc), unit: 'kg', tone: 'amber' }, { label: 'To deliver', value: sum(openReq, (q) => q.open), unit: 'kg', tone: 'blue' }, { label: 'Knitting balance', value: sum(rows, (r) => r.balance), unit: 'kg', tone: 'red' }]} />
      {tab === 'stock' && rows.length > 0 && <div className="fl-charts"><Columns title="Stock by buyer (kg)" data={top(rows, (r) => r.stock)} color="#16a34a" /><Columns title={`Stock age on ${fmtDate(desk.boot!.asOf)} (kg)`} data={age} color="#d97706" /></div>}
      {tab === 'stock' && <DataGrid storageKey="greige-stock" exportName="greige-stock" rows={rows} columns={stock} rowKey={(r) => r.id} loading={loading} emptyText="No greige lines" onRowClick={(row) => setOpen({ kind: 'line', row })} />}
      {tab === 'in' && <DataGrid storageKey="greige-in" exportName="greige-challans" rows={challans} columns={inCols} rowKey={(r) => r.id} loading={loading} emptyText="No challans yet" onRowClick={(row) => setOpen({ kind: 'receive', row })} />}
      {tab === 'out' && <DataGrid storageKey="greige-out" exportName="greige-requests" rows={requests} columns={outCols} rowKey={(r) => r.id} loading={loading} emptyText="No requests yet" onRowClick={(row) => setOpen({ kind: 'deliver', row })} />}
      {open?.kind === 'challan' && <GreigeChallan desk={desk} rows={rows} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'request' && <GreigeRequest desk={desk} rows={rows} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'receive' && <GreigeReceive desk={desk} row={open.row} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'deliver' && <GreigeDeliver desk={desk} row={open.row} available={rows[open.row.i].available} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'line' && <GreigeLine desk={desk} row={open.row} onClose={() => setOpen(null)} onDone={done} />}
    </div>
  );
}
function GreigeChallan({ desk, rows, onClose, onDone }: P & { rows: Row[] }) {
  const [l, setL] = useState<Row | null>(null); const [f, setF] = useState({ ch: '', src: 'NFL', kg: '', rolls: '' });
  return (
    <SidePanel title="Knitting delivery challan" onClose={onClose} disabled={!l} onSave={async () => { await desk.save((s) => ({ kseq: N(s.kseq) + 1, kdel: [...s.kdel, { id: `k${newId()}`, i: l!.i, ch: f.ch.trim(), src: f.src.trim() || 'NFL', kg: N(f.kg), rolls: N(f.rolls), d: todayDhaka(), by: 'Knitting', st: 'Pending' }] })); onDone(`Challan ${f.ch} saved`); }}>
      <LinePicker rows={rows} value={l} onPick={(r) => { setL(r); if (r) setF((x) => ({ ...x, src: r.kc || 'NFL' })); }} id={(r) => r.id} text={lineText} sub={(r) => `${r.ft || ''} · ${kg(r.balance)} kg to receive`} />
      {l && <><Field label="Challan no."><Text required value={f.ch} onText={(ch) => setF({ ...f, ch })} /></Field><Field label="Knitted by"><Text required value={f.src} onText={(src) => setF({ ...f, src })} /></Field><Field label="Quantity (kg)"><Num required value={f.kg} onText={(v) => setF({ ...f, kg: v })} /></Field><Field label="Rolls"><Num step={1} value={f.rolls} onText={(rolls) => setF({ ...f, rolls })} /></Field></>}
    </SidePanel>
  );
}
function GreigeRequest({ desk, rows, onClose, onDone }: P & { rows: Row[] }) {
  const [l, setL] = useState<Row | null>(null); const [f, setF] = useState({ type: 'In-house batch', ref: '', fac: '', kg: '' });
  const own = f.type === 'In-house batch';
  return (
    <SidePanel title="Greige request for dyeing" onClose={onClose} disabled={!l} onSave={async () => { let no = ''; await desk.save((s) => { const q = N(s.rseq) + 1; no = docNo('GR', q); return { rseq: q, req: [...s.req, { id: `q${newId()}`, no, type: f.type, ref: f.ref.trim(), i: l!.i, kg: N(f.kg), fac: own ? 'NFL' : f.fac.trim(), d: todayDhaka(), by: 'Dyeing Planner', st: 'Open' }] }; }); onDone(`Request ${no} saved`); }}>
      <LinePicker rows={rows.filter((r) => r.available > 0.5)} value={l} onPick={(r) => { setL(r); if (r) setF((x) => ({ ...x, kg: String(Math.round(r.available)), fac: r.sdf && r.sdf !== 'NFL' ? r.sdf : '', type: r.sdf && r.sdf !== 'NFL' ? 'Subcontract WO' : 'In-house batch' })); }} id={(r) => r.id} text={lineText} sub={(r) => `${r.ft || ''} · ${kg(r.available)} kg in stock`} />
      {l && <><Field label="For"><Pick value={f.type} onText={(type) => setF({ ...f, type })} options={['In-house batch', 'Subcontract WO']} /></Field><Field label={own ? 'Batch card no.' : 'Work order no.'}><Text required value={f.ref} onText={(ref) => setF({ ...f, ref })} /></Field>{!own && <Field label="Factory"><Text required value={f.fac} onText={(fac) => setF({ ...f, fac })} /></Field>}<Field label="Quantity (kg)"><Num required max={Math.ceil(l.available)} value={f.kg} onText={(v) => setF({ ...f, kg: v })} /></Field></>}
    </SidePanel>
  );
}
function GreigeReceive({ desk, row, onClose, onDone }: P & { row: Row }) {
  const [f, setF] = useState({ kg: String(row.kg), rolls: String(row.rolls || ''), loc: GREIGE_LOCATIONS[0], rack: '', n: '' });
  const [qc, setQc] = useState({ res: 'Pass', p: '', y: '', f: '' }); const [reject, setReject] = useState(false);
  const toReceive = row.st === 'Pending' && desk.can('Greige Store'), toCheck = row.st === 'QC pending' && desk.can('Knit Quality'), own = row.src === 'NFL';
  const put = (patch: Row) => desk.save((s) => ({ kdel: s.kdel.map((d: Row) => (d.id === row.id ? { ...d, ...patch } : d)) }));
  const p100 = N(qc.y) > 0 ? Math.round((N(qc.p) / N(qc.y)) * 1000) / 10 : null;
  const save = async () => {
    if (toCheck) { await put({ qc: { res: qc.res, p: N(qc.p), y: N(qc.y), p100, f: qc.f, d: todayDhaka(), by: 'Knit Quality' }, st: qc.res === 'Pass' ? 'Accepted' : 'Rejected', ...(qc.res === 'Fail' ? { rej: `QC fail: ${qc.f}` } : {}) }); return onDone(`Challan ${row.ch}: QC ${qc.res.toLowerCase()}`); }
    if (reject) { await put({ st: 'Rejected', rej: f.n }); return onDone(`Challan ${row.ch} rejected`); }
    await put({ acc: { kg: N(f.kg), rolls: N(f.rolls), loc: f.loc, rack: f.rack, n: f.n, d: todayDhaka(), by: 'Greige Store' }, st: own ? 'Accepted' : 'QC pending' }); onDone(own ? `${kg(f.kg)} kg received` : `${kg(f.kg)} kg received, waiting for QC`);
  };
  return (
    <SidePanel title={`Challan ${row.ch}`} onClose={onClose} onSave={toReceive || toCheck ? save : undefined} tone={reject ? 'danger' : 'primary'} saveLabel={reject ? 'Reject' : toReceive ? 'Receive' : 'Save'} extra={toReceive && <Button type="button" onClick={() => setReject(!reject)}>{reject ? 'Back' : 'Reject'}</Button>}>
      <Facts rows={[['Job', `${row.b} ${row.j}`], ['Colour', row.c], ['Fabric', row.ft], ['Knitted by', row.src], ['Challan', `${kg(row.kg)} kg`], ['Weighed', row.acc && `${kg(row.acc.kg)} kg`], ['Location', row.acc && [row.acc.loc, row.acc.rack].filter(Boolean).join(' · ')], ['4-point', row.qc?.p100 != null && `${row.qc.p100} per 100 yd²`], ['Status', statusText(CHALLAN, row.st)], ['Remarks', row.rej || row.acc?.n]]} />
      {toReceive && !reject && <><Field label="Weighed (kg)"><Num required value={f.kg} onText={(v) => setF({ ...f, kg: v })} /></Field><Field label="Rolls"><Num step={1} value={f.rolls} onText={(rolls) => setF({ ...f, rolls })} /></Field><Field label="Location"><Pick value={f.loc} onText={(loc) => setF({ ...f, loc })} options={GREIGE_LOCATIONS} /></Field><Field label="Rack"><Text value={f.rack} onText={(rack) => setF({ ...f, rack })} /></Field></>}
      {toReceive && <Field label={reject ? 'Reason' : 'Remarks'} wide><Text required={reject} value={f.n} onText={(v) => setF({ ...f, n: v })} /></Field>}
      {toCheck && <><Field label="Points"><Num value={qc.p} onText={(p) => setQc({ ...qc, p })} /></Field><Field label="Inspected (yd²)"><Num value={qc.y} onText={(y) => setQc({ ...qc, y })} /></Field><Field label="Result"><Pick value={qc.res} onText={(res) => setQc({ ...qc, res })} options={['Pass', 'Fail']} /></Field><div className="fl-f">Points per 100 yd²<b style={{ fontSize: 15, padding: '8px 0' }}>{p100 ?? '—'}</b></div><Field label="Defects" wide><Text required={qc.res === 'Fail'} value={qc.f} onText={(v) => setQc({ ...qc, f: v })} /></Field></>}
    </SidePanel>
  );
}
function GreigeDeliver({ desk, row, available, onClose, onDone }: P & { row: Row; available: number }) {
  const can = row.st === 'Open' && desk.can('Greige Store');
  const [f, setF] = useState({ kg: String(Math.round(Math.max(0, Math.min(row.open, available)))), loc: GREIGE_LOCATIONS[0], rolls: '' }); const [close, setClose] = useState(false);
  const save = async () => {
    const set = (s: Row, st: string) => s.req.map((q: Row) => (q.id === row.id ? { ...q, st, ...(st === 'Closed' ? { closed: todayDhaka() } : {}) } : q));
    if (close) { await desk.save((s) => ({ req: set(s, 'Closed') })); return onDone(`${row.no}: balance closed`); }
    await desk.save((s) => { const g = N(s.gseq) + 1; const giss = [...s.giss, { no: docNo('GD', g), req: row.id, i: row.i, ref: row.ref, kg: N(f.kg), loc: f.loc, rolls: N(f.rolls), d: todayDhaka(), by: 'Greige Store' }]; return { gseq: g, giss, ...(requestLeft(row, { giss }) <= 0.5 ? { req: set(s, 'Done') } : {}) }; });
    onDone(`${kg(f.kg)} kg delivered for ${row.ref}`);
  };
  return (
    <SidePanel title={row.no} onClose={onClose} onSave={can ? save : undefined} saveLabel={close ? 'Close balance' : 'Deliver'} tone={close ? 'danger' : 'primary'} extra={can && <Button type="button" onClick={() => setClose(!close)}>{close ? 'Back' : 'Close balance'}</Button>}>
      <Facts rows={[['Job', `${row.b} ${row.j}`], ['Colour', row.c], [row.type === 'In-house batch' ? 'Batch card' : 'Work order', row.ref], ['Factory', row.fac], ['Requested', `${kg(row.kg)} kg`], ['Balance', `${kg(row.open)} kg`], ['In stock', `${kg(available)} kg`]]} />
      {can && !close && <><Field label="Deliver (kg)"><Num required value={f.kg} onText={(v) => setF({ ...f, kg: v })} /></Field><Field label="Rolls"><Num step={1} value={f.rolls} onText={(rolls) => setF({ ...f, rolls })} /></Field><Field label="From" wide><Pick value={f.loc} onText={(loc) => setF({ ...f, loc })} options={GREIGE_LOCATIONS} /></Field></>}
    </SidePanel>
  );
}
function GreigeLine({ desk, row, onClose, onDone }: P & { row: Row }) {
  const can = desk.can('Greige Store') && !row.left && row.available > 0.5;
  const [f, setF] = useState({ st: '', kg: String(Math.round(row.available)), loc: GREIGE_LOCATIONS[0], why: '' });
  return (
    <SidePanel title={lineText(row)} onClose={onClose} onSave={can && f.st ? async () => { await desk.save((s) => ({ reuse: { ...s.reuse, [row.i]: { st: f.st, kg: N(f.kg), loc: f.loc, why: f.why, d: todayDhaka(), by: 'Greige Store' } } })); onDone(`${kg(f.kg)} kg: ${f.st.toLowerCase()}`); } : undefined}>
      <Facts rows={[['Fabric', row.ft], ['GSM / dia', [row.gsm, row.dia].filter(Boolean).join(' / ')], ['Yarn', [row.yb, row.yl].filter(Boolean).join(' · ')], ['Knitted by', row.kc], ['Required', `${kg(row.required)} kg`], ['Received', `${kg(row.received)} kg`], ['Issued', `${kg(row.issued)} kg`], ['Stock', `${kg(row.stock)} kg`], ['Dyeing end', row.de && fmtDate(row.de)], ['Left over', row.left]]} />
      {can && <><h3 className="fb-h fl-wide">Left over after dyeing</h3><Field label="Decision"><Pick value={f.st} empty="Select" onText={(st) => setF({ ...f, st })} options={[['In reuse', 'Use in another job'], ['Not reusable', 'Not reusable']]} /></Field><Field label="Quantity (kg)"><Num max={row.available + 0.5} value={f.kg} onText={(v) => setF({ ...f, kg: v })} /></Field>{f.st === 'Not reusable' ? <Field label="Reason" wide><Text required value={f.why} onText={(why) => setF({ ...f, why })} /></Field> : <Field label="Location" wide><Pick value={f.loc} onText={(loc) => setF({ ...f, loc })} options={GREIGE_LOCATIONS} /></Field>}</>}
    </SidePanel>
  );
}

// ==================== finished fabric store ====================
export function FinishedWorkspace() { return <Shell title="Finished Fabric Store"><ToastProvider><Finished /></ToastProvider></Shell>; }
type FinishedOpen = { kind: 'challan' | 'issue' } | { kind: 'receive' | 'line'; row: Row };
type Parts = { body: string; lrib: string; sj: string };
const PARTS: [keyof Parts, string][] = [['body', 'Body (kg)'], ['lrib', 'Lycra rib (kg)'], ['sj', 'Single jersey (kg)']];
const NONE: Parts = { body: '', lrib: '', sj: '' };
const partKg = (p: Parts) => ({ body: N(p.body), lrib: N(p.lrib), sj: N(p.sj) });
const PartFields = ({ value, onChange }: { value: Parts; onChange: (p: Parts) => void }) => <>{PARTS.map(([k, label]) => <Field key={k} label={label}><Num value={value[k]} onText={(v) => onChange({ ...value, [k]: v })} /></Field>)}</>;
function Finished() {
  const { show } = useToast();
  const desk: Desk = useDesk('/stores/finished');
  const [tab, setTab] = useState<'stock' | 'in' | 'cut'>('stock');
  const [open, setOpen] = useState<FinishedOpen | null>(null);
  const s = useMemo(() => Object.fromEntries(Object.entries(desk.state).map(([k, v]) => [k, v.data])), [desk.state]);
  const rows = useMemo(() => (desk.boot ? finishedRows(desk.boot.lines.F, s) : []), [desk.boot, s]);
  const challans: Row[] = useMemo(() => (s.ddel || []).map((d: Row) => ({ ...rows[d.i], ...d, status: d.st })).reverse(), [s, rows]);
  const issues: Row[] = useMemo(() => [...(s.cut || []).map((x: Row) => ({ ...rows[x.i], ...x, id: x.no, kind: 'Issue', qty: tri(x) })), ...(s.ret || []).map((x: Row, k: number) => ({ ...rows[x.i], ...x, id: `ret${k}`, kind: 'Return', lot: x.n || '', qty: -N(x.kg) }))].sort((a, b) => String(b.d).localeCompare(a.d)), [s, rows]);
  const pending = challans.filter((d) => d.st === 'Pending'), today = todayDhaka(), loading = !desk.boot && !desk.error;
  const done = (t: string) => { show(t); setOpen(null); };
  const stock: GridColumn<Row>[] = [text('b', 'Buyer', 110), text('j', 'Job', 100), text('sl', 'Lot', 60), text('st', 'Style', 110), text('c', 'Colour', 180), text('f', 'Fabric', 160), text('gsm', 'GSM', 65), text('dia', 'Dia', 65), num('required', 'Required'), num('received', 'Received'), num('balance', 'Balance'), num('issued', 'To cutting'), num('returned', 'Returned', undefined, 95), num('stock', 'Stock'), date('tpe', 'T&A end'), text('cuttingOk', 'Cutting OK', 100, (r) => (r.cuttingOk ? 'OK' : '')), stat(STOCK)];
  const inCols: GridColumn<Row>[] = [text('ch', 'Challan', 110), date('d', 'Date'), text('b', 'Buyer', 110), text('j', 'Job', 100), text('c', 'Colour', 180), text('f', 'Fabric', 160), num('body', 'Body'), num('lrib', 'Lycra rib'), num('sj', 'S. jersey'), num('total', 'Challan qty', tri, 110), num('got', 'Weighed', (r) => tri(r.acc)), text('loc', 'Location', 130, (r) => [r.acc?.loc, r.acc?.rack].filter(Boolean).join(' · ')), text('rej', 'Remarks', 160, (r) => r.rej || r.acc?.n || ''), stat(CHALLAN)];
  const cutCols: GridColumn<Row>[] = [text('kind', 'Type', 80), text('no', 'No.', 100), date('d', 'Date'), text('b', 'Buyer', 110), text('j', 'Job', 100), text('c', 'Colour', 180), text('f', 'Fabric', 160), text('lot', 'Cutting lot / remarks', 170), num('body', 'Body'), num('lrib', 'Lycra rib'), num('sj', 'S. jersey'), num('qty', 'Net issue')];
  return (
    <div className="fl-page">
      <Tools>
        {desk.can('Finished Fabric Store') && <Button variant="primary" onClick={() => setOpen({ kind: 'issue' })}>+ Issue to cutting</Button>}
        {desk.can('Dyeing Production') && <Button onClick={() => setOpen({ kind: 'challan' })}>+ Dyeing challan</Button>}
        <span className="spacer" />
        <Tabs value={tab} onChange={setTab} items={[['stock', 'Stock'], ['in', 'Receive', pending.length], ['cut', 'Cutting issues']]} />
      </Tools>
      <LoadError error={desk.error} retry={desk.load} />
      <Kpis items={[{ label: 'Stock', value: sum(rows, (r) => Math.max(0, r.stock)), unit: 'kg', tone: 'green' }, { label: 'Challans to receive', value: sum(pending, tri), unit: 'kg', tone: 'amber' }, { label: 'Issued today', value: sum(issues.filter((x) => x.kind === 'Issue' && x.d === today), (x) => x.qty), unit: 'kg', tone: 'blue' }, { label: 'To come from dyeing', value: sum(rows, (r) => r.balance), unit: 'kg', tone: 'red' }]} />
      {tab === 'stock' && rows.length > 0 && <div className="fl-charts"><Columns title="Stock by buyer (kg)" data={top(rows, (r) => r.stock)} color="#16a34a" /><Columns title="Balance from dyeing by buyer (kg)" data={top(rows, (r) => r.balance)} color="#dc2626" /></div>}
      {tab === 'stock' && <DataGrid storageKey="finished-stock" exportName="finished-fabric-stock" rows={rows} columns={stock} rowKey={(r) => r.id} loading={loading} emptyText="No fabric lines" onRowClick={(row) => setOpen({ kind: 'line', row })} />}
      {tab === 'in' && <DataGrid storageKey="finished-in" exportName="finished-fabric-challans" rows={challans} columns={inCols} rowKey={(r) => r.id} loading={loading} emptyText="No challans yet" onRowClick={(row) => setOpen({ kind: 'receive', row })} />}
      {tab === 'cut' && <DataGrid storageKey="finished-cut" exportName="cutting-issues" rows={issues} columns={cutCols} rowKey={(r) => r.id} loading={loading} emptyText="No issues yet" />}
      {open?.kind === 'challan' && <FinishedForm mode="challan" desk={desk} rows={rows} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'issue' && <FinishedForm mode="issue" desk={desk} rows={rows.filter((r) => r.stock > 0.5)} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'receive' && <FinishedReceive desk={desk} row={open.row} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'line' && <FinishedLine desk={desk} row={open.row} onClose={() => setOpen(null)} onDone={done} />}
    </div>
  );
}
function FinishedForm({ mode, desk, rows, onClose, onDone }: P & { mode: 'challan' | 'issue'; rows: Row[] }) {
  const issue = mode === 'issue';
  const [l, setL] = useState<Row | null>(null); const [ref, setRef] = useState(''); const [parts, setParts] = useState<Parts>(NONE); const [rolls, setRolls] = useState('');
  const save = async () => {
    const p = partKg(parts), q = tri(p); if (!(q > 0)) throw new Error('Enter the kg');
    if (issue) await desk.save((s) => { const k = N(s.cseq) + 1; return { cseq: k, cut: [...s.cut, { no: docNo('FI', k), i: l!.i, lot: ref.trim(), ...p, d: todayDhaka(), by: 'Finished Fabric Store' }] }; });
    else await desk.save((s) => { const k = N(s.dseq) + 1; return { dseq: k, ddel: [...s.ddel, { id: `d${newId()}`, i: l!.i, ch: ref.trim(), ...p, rolls: N(rolls), d: todayDhaka(), by: 'Dyeing Production', st: 'Pending' }] }; });
    onDone(issue ? `${kg(q)} kg issued to lot ${ref}` : `Challan ${ref} saved`);
  };
  return (
    <SidePanel title={issue ? 'Issue to cutting' : 'Dyeing delivery challan'} onClose={onClose} disabled={!l} onSave={save}>
      <LinePicker rows={rows} value={l} onPick={setL} id={(r) => r.id} text={lineText} sub={(r) => `${r.f || ''} · ${issue ? `${kg(r.stock)} kg in stock` : `${kg(r.balance)} kg to come`}`} />
      {l && <><Field label={issue ? 'Cutting lot no.' : 'Challan no.'}><Text required value={ref} onText={setRef} /></Field>{issue ? <div className="fl-f">In stock<b style={{ fontSize: 15, padding: '8px 0' }}>{kg(l.stock)} kg</b></div> : <Field label="Rolls"><Num step={1} value={rolls} onText={setRolls} /></Field>}<PartFields value={parts} onChange={setParts} /></>}
    </SidePanel>
  );
}
function FinishedReceive({ desk, row, onClose, onDone }: P & { row: Row }) {
  const can = row.st === 'Pending' && desk.can('Finished Fabric Store');
  const [parts, setParts] = useState<Parts>({ body: String(row.body || ''), lrib: String(row.lrib || ''), sj: String(row.sj || '') });
  const [f, setF] = useState({ rolls: String(row.rolls || ''), loc: FINISHED_LOCATIONS[0], rack: '', n: '' }); const [reject, setReject] = useState(false);
  const save = async () => {
    const patch = reject ? { st: 'Rejected', rej: f.n } : { st: 'Accepted', acc: { ...partKg(parts), rolls: N(f.rolls), loc: f.loc, rack: f.rack, n: f.n, d: todayDhaka(), by: 'Finished Fabric Store' } };
    await desk.save((s) => ({ ddel: s.ddel.map((d: Row) => (d.id === row.id ? { ...d, ...patch } : d)) })); onDone(reject ? `Challan ${row.ch} rejected` : `${kg(tri(partKg(parts)))} kg received`);
  };
  return (
    <SidePanel title={`Challan ${row.ch}`} onClose={onClose} onSave={can ? save : undefined} saveLabel={reject ? 'Reject' : 'Receive'} tone={reject ? 'danger' : 'primary'} extra={can && <Button type="button" onClick={() => setReject(!reject)}>{reject ? 'Back' : 'Reject'}</Button>}>
      <Facts rows={[['Job', `${row.b} ${row.j}`], ['Colour', row.c], ['Fabric', row.f], ['Challan', `${kg(tri(row))} kg`], ['Weighed', row.acc && `${kg(tri(row.acc))} kg`], ['Location', row.acc && [row.acc.loc, row.acc.rack].filter(Boolean).join(' · ')], ['Status', statusText(CHALLAN, row.st)], ['Remarks', row.rej || row.acc?.n]]} />
      {can && !reject && <><PartFields value={parts} onChange={setParts} /><Field label="Rolls"><Num step={1} value={f.rolls} onText={(rolls) => setF({ ...f, rolls })} /></Field><Field label="Location"><Pick value={f.loc} onText={(loc) => setF({ ...f, loc })} options={FINISHED_LOCATIONS} /></Field><Field label="Rack"><Text value={f.rack} onText={(rack) => setF({ ...f, rack })} /></Field></>}
      {can && <Field label={reject ? 'Reason' : 'Remarks'} wide><Text required={reject} value={f.n} onText={(v) => setF({ ...f, n: v })} /></Field>}
    </SidePanel>
  );
}
function FinishedLine({ desk, row, onClose, onDone }: P & { row: Row }) {
  const cutting = desk.can('Cutting') && row.received > 0, reuse = desk.can('Finished Fabric Store') && row.cuttingOk && row.stock >= 2 && row.status !== 'Sent to reuse';
  const [ret, setRet] = useState({ kg: '', n: '' }); const [ok, setOk] = useState<boolean>(row.cuttingOk); const [ship, setShip] = useState(''); const [loc, setLoc] = useState(FINISHED_LOCATIONS[0]);
  const save = async () => {
    const said: string[] = [], key = `${row.b}|${row.j}`;
    if (!(N(ret.kg) > 0) && ok === row.cuttingOk && !ship) throw new Error('Nothing changed');
    await desk.save((s) => {
      const out: Row = {};
      if (N(ret.kg) > 0) { if (N(ret.kg) > row.issued - row.returned + 0.5) throw new Error(`Only ${kg(row.issued - row.returned)} kg was issued and not returned`); out.ret = [...s.ret, { i: row.i, kg: N(ret.kg), n: ret.n, d: todayDhaka(), by: 'Cutting' }]; said.push(`${kg(ret.kg)} kg returned`); }
      if (ok !== row.cuttingOk) { const { [key]: _, ...rest } = s.cutok; out.cutok = ok ? { ...rest, [key]: { d: todayDhaka(), by: 'Cutting' } } : rest; said.push(ok ? 'cutting OK' : 'cutting OK removed'); }
      if (ship) { out.fre = { ...s.fre, [row.i]: { kg: Math.round(row.stock), ship, loc, d: todayDhaka(), by: 'Finished Fabric Store' } }; said.push(`${kg(row.stock)} kg sent to reuse`); }
      return out;
    });
    onDone(`${row.b} ${row.j}: ${said.join(', ')}`);
  };
  return (
    <SidePanel title={lineText(row)} onClose={onClose} onSave={cutting || reuse ? save : undefined}>
      <Facts rows={[['Fabric', row.f], ['GSM / dia', [row.gsm, row.dia].filter(Boolean).join(' / ')], ['Style', row.st], ['Dyed at', row.df], ['Required', `${kg(row.required)} kg`], ['Received', `${kg(row.received)} kg`], ['Issued', `${kg(row.issued)} kg`], ['Stock', `${kg(row.stock)} kg`], ['Challans', row.ch], ['T&A end', row.tpe && fmtDate(row.tpe)]]} />
      {cutting && <><h3 className="fb-h fl-wide">Cutting</h3><Field label="Return (kg)"><Num value={ret.kg} onText={(v) => setRet({ ...ret, kg: v })} /></Field><Field label="Reason"><Text required={N(ret.kg) > 0} value={ret.n} onText={(v) => setRet({ ...ret, n: v })} /></Field><label className="fl-wide" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />Cutting of job {row.j} is complete</label></>}
      {reuse && <><h3 className="fb-h fl-wide">Send {kg(row.stock)} kg to reuse</h3><Field label="Shipped on"><Text type="date" max={todayDhaka()} value={ship} onText={setShip} /></Field><Field label="Location"><Pick value={loc} onText={setLoc} options={FINISHED_LOCATIONS} /></Field></>}
    </SidePanel>
  );
}
