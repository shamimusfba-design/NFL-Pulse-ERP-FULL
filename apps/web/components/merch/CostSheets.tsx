'use client';
import React, { useState } from 'react';
import { displayJobNo, jobWithBuyer } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Quick } from '../../lib/quick';
import { LoadError, SidePanel, Status, StatusMap, statusText, useLists } from '../fabric/kit';
import Shell from '../Shell';
import { Button, DataGrid, Figures, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { CostSheetForm, useCostSheet } from './CostSheet';
import './merch.css';

/** A style of the sample list that has no job yet (SAMPLE_STYLE), or a job (STYLE). The price comes only where this person may see it. */
type Row = { id: string; entityType: 'STYLE' | 'SAMPLE_STYLE'; jobNo: string | null; buyer: string; styleNo: string; item: string | null; qty: number | null; date: string | null; smsSent: boolean; merchandiser: string | null; mine: boolean; canSee: boolean; status: string; fob: number | null; updatedAt: string | null };
const STATE: StatusMap = { NOT_STARTED: ['To make', 'amber'], DRAFT: ['Draft', 'blue'], DONE: ['Submitted', 'green'] };
const job = (r: Row) => (r.jobNo ? displayJobNo(r.jobNo) : 'No job yet');

/** Cost sheets of every style, before the order (from the salesman sample on) and after it. The sheet of a style becomes the start of its job's sheet. */
export default function CostSheets() { return <Shell title="Cost Sheet"><ToastProvider><Workspace /></ToastProvider></Shell>; }

function Workspace() {
  const { show: toast } = useToast(), { data, ready, error, load } = useLists({ c: '/merch/cost/list' }), [open, setOpen] = useState<Row | null>(null);
  if (!ready || !data.c?.rows) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  const rows: Row[] = data.c.rows, canEdit: boolean = data.c.canEdit;
  const columns: GridColumn<Row>[] = [
    { key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 120, value: job }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo }, { key: 'item', header: 'Item', width: 190, value: (r) => r.item || '' },
    { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' }, { key: 'qty', header: 'Order qty', width: 105, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty, render: (r) => (r.qty ? fmtNum(r.qty) : '') },
    { key: 'date', header: 'CCD / due', width: 100, value: (r) => fmtDate(r.date), order: (r) => r.date || '9' },
    { key: 'status', header: 'Cost sheet', width: 120, value: (r) => statusText(STATE, r.status), render: (r) => <Status map={STATE} value={r.status} /> },
    { key: 'fob', header: 'FOB $', width: 90, numeric: true, decimals: 2, value: (r) => r.fob }, { key: 'updatedAt', header: 'Changed', width: 100, value: (r) => fmtDate(r.updatedAt) },
  ];
  const quick: Quick<Row>[] = [
    { key: 'mine', label: 'My styles', tone: 'blue', test: (r) => r.mine }, { key: 'sms', label: 'SMS sent, no sheet', tone: 'amber', test: (r) => r.smsSent && r.status === 'NOT_STARTED' }, { key: 'early', label: 'No job yet', tone: 'blue', test: (r) => !r.jobNo },
    { key: 'todo', label: 'To make', tone: 'amber', test: (r) => r.status === 'NOT_STARTED' }, { key: 'draft', label: 'Draft', tone: 'blue', test: (r) => r.status === 'DRAFT' }, { key: 'done', label: 'Submitted', tone: 'green', test: (r) => r.status === 'DONE' },
  ];
  const n = (s: string) => rows.filter((r) => r.status === s).length;
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <DataGrid storageKey="cost-sheets" exportName="cost-sheets" rows={rows} columns={columns} rowKey={(r) => `${r.entityType}${r.id}`} frozenColumns={2} quick={quick} emptyText="No style here" onRowClick={(r) => (r.canSee ? setOpen(r) : toast('Only the merchandiser of this style, management or admin can open its cost sheet', 'err'))}
        top={<Figures items={[['Styles', rows.length, 'styles'], ['To make', n('NOT_STARTED'), 'styles', 'mid'], ['Draft', n('DRAFT'), 'styles'], ['Submitted', n('DONE'), 'styles', 'done']]} />} />
      {open && <Sheet key={`${open.entityType}${open.id}`} row={open} can={canEdit && open.mine} onClose={() => setOpen(null)} onSaved={(t) => { toast(t); load(); }} />}
    </div>
  );
}

function Sheet({ row, can, onClose, onSaved }: { row: Row; can: boolean; onClose: () => void; onSaved: (text: string) => void }) {
  const sheet = useCostSheet(row.id, [], row.entityType);
  return (
    <SidePanel title={`${row.jobNo ? jobWithBuyer(row.jobNo, row.buyer) : job(row)} · ${row.styleNo}`} onClose={onClose} onSave={can && sheet.v ? async () => { await sheet.save(true); onSaved('Cost sheet submitted'); } : undefined} saveLabel="Submit"
      extra={can && <Button type="button" onClick={() => sheet.save(false).then(() => onSaved('Draft saved'))}>Save draft</Button>}>
      <CostSheetForm sheet={sheet} can={can} />
    </SidePanel>
  );
}
