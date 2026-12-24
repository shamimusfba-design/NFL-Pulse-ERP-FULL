'use client';
import React, { useMemo, useRef, useState } from 'react';
import { Bar as RBar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtDate } from '../../lib/format';
import { FX_BAR, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Button, Card, DataGrid, GridColumn, ToastProvider, useToast } from '../ui';
import { Tools, day, Facts, Field, kg, Kpis, LinePicker, LoadError, N, newId, Num, Pick, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, useLists } from './kit';
import { readYarnBook, yarnTemplate } from './yarn-import';

const COUNT: StatusMap = { OK: ['Enough', 'green'], BELOW_MOQ_COVERED: ['Low, on order', 'amber'], PIPELINE_LOW: ['Order now', 'red'], NO_MOQ: ['No MOQ', null] };
const QC: StatusMap = { PASSED: ['Passed', 'green'], PENDING: ['Pending', 'amber'], HOLD: ['Hold', 'amber'], REJECTED: ['Rejected', 'red'] };
const REQ: StatusMap = { PENDING_STORE: ['Store review', 'amber'], WITH_PURCHASE: ['To order', 'red'], ORDERED: ['Ordered', 'blue'], PARTLY_RECEIVED: ['Partly received', 'amber'], RECEIVED: ['Received', 'green'], RETURNED: ['Returned', null], CANCELLED: ['Cancelled', null] };
const PIPE: StatusMap = { ORDERED: ['Ordered', 'blue'], LC_OPENED: ['LC opened', 'blue'], SHIPPED: ['Shipped', 'blue'], IN_TRANSIT: ['In transit', 'amber'], AT_PORT: ['At port', 'amber'], PARTLY_RECEIVED: ['Partly received', 'amber'], RECEIVED: ['Received', 'green'], CANCELLED: ['Cancelled', null] };
const IDLE: StatusMap = { ACTIVE: ['Moving', 'green'], SLOW: ['Slow', 'amber'], DEAD: ['Dead', 'red'], NO_DATE: ['No date', null] };
const DEAD: [string, string][] = [['REVIEW', 'Review'], ['REALLOCATE', 'Use in another job'], ['RETURN_TO_SUPPLIER', 'Return to supplier'], ['SELL', 'Sell'], ['WRITE_OFF', 'Write off'], ['KEEP', 'Keep']];
const QC_OPTIONS = Object.keys(QC).map((k) => [k, QC[k][0]] as [string, string]);

type View = 'purchase' | 'store';
type Row = Record<string, any>;
type Open = { kind: 'req' | 'po' | 'receive' | 'issue' | 'import' } | { kind: 'reqView' | 'lot' | 'pipe'; row: Row };

export default function YarnWorkspace({ view }: { view: View }) {
  return <Shell title={view === 'purchase' ? 'Yarn Purchasing' : 'Yarn Store'}><ToastProvider><Workspace view={view} /></ToastProvider></Shell>;
}

function Workspace({ view }: { view: View }) {
  const { show } = useToast();
  const { data, ready, error, load } = useLists({ counts: '/yarn/counts', lots: '/yarn/lots?withStock=0', reqs: '/yarn/requisitions', pipe: '/yarn/pipeline', receipts: '/yarn/receipts', issues: '/yarn/issues' });
  const [tab, setTab] = useState<string>(view === 'purchase' ? 'need' : 'lots');
  const [open, setOpen] = useState<Open | null>(null);
  const counts: Row[] = data.counts || [], reqs: Row[] = data.reqs || [], pipe: Row[] = data.pipe || [], receipts: Row[] = data.receipts || [], issues: Row[] = data.issues || [];
  const allLots: Row[] = data.lots || [];
  const lots = allLots.filter((l) => l.balanceKg > 0);
  const lotOf = useMemo(() => new Map(allLots.map((l) => [l.id, l])), [allLots]);
  const pipeOf = useMemo(() => new Map(pipe.map((p) => [p.id, p])), [pipe]);
  const sum = (rows: Row[], f: (r: Row) => number) => rows.reduce((s, r) => s + f(r), 0);
  const openPipe = pipe.filter((p) => p.state !== 'CANCELLED' && p.balanceKg > 0);
  const done = (text: string) => { show(text); setOpen(null); return load(); };
  const loading = !ready && !error;

  const shortage = useMemo(() => counts.filter((c) => c.urgent > 0 || c.below).sort((a, b) => b.urgent - a.urgent).slice(0, 10).map((c) => ({ code: c.code, stock: c.phys, pipe: Math.max(0, c.pipe - c.overduePipe), short: c.urgent })), [counts]);

  const num = (key: string, header: string, f: (r: Row) => number, width = 110): GridColumn<Row> => ({ key, header, width, numeric: true, total: true, unit: 'kg', value: (r) => Math.round(f(r)) });
  const text = (key: string, header: string, width = 120, f?: (r: Row) => string): GridColumn<Row> => ({ key, header, width, value: f || ((r) => r[key] || '') });
  const date = (key: string, header: string): GridColumn<Row> => ({ key, header, width: 90, value: (r) => (r[key] ? fmtDate(day(r[key])) : '') });
  const stat = (key: string, header: string, map: StatusMap, width = 125): GridColumn<Row> => ({ key, header, width, value: (r) => statusText(map, r[key]), render: (r) => <Status map={map} value={r[key]} /> });

  const need: GridColumn<Row>[] = [text('code', 'Count', 170), text('composition', 'Composition', 130), text('shade', 'Shade', 80), num('phys', 'Stock', (r) => r.phys), num('holdKg', 'QC hold', (r) => r.holdKg, 90), num('pipe', 'On order', (r) => r.pipe), num('overduePipe', 'Overdue', (r) => r.overduePipe, 95), num('need', 'Knitting need', (r) => r.need, 120), num('moq', 'MOQ', (r) => r.moq, 95), num('urgent', 'To order', (r) => r.urgent), stat('status', 'Status', COUNT)];
  const req: GridColumn<Row>[] = [text('reqNo', 'Requisition', 125), date('createdAt', 'Date'), text('buyerName', 'Buyer', 130), text('styleNo', 'Style', 130), text('counts', 'Yarn', 240, (r) => (r.lines || []).map((l: Row) => l.countCode).join(', ')), num('totalKg', 'Quantity', (r) => N(r.totalKg)), text('basis', 'Basis', 105, (r) => (r.basis === 'PROJECTED' ? 'Projected' : 'Confirmed')), date('requiredDate', 'Need by'), stat('state', 'Status', REQ, 130), text('returnNote', 'Remarks', 180, (r) => r.returnNote || r.note || '')];
  const po: GridColumn<Row>[] = [text('poNo', 'PO', 120), text('supplier', 'Supplier', 150), text('countCode', 'Count', 160), num('orderedKg', 'Ordered', (r) => N(r.orderedKg)), num('receivedKg', 'Received', (r) => N(r.receivedKg)), num('balanceKg', 'Balance', (r) => r.balanceKg), text('piNo', 'PI', 100), text('lcNo', 'LC', 110), { key: 'eta', header: 'ETA', width: 95, value: (r) => (r.eta ? fmtDate(day(r.eta)) : ''), render: (r) => (r.eta ? <span style={r.overdue ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{fmtDate(day(r.eta))}</span> : '') }, stat('state', 'Status', PIPE, 130)];
  const lot: GridColumn<Row>[] = [text('yarnDesc', 'Yarn', 240), text('countCode', 'Count', 140), text('lotNo', 'Lot', 100), text('lpNo', 'LP no.', 95), text('supplier', 'Supplier', 130), text('location', 'Location', 110), num('balanceKg', 'Stock', (r) => r.balanceKg), date('receivedAt', 'Received'), { key: 'idleDays', header: 'Idle days', width: 95, numeric: true, value: (r) => r.idleDays }, stat('idleClass', 'Movement', IDLE, 100), stat('qcStatus', 'QC', QC, 100), text('deadAction', 'Action', 150, (r) => DEAD.find(([k]) => k === r.deadAction)?.[1] || '')];
  const L = (r: Row) => lotOf.get(r.lotId) || {}, PL = (r: Row) => pipeOf.get(r.purchaseLineId) || {};
  const grn: GridColumn<Row>[] = [text('grnNo', 'GRN', 130), date('date', 'Date'), text('po', 'PO', 110, (r) => PL(r).poNo || ''), text('supplier', 'Supplier', 140, (r) => PL(r).supplier || ''), text('yarn', 'Yarn', 220, (r) => L(r).yarnDesc || ''), text('lot', 'Lot', 100, (r) => L(r).lotNo || ''), num('kg', 'Received', (r) => N(r.kg)), { key: 'bags', header: 'Bags', width: 75, numeric: true, value: (r) => r.bags }, text('challanNo', 'Challan', 110), text('invoiceNo', 'Invoice', 110), stat('qcStatus', 'QC', QC, 100)];
  const iss: GridColumn<Row>[] = [text('issueNo', 'Issue', 130), date('date', 'Date'), text('jobCode', 'Job', 130), text('colour', 'Colour', 130), text('party', 'Issued to', 140), text('programNo', 'Program', 100), text('yarn', 'Yarn', 220, (r) => L(r).yarnDesc || ''), text('lot', 'Lot', 100, (r) => L(r).lotNo || ''), num('kg', 'Issued', (r) => N(r.kg)), text('challanNo', 'Challan', 110)];

  const axis = { fontSize: 11, fill: 'var(--nos-ink-3)' };
  const waiting = reqs.filter((r) => r.state === 'PENDING_STORE' || r.state === 'WITH_PURCHASE').length;
  return (
    <div className="fl-page">
      <Tools>
        {view === 'purchase'
          ? <><Button variant="primary" onClick={() => setOpen({ kind: 'req' })}>+ Requisition</Button><Button onClick={() => setOpen({ kind: 'po' })}>+ Purchase order</Button></>
          : <><Button variant="primary" onClick={() => setOpen({ kind: 'receive' })}>+ Receive</Button><Button onClick={() => setOpen({ kind: 'issue' })}>+ Issue</Button><Button onClick={() => setOpen({ kind: 'import' })}>Import</Button></>}
        <span className="spacer" />
        {view === 'purchase'
          ? <Tabs value={tab} onChange={setTab} items={[['need', 'Stock and need'], ['reqs', 'Requisitions', waiting], ['pipe', 'Purchase orders', openPipe.length]]} />
          : <Tabs value={tab} onChange={setTab} items={[['lots', 'Lots'], ['receipts', 'Receipts'], ['issues', 'Issues']]} />}
      </Tools>
      <LoadError error={error} retry={load} />
      {view === 'purchase'
        ? <Kpis items={[
          { label: 'Stock', value: sum(lots, (l) => l.balanceKg), unit: 'kg', tone: 'green' }, { label: 'On order', value: sum(openPipe, (p) => p.balanceKg), unit: 'kg', tone: 'blue' },
          { label: 'Overdue deliveries', value: sum(openPipe.filter((p) => p.overdue), (p) => p.balanceKg), unit: 'kg', tone: 'red' }, { label: 'Knitting need', value: sum(counts, (c) => c.need), unit: 'kg', tone: 'amber' }, { label: 'To order', value: sum(counts, (c) => c.urgent), unit: 'kg', tone: 'red' }]} />
        : <Kpis items={[
          { label: 'Stock', value: sum(lots, (l) => l.balanceKg), unit: 'kg', tone: 'green' }, { label: 'Not passed QC', value: sum(lots.filter((l) => l.qcStatus !== 'PASSED'), (l) => l.balanceKg), unit: 'kg', tone: 'amber' },
          { label: 'Slow, 91 to 180 days', value: sum(lots.filter((l) => l.idleClass === 'SLOW'), (l) => l.balanceKg), unit: 'kg', tone: 'amber' }, { label: 'Dead, over 180 days', value: sum(lots.filter((l) => l.idleClass === 'DEAD'), (l) => l.balanceKg), unit: 'kg', tone: 'red' }, { label: 'To receive', value: sum(openPipe, (p) => p.balanceKg), unit: 'kg', tone: 'blue' }]} />}
      {tab === 'need' && shortage.length > 0 && <Card title="Counts to order (kg)">
        <ResponsiveContainer width="100%" height={230}>
          <BarChart data={shortage} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="code" tick={axis} tickLine={false} axisLine={false} interval={0} /><YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={kg} width={54} />
            <Tooltip formatter={(v) => `${kg(v)} kg`} /><Legend wrapperStyle={{ fontSize: 12 }} />
            <RBar {...FX_BAR} stackId="a" dataKey="stock" name="Stock" fill="#16a34a" maxBarSize={44} /><RBar {...FX_BAR} stackId="a" dataKey="pipe" name="On order" fill="#2563eb" maxBarSize={44} /><RBar {...FX_BAR} stackId="a" dataKey="short" name="To order" fill="#dc2626" maxBarSize={44} />
          </BarChart>
        </ResponsiveContainer>
      </Card>}
      {tab === 'need' && <DataGrid storageKey="yarn-need" exportName="yarn-stock-need" rows={counts} columns={need} rowKey={(r) => r.code} loading={loading} emptyText="No yarn counts yet" />}
      {tab === 'reqs' && <DataGrid storageKey="yarn-reqs" exportName="yarn-requisitions" rows={reqs} columns={req} rowKey={(r) => r.id} loading={loading} emptyText="No requisitions yet" onRowClick={(row) => setOpen({ kind: 'reqView', row })} />}
      {tab === 'pipe' && <DataGrid storageKey="yarn-pipe" exportName="yarn-purchase-orders" rows={pipe} columns={po} rowKey={(r) => r.id} loading={loading} emptyText="No purchase orders yet" onRowClick={(row) => row.balanceKg > 0 && row.state !== 'CANCELLED' && setOpen({ kind: 'pipe', row })} />}
      {tab === 'lots' && <DataGrid storageKey="yarn-lots" exportName="yarn-lots" rows={lots} columns={lot} rowKey={(r) => r.id} loading={loading} emptyText="No yarn in stock" onRowClick={(row) => setOpen({ kind: 'lot', row })} />}
      {tab === 'receipts' && <DataGrid storageKey="yarn-grn" exportName="yarn-receipts" rows={receipts} columns={grn} rowKey={(r) => r.id} loading={loading} emptyText="No receipts yet" />}
      {tab === 'issues' && <DataGrid storageKey="yarn-issues" exportName="yarn-issues" rows={issues} columns={iss} rowKey={(r) => r.id} loading={loading} emptyText="No issues yet" />}

      {open?.kind === 'req' && <ReqPanel counts={counts} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'reqView' && <ReqPanel counts={counts} row={open.row} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'po' && <PoPanel counts={counts} reqs={reqs.filter((r) => r.state === 'WITH_PURCHASE')} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'pipe' && <PipePanel row={open.row} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'receive' && <ReceivePanel pipe={openPipe} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'issue' && <IssuePanel lots={lots} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'lot' && <LotPanel row={open.row} issues={issues.filter((i) => i.lotId === open.row.id)} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'import' && <YarnImport onClose={() => setOpen(null)} onDone={done} />}
    </div>
  );
}

type P = { onClose: () => void; onDone: (text: string) => Promise<void> };
type LineDraft = { countCode: string; kg: string };
function LineEditor({ counts, lines, onChange, locked }: { counts: Row[]; lines: LineDraft[]; onChange: (l: LineDraft[]) => void; locked?: boolean }) {
  const edit = (i: number, p: Partial<LineDraft>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  return (
    <div className="fl-f fl-wide">Yarn and kg
      <datalist id="yarn-counts">{counts.map((c) => <option key={c.code} value={c.code} />)}</datalist>
      <div className="fb-lines">{lines.map((l, i) => <div key={i}>
        <Text list="yarn-counts" aria-label="Yarn count" placeholder="Count" value={l.countCode} readOnly={locked} onText={(countCode) => edit(i, { countCode })} />
        <Num aria-label="Kg" value={l.kg} readOnly={locked} onText={(v) => edit(i, { kg: v })} />
        {!locked && lines.length > 1 && <Button type="button" size="sm" variant="quiet" aria-label="Remove line" onClick={() => onChange(lines.filter((_, j) => j !== i))}>✕</Button>}
      </div>)}</div>
      {!locked && <span><Button type="button" size="sm" onClick={() => onChange([...lines, { countCode: '', kg: '' }])}>+ Line</Button></span>}
    </div>
  );
}
const cleanLines = (lines: LineDraft[]) => { const out = lines.filter((l) => l.countCode.trim() || N(l.kg)).map((l) => ({ countCode: l.countCode.trim(), kg: N(l.kg) })); if (!out.length || out.some((l) => !l.countCode || !(l.kg > 0))) throw new Error('Every line needs a count and kg'); return out; };

function ReqPanel({ counts, row, onClose, onDone }: P & { counts: Row[]; row?: Row }) {
  const [f, setF] = useState({ buyer: row?.buyerName || '', style: row?.styleNo || '', basis: row?.basis || 'CONFIRMED', requiredDate: day(row?.requiredDate), note: row?.note || '' });
  const [lines, setLines] = useState<LineDraft[]>(row ? row.lines.map((l: Row) => ({ countCode: l.countCode, kg: String(l.kg) })) : [{ countCode: '', kg: '' }]);
  const [back, setBack] = useState(''); const [returning, setReturning] = useState(false); const edited = useRef(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const review = row?.state === 'PENDING_STORE'; const locked = Boolean(row) && !review;
  const body = () => ({ buyer: f.buyer || undefined, style: f.style || undefined, basis: f.basis, requiredDate: f.requiredDate || undefined, note: f.note || undefined, lines: cleanLines(lines) });
  const save = async () => {
    if (!row) { const r = await post('/yarn/requisitions', body()); return onDone(`Requisition ${r.reqNo} saved`); }
    if (returning) { await post(`/yarn/requisitions/${row.id}/return`, { note: back }); return onDone(`${row.reqNo} returned`); }
    await post(`/yarn/requisitions/${row.id}`, body(), 'PUT'); edited.current = true;
    try { await post(`/yarn/requisitions/${row.id}/approve`); } catch (e: any) { throw new Error(`The changes are saved, but not approved: ${e.message}`); }
    return onDone(`${row.reqNo} approved`);
  };
  return (
    <SidePanel title={row ? row.reqNo : 'Yarn requisition'} onClose={() => (edited.current && row ? onDone(`${row.reqNo} changed, not approved`) : onClose())} onSave={locked ? undefined : save} saveLabel={!row ? 'Save' : returning ? 'Return' : 'Approve'} tone={returning ? 'danger' : 'primary'} extra={review && <Button type="button" onClick={() => setReturning(!returning)}>{returning ? 'Back' : 'Return'}</Button>}>
      <Field label="Buyer"><Text value={f.buyer} readOnly={Boolean(row)} maxLength={40} onText={set('buyer')} /></Field>
      <Field label="Style"><Text value={f.style} readOnly={Boolean(row)} maxLength={60} onText={set('style')} /></Field>
      <Field label="Basis"><Pick value={f.basis} disabled={locked} onText={set('basis')} options={[['CONFIRMED', 'Confirmed order'], ['PROJECTED', 'Projected']]} /></Field>
      <Field label="Need by"><Text type="date" value={f.requiredDate} readOnly={locked} onText={set('requiredDate')} /></Field>
      <LineEditor counts={counts} lines={lines} onChange={setLines} locked={locked} />
      {returning ? <Field label="Reason for return" wide><Text required autoFocus value={back} maxLength={300} onText={setBack} /></Field> : <Field label="Remarks" wide><Text value={f.note} readOnly={locked} maxLength={300} onText={set('note')} /></Field>}
    </SidePanel>
  );
}

function PoPanel({ counts, reqs, onClose, onDone }: P & { counts: Row[]; reqs: Row[] }) {
  const [f, setF] = useState({ requisitionId: '', supplier: '', poNo: '', piNo: '', lcNo: '', lcDate: '', eta: '' });
  const [lines, setLines] = useState<LineDraft[]>([{ countCode: '', kg: '' }]);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const pick = (id: string) => { set('requisitionId')(id); const r = reqs.find((x) => x.id === id); setLines(r ? r.lines.map((l: Row) => ({ countCode: l.countCode, kg: String(l.kg) })) : [{ countCode: '', kg: '' }]); };
  return (
    <SidePanel title="Yarn purchase order" onClose={onClose} onSave={async () => { await post('/yarn/purchase-orders', { ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), supplier: f.supplier, poNo: f.poNo, lines: cleanLines(lines) }); return onDone(`PO ${f.poNo} saved`); }}>
      <Field label="Requisition" wide><Pick value={f.requisitionId} onText={pick} empty="Without requisition" options={reqs.map((r) => [r.id, `${r.reqNo} · ${r.styleNo || r.buyerName || 'Stock'} · ${kg(r.totalKg)} kg`])} /></Field>
      <Field label="PO no."><Text required value={f.poNo} maxLength={40} onText={set('poNo')} /></Field>
      <Field label="Supplier"><Text required value={f.supplier} maxLength={60} onText={set('supplier')} /></Field>
      <Field label="PI no."><Text value={f.piNo} onText={set('piNo')} /></Field>
      <Field label="ETA"><Text type="date" value={f.eta} onText={set('eta')} /></Field>
      <Field label="LC no."><Text value={f.lcNo} onText={set('lcNo')} /></Field>
      <Field label="LC date"><Text type="date" value={f.lcDate} onText={set('lcDate')} /></Field>
      <LineEditor counts={counts} lines={lines} onChange={setLines} />
    </SidePanel>
  );
}

function PipePanel({ row, onClose, onDone }: P & { row: Row }) {
  const [status, setStatus] = useState(row.status); const [eta, setEta] = useState(day(row.eta));
  return (
    <SidePanel title={`PO ${row.poNo}`} onClose={onClose} onSave={async () => { await post(`/yarn/pipeline/${row.id}`, { status, eta: eta || undefined }, 'PATCH'); return onDone(`PO ${row.poNo} updated`); }}>
      <Facts rows={[['Yarn', row.countCode], ['Supplier', row.supplier], ['Ordered', `${kg(row.orderedKg)} kg`], ['Balance', `${kg(row.balanceKg)} kg`]]} />
      <Field label="Status"><Pick value={status} onText={setStatus} options={['ORDERED', 'LC_OPENED', 'SHIPPED', 'IN_TRANSIT', 'AT_PORT', 'CANCELLED'].map((k) => [k, PIPE[k][0]] as [string, string])} /></Field>
      <Field label="ETA"><Text type="date" value={eta} onText={setEta} /></Field>
    </SidePanel>
  );
}

function ReceivePanel({ pipe, onClose, onDone }: P & { pipe: Row[] }) {
  const [p, setP] = useState<Row | null>(null); const [ref] = useState(newId);
  const [f, setF] = useState({ date: todayDhaka(), yarnDesc: '', lotNo: '', lpNo: '', location: '', invoiceNo: '', challanNo: '', bags: '', cones: '', kg: '', qcStatus: 'PENDING' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <SidePanel title="Receive yarn" onClose={onClose} disabled={!p} onSave={async () => {
      const { bags, cones, kg: q, ...rest } = f;
      const r = await post('/yarn/receipts', { ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v)), purchaseLineId: p!.id, kg: N(q), bags: bags ? N(bags) : undefined, cones: cones ? N(cones) : undefined, clientRef: ref });
      return onDone(`${r.grnNo || r.receipt?.grnNo}: ${kg(q)} kg received`);
    }}>
      <LinePicker label="Purchase order" rows={pipe} value={p} onPick={(r) => { setP(r); if (r) set('yarnDesc')(r.countCode); }} id={(r) => r.id} text={(r) => `${r.poNo} · ${r.countCode}`} sub={(r) => `${r.supplier} · ${kg(r.balanceKg)} kg to come`} />
      {p && <>
        <Field label="Date"><Text type="date" required max={todayDhaka()} value={f.date} onText={set('date')} /></Field>
        <Field label="Received (kg)"><Num required value={f.kg} onText={set('kg')} /></Field>
        <Field label="Yarn description" wide><Text required maxLength={160} value={f.yarnDesc} onText={set('yarnDesc')} /></Field>
        <Field label="Lot no."><Text required maxLength={40} value={f.lotNo} onText={set('lotNo')} /></Field>
        <Field label="LP no."><Text value={f.lpNo} onText={set('lpNo')} /></Field>
        <Field label="Challan no."><Text value={f.challanNo} onText={set('challanNo')} /></Field>
        <Field label="Invoice no."><Text value={f.invoiceNo} onText={set('invoiceNo')} /></Field>
        <Field label="Bags"><Num step={1} value={f.bags} onText={set('bags')} /></Field>
        <Field label="Cones"><Num step={1} value={f.cones} onText={set('cones')} /></Field>
        <Field label="Location"><Text value={f.location} onText={set('location')} /></Field>
        <Field label="QC"><Pick value={f.qcStatus} onText={set('qcStatus')} options={QC_OPTIONS} /></Field>
      </>}
    </SidePanel>
  );
}

function IssuePanel({ lots, onClose, onDone }: P & { lots: Row[] }) {
  const { data } = useLists({ lines: '/knitting/lines' });
  const [l, setL] = useState<Row | null>(null); const [k, setK] = useState<Row | null>(null); const [ref] = useState(newId);
  const [f, setF] = useState({ date: todayDhaka(), jobCode: '', colour: '', party: 'NFL Knitting', programNo: '', kg: '', bags: '', challanNo: '' });
  const set = (key: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [key]: v }));
  const lines: Row[] = (data.lines || []).filter((x: Row) => x.status !== 'DONE');
  return (
    <SidePanel title="Issue yarn" onClose={onClose} disabled={!l} onSave={async () => {
      const r = await post('/yarn/issues', { lotId: l!.id, knitLineId: k?.id, jobCode: f.jobCode, colour: f.colour || undefined, party: f.party, programNo: f.programNo, date: f.date, kg: N(f.kg), bags: f.bags ? N(f.bags) : undefined, challanNo: f.challanNo || undefined, clientRef: ref });
      return onDone(`${r.issueNo || r.issue?.issueNo}: ${kg(f.kg)} kg issued`);
    }}>
      <LinePicker label="Lot" rows={lots.filter((x) => x.qcStatus === 'PASSED')} value={l} onPick={setL} id={(r) => r.id} text={(r) => `${r.yarnDesc} · ${r.lotNo}`} sub={(r) => `${kg(r.balanceKg)} kg${r.location ? ` · ${r.location}` : ''}`} />
      {l && <LinePicker label="Knitting line" rows={lines} value={k} id={(r) => r.id} text={(r) => `${r.jobCode} · ${r.colour}`} sub={(r) => `${r.fabric} · ${kg(r.balanceKg)} kg to knit`} onPick={(r) => { setK(r); if (r) setF((x) => ({ ...x, jobCode: r.jobCode, colour: r.colour, programNo: r.programNo || x.programNo, party: r.mode === 'IN_HOUSE' ? 'NFL Knitting' : r.outside?.factory || '' })); }} />}
      {l && <>
        <Field label="Job no."><Text required maxLength={60} value={f.jobCode} onText={set('jobCode')} /></Field>
        <Field label="Colour"><Text value={f.colour} onText={set('colour')} /></Field>
        <Field label="Issued to"><Text required maxLength={60} value={f.party} onText={set('party')} /></Field>
        <Field label="Program no."><Text required maxLength={40} value={f.programNo} onText={set('programNo')} /></Field>
        <Field label="Date"><Text type="date" required max={todayDhaka()} value={f.date} onText={set('date')} /></Field>
        <Field label="Issue (kg)"><Num required max={l.balanceKg} value={f.kg} onText={set('kg')} /></Field>
        <Field label="Bags"><Num step={1} value={f.bags} onText={set('bags')} /></Field>
        <Field label="Challan no."><Text value={f.challanNo} onText={set('challanNo')} /></Field>
      </>}
    </SidePanel>
  );
}

function LotPanel({ row, issues, onClose, onDone }: P & { row: Row; issues: Row[] }) {
  const parties = [...new Set(issues.map((i) => i.party as string))];
  const [qc, setQc] = useState(row.qcStatus); const [dead, setDead] = useState(row.deadAction || ''); const [note, setNote] = useState('');
  const [ret, setRet] = useState({ party: parties[0] || '', kg: '', reason: '' });
  const saved = useRef<string[]>([]), sentQc = useRef(''), sentDead = useRef(''); const [ref] = useState(newId);
  return (
    <SidePanel title={`Lot ${row.lotNo}`} onClose={() => (saved.current.length ? onDone(`Lot ${row.lotNo}: ${saved.current.join(', ')}`) : onClose())} onSave={async () => {
      const said = saved.current; // a second try after an error sends only what is not saved yet
      try {
        if (qc !== (sentQc.current || row.qcStatus)) { await post(`/yarn/lots/${row.id}/qc`, { qcStatus: qc }, 'PATCH'); sentQc.current = qc; said.push(`QC ${QC[qc][0].toLowerCase()}`); }
        if (dead && `${dead}|${note}` !== (sentDead.current || `${row.deadAction || ''}|`)) { await post(`/yarn/lots/${row.id}/dead-action`, { action: dead, note: note || undefined }, 'PUT'); sentDead.current = `${dead}|${note}`; if (!said.includes('action saved')) said.push('action saved'); }
        if (N(ret.kg) > 0) { await post('/yarn/returns', { lotId: row.id, party: ret.party, date: todayDhaka(), kg: N(ret.kg), reason: ret.reason || undefined, clientRef: ref }); said.push(`${kg(ret.kg)} kg returned`); }
      } catch (e: any) { throw new Error(said.length ? `Saved: ${said.join(', ')}. Not saved: ${e.message}` : e.message); }
      if (!said.length) throw new Error('Nothing changed');
      return onDone(`Lot ${row.lotNo}: ${said.join(', ')}`);
    }}>
      <Facts rows={[['Yarn', row.yarnDesc], ['Stock', `${kg(row.balanceKg)} kg`], ['Supplier', row.supplier], ['LP no.', row.lpNo], ['LC', row.lcNo], ['Location', row.location], ['Received', row.receivedAt && fmtDate(row.receivedAt)], ['Idle', row.idleDays != null && `${row.idleDays} days`]]} />
      <Field label="QC"><Pick value={qc} onText={setQc} options={QC_OPTIONS} /></Field>
      {row.idleClass !== 'ACTIVE' && <><Field label="Slow stock action"><Pick value={dead} onText={setDead} empty="Select" options={DEAD} /></Field><Field label="Remarks" wide><Text value={note} onText={setNote} /></Field></>}
      {parties.length > 0 && <>
        <h3 className="fb-h fl-wide">Return to store</h3>
        <Field label="From"><Pick value={ret.party} onText={(party) => setRet({ ...ret, party })} options={parties} /></Field>
        <Field label="Return (kg)"><Num value={ret.kg} onText={(v) => setRet({ ...ret, kg: v })} /></Field>
        <Field label="Reason" wide><Text value={ret.reason} onText={(reason) => setRet({ ...ret, reason })} /></Field>
      </>}
    </SidePanel>
  );
}

function YarnImport({ onClose, onDone }: P) {
  const [asOf, setAsOf] = useState(todayDhaka()); const [book, setBook] = useState<Awaited<ReturnType<typeof readYarnBook>> | null>(null); const [bad, setBad] = useState('');
  const asked = useRef(0);
  const pick = async (file?: File) => { const n = ++asked.current; setBook(null); setBad(''); if (!file) return; try { const b = await readYarnBook(file); if (n === asked.current) setBook(b); } catch (e: any) { if (n === asked.current) setBad(e.message); } };
  return (
    <SidePanel title="Import yarn stock" onClose={onClose} disabled={!book} saveLabel={book ? `Save ${kg(book.lots.length)} lots` : 'Save'} extra={<Button type="button" onClick={yarnTemplate}>Blank sheet</Button>} onSave={async () => { const r = await post('/yarn/import', { asOf, counts: book!.counts, lots: book!.lots }); return onDone(`${kg(r.lotsWithOpening)} lots and ${kg(r.counts)} counts saved`); }}>
      <Field label="Stock date"><Text type="date" required max={todayDhaka()} value={asOf} onText={setAsOf} /></Field>
      <Field label="File" wide><input className="fl-input" type="file" accept=".xlsx,.xls" onChange={(e) => pick(e.target.files?.[0])} /></Field>
      {bad && <div className="fl-wide" style={{ color: 'var(--nos-balance)', fontSize: 13 }}>{bad}</div>}
      {book && <Facts rows={[['Lots', kg(book.lots.length)], ['Stock', `${kg(book.lots.reduce((s, l) => s + l.closingKg, 0))} kg`], ['Counts with MOQ', kg(book.counts.length)], ['Lots without a count', kg(book.lots.filter((l) => !l.countCode).length)]]} />}
    </SidePanel>
  );
}
