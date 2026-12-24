'use client';
import React, { useMemo, useState } from 'react';
import { Button, DataGrid, type GridColumn } from '../ui';
import { fmtNum } from '../../lib/format';
import { moveSurplus, surplusLines, type SurplusLine } from '../../lib/trims-store';
import { Facts, JobPicker, Place, SidePanel, jobColumn, placeText, type ViewProps } from './shared';

export default function ReuseView({ data, jobs, update, canWrite, notify }: ViewProps) {
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  const rows = useMemo(() => surplusLines(jobs), [jobs]);
  const line = rows.find((r) => r.id === pickedId) ?? null;
  const to = data.jobs.find((j) => j.id === target) ?? null;
  const columns = useMemo((): GridColumn<SurplusLine>[] => [
    jobColumn((r) => r.originJobNo),
    { key: 'item', header: 'Item', width: 300, value: (r) => r.item.itemName },
    { key: 'buyer', header: 'Buyer', width: 130 },
    { key: 'category', header: 'Type', width: 120, value: (r) => r.item.category },
    { key: 'qty', header: 'Surplus', width: 110, numeric: true, value: (r) => r.availableQty, render: (r) => <span className="is-done">{fmtNum(r.availableQty)}</span> },
    { key: 'unit', header: 'Unit', width: 80, value: (r) => r.item.unit },
    { key: 'place', header: 'Rack / shelf', width: 120, value: (r) => placeText(r.item), render: (r) => <Place item={r.item} /> },
    { key: 'supplier', header: 'Supplier', width: 190, value: (r) => r.item.supplierName },
  ], []);
  const close = () => { setPickedId(null); setTarget(null); setQty(''); };
  const save = async () => {
    if (!line || !to) return;
    let moved = false;
    const ok = await update((d) => {
      const fresh = surplusLines(d.jobs).find((x) => x.id === line.id);
      const r = fresh ? moveSurplus(d.jobs, fresh, to.id, Number(qty)) : { jobs: d.jobs, movements: [] };
      moved = r.movements.length > 0;
      return moved ? { ...d, jobs: r.jobs, movements: [...r.movements, ...d.movements] } : d;
    });
    if (!ok) return;
    if (moved) { notify(`${fmtNum(Number(qty))} ${line.item.unit} moved to job ${to.jobNo}`); close(); } else notify('This surplus is no longer available', 'err');
  };
  return (
    <>
      <DataGrid columns={columns} rows={rows} rowKey={(r) => r.id} frozenColumns={1} onRowClick={(r) => { if (!canWrite) return; setPickedId(r.id); setQty(String(r.availableQty)); setTarget(null); }} storageKey="trims-reuse" exportName="trims-surplus" emptyText="No surplus" />
      {line && (
        <SidePanel title={line.item.itemName} subtitle={`Job ${line.originJobNo} · ${line.buyer}`} onClose={close} footer={<><span className="spacer" /><Button variant="primary" disabled={!to || to.id === line.jobId || !(Number(qty) > 0) || Number(qty) > line.availableQty} onClick={save}>Move to job</Button></>}>
          <Facts items={[['Surplus', `${fmtNum(line.availableQty)} ${line.item.unit}`], ['Rack / shelf', <Place key="p" item={line.item} />], ['Supplier', line.item.supplierName]]} />
          <div className="ts-field"><span>To job</span>{to ? <button type="button" className="ts-chip-x" onClick={() => setTarget(null)}>{to.jobNo} · {to.buyer} ✕</button> : <JobPicker jobs={data.jobs.filter((j) => j.id !== line.jobId)} onPick={(j) => setTarget(j.id)} />}</div>
          <label className="ts-field"><span>Quantity ({line.item.unit})</span><input type="number" min={0} max={line.availableQty} step="any" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
        </SidePanel>
      )}
    </>
  );
}
