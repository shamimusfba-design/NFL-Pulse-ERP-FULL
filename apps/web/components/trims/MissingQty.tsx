'use client';
import React, { useMemo, useRef, useState } from 'react';
import { Button, DataGrid, type GridColumn } from '../ui';
import { fmtNum } from '../../lib/format';
import { countsPerPiece } from '../../lib/trims-need';
import { TRIMS_UNITS, fillQuantities, lineNeed, missingLines, personName, withUsualExtra, type JobFormLine, type MissingLine } from '../../lib/trims-store';
import type { TrimsUnit } from '../../lib/trims-workbook-parser';
import { focusFirst } from '../shell/keyboard';
import { countText, dateCell, type ViewProps } from './shared';

/** Typed lines by job and item, until they are saved. */
export type TypedLines = Record<string, JobFormLine>;
type Box = 'pieces' | 'perPiece' | 'requiredQty' | 'wastagePct';

/** Every item without a quantity in one list. The quantity goes in here, without opening the jobs. */
export default function MissingQty({ jobs, today, update, notify, openJob, typed, setTyped }: Pick<ViewProps, 'jobs' | 'today' | 'update' | 'notify' | 'openJob'> & { typed: TypedLines; setTyped: React.Dispatch<React.SetStateAction<TypedLines>> }) {
  const area = useRef<HTMLDivElement>(null), [saving, setSaving] = useState(false);
  const rows = useMemo(() => missingLines(jobs, today), [jobs, today]);
  const lineOf = (r: MissingLine) => typed[r.key] ?? r.line, needOf = (r: MissingLine) => lineNeed(lineOf(r), String(r.job.orderQty || ''));
  const change = (r: MissingLine, patch: Partial<JobFormLine>) => setTyped((t) => ({ ...t, [r.key]: withUsualExtra({ ...(t[r.key] ?? r.line), ...patch }, String(r.job.orderQty || '')) }));
  const isBad = (r: MissingLine) => { const l = lineOf(r); return !(needOf(r).required >= 0) || !/^[\d,]*$/.test(l.pieces.trim()); };
  const touched = rows.filter((r) => typed[r.key]), bad = touched.filter(isBad), ready = touched.filter((r) => needOf(r).required > 0);

  const box = (key: Box, header: string, width: number, over: (r: MissingLine) => React.InputHTMLAttributes<HTMLInputElement> = () => ({})): GridColumn<MissingLine> => ({
    key, header, width, filterable: false, value: () => '',
    render: (r) => <input type="text" inputMode="decimal" aria-label={`${header}, ${r.job.jobNo} ${r.item.itemName}`} aria-invalid={Boolean(typed[r.key]) && isBad(r)} value={lineOf(r)[key]} onChange={(e) => change(r, { [key]: e.target.value, ...(key === 'wastagePct' ? { extra: 'TYPED' } : {}) })} {...over(r)} />,
  });
  const columns: GridColumn<MissingLine>[] = [
    { key: 'buyer', header: 'Buyer', width: 128, value: (r) => r.job.buyer },
    { key: 'jobNo', header: 'Job', width: 146, value: (r) => r.job.jobNo, render: (r) => <button type="button" className="ts-link" onClick={() => openJob(r.job.id)}>{r.job.jobNo}</button> },
    { key: 'item', header: 'Item', width: 150, value: (r) => r.line.baseName },
    { key: 'colour', header: 'Colour', width: 100, value: (r) => r.line.colour },
    { key: 'size', header: 'Measurement', width: 100, filterable: false, value: (r) => r.line.size },
    box('pieces', 'Order qty', 80, (r) => ({ placeholder: r.job.orderQty ? String(r.job.orderQty) : '', title: 'Garments this item is for. Empty: the whole order' })),
    { key: 'unit', header: 'Unit', width: 90, value: (r) => r.item.unit, render: (r) => <select aria-label={`Unit, ${r.job.jobNo} ${r.item.itemName}`} value={lineOf(r).unit} onChange={(e) => change(r, { unit: e.target.value as TrimsUnit })}>{TRIMS_UNITS.map((u) => <option key={u}>{u}</option>)}</select> },
    box('perPiece', 'Per piece', 80, (r) => (countsPerPiece(lineOf(r).unit) ? {} : { disabled: true, value: '', title: `Enter the quantity: ${lineOf(r).unit.toLowerCase()} are not counted per piece` })),
    box('requiredQty', 'Quantity', 90, (r) => { const n = needOf(r); return n.calculated ? { value: n.quantity ? String(n.quantity) : '', readOnly: true, title: 'Order qty × per piece' } : {}; }),
    box('wastagePct', 'Extra %', 75),
    { key: 'required', header: 'Required', width: 90, filterable: false, value: (r) => needOf(r).required || '', render: (r) => { const n = needOf(r).required; return <output>{n > 0 && fmtNum(n, Number.isInteger(n) ? 0 : 2)}</output>; } },
    { key: 'shipmentDate', header: 'Ship date', width: 105, value: (r) => (r.job.shipmentDate ? dateCell(r.job.shipmentDate) : '') },
    { key: 'merchandiser', header: 'Merchandiser', width: 140, value: (r) => personName(r.job.merchandiser) },
    { key: 'supplier', header: 'Supplier', width: 150, value: (r) => r.item.supplierName },
    { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.job.styleNo },
  ];

  const save = async () => {
    const lines = Object.fromEntries(ready.map((r) => [r.key, typed[r.key]]));
    setSaving(true);
    const ok = await update((d) => ({ ...d, jobs: fillQuantities(d.jobs, lines, today) }));
    setSaving(false);
    if (!ok) return;
    setTyped((t) => Object.fromEntries(Object.entries(t).filter(([k]) => !lines[k])));
    notify(`${countText(ready.length, 'item')} saved`);
    requestAnimationFrame(() => focusFirst(area.current, 'input[aria-label^="Quantity"]'));
  };

  return (
    <div className="ts-entry" ref={area}>
      <DataGrid columns={columns} rows={rows} rowKey={(r) => r.key} frozenColumns={3} storageKey="trims-missing-qty" exportName="trims-quantity-missing" emptyText="No quantity missing"
        toolbarLeft={<Button data-enter="save" variant="primary" disabled={saving || bad.length > 0 || ready.length === 0} onClick={save}>{ready.length > 0 ? `Save ${ready.length}` : 'Save'}</Button>} />
    </div>
  );
}
