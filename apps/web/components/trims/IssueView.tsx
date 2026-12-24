'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { Badge, Button, Card, DataGrid, type GridColumn } from '../ui';
import { fmtDate, fmtNum } from '../../lib/format';
import { applyIssue, inHouseState, inStockQty, issuableQty, type GatePass, type TrimsJob } from '../../lib/trims-store';
import { BackButton, InHouseBadge, Place, QC, STATE, ShipBadge, jobColumn, shipText, type ViewProps } from './shared';

export default function IssueView({ data, jobs, today, update, openJob, notify, jobId, setJobId }: ViewProps & { jobId: string | null; setJobId: (id: string | null) => void }) {
  const [printing, setPrinting] = useState<GatePass | null>(null);
  const job = data.jobs.find((j) => j.id === jobId) ?? null;
  const passes = useMemo(() => { const nos = new Set(jobs.map((j) => j.jobNo)); return data.gatePasses.filter((g) => nos.has(g.jobNo)); }, [data.gatePasses, jobs]);
  const [list, setList] = useState<'READY' | 'PASSES'>('READY');
  const ready = useMemo(() => jobs.filter((j) => j.items.some((it) => issuableQty(it) > 0)), [jobs]);
  // The slip has to be on the page before the print window opens.
  useEffect(() => {
    if (!printing) return;
    const clear = () => setPrinting(null);
    window.addEventListener('afterprint', clear);
    window.print();
    return () => window.removeEventListener('afterprint', clear);
  }, [printing]);
  const readyColumns = useMemo((): GridColumn<TrimsJob>[] => [
    jobColumn((j) => j.jobNo),
    { key: 'buyer', header: 'Buyer', width: 130 },
    { key: 'styleNo', header: 'Style', width: 150 },
    { key: 'sewingLine', header: 'Line', width: 100 },
    { key: 'stock', header: 'Items in stock', width: 130, numeric: true, total: true, value: (j) => j.items.filter((it) => issuableQty(it) > 0).length },
    { key: 'items', header: 'All items', width: 110, numeric: true, total: true, value: (j) => j.items.length },
    { key: 'state', header: 'Trims', width: 130, value: (j) => STATE[inHouseState(j)].label, render: (j) => <InHouseBadge job={j} /> },
    { key: 'tna', header: 'T&A', width: 130, value: (j) => shipText(j, today), render: (j) => <ShipBadge job={j} today={today} /> },
  ], [today]);
  const columns = useMemo((): GridColumn<GatePass>[] => [
    { key: 'no', header: 'Gate pass', width: 230 },
    { key: 'day', header: 'Date', width: 100, value: (g) => fmtDate(g.issuedAt) },
    jobColumn((g) => g.jobNo),
    { key: 'buyer', header: 'Buyer', width: 130 },
    { key: 'sewingLine', header: 'Line', width: 110 },
    { key: 'receivedBy', header: 'Received by', width: 150 },
    { key: 'lines', header: 'Items', width: 90, numeric: true, total: true, value: (g) => g.lines.length },
    { key: 'print', header: 'Print', width: 90, filterable: false, value: () => '', render: (g) => <button type="button" className="ts-icon" aria-label={`Print ${g.no}`} onClick={(e) => { e.stopPropagation(); setPrinting(g); }}><Printer size={15} /></button> },
  ], []);
  return (
    <div className="ts-stack">
      {!job && (
        <div className="ts-chips">
          <button type="button" className={list === 'READY' ? 'is-on' : ''} aria-pressed={list === 'READY'} onClick={() => setList('READY')}>Ready to issue<b>{fmtNum(ready.length)}</b></button>
          <button type="button" className={list === 'PASSES' ? 'is-on' : ''} aria-pressed={list === 'PASSES'} onClick={() => setList('PASSES')}>Gate passes<b>{fmtNum(passes.length)}</b></button>
        </div>
      )}
      {job
        ? <IssueForm key={job.id} job={job} lines={[...new Set(data.jobs.map((j) => j.sewingLine).filter(Boolean))].sort()} update={update} notify={notify} openJob={openJob} onIssued={setPrinting} onBack={() => setJobId(null)} />
        : list === 'READY'
        ? <DataGrid key="ready" columns={readyColumns} rows={ready} rowKey={(j) => j.id} frozenColumns={1} onRowClick={(j) => setJobId(j.id)} storageKey="trims-ready" exportName="trims-ready-to-issue" emptyText="No stock to issue" />
        : <DataGrid key="passes" columns={columns} rows={passes} rowKey={(g) => g.no} onRowClick={(g) => { const j = data.jobs.find((x) => x.jobNo === g.jobNo && x.buyer === g.buyer); if (j) openJob(j.id); }} storageKey="trims-passes" exportName="trims-gate-passes" emptyText="No gate pass yet" />}
      {printing && (
        <div className="trims-gate-pass-print">
          <h2>Northern Fashions Ltd</h2>
          <h3>Trims &amp; Accessories Gate Pass: {printing.no}</h3>
          <p>Date: {fmtDate(printing.issuedAt)} · Job: {printing.jobNo} · Buyer: {printing.buyer} · Style: {printing.styleNo} · To: {printing.sewingLine || 'Sewing floor'}{printing.receivedBy ? ` · Received by: ${printing.receivedBy}` : ''}</p>
          <table data-no-export="true">
            <thead><tr><th>SL</th><th>Item</th><th>From</th><th>Qty</th><th>Unit</th></tr></thead>
            <tbody>{printing.lines.map((l, i) => <tr key={i}><td>{i + 1}</td><td>{l.itemName}</td><td>{l.location}</td><td>{fmtNum(l.qty, Number.isInteger(l.qty) ? 0 : 2)}</td><td>{l.unit}</td></tr>)}</tbody>
          </table>
          <div className="signatures"><span>Store Keeper</span><span>Store Manager</span><span>Received By</span></div>
        </div>
      )}
    </div>
  );
}

function IssueForm({ job, lines, update, notify, openJob, onIssued, onBack }: { job: TrimsJob; lines: string[]; onBack: () => void; onIssued: (g: GatePass) => void } & Pick<ViewProps, 'update' | 'notify' | 'openJob'>) {
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [line, setLine] = useState(job.sewingLine);
  const [by, setBy] = useState('');
  const [saving, setSaving] = useState(false);
  const stock = job.items.filter((it) => inStockQty(it) > 0);
  const bad = stock.filter((it) => { const q = Number(qtys[it.id] || 0); return !(q >= 0) || q > issuableQty(it); });
  const count = stock.filter((it) => Number(qtys[it.id] || 0) > 0).length;

  const issue = async (print: boolean) => {
    setSaving(true);
    let pass: GatePass | null = null;
    const ok = await update((d) => {
      const current = d.jobs.find((j) => j.id === job.id);
      if (!current) return d;
      const r = applyIssue(current, Object.fromEntries(Object.entries(qtys).map(([k, v]) => [k, Number(v)])), { line: line.trim(), receivedBy: by.trim() });
      pass = r.pass;
      if (!r.pass) return d;
      return { ...d, jobs: d.jobs.map((j) => (j === current ? r.job : j)), gatePasses: [r.pass, ...d.gatePasses], movements: [...r.movements, ...d.movements] };
    });
    setSaving(false);
    const done = pass as GatePass | null;
    if (!ok) return;
    if (!done) return notify('Nothing left in stock to issue', 'err');
    setQtys({});
    notify(`Gate pass ${done.no}`);
    if (print) onIssued(done);
  };

  return (
    <Card title={<span className="ts-title"><BackButton onClick={onBack} /><button type="button" className="ts-link" onClick={() => openJob(job.id)}>Job {job.jobNo}</button> {job.buyer} · {job.styleNo} <InHouseBadge job={job} /></span>}>
      <div className="ts-form is-slip">
        <label className="ts-field"><span>Line</span><input type="text" list="ts-lines" value={line} onChange={(e) => setLine(e.target.value)} /></label>
        <datalist id="ts-lines">{lines.map((l) => <option key={l} value={l} />)}</datalist>
        <label className="ts-field"><span>Received by</span><input type="text" value={by} onChange={(e) => setBy(e.target.value)} /></label>
        <Button onClick={() => setQtys(Object.fromEntries(stock.filter((it) => issuableQty(it) > 0).map((it) => [it.id, String(issuableQty(it))])))}>Issue all stock</Button>
      </div>
      <div className="ts-scroll is-tall">
        <table className="ts-table ts-entry" data-no-export="true">
          <thead><tr><th>Item</th><th>Rack / shelf</th><th>Unit</th><th>Issued</th><th>In stock</th><th>Issue now</th><th>Inspection</th></tr></thead>
          <tbody>
            {stock.map((it) => (
              <tr key={it.id} className={Number(qtys[it.id] || 0) > 0 ? 'is-entered' : ''}>
                <td>{it.itemName}</td><td><Place item={it} /></td><td>{it.unit}</td>
                <td>{fmtNum(it.deliveredQty)}</td><td className="is-done">{fmtNum(inStockQty(it))}</td>
                <td><input type="number" min={0} max={issuableQty(it)} step="any" inputMode="decimal" className="is-qty" aria-label={`Issue ${it.itemName}`} disabled={issuableQty(it) <= 0} value={qtys[it.id] ?? ''} onChange={(e) => setQtys((q) => ({ ...q, [it.id]: e.target.value }))} /></td>
                <td><Badge tone={QC[it.qualityStatus].tone}>{QC[it.qualityStatus].label}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
        {stock.length === 0 && <p className="ts-none">No stock for this job</p>}
      </div>
      <div className="ts-actions">
        <span className={bad.length ? 'is-balance' : ''}>{bad.length ? 'Quantity is more than the stock' : `${count} items entered`}</span>
        <span className="spacer" />
        <Button disabled={!count || bad.length > 0 || saving} onClick={() => issue(false)}>Issue</Button>
        <Button variant="primary" disabled={!count || bad.length > 0 || saving} onClick={() => issue(true)}><Printer size={15} />Issue and print</Button>
      </div>
    </Card>
  );
}
