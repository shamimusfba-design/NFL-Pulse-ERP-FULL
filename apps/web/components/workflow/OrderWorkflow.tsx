'use client';
import { useScreenState } from '../../lib/screens';
import { useSearchParams } from 'next/navigation';
import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Tabs, Tools } from '../fabric/kit';
import { useJobFilter } from '../planning/parts';
import { todayDhaka } from '../production/floor';
import { SampleRequests } from '../sample/SampleOrders';
import Shell from '../Shell';
import { Alert, Badge, Button, DataGrid, GridColumn, ToastProvider, useFresh, useToast } from '../ui';
import ChecklistApprovals from './ChecklistApprovals';
import ApprovalDesk, { SampleSummary } from '../planning/ApprovalDesk';
import { JobWorkflowPanel, STEP_KEYS, STEP_LABEL } from './JobWorkflowPanel';

type Row = { styleId: string; jobNo: string; buyer: string; styleNo: string; qty: number; shipDate: string | null; stage: string; steps?: Record<string, string>; nextAction?: string; merchandiser?: string | null; ccd: string | null };
const dated = (list: any[]): Row[] => list.map((r) => ({ ...r, ccd: r.shipDate }));
const TONE: Record<string, string> = { 'CAD / IE work': 'fl-blue', 'Thread consumption': 'fl-blue', 'Fabric sheet + TNA': 'fl-blue', 'With Planning': 'fl-amber', 'File handover due': 'fl-amber', 'Pre-production': 'fl-amber', 'Size set': 'fl-amber', 'PP meeting': 'fl-amber', 'In production': 'fl-green', Shipped: 'fl-green' };

const DONE = ['In production', 'Shipped'];

/** mode "orders": every order and its step. mode "approvals": only what waits for Central Planning. */
export default function OrderWorkflow({ mode }: { mode: 'orders' | 'approvals' }) {
  return <Shell title={mode === 'orders' ? 'Order Workflow' : 'Pending Approval'}><ToastProvider>{mode === 'orders' ? <List /> : <Suspense><Approvals /></Suspense>}</ToastProvider></Shell>;
}

/** What waits for Central Planning: the bulk orders, the sample work orders and the trims checklists. */
type Kind = 'bulk' | 'sample' | 'checklist';
function Approvals() {
  const asked = useSearchParams().get('kind'), [kind, setKind] = useScreenState<Kind>('OrderWorkflow.Approvals.kind', asked === 'sample' || asked === 'checklist' ? asked : 'bulk'), [n, setN] = useState({ bulk: 0, sample: 0, checklist: 0 });
  const load = useCallback(() => { api('/planning/approvals/count').then((d) => d && setN(d)).catch(() => {}); }, []);
  useEffect(load, [load]); useFresh(load);
  const pick = (k: Kind) => { setKind(k); window.history.replaceState(null, '', k === 'bulk' ? '/modules/planning-approvals' : `/modules/planning-approvals?kind=${k}`); };
  return <div className="fl-page"><Tools><Tabs value={kind} onChange={pick} items={[['bulk', 'Production', n.bulk], ['sample', 'Sample', n.sample], ['checklist', 'Checklist', n.checklist]]} /></Tools>{kind === 'bulk' ? <ApprovalDesk onChanged={load} /> : kind === 'sample' ? <><SampleSummary stamp={n.sample} /><SampleRequests start="TO_APPROVE" /></> : <ChecklistApprovals onChanged={load} />}</div>;
}

function List() {
  const { show: toast } = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [group, setGroup] = useState<string | null>(null);
  const f = useJobFilter(rows, false, false);
  const [open, setOpen] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api('/merch/bulk/jobs?all=1');
      if (!Array.isArray(d?.rows)) throw new Error('The ERP server is not connected');
      setRows(dated(d.rows));
      setError('');
    } catch (e: any) { setError(e.message); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const groups = useMemo(() => { const m = new Map<string, { jobs: number; qty: number }>(); for (const r of f.shown) { const g = m.get(r.stage) || { jobs: 0, qty: 0 }; g.jobs += 1; g.qty += r.qty; m.set(r.stage, g); } return [...m]; }, [f.shown]);
  const shown = group ? f.shown.filter((r) => r.stage === group) : f.shown;
  const close = useCallback(() => setOpen(null), []);
  const today = todayDhaka();

  const columns: GridColumn<Row>[] = [
    { key: 'buyer', header: 'Buyer', width: 140, value: (r) => r.buyer },
    { key: 'jobNo', header: 'Job', width: 115, value: (r) => displayJobNo(r.jobNo) },
    { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo },
    { key: 'qty', header: 'Order qty', width: 105, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty },
    { key: 'shipDate', header: 'CCD', width: 95, value: (r) => fmtDate(r.shipDate), render: (r) => <span style={r.shipDate && r.shipDate < today && !DONE.includes(r.stage) ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{fmtDate(r.shipDate) || '—'}</span> },
    { key: 'steps', header: 'Steps', width: 190, value: (r) => STEP_KEYS.filter((k) => r.steps?.[k] === 'DONE').length, filterable: false, render: (r) => <span className="wf-dots">{STEP_KEYS.map((k) => <i key={k} className={r.steps?.[k]} title={STEP_LABEL[k]} />)}</span> },
    { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
    { key: 'stage', header: 'Stage', width: 210, value: (r) => r.stage, render: (r) => <Badge tone={DONE.includes(r.stage) ? 'done' : TONE[r.stage] === 'fl-blue' ? 'info' : 'mid'}>{r.stage}</Badge> },
  ];

  return (
    <div className="fl-page">
      {error && <Alert tone="danger" action={<Button size="sm" onClick={load}>Retry</Button>}>{error}</Alert>}
      {f.bar()}
      <div className="fl-kpis">
        {groups.map(([name, g]) => (
          <button type="button" key={name} className={`fl-kpi ${TONE[name] || 'fl-amber'}`} aria-pressed={group === name} style={{ textAlign: 'left', cursor: 'pointer', font: 'inherit', outline: group === name ? '2px solid var(--nos-required)' : undefined }} onClick={() => setGroup(group === name ? null : name)}>
            <span>{name}</span><strong data-fx-count>{fmtNum(g.jobs)}</strong><small>jobs · {fmtNum(g.qty)} pcs</small>
          </button>
        ))}
      </div>
      <DataGrid storageKey="workflow-orders" exportName="workflow-orders" rows={shown} columns={columns} rowKey={(r) => r.styleId} frozenColumns={2} loading={loading}
        emptyText="No orders" onRowClick={(r) => setOpen(r.styleId)} />
      {open && <JobWorkflowPanel key={open} styleId={open} onClose={close} onChanged={(t) => { toast(t); load(); }} />}
    </div>
  );
}
