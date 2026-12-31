'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import { Alert, Badge, Button, Card, DataGrid, type GridColumn } from '../ui';
import { fmtDate, fmtNum } from '../../lib/format';
import { applyLineReturn, cancelGatePass, deliverAll, deliveredBefore, inHouseState, inStockQty, issuableQty, jobOfPass, personName, shortItems, undoDelivery, type GatePass, type TrimsJob } from '../../lib/trims-store';
import { linePartsIn, partsOf } from '../../lib/trims-name';
import { PAPERS, PrintFacts, PrintSheet, PrintSigns, PrintView } from '../print/PrintView';
import { showQty } from './BinCard';
import GoodsForm from './GoodsForm';
import { focusFirst } from '../shell/keyboard';
import { AskReason, BackButton, Facts, InHouseBadge, Place, STATE, ShipBadge, SidePanel, dateCell, jobColumn, shipText, goodsOf, type ViewProps } from './shared';

/** Receive and issue on one page: the lists of jobs, and the entry of the job that was chosen. */
export default function GoodsView({ data, jobs, shows, today, update, canWrite, openJob, printBin, notify, jobId, setJobId }: ViewProps & { jobId: string | null; setJobId: (id: string | null) => void }) {
  const [printing, setPrinting] = useState<GatePass | null>(null);
  const job = data.jobs.find((j) => j.id === jobId) ?? null;
  const passes = useMemo(() => data.gatePasses.filter((g) => shows(g, g.lines.map((l) => l.itemId))), [data.gatePasses, shows]);
  const [list, setList] = useState<'ALL' | 'DUE' | 'READY' | 'RETURN' | 'PASSES' | 'DELIVERED'>('ALL');
  const [opened, setOpened] = useState<string | null>(null);
  const pass = data.gatePasses.find((g) => g.no === opened) ?? null;
  const due = useMemo(() => jobs.filter((j) => shortItems(j).length > 0).sort((a, b) => (a.shipmentDate || '9').localeCompare(b.shipmentDate || '9')), [jobs]);
  const ready = useMemo(() => jobs.filter((j) => j.items.some((it) => issuableQty(it) > 0)), [jobs]);
  const open = useMemo(() => { const seen = new Set(due); return [...due, ...ready.filter((j) => !seen.has(j))]; }, [due, ready]);
  const issued = useMemo(() => jobs.filter((j) => j.items.some((it) => it.deliveredQty > 0)), [jobs]);
  const before = useMemo(() => deliveredBefore(data.movements), [data.movements]);
  const delivered = useMemo(() => jobs.filter((j) => j.items.some((it) => before.has(`${j.id}|${it.id}`))), [jobs, before]);
  const deliver = async (picked: TrimsJob[]) => {
    if (await update((d) => deliverAll(d, picked))) { notify(`${picked.length} ${picked.length === 1 ? 'job' : 'jobs'} delivered`); setJobId(null); }
  };
  const [undoing, setUndoing] = useState<TrimsJob[] | null>(null);
  const undo = async (picked: TrimsJob[], reason: string) => {
    setUndoing(null);
    if (await update((d) => undoDelivery(d, picked, reason))) notify(`${picked.length} ${picked.length === 1 ? 'job' : 'jobs'} back in stock`);
  };
  const back = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const m of data.movements) if (m.type === 'LINE_RETURN' && m.jobId && m.itemId) map.set(m.jobId, (map.get(m.jobId) ?? new Set()).add(m.itemId));
    return map;
  }, [data.movements]);
  const goodsColumns = useMemo((): GridColumn<TrimsJob>[] => [
    { key: 'buyer', header: 'Buyer', width: 130 },
    jobColumn((j) => j.jobNo),
    { key: 'styleNo', header: 'Style', width: 150 },
    { key: 'merchandiser', header: 'Merchandiser', width: 150, value: (j) => personName(j.merchandiser) },
    { key: 'sewingLine', header: 'Line', width: 100 },
    { key: 'items', header: 'Items', width: 90, numeric: true, total: true, value: (j) => j.items.length },
    { key: 'due', header: 'Items due', width: 110, numeric: true, total: true, value: (j) => shortItems(j).length },
    { key: 'stock', header: 'Items in stock', width: 130, numeric: true, total: true, value: (j) => j.items.filter((it) => issuableQty(it) > 0).length },
    { key: 'state', header: 'Trims', width: 130, value: (j) => STATE[inHouseState(j)].label, render: (j) => <InHouseBadge job={j} /> },
    { key: 'shipmentDate', header: 'Ship date', width: 110, value: (j) => (j.shipmentDate ? dateCell(j.shipmentDate) : '') },
    { key: 'tna', header: 'T&A', width: 130, value: (j) => shipText(j, today), render: (j) => <ShipBadge job={j} today={today} /> },
  ], [today]);
  const returnColumns = useMemo((): GridColumn<TrimsJob>[] => [
    { key: 'buyer', header: 'Buyer', width: 130 },
    jobColumn((j) => j.jobNo),
    { key: 'styleNo', header: 'Style', width: 150 },
    { key: 'sewingLine', header: 'Line', width: 100 },
    { key: 'issued', header: 'Items issued', width: 130, numeric: true, total: true, value: (j) => j.items.filter((it) => it.deliveredQty > 0).length },
    { key: 'back', header: 'Items returned', width: 140, numeric: true, total: true, value: (j) => back.get(j.id)?.size ?? 0 },
  ], [back]);
  const deliveredColumns = useMemo((): GridColumn<TrimsJob>[] => [
    { key: 'buyer', header: 'Buyer', width: 130 },
    jobColumn((j) => j.jobNo),
    { key: 'styleNo', header: 'Style', width: 150 },
    { key: 'delivered', header: 'Items delivered', width: 140, numeric: true, total: true, value: (j) => j.items.filter((it) => before.has(`${j.id}|${it.id}`)).length },
    { key: 'stock', header: 'Items in stock', width: 130, numeric: true, total: true, value: (j) => j.items.filter((it) => issuableQty(it) > 0).length },
  ], [before]);
  const columns = useMemo((): GridColumn<GatePass>[] => [
    { key: 'buyer', header: 'Buyer', width: 130 },
    jobColumn((g) => g.jobNo),
    { key: 'no', header: 'Gate pass', width: 230 },
    { key: 'day', header: 'Date', width: 100, value: (g) => fmtDate(g.issuedAt) },
    { key: 'sewingLine', header: 'Line', width: 110 },
    { key: 'receivedBy', header: 'Received by', width: 150 },
    { key: 'lines', header: 'Items', width: 90, numeric: true, total: true, value: (g) => g.lines.length },
    { key: 'state', header: 'Status', width: 110, value: (g) => (g.cancelledAt ? 'Cancelled' : 'Issued'), render: (g) => <Badge tone={g.cancelledAt ? 'balance' : 'done'}>{g.cancelledAt ? 'Cancelled' : 'Issued'}</Badge> },
    { key: 'print', header: 'Print', width: 90, filterable: false, value: () => '', render: (g) => !g.cancelledAt && <button type="button" className="ts-icon" aria-label={`Print ${g.no}`} onClick={(e) => { e.stopPropagation(); setPrinting(g); }}><Printer size={15} /></button> },
  ], []);
  return (
    <div className="ts-stack">
      {!job && (
        <div className="ts-chips">
          {([['ALL', 'All', open.length], ['DUE', 'To receive', due.length], ['READY', 'Ready to issue', ready.length], ['RETURN', 'Return from line', issued.length], ['PASSES', 'Gate passes', passes.length], ['DELIVERED', 'Delivery all', delivered.length]] as const)
            .filter(([key, , count]) => key !== 'DELIVERED' || count > 0 || list === key)
            .map(([key, label, count]) => <button key={key} type="button" className={list === key ? 'is-on' : ''} aria-pressed={list === key} onClick={() => setList(key)}>{label}<b>{fmtNum(count)}</b></button>)}
        </div>
      )}
      {job && list === 'RETURN'
        ? <ReturnForm key={job.id} job={job} update={update} notify={notify} openJob={openJob} onBack={() => setJobId(null)} />
        : job
        ? <GoodsForm key={job.id} job={job} data={data} today={today} issueFirst={list === 'READY'} printBin={printBin} update={update} notify={notify} openJob={openJob} onIssued={setPrinting} onDeliverAll={() => deliver([job])} onBack={() => setJobId(null)} />
        : list === 'DELIVERED'
        ? <DataGrid key="delivered" columns={deliveredColumns} rows={delivered} rowKey={(j) => j.id} frozenColumns={2} onRowClick={(j) => openJob(j.id)} selectable={canWrite} bulkActions={(picked) => <Button size="sm" onClick={() => setUndoing(picked)}>Undo</Button>} storageKey="trims-delivered" exportName="trims-delivered" />
        : list === 'RETURN'
        ? <DataGrid key="return" columns={returnColumns} rows={issued} rowKey={(j) => j.id} frozenColumns={2} onRowClick={(j) => setJobId(j.id)} storageKey="trims-line-return" exportName="trims-with-the-line" emptyText="Nothing issued yet" />
        : list !== 'PASSES'
        ? <DataGrid key={list} columns={goodsColumns} rows={list === 'ALL' ? open : list === 'DUE' ? due : ready} rowKey={(j) => j.id} frozenColumns={2} onRowClick={(j) => setJobId(j.id)} selectable bulkActions={(picked) => <><Button size="sm" variant="primary" onClick={() => printBin(goodsOf(picked))}><Printer size={15} />Bin cards</Button>{canWrite && list === 'READY' && <Button size="sm" onClick={() => deliver(picked)}>Delivery all</Button>}</>} storageKey="trims-goods" exportName={list === 'READY' ? 'trims-ready-to-issue' : list === 'DUE' ? 'trims-waiting' : 'trims-receive-issue'} emptyText={list === 'READY' ? 'No stock to issue' : 'No goods waiting'} />
        : <DataGrid key="passes" columns={columns} rows={passes} rowKey={(g) => g.no} frozenColumns={2} onRowClick={(g) => setOpened(g.no)} storageKey="trims-passes" exportName="trims-gate-passes" emptyText="No gate pass yet" />}
      {undoing && <SidePanel popup title="Undo delivery" subtitle={undoing.map((j) => j.jobNo).join(', ')} onClose={() => setUndoing(null)}><AskReason action="Undo delivery" onDone={(reason) => undo(undoing, reason)} onClose={() => setUndoing(null)} /></SidePanel>}
      {pass && <PassPanel key={pass.no} jobs={data.jobs} pass={pass} update={update} notify={notify} onClose={() => setOpened(null)} onPrint={() => setPrinting(pass)} onJob={() => { const j = jobOfPass(data, pass); if (j) openJob(j.id); }} />}
      {printing && <GatePassPrint jobs={data.jobs} pass={printing} onClose={() => setPrinting(null)} />}
    </div>
  );
}

const withParts = (jobs: TrimsJob[], pass: GatePass) => { const partsIn = linePartsIn(jobs); return pass.lines.map((l) => ({ l, part: partsIn(l) })); };

/** The gate pass (challan) that goes with the goods; the print window opens at once. */
export function GatePassPrint({ jobs, pass, onClose }: { jobs: TrimsJob[]; pass: GatePass; onClose: () => void }) {
  const lines = useMemo(() => withParts(jobs, pass), [jobs, pass]);
  return (
    <PrintView title="Gate pass" papers={[PAPERS.A4]} remember="gate-pass" now onClose={onClose}>
      {() => (
        <PrintSheet title="Trims & accessories gate pass" no={pass.no} updated={pass.issuedAt}>
          <PrintFacts items={[['Issue date', fmtDate(pass.issuedAt)], ['Buyer', pass.buyer], ['Job', pass.jobNo], ['Style', pass.styleNo], ['To', pass.sewingLine || 'Sewing floor'], ['Received by', pass.receivedBy], ['Items', fmtNum(pass.lines.length)], ['Status', pass.cancelledAt ? 'Cancelled' : 'Issued']]} />
          <table data-no-export="true">
            <thead><tr><th className="n">SL</th><th>Item</th><th>Colour</th><th>Measurement</th><th>From</th><th className="n">Quantity</th><th>Unit</th></tr></thead>
            <tbody>{lines.map(({ l, part }, i) => <tr key={i}><td className="n">{i + 1}</td><td className="wrap">{part.name}</td><td className="wrap">{part.colour}</td><td className="wrap">{part.measure}</td><td>{l.location}</td><td className="n">{showQty(l.qty)}</td><td>{l.unit}</td></tr>)}</tbody>
          </table>
          <PrintSigns names={['Store keeper', 'Store manager', 'Received by']} />
        </PrintSheet>
      )}
    </PrintView>
  );
}

/** Goods the line did not use. Only what was issued to the job can come back. */
function ReturnForm({ job, update, notify, openJob, onBack }: { job: TrimsJob; onBack: () => void } & Pick<ViewProps, 'update' | 'notify' | 'openJob'>) {
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => focusFirst(sheet.current, '.is-qty'), []);
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [line, setLine] = useState(job.sewingLine);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const issued = job.items.filter((it) => it.deliveredQty > 0);
  const bad = issued.some((it) => { const q = Number(qtys[it.id] || 0); return !(q >= 0) || q > it.deliveredQty; });
  const count = issued.filter((it) => Number(qtys[it.id] || 0) > 0).length;
  const save = async () => {
    setSaving(true);
    let lines = 0;
    const ok = await update((d) => {
      const current = d.jobs.find((j) => j.id === job.id);
      if (!current) return d;
      const r = applyLineReturn(current, Object.fromEntries(Object.entries(qtys).map(([k, v]) => [k, Number(v)])), { line: line.trim(), note: note.trim() });
      lines = r.movements.length;
      return lines ? { ...d, jobs: d.jobs.map((j) => (j === current ? r.job : j)), movements: [...r.movements, ...d.movements] } : d;
    });
    setSaving(false);
    if (!ok) return;
    if (!lines) return notify('Nothing left with the line to return', 'err');
    setQtys({});
    setNote('');
    notify(`${lines} ${lines === 1 ? 'item' : 'items'} back in stock`);
  };
  return (
    <Card title={<span className="ts-title"><BackButton onClick={onBack} /><button type="button" className="ts-link" onClick={() => openJob(job.id)}>Job {job.jobNo}</button> {job.buyer} · {job.styleNo}</span>}>
      <div className="ts-form is-slip">
        <label className="ts-field"><span>From line</span><input type="text" value={line} onChange={(e) => setLine(e.target.value)} /></label>
        <label className="ts-field"><span>Note</span><input type="text" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <div className="ts-scroll is-tall" ref={sheet}>
        <table className="ts-table ts-entry" data-no-export="true">
          <thead><tr><th>Item</th><th>Colour</th><th>Measurement</th><th>Unit</th><th>Delivered</th><th>Stock</th><th>Return now</th><th>Rack / shelf</th></tr></thead>
          <tbody>
            {issued.map((it) => { const part = partsOf(it); return (
              <tr key={it.id} className={Number(qtys[it.id] || 0) > 0 ? 'is-entered' : ''}>
                <td>{part.name}</td><td className="is-part">{part.colour}</td><td className="is-part">{part.measure}</td><td>{it.unit}</td><td>{fmtNum(it.deliveredQty)}</td><td className="is-done">{fmtNum(inStockQty(it))}</td>
                <td><input type="number" min={0} max={it.deliveredQty} step="any" inputMode="decimal" className="is-qty" aria-label={`Return ${it.itemName}`} value={qtys[it.id] ?? ''} onChange={(e) => setQtys((q) => ({ ...q, [it.id]: e.target.value }))} /></td>
                <td><Place item={it} /></td>
              </tr>
            ); })}
          </tbody>
        </table>
        {issued.length === 0 && <p className="ts-none">Nothing issued for this job</p>}
      </div>
      <div className="ts-actions">
        <span className={bad ? 'is-balance' : ''}>{bad ? 'Quantity is more than was issued' : `${count} items entered`}</span>
        <span className="spacer" />
        <Button variant="primary" data-enter="save" disabled={!count || bad || saving} onClick={save}>Save return</Button>
      </div>
    </Card>
  );
}

function PassPanel({ jobs, pass, update, notify, onClose, onPrint, onJob }: { jobs: TrimsJob[]; pass: GatePass; onClose: () => void; onPrint: () => void; onJob: () => void } & Pick<ViewProps, 'update' | 'notify'>) {
  const lines = useMemo(() => withParts(jobs, pass), [jobs, pass]);
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const cancel = async (reason: string) => {
    setSaving(true);
    let done = false;
    const ok = await update((d) => {
      const next = cancelGatePass(d, pass.no, reason);
      done = next !== null;
      return next ?? d;
    });
    setSaving(false);
    if (!ok) return;
    setAsking(false);
    if (done) notify('Gate pass cancelled, goods back in stock'); else notify('Some of these goods have already come back. Use Return from line for the rest.', 'err');
  };
  return (
    <SidePanel
      title={pass.no}
      subtitle={<button type="button" className="ts-link" onClick={onJob}>Job {pass.jobNo} · {pass.buyer}</button>}
      onClose={onClose}
      footer={!pass.cancelledAt && <><Button variant="quiet" onClick={() => setAsking(true)}>Cancel gate pass</Button><span className="spacer" /><Button variant="primary" onClick={onPrint}><Printer size={15} />Print</Button></>}
    >
      {asking && <AskReason action="Cancel gate pass" busy={saving} onDone={cancel} onClose={() => setAsking(false)} />}
      {pass.cancelledAt && <Alert tone="warn">Cancelled {fmtDate(pass.cancelledAt)}{pass.cancelledBy ? ` by ${pass.cancelledBy}` : ''}: {pass.cancelReason}</Alert>}
      <Facts items={[['Date', fmtDate(pass.issuedAt)], ['Line', pass.sewingLine], ['Received by', pass.receivedBy]]} />
      <div className="ts-scroll">
        <table className="ts-table" data-no-export="true">
          <thead><tr><th>Item</th><th>Colour</th><th>Measurement</th><th>Quantity</th><th>Unit</th></tr></thead>
          <tbody>{lines.map(({ l, part }) => <tr key={l.itemId}><td>{part.name}</td><td>{part.colour}</td><td>{part.measure}</td><td>{fmtNum(l.qty, Number.isInteger(l.qty) ? 0 : 2)}</td><td>{l.unit}</td></tr>)}</tbody>
        </table>
      </div>
    </SidePanel>
  );
}
