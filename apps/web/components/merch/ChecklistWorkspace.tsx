'use client';
import { useScreenState } from '../../lib/screens';
import React, { useEffect, useMemo, useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { isPast, isSoon, Quick, statusQuick } from '../../lib/quick';
import { isShipped, MerchRow, trimsOf } from '../../lib/merch';
import { LoadError, Status, statusText, Tabs, Tools, useLists } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { storeLoans } from '../trims/storeLoans';
import LoanList from '../trims/LoanList';
import '../trims/trims.css';
import type { LoanRow } from '../../lib/trims-loans';
import ChecklistForm from './ChecklistForm';
import { jobText, TRIMS, useMerchFilter } from './parts';

export default function ChecklistWorkspace() { return <Shell title="Checklist (BOM)"><ToastProvider><Workspace /></ToastProvider></Shell>; }

const TO_MAKE = ['NONE', 'DRAFT', 'SENT_BACK'];
/** The open checklist is in the address, so that Back closes it and the job panel can link to it. */
const jobOf = () => new URLSearchParams(window.location.search).get('job');

function Workspace() {
  const { show: toast } = useToast(), { data, ready, error, load } = useLists({ jobs: '/merch/bulk/jobs?all=1' }), [open, setOpen] = useState<string | null>(null), [tab, setTab] = useScreenState<'open' | 'planning' | 'import' | 'all' | 'loans'>('ChecklistWorkspace.tab', 'open'), [loans, setLoans] = useState<LoanRow[]>([]);
  useEffect(() => { let alive = true; void storeLoans(todayDhaka()).then((l) => { if (alive) setLoans(l); }); return () => { alive = false; }; }, []);
  useEffect(() => { const read = () => setOpen(jobOf()); read(); window.addEventListener('popstate', read); return () => window.removeEventListener('popstate', read); }, []);
  const go = (job: string | null) => { window.history.pushState(null, '', window.location.pathname + (job ? `?job=${encodeURIComponent(job)}` : '')); setOpen(job); window.scrollTo(0, 0); };
  const rows: MerchRow[] = data.jobs?.rows || [], today = todayDhaka();
  const lists = useMemo(() => ({ open: rows.filter((r) => TO_MAKE.includes(trimsOf(r)) && !isShipped(r)), planning: rows.filter((r) => trimsOf(r) === 'WITH_PLANNING'), import: rows.filter((r) => r.trims?.imported), all: rows }), [rows]), f = useMerchFilter(lists[tab === 'loans' ? 'all' : tab], today, true);
  const columns: GridColumn<MerchRow>[] = [
    { key: 'buyer', header: 'Buyer', width: 130, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 120, value: (r) => jobText(r) }, { key: 'styleNo', header: 'Style', width: 150, value: (r) => r.styleNo }, { key: 'item', header: 'Item', width: 200, value: (r) => r.itemDescription || r.item || '' },
    { key: 'merchandiser', header: 'Merchandiser', width: 140, value: (r) => r.merchandiser || '' }, { key: 'qty', header: 'Order qty', width: 100, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty, render: (r) => fmtNum(r.qty) }, { key: 'shipDate', header: 'CCD', width: 95, value: (r) => fmtDate(r.shipDate) },
    { key: 'checklist', header: 'Checklist', width: 130, value: (r) => statusText(TRIMS, trimsOf(r)), render: (r) => <Status map={TRIMS} value={trimsOf(r)} /> }, { key: 'items', header: 'Items', width: 80, numeric: true, value: (r) => r.trims?.lines || null }, { key: 'imported', header: 'Import items', width: 105, numeric: true, value: (r) => r.trims?.imported || null },
  ];
  const isToMake = (r: MerchRow) => TO_MAKE.includes(trimsOf(r)) && !isShipped(r), quick: Quick<MerchRow>[] = [{ key: 'passed', label: 'To make, CCD passed', tone: 'red', test: (r) => isToMake(r) && isPast(r.shipDate, today) }, { key: 'soon', label: `To make, CCD in ${LIMIT.nearDays} days`, tone: 'amber', test: (r) => isToMake(r) && isSoon(r.shipDate, today, LIMIT.nearDays) }, ...statusQuick<MerchRow>(TRIMS, trimsOf, ['SENT_BACK', 'NONE', 'DRAFT']).map((q) => ({ ...q, test: (r: MerchRow) => !isShipped(r) && q.test(r) }))];
  if (open) return <ChecklistForm key={open} styleId={open} jobs={rows} onClose={() => { go(null); load(); }} onSaved={(t) => { toast(t); load(); }} onError={(t) => toast(t, 'err')} />;
  if (!ready) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Tools><Tabs value={tab} onChange={setTab} items={[['open', 'To make', lists.open.length], ['planning', 'With Planning', lists.planning.length], ['import', 'With import items', lists.import.length], ['all', 'All jobs', lists.all.length], ['loans', 'Loans', loans.length]]} /></Tools>
      {tab === 'loans' ? <div className="ts" data-nos><LoanList rows={loans} openOnly /></div> : <>
      {f.bar}
      <DataGrid storageKey="checklist" exportName="checklists" rows={f.shown} columns={columns} rowKey={(r) => r.styleId} frozenColumns={2} emptyText="No jobs here" onRowClick={(r) => go(r.styleId)} quick={quick} />
      </>}
    </div>
  );
}
