'use client';
import React, { useMemo, useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { filterQuality, QualityFilter, startFilter } from '../../lib/quality';
import { Kind, KIND } from '../../lib/work-sheet';
import { LoadError, SidePanel, Status, StatusMap, statusText, Tabs, Tools, useLists } from '../fabric/kit';
import Shell from '../Shell';
import { DataGrid, GridColumn, SkeletonTable } from '../ui';
import { FilterBar, Selects } from '../yarnknit/shared';
import './forms.css';

type Paper = 'NONE' | 'DRAFT' | 'SENT' | 'READY' | 'APPROVED';
type Job = { styleId: string; orderId: string; jobNo: string; buyer: string; styleNo: string; qty: number; merchandiser: string | null; ccd: string | null; cad: Paper; fabric: Paper; tna: Paper; meeting: Paper; lots: { id: string; code: string; totalQty: number }[]; workOrders: { id: string; no: string; kind: Kind; supplier: string; status: string }[] };
type Sample = { id: string; sheetNo: string; buyer: string; styleNo: string; sampleType: string; qty: number; merchandiser: string | null; requiredOn: string | null; tna: Paper };
const PAPER: StatusMap = { NONE: ['Not yet', null], DRAFT: ['Draft', 'amber'], SENT: ['Waiting for approval', 'blue'], READY: ['Ready', 'green'], APPROVED: ['Approved', 'green'] };
const DOCS: ['cad' | 'fabric' | 'tna' | 'meeting', string, /** what must be done first */ string, (j: Job) => string][] = [
  ['cad', 'CAD consumption', 'CAD consumption is not confirmed', (j) => `/print/fabric-order-sheet/${j.orderId}`], ['fabric', 'Fabric order sheet', 'CAD consumption is not confirmed', (j) => `/print/company-form/${j.styleId}/live-BULK_FABRIC_ORDER`],
  ['tna', 'T&A plan', 'Planning has not made the T&A', (j) => `/print/company-form/${j.styleId}/live-TNA_PLAN`], ['meeting', 'Size set and PP meeting', 'The size set is not finished', (j) => `/print/pp-meeting/${j.styleId}`],
];
const paper = (key: 'cad' | 'fabric' | 'tna' | 'meeting', header: string): GridColumn<Job> => ({ key, header, width: 150, value: (j) => statusText(PAPER, j[key]), render: (j) => <Status map={PAPER} value={j[key]} /> });
const JOBS: GridColumn<Job>[] = [
  { key: 'buyer', header: 'Buyer', width: 120, value: (j) => j.buyer }, { key: 'job', header: 'Job', width: 110, value: (j) => j.jobNo }, { key: 'style', header: 'Style', width: 140, value: (j) => j.styleNo }, { key: 'qty', header: 'Pcs', width: 90, numeric: true, value: (j) => j.qty }, { key: 'ship', header: 'Ship date', width: 95, value: (j) => fmtDate(j.ccd) },
  ...DOCS.map(([key, name]) => paper(key, name)), { key: 'orders', header: 'Work orders', width: 110, numeric: true, value: (j) => j.workOrders.length }, { key: 'lots', header: 'Lots', width: 70, numeric: true, value: (j) => j.lots.length }, { key: 'mr', header: 'Merchandiser', width: 140, value: (j) => j.merchandiser || '' },
];
const SAMPLES: GridColumn<Sample>[] = [
  { key: 'buyer', header: 'Buyer', width: 130, value: (s) => s.buyer }, { key: 'sheet', header: 'Sample order', width: 140, value: (s) => s.sheetNo }, { key: 'style', header: 'Style', width: 150, value: (s) => s.styleNo }, { key: 'type', header: 'Sample', width: 120, value: (s) => s.sampleType }, { key: 'qty', header: 'Pcs', width: 80, numeric: true, value: (s) => s.qty },
  { key: 'need', header: 'Needed on', width: 100, value: (s) => fmtDate(s.requiredOn) }, { key: 'tna', header: 'Dates', width: 110, value: (s) => statusText(PAPER, s.tna), render: (s) => <Status map={PAPER} value={s.tna} /> }, { key: 'mr', header: 'Merchandiser', width: 140, value: (s) => s.merchandiser || '' },
];
const Print = ({ href, label = 'Print' }: { href: string; label?: string }) => <a className="nos-btn nos-btn-primary nos-btn-sm" target="_blank" rel="noreferrer" href={href}>{label}</a>;

/** Every company paper, filled from what the departments saved. Nothing is typed a second time. */
export default function FormsWorkspace() { return <Shell title="Forms & Print"><Workspace /></Shell>; }
function Workspace() {
  const { data, ready, error, load } = useLists({ d: '/documents' }), [tab, setTab] = useState<'jobs' | 'samples'>('jobs'), [filter, setFilter] = useState<QualityFilter>(startFilter), [open, setOpen] = useState<Job | null>(null);
  const d: { jobs: Job[]; samples: Sample[] } | undefined = data.d, asRow = useMemo(() => (d?.samples || []).map((s) => ({ ...s, jobNo: s.sheetNo, ccd: s.requiredOn })), [d]);
  const jobs = useMemo(() => filterQuality(d?.jobs || [], filter), [d, filter]), samples = useMemo(() => filterQuality(asRow, filter), [asRow, filter]);
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Tools><Tabs value={tab} onChange={setTab} items={[['jobs', 'Jobs', jobs.length], ['samples', 'Sample orders', samples.length]]} /></Tools>
      <FilterBar filter={filter} setFilter={setFilter} hint="Job, style or buyer"><Selects pool={tab === 'jobs' ? d.jobs : asRow} week={tab === 'jobs' ? undefined : ['Needed in week', 'All weeks']} filter={filter} setFilter={setFilter} extra={[]} /></FilterBar>
      {tab === 'jobs' ? <DataGrid storageKey="forms-jobs" exportName="papers" rows={jobs} columns={JOBS} rowKey={(j) => j.styleId} onRowClick={setOpen} emptyText="No jobs" /> : <DataGrid storageKey="forms-samples" exportName="sample-orders" rows={samples} columns={SAMPLES} rowKey={(s) => s.id} onRowClick={(s) => window.open(`/print/company-form/${s.id}/sample`, '_blank')} emptyText="No sample orders" />}
      {open && <SidePanel title={`Job ${open.jobNo}`} onClose={() => setOpen(null)}>
        <div className="fl-job fl-wide"><span><b>{open.buyer} · {open.styleNo}</b><br />{fmtNum(open.qty)} pcs · {fmtDate(open.ccd) || 'No ship date'}</span></div>
        <div className="fl-wide fp-list">
          {DOCS.map(([key, name, first, href]) => <div key={key}><span><b>{name}</b>{open[key] === 'NONE' ? <small>{first}</small> : <Status map={PAPER} value={open[key]} />}</span>{open[key] !== 'NONE' && <Print href={href(open)} />}</div>)}
          {open.workOrders.map((w) => <div key={w.id}><span><b>{w.no} · {KIND[w.kind].name}</b><small>{w.supplier}{w.status === 'DRAFT' ? ' · Draft' : ''}</small></span><Print href={`/print/work-order/${w.id}`} /></div>)}
          {open.lots.map((l) => <div key={l.id}><span><b>{l.code}</b><small>{fmtNum(l.totalQty)} pcs</small></span>{open.fabric !== 'NONE' && <Print label="Fabric order" href={`/print/company-form/${open.styleId}/live-BULK_FABRIC_ORDER?lot=${l.id}`} />}{open.tna !== 'NONE' && <Print label="T&A" href={`/print/company-form/${open.styleId}/live-TNA_PLAN?lot=${l.id}`} />}</div>)}
        </div>
      </SidePanel>}
    </div>
  );
}
