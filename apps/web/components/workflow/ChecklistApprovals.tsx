'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { isPast, isSoon, type Quick } from '../../lib/quick';
import type { ApprovedList } from '../../lib/trims-arrival';
import { LoadError, post, SidePanel, Text } from '../fabric/kit';
import { useJobFilter } from '../planning/parts';
import { todayDhaka } from '../production/floor';
import { Badge, Button, DataGrid, useToast, type GridColumn } from '../ui';

type Line = { id: string; name: string; colour: string | null; size: string | null; spec: string | null; supplier: string | null; imported: boolean; unit: string; perPc: number; wastePct: number; requiredQty: number };
type Row = { styleId: string; jobNo: string; buyer: string; styleNo: string; item: string | null; qty: number; merchandiser: string | null; shipDate: string | null; ccd: string | null; submittedAt: string | null; ageDays: number; lines: Line[] };
const noQty = (r: Row) => r.lines.filter((l) => l.requiredQty <= 0).length, imported = (r: Row) => r.lines.filter((l) => l.imported).length;

/** The merchandisers' trims checklists that wait for Planning. An approved one goes to the Trims Store. */
export default function ChecklistApprovals({ onChanged }: { onChanged: () => void }) {
  const { show: toast } = useToast(), [rows, setRows] = useState<Row[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState(''), [open, setOpen] = useState<string | null>(null), f = useJobFilter(rows, false, false), today = todayDhaka();
  const load = useCallback(async () => {
    try { const d = await api('/planning/approvals/checklists'); if (!Array.isArray(d)) throw new Error('The ERP server is not connected'); setRows(d.map((r: Row) => ({ ...r, ccd: r.shipDate }))); setError(''); } catch (e: any) { setError(e.message); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const done = async (text: string) => { toast(text); setOpen(null); await load(); onChanged(); };
  const approve = async (id: string) => {
    const { list }: { list: ApprovedList } = await post(`/planning/approvals/jobs/${id}/checklist/approve`);
    await (await import('../trims/browserStore')).arriveInBrowser(list, today);
  };
  const columns = useMemo((): GridColumn<Row>[] => [
    { key: 'buyer', header: 'Buyer', width: 140, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 115, value: (r) => displayJobNo(r.jobNo, r.buyer) }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo }, { key: 'item', header: 'Item', width: 180, value: (r) => r.item || '' },
    { key: 'merchandiser', header: 'Merchandiser', width: 140, value: (r) => r.merchandiser || '' }, { key: 'qty', header: 'Order qty', width: 105, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty },
    { key: 'items', header: 'Items', width: 80, numeric: true, total: true, value: (r) => r.lines.length }, { key: 'noQty', header: 'Qty missing', width: 110, numeric: true, total: true, value: (r) => noQty(r) || null }, { key: 'imported', header: 'Import items', width: 110, numeric: true, total: true, value: (r) => imported(r) || null },
    { key: 'shipDate', header: 'CCD', width: 95, value: (r) => fmtDate(r.shipDate), order: (r) => r.shipDate }, { key: 'submittedAt', header: 'Submitted', width: 105, value: (r) => fmtDate(r.submittedAt), order: (r) => r.submittedAt }, { key: 'ageDays', header: 'Waiting (days)', width: 125, numeric: true, value: (r) => r.ageDays },
  ], []);
  const quick: Quick<Row>[] = [{ key: 'passed', label: 'CCD passed', tone: 'red', test: (r) => isPast(r.shipDate, today) }, { key: 'soon', label: `CCD in ${LIMIT.nearDays} days`, tone: 'amber', test: (r) => isSoon(r.shipDate, today, LIMIT.nearDays) }, { key: 'noQty', label: 'Quantity missing', tone: 'amber', test: (r) => noQty(r) > 0 }, { key: 'import', label: 'Import items', tone: 'blue', test: (r) => imported(r) > 0 }];
  const row = rows.find((r) => r.styleId === open);
  return (
    <>
      <LoadError error={error} retry={load} />
      {f.bar()}
      <DataGrid storageKey="checklist-approvals" exportName="checklist-approvals" rows={f.shown} columns={columns} rowKey={(r) => r.styleId} frozenColumns={2} loading={loading} quick={quick} emptyText="Nothing is waiting for Planning" onRowClick={(r) => setOpen(r.styleId)}
        selectable bulkActions={(picked) => <Button size="sm" variant="primary" onClick={async () => { try { for (const r of picked) await approve(r.styleId); await done(`${picked.length} approved`); } catch (e: any) { toast(e.message, 'err'); await load(); onChanged(); } }}>Approve</Button>} />
      {row && <Sheet key={row.styleId} row={row} onClose={() => setOpen(null)} onApprove={async () => { await approve(row.styleId); await done(`Job ${row.jobNo} approved`); }} onReturn={async (reason) => { await post(`/planning/approvals/jobs/${row.styleId}/checklist/return`, { reason }); await done(`Job ${row.jobNo} returned`); }} />}
    </>
  );
}

function Sheet({ row, onClose, onApprove, onReturn }: { row: Row; onClose: () => void; onApprove: () => Promise<void>; onReturn: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState<string | null>(null), back = reason !== null;
  return (
    <SidePanel title={`${displayJobNo(row.jobNo, row.buyer)} · ${row.buyer} · ${row.styleNo}`} onClose={onClose} onSave={() => (back ? onReturn(reason) : onApprove())} saveLabel={back ? 'Return' : 'Approve'} tone={back ? 'danger' : 'primary'} disabled={back && !reason.trim()}
      extra={<Button type="button" onClick={() => setReason(back ? null : '')}>{back ? 'Cancel return' : 'Return'}</Button>}>
      <div className="fl-wide mj-wide fl-scroll">
        {back && <Text autoFocus aria-label="Reason for returning" placeholder="Reason" maxLength={300} value={reason} onText={setReason} />}
        <p>{[row.merchandiser, `${fmtNum(row.qty)} pcs`, row.shipDate && `CCD ${fmtDate(row.shipDate)}`, `${row.lines.length} items`].filter(Boolean).join(' · ')}</p>
        <table className="mj-table">
          <thead><tr><th>Item</th><th>Colour</th><th>Measurement</th><th>Per pc</th><th>Extra %</th><th>Required</th><th>Unit</th><th>Supplier</th><th>Remarks</th></tr></thead>
          <tbody>{row.lines.map((l) => <tr key={l.id}><td>{l.name}{l.imported && <> <Badge tone="mid">Import</Badge></>}</td><td>{l.colour}</td><td>{l.size}</td><td>{l.perPc || ''}</td><td>{l.perPc ? l.wastePct : ''}</td><td>{l.requiredQty > 0 ? fmtNum(l.requiredQty) : <Badge tone="mid">Missing</Badge>}</td><td>{l.unit}</td><td>{l.supplier}</td><td>{l.spec}</td></tr>)}</tbody>
        </table>
      </div>
    </SidePanel>
  );
}
