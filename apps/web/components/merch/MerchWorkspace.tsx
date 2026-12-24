'use client';
import React, { useMemo, useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Kpis, LoadError, Pick, post, Status, StatusMap, statusText, Tabs, Tools, useLists } from '../fabric/kit';
import Shell from '../Shell';
import { Badge, Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { JobWorkflowPanel } from '../workflow/JobWorkflowPanel';
import { JobPanel, LAB_DIP, PACKING } from './JobPanel';

export type MerchRow = {
  styleId: string; jobNo: string; buyer: string; styleNo: string; item: string | null; itemDescription: string | null; qty: number; merchandiser: string | null; mine: boolean; colors: number; stage: string; labDip: string; checklist: string;
  trims: { ordered: string; inHouse: string; orderedLines: number; lines: number } | null; trimsStore: { status: string; items: number; inHouse: number; received: boolean } | null; shipDate: string | null; fob: number | null; orderValue: number | null; printEmbType: string | null; packingList: string | null;
};
const TRIMS: StatusMap = { NONE: ['No list', null], SENT_BACK: ['Sent back', 'red'], NOT_RECEIVED: ['Not in-house', 'red'], DRAFT: ['Draft', null], TO_ORDER: ['To order', 'amber'], ORDERING: ['Part ordered', 'amber'], ORDERED: ['Ordered', 'blue'], PARTLY_RECEIVED: ['Partial in-house', 'amber'], ALL_RECEIVED: ['In-house', 'green'] };
/** The store's own entry counts too, for jobs that have no list from merchandising yet. */
const inStore = (s: NonNullable<MerchRow['trimsStore']>) => (s.items > 0 && s.inHouse === s.items ? 'ALL_RECEIVED' : s.received ? 'PARTLY_RECEIVED' : 'NOT_RECEIVED');
const trims = (r: MerchRow) => (r.trimsStore?.status === 'REVIEW_REQUESTED' ? 'SENT_BACK' : r.checklist !== 'READY' && r.trimsStore ? inStore(r.trimsStore) : !r.trims ? 'NONE' : r.checklist !== 'READY' ? 'DRAFT' : r.trims.inHouse !== 'NOT_RECEIVED' ? r.trims.inHouse : r.trims.ordered === 'NOT_STARTED' ? 'TO_ORDER' : r.trims.ordered);
const lab = (r: MerchRow) => (r.labDip.includes('/') ? `${r.labDip.replace('_APPROVED', '')} approved` : statusText(LAB_DIP, r.labDip));

export default function MerchWorkspace() { return <Shell title="Bulk Merchandising"><ToastProvider><Workspace /></ToastProvider></Shell>; }

function Workspace() {
  const { show: toast } = useToast();
  const { data, ready, error, load } = useLists({ jobs: '/merch/bulk/jobs?all=1', people: '/merch/bulk/merchandisers' });
  const [tab, setTab] = useState<'mine' | 'all' | 'open'>('all');
  const [open, setOpen] = useState<string | null>(null), [flow, setFlow] = useState<string | null>(null), [person, setPerson] = useState('');
  const rows: MerchRow[] = data.jobs?.rows || [], people = data.people || { users: [], canAssign: false };
  const lists = useMemo(() => ({ all: rows, mine: rows.filter((r) => r.mine), open: rows.filter((r) => !r.merchandiser) }), [rows]);
  const shown = lists[tab], today = new Date().toISOString().slice(0, 10);
  const columns: GridColumn<MerchRow>[] = [
    { key: 'jobNo', header: 'Job', width: 115, value: (r) => displayJobNo(r.jobNo, r.buyer) }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo }, { key: 'buyer', header: 'Buyer', width: 125, value: (r) => r.buyer }, { key: 'item', header: 'Item', width: 170, value: (r) => r.itemDescription || r.item || '' },
    { key: 'merchandiser', header: 'Merchandiser', width: 135, value: (r) => r.merchandiser || '' }, { key: 'qty', header: 'Order qty', width: 100, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty, render: (r) => fmtNum(r.qty) },
    { key: 'shipDate', header: 'CCD', width: 90, value: (r) => fmtDate(r.shipDate), render: (r) => <span style={r.shipDate && r.shipDate < today && r.stage !== 'In production' ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{fmtDate(r.shipDate)}</span> },
    { key: 'stage', header: 'Stage', width: 150, value: (r) => r.stage, render: (r) => <Badge tone={r.stage === 'In production' ? 'done' : 'mid'}>{r.stage}</Badge> },
    { key: 'colors', header: 'Colours', width: 90, numeric: true, value: (r) => r.colors || null }, { key: 'labDip', header: 'Lab dip', width: 115, value: lab, render: (r) => (r.labDip.includes('/') ? <Badge tone="mid">{lab(r)}</Badge> : <Status map={LAB_DIP} value={r.labDip} />) },
    { key: 'trims', header: 'Trims', width: 115, value: (r) => statusText(TRIMS, trims(r)), render: (r) => <Status map={TRIMS} value={trims(r)} /> }, { key: 'packing', header: 'Packing list', width: 115, value: (r) => statusText(PACKING, r.packingList || 'NOT_STARTED'), render: (r) => <Status map={PACKING} value={r.packingList || 'NOT_STARTED'} /> },
    { key: 'fob', header: 'FOB $', width: 80, numeric: true, decimals: 2, value: (r) => r.fob }, { key: 'orderValue', header: 'Order value $', width: 120, numeric: true, total: true, value: (r) => (r.orderValue === null ? null : Math.round(r.orderValue)), render: (r) => (r.orderValue === null ? '' : fmtNum(Math.round(r.orderValue))) },
  ];
  const assign = async (list: MerchRow[]) => { try { const r = await post('/merch/bulk/assign', { styleIds: list.map((x) => x.styleId), merchandiserId: person }, 'PUT'); toast(`${fmtNum(r.orders)} jobs given to ${r.merchandiser}`); load(); } catch (e: any) { toast(e.message, 'err'); } };
  if (!ready) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  const count = (f: (r: MerchRow) => boolean) => shown.filter(f).length, unit = 'jobs';
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Kpis items={[
        { label: 'Orders', value: shown.reduce((a, r) => a + r.qty, 0), unit: `pcs · ${fmtNum(shown.length)} jobs`, tone: 'blue' }, { label: 'Lab dip to approve', value: count((r) => r.colors > 0 && r.labDip !== 'ALL_APPROVED'), unit, tone: 'amber' },
        { label: 'Trims to order', value: count((r) => ['NONE', 'DRAFT', 'SENT_BACK', 'TO_ORDER', 'ORDERING'].includes(trims(r))), unit, tone: 'amber' }, { label: 'No colour and size', value: count((r) => !r.colors), unit, tone: 'red' }, { label: 'No FOB', value: count((r) => r.fob === null), unit, tone: 'red' },
      ]} />
      <Tools><Tabs value={tab} onChange={setTab} items={[['all', 'All jobs', lists.all.length], ['mine', 'My jobs', lists.mine.length], ['open', 'No merchandiser', lists.open.length]]} /></Tools>
      <DataGrid storageKey="merch-bulk" exportName="bulk-merchandising" rows={shown} columns={columns} rowKey={(r) => r.styleId} frozenColumns={2} emptyText="No jobs here" onRowClick={(r) => setOpen(r.styleId)}
        selectable={people.canAssign} bulkActions={(list) => <><Pick aria-label="Merchandiser" value={person} onText={setPerson} empty="Merchandiser" options={people.users.map((u: any) => [u.id, u.name])} /><Button size="sm" variant="primary" disabled={!person} onClick={() => assign(list)}>Give jobs</Button></>} />
      {open && !flow && <JobPanel key={open} styleId={open} onClose={() => setOpen(null)} onChanged={(t) => { toast(t); load(); }} onWorkflow={() => setFlow(open)} />}
      {flow && <JobWorkflowPanel key={flow} styleId={flow} onClose={() => setFlow(null)} onChanged={(t) => { toast(t); load(); }} />}
    </div>
  );
}
