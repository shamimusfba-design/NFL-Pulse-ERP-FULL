'use client';
import React, { useMemo, useState } from 'react';
import { Badge, Button, DataGrid, KpiCard, type GridColumn, type GridFold } from '../ui';
import { fmtNum } from '../../lib/format';
import { qtyText } from '../../lib/trims-history';
import { loanRows } from '../../lib/trims-loans';
import { partsOf } from '../../lib/trims-name';
import { TYPE_NAME } from '../../lib/trims-places';
import { moveSurplus, surplusLines, type SurplusLine } from '../../lib/trims-store';
import type { TrimsCategory } from '../../lib/trims-workbook-parser';
import ItemTarget, { type Target } from './ItemTarget';
import { LoanPanel } from './LoanForm';
import LoanList from './LoanList';
import { Choice, Facts, Place, SidePanel, countText, foldedPlace, jobColumn, placeText, type ViewProps } from './shared';

/** Goods that are free for another job, and goods that one job lent to another. */
export default function ReuseView(view: ViewProps & { loans: boolean; setLoans: (on: boolean) => void }) {
  const { data, jobs, today, loans, setLoans } = view, [open, setOpen] = useState<string | null>(null);
  const free = useMemo(() => surplusLines(jobs), [jobs]);
  const rows = useMemo(() => { const ids = new Set(jobs.map((j) => j.id)); return loanRows(data, today).filter((r) => ids.has(r.from.job.id) || ids.has(r.to.job.id)); }, [data, jobs, today]);
  return (
    <div className="ts-stack">
      <Choice label="Reuse" value={loans ? 'LOANS' : 'FREE'} onChange={(k) => setLoans(k === 'LOANS')} options={[{ key: 'FREE', label: 'Available', count: free.length }, { key: 'LOANS', label: 'Loans', count: rows.filter((r) => r.state === 'OPEN').length }]} />
      {loans ? <LoanList rows={rows} onOpen={(r) => setOpen(r.loan.id)} /> : <Available {...view} rows={free} />}
      {open && <LoanPanel key={open} loanId={open} data={data} today={today} update={view.update} notify={view.notify} canWrite={view.canWrite} openJob={view.openJob} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Available({ data, rows: all, update, canWrite, notify, openJob }: ViewProps & { rows: SurplusLine[] }) {
  const [type, setType] = useState<TrimsCategory | null>(null), [pickedId, setPickedId] = useState<string | null>(null), [target, setTarget] = useState<Target | null>(null), [qty, setQty] = useState('');
  const types = useMemo(() => {
    const map = new Map<TrimsCategory, SurplusLine[]>();
    for (const r of all) map.set(r.item.category, [...(map.get(r.item.category) ?? []), r]);
    return [...map].sort((a, b) => b[1].length - a[1].length);
  }, [all]);
  const rows = useMemo(() => (type ? all.filter((r) => r.item.category === type) : all), [all, type]);
  const line = all.find((r) => r.id === pickedId) ?? null;
  const columns = useMemo((): GridColumn<SurplusLine>[] => [
    { key: 'buyer', header: 'Buyer', width: 130 },
    jobColumn((r) => r.originJobNo),
    { key: 'item', header: 'Item', width: 200, value: (r) => partsOf(r.item).name },
    { key: 'colour', header: 'Colour', width: 130, value: (r) => partsOf(r.item).colour },
    { key: 'measure', header: 'Measurement', width: 125, value: (r) => partsOf(r.item).measure },
    { key: 'qty', header: 'Quantity', width: 105, numeric: true, value: (r) => r.availableQty, render: (r) => <span className="is-done">{fmtNum(r.availableQty, Number.isInteger(r.availableQty) ? 0 : 2)}</span> },
    { key: 'unit', header: 'Unit', width: 80, value: (r) => r.item.unit },
    { key: 'source', header: 'Source', width: 120, value: (r) => r.source, render: (r) => <Badge tone={r.source === 'Closing' ? 'done' : 'info'}>{r.source}</Badge> },
    { key: 'running', header: 'Job status', width: 125, value: (r) => (r.running ? 'Job running' : 'Closed'), render: (r) => <Badge tone={r.running ? 'mid' : 'quiet'}>{r.running ? 'Job running' : 'Closed'}</Badge> },
    { key: 'place', header: 'Rack / shelf', width: 140, value: (r) => placeText(r.item), render: (r) => <Place item={r.item} /> },
    { key: 'supplier', header: 'Supplier', width: 180, value: (r) => r.item.supplierName },
  ], []);
  const fold = useMemo((): GridFold<SurplusLine> => ({
    name: 'jobs', arrow: 'jobNo', open: true, once: ['buyer', 'jobNo', 'running'], keyOf: (r) => r.jobId, onClick: (list) => openJob(list[0].jobId),
    cells: { item: (list) => countText(list.length, 'item'), place: (list) => foldedPlace(list.map((r) => r.item)) },
  }), [openJob]);
  const close = () => { setPickedId(null); setTarget(null); setQty(''); };
  const save = async () => {
    if (!line || !target) return;
    let moved = false;
    const ok = await update((d) => {
      const fresh = surplusLines(d.jobs).find((x) => x.id === line.id);
      const r = fresh ? moveSurplus(d.jobs, fresh, target.job.id, Number(qty), target.itemId || undefined) : { jobs: d.jobs, movements: [] };
      moved = r.movements.length > 0;
      return moved ? { ...d, jobs: r.jobs, movements: [...r.movements, ...d.movements] } : d;
    });
    if (!ok) return;
    if (moved) { notify(`${fmtNum(Number(qty))} ${line.item.unit} moved to job ${target.job.jobNo}`); close(); } else notify('These goods are no longer free', 'err');
  };
  return (
    <>
      {types.length > 0 && <div className="ts-kpis ts-new">
        {types.map(([key, list]) => {
          const [first, ...more] = qtyText(list.map((r) => ({ qty: r.availableQty, unit: r.item.unit }))).split(' · '), at = first.lastIndexOf(' ');
          return <div key={key} className={type === key ? 'is-on' : ''}><KpiCard label={TYPE_NAME[key]} value={first.slice(0, at)} unit={first.slice(at + 1)} sub={[...more, countText(list.length, 'item')].join(' · ')} onClick={() => setType(type === key ? null : key)} /></div>;
        })}
      </div>}
      <DataGrid columns={columns} rows={rows} rowKey={(r) => r.id} fold={fold} frozenColumns={2} onRowClick={(r) => { if (!canWrite) return openJob(r.jobId); setPickedId(r.id); setQty(String(r.availableQty)); setTarget(null); }} storageKey="trims-reuse" exportName="trims-reuse" emptyText="Nothing free" />
      {line && (
        <SidePanel popup title={partsOf(line.item).name} subtitle={`Job ${line.originJobNo} · ${line.buyer}`} onClose={close} footer={<><span className="spacer" /><Button onClick={close}>Cancel</Button><Button variant="primary" data-enter="save" disabled={!target || !(Number(qty) > 0) || Number(qty) > line.availableQty} onClick={save}>Move to job</Button></>}>
          <Facts items={[['Colour', partsOf(line.item).colour], ['Measurement', partsOf(line.item).measure], ['Free', `${fmtNum(line.availableQty)} ${line.item.unit}`], ['Source', line.source], ['Rack / shelf', <Place key="p" item={line.item} />], ['Supplier', line.item.supplierName]]} />
          <ItemTarget jobs={data.jobs.filter((j) => j.id !== line.jobId && !j.closedAt)} item={line.item} target={target} onChange={setTarget} />
          <label className="ts-field"><span>Quantity ({line.item.unit})</span><input type="number" min={0} max={line.availableQty} step="any" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
        </SidePanel>
      )}
    </>
  );
}
