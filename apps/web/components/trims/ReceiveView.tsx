'use client';
import { DateInput } from '../ui/DateInput';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import { Alert, Badge, Button, Card, DataGrid, type GridColumn } from '../ui';
import { fmtNum } from '../../lib/format';
import { applyReceive, checklistDue, personName, shortItems, type ReceiveEntry, type TrimsItem, type TrimsJob } from '../../lib/trims-store';
import type { QualityStatus } from '../../lib/trims-workbook-parser';
import { focusFirst } from '../shell/keyboard';
import { InHouseBadge, PlaceSelect, ShipBadge, dateCell, BackButton, jobColumn, shipText, type ViewProps } from './shared';

type Draft = Record<string, { qty?: string; qc?: QualityStatus; remarks?: string; rackNo?: string; shelfNo?: string }>;

export default function ReceiveView({ data, jobs, today, update, openJob, printBin, notify, jobId, setJobId }: ViewProps & { jobId: string | null; setJobId: (id: string | null) => void }) {
  const job = data.jobs.find((j) => j.id === jobId) ?? null;
  const waiting = useMemo(() => jobs.filter((j) => shortItems(j).length > 0).sort((a, b) => (a.shipmentDate || '9').localeCompare(b.shipmentDate || '9')), [jobs]);
  const columns = useMemo((): GridColumn<TrimsJob>[] => [
    { key: 'buyer', header: 'Buyer', width: 130 },
    jobColumn((j) => j.jobNo),
    { key: 'styleNo', header: 'Style', width: 150 },
    { key: 'merchandiser', header: 'Merchandiser', width: 150, value: (j) => personName(j.merchandiser) },
    { key: 'due', header: 'Items due', width: 110, numeric: true, total: true, value: (j) => shortItems(j).length },
    { key: 'shipmentDate', header: 'Ship date', width: 110, value: (j) => (j.shipmentDate ? dateCell(j.shipmentDate) : '') },
    { key: 'tna', header: 'T&A', width: 130, value: (j) => shipText(j, today), render: (j) => <ShipBadge job={j} today={today} /> },
  ], [today]);

  return (
    <div className="ts-stack">
      {job
        ? <ReceiveForm key={job.id} job={job} data={data} today={today} update={update} notify={notify} openJob={openJob} printBin={printBin} onBack={() => setJobId(null)} />
        : <DataGrid columns={columns} rows={waiting} rowKey={(j) => j.id} frozenColumns={2} onRowClick={(j) => setJobId(j.id)} storageKey="trims-receive" exportName="trims-waiting" emptyText="No goods waiting" />}
    </div>
  );
}

function ReceiveForm({ job, data, today, update, notify, openJob, printBin, onBack }: { job: TrimsJob; onBack: () => void } & Pick<ViewProps, 'data' | 'today' | 'update' | 'notify' | 'openJob' | 'printBin'>) {
  const [draft, setDraft] = useState<Draft>({});
  const [day, setDay] = useState(today);
  const [challan, setChallan] = useState('');
  const [dueOnly, setDueOnly] = useState(false);
  const [all, setAll] = useState({ rackNo: '', shelfNo: '' });
  const [saving, setSaving] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => focusFirst(sheet.current, '.is-qty'), []);
  const set = (id: string, patch: Draft[string]) => setDraft((d) => ({ ...d, [id]: { ...d[id], ...patch } }));

  const entryOf = (it: TrimsItem): ReceiveEntry => {
    const e = draft[it.id] ?? {};
    const receiveQty = Number(e.qty || 0);
    return {
      receiveQty,
      qualityStatus: e.qc ?? it.qualityStatus,
      failRemarks: e.remarks ?? (it.qualityStatus === 'FAIL' ? it.failRemarks : undefined),
      ...(e.rackNo === undefined ? {} : { rackNo: e.rackNo, shelfNo: e.shelfNo ?? '' }),
    };
  };
  const bad = job.items.filter((it) => !(entryOf(it).receiveQty >= 0));
  const over = job.items.filter((it) => { const q = entryOf(it).receiveQty; return q > 0 && it.totalOrderQty > 0 && it.receivedQty + q > it.totalOrderQty; });
  const failNoReason = job.items.filter((it) => entryOf(it).qualityStatus === 'FAIL' && !entryOf(it).failRemarks?.trim());
  const noShelf = job.items.filter((it) => entryOf(it).rackNo && !entryOf(it).shelfNo);
  const entered = job.items.filter((it) => entryOf(it).receiveQty > 0).length;
  const dirty = Object.keys(draft).length > 0;
  const blocked = !dirty || saving || bad.length > 0 || failNoReason.length > 0 || noShelf.length > 0;
  const items = dueOnly ? job.items.filter((it) => it.balanceQty > 0 || draft[it.id]) : job.items;

  const save = async (print = false) => {
    setSaving(true);
    const got = job.items.filter((it) => entryOf(it).receiveQty > 0).map((it) => ({ jobId: job.id, itemId: it.id }));
    const entries = Object.fromEntries(Object.keys(draft).flatMap((id) => { const it = job.items.find((x) => x.id === id); return it ? [[id, entryOf(it)]] : []; }));
    const ok = await update((d) => {
      const current = d.jobs.find((j) => j.id === job.id);
      if (!current) return d;
      const r = applyReceive(current, entries, { day, challan: challan.trim() });
      return { ...d, jobs: d.jobs.map((j) => (j === current ? r.job : j)), movements: [...r.movements, ...d.movements] };
    });
    setSaving(false);
    if (ok) { setDraft({}); setAll({ rackNo: '', shelfNo: '' }); setChallan(''); notify(entered > 0 ? `${entered} items received for job ${job.jobNo}` : `Job ${job.jobNo} saved`); if (print) printBin(got); }
  };

  return (
    <Card title={<span className="ts-title"><BackButton onClick={onBack} /><button type="button" className="ts-link" onClick={() => openJob(job.id)}>Job {job.jobNo}</button> {job.buyer} · {job.styleNo} <InHouseBadge job={job} /> <ShipBadge job={job} today={today} /></span>}>
      {checklistDue(job) && <Alert tone="warn" action={<Button size="sm" onClick={() => openJob(job.id)}>Open job</Button>}>Checklist not accepted.</Alert>}
      <div className="ts-form is-slip">
        <label className="ts-field"><span>Receive date</span><DateInput value={day} max={today} onChange={(e) => setDay(e.target.value || today)} /></label>
        <label className="ts-field"><span>Challan No</span><input type="text" value={challan} onChange={(e) => setChallan(e.target.value)} /></label>
        <label className="ts-check"><input type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} />Due items only</label>
        <Button onClick={() => setDraft((d) => { const n = { ...d }; job.items.forEach((it) => { if (it.balanceQty > 0) n[it.id] = { ...n[it.id], qty: String(it.balanceQty) }; }); return n; })}>Fill balance</Button>
        <div className="ts-field"><span>Rack / shelf for all</span><PlaceSelect racks={data.racks} rackNo={all.rackNo} shelfNo={all.shelfNo} onChange={(rackNo, shelfNo) => { setAll({ rackNo, shelfNo }); if (shelfNo) setDraft((d) => ({ ...d, ...Object.fromEntries(items.map((it) => [it.id, { ...d[it.id], rackNo, shelfNo }])) })); }} /></div>
      </div>
      <div className="ts-scroll is-tall" ref={sheet}>
        <table className="ts-table ts-entry" data-no-export="true">
          <thead><tr><th>Item</th><th>Unit</th><th>Required</th><th>Received</th><th>Balance</th><th>Receive now</th><th>Inspection</th><th>Rack / shelf</th></tr></thead>
          <tbody>
            {items.map((it) => {
              const e = entryOf(it);
              return (
                <tr key={it.id} className={e.receiveQty > 0 ? 'is-entered' : ''}>
                  <td>{it.itemName}<small>{it.supplierName}</small></td>
                  <td>{it.unit}</td>
                  <td>{it.totalOrderQty > 0 ? fmtNum(it.totalOrderQty) : <Badge tone="mid">Missing</Badge>}</td>
                  <td>{fmtNum(it.receivedQty)}</td>
                  <td className={it.balanceQty > 0 ? 'is-balance' : ''}>{fmtNum(it.balanceQty)}</td>
                  <td><input type="number" min={0} step="any" inputMode="decimal" aria-label={`Receive ${it.itemName}`} className="is-qty" value={draft[it.id]?.qty ?? ''} onChange={(ev) => set(it.id, { qty: ev.target.value })} /></td>
                  <td>
                    <select aria-label={`Inspection ${it.itemName}`} data-qc={e.qualityStatus} value={e.qualityStatus} onChange={(ev) => set(it.id, { qc: ev.target.value as QualityStatus })}>
                      <option value="PASS">Pass</option><option value="FAIL">Fail</option>
                    </select>
                    {e.qualityStatus === 'FAIL' && <input type="text" aria-label={`Fail reason ${it.itemName}`} placeholder="Fail reason" className={e.failRemarks?.trim() ? '' : 'is-missing'} value={e.failRemarks ?? ''} onChange={(ev) => set(it.id, { qc: 'FAIL', remarks: ev.target.value })} />}
                  </td>
                  <td><PlaceSelect racks={data.racks} rackNo={e.rackNo ?? (it.locationConfirmed ? it.rackNo : '')} shelfNo={e.shelfNo ?? (it.locationConfirmed ? it.shelfNo : '')} onChange={(rackNo, shelfNo) => set(it.id, { rackNo, shelfNo })} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="ts-actions">
        <span className={bad.length || failNoReason.length || noShelf.length ? 'is-balance' : over.length ? 'is-mid' : ''}>
          {bad.length ? 'Quantity cannot be negative' : failNoReason.length ? 'Give a reason for failed items' : noShelf.length ? 'Choose a shelf' : over.length ? `${over.length} items above order quantity` : `${entered} items entered`}
        </span>
        <span className="spacer" />
        <Button disabled={!dirty || saving} onClick={() => { setDraft({}); setAll({ rackNo: '', shelfNo: '' }); }}>Clear</Button>
        <Button data-enter="save" disabled={blocked} onClick={() => save()}>Save receive</Button>
        <Button variant="primary" data-enter="print" disabled={blocked || entered === 0} onClick={() => save(true)}><Printer size={15} />Save and print bin cards</Button>
      </div>
    </Card>
  );
}
