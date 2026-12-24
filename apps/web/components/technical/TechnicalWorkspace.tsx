'use client';
import React, { useCallback, useMemo, useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtDate } from '../../lib/format';
import { LoadError, Tabs, Tools, useLists } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Badge, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { JobWorkflowPanel } from '../workflow/JobWorkflowPanel';

type Row = {
  styleId: string; jobNo: string; buyer: string; styleNo: string; item: string | null; qty: number; printEmb: string; shipDate: string | null; steps: Record<string, string>; stage: string; handedOverAt: string | null; sizeDue: string | null; ppDue: string | null;
  checksDone: number; checks: number; nextCheck: string | null; reports: number; meeting: { date: string; time?: string; held: boolean } | null; line: string | null; sewingStart: string | null;
};
type Tab = 'SIZE_SET' | 'MEETING' | 'COMING' | 'DONE' | 'ALL';

export default function TechnicalWorkspace() {
  return <Shell title="Technical"><ToastProvider><Workspace /></ToastProvider></Shell>;
}

const late = (due: string | null) => !!due && due < todayDhaka();
const Due = ({ date, open }: { date: string | null; open: boolean }) => <span style={open && late(date) ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{fmtDate(date) || '—'}</span>;

function Workspace() {
  const { show: toast } = useToast();
  const { data, ready, error, load } = useLists({ rows: '/merch/bulk/technical' });
  const [tab, setTab] = useState<Tab>('SIZE_SET');
  const [open, setOpen] = useState<string | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const rows: Row[] = data.rows || [];
  const groups = useMemo<Record<Tab, Row[]>>(() => ({
    SIZE_SET: rows.filter((r) => r.steps.FILE_HANDOVER === 'DONE' && r.steps.SIZE_SET !== 'DONE'),
    MEETING: rows.filter((r) => r.steps.SIZE_SET === 'DONE' && r.steps.PP_MEETING !== 'DONE'),
    COMING: rows.filter((r) => r.steps.FILE_HANDOVER !== 'DONE'),
    DONE: rows.filter((r) => r.steps.PP_MEETING === 'DONE'), ALL: rows,
  }), [rows]);
  const columns = useMemo<GridColumn<Row>[]>(() => [
    { key: 'jobNo', header: 'Job', width: 115, value: (r) => displayJobNo(r.jobNo, r.buyer) },
    { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo },
    { key: 'buyer', header: 'Buyer', width: 130, value: (r) => r.buyer },
    { key: 'item', header: 'Item', width: 170, value: (r) => r.item || '' },
    { key: 'qty', header: 'Order qty', width: 105, numeric: true, total: true, value: (r) => r.qty },
    { key: 'printEmb', header: 'Print / emb', width: 130, value: (r) => r.printEmb },
    { key: 'stage', header: 'Stage', width: 140, value: (r) => r.stage, render: (r) => <Badge tone={r.steps.PP_MEETING === 'DONE' ? 'done' : r.steps.FILE_HANDOVER === 'DONE' ? 'mid' : 'info'}>{r.stage}</Badge> },
    { key: 'handedOverAt', header: 'File received', width: 115, value: (r) => fmtDate(r.handedOverAt) },
    { key: 'checksDone', header: 'Size set', width: 95, value: (r) => `${r.checksDone}/${r.checks}` },
    { key: 'nextCheck', header: 'Next', width: 150, value: (r) => r.nextCheck || '' },
    { key: 'sizeDue', header: 'Size set due', width: 115, value: (r) => fmtDate(r.sizeDue), render: (r) => <Due date={r.sizeDue} open={r.steps.SIZE_SET !== 'DONE'} /> },
    { key: 'ppDue', header: 'PP meeting due', width: 125, value: (r) => fmtDate(r.ppDue), render: (r) => <Due date={r.ppDue} open={r.steps.PP_MEETING !== 'DONE'} /> },
    { key: 'meeting', header: 'PP meeting', width: 150, value: (r) => (r.meeting ? `${fmtDate(r.meeting.date)} ${r.meeting.time || ''}`.trim() : ''), render: (r) => (r.meeting ? <Badge tone={r.meeting.held ? 'done' : 'info'}>{fmtDate(r.meeting.date)} {r.meeting.time}</Badge> : '—') },
    { key: 'line', header: 'Line', width: 80, value: (r) => r.line || '' },
    { key: 'sewingStart', header: 'Sewing start', width: 115, value: (r) => fmtDate(r.sewingStart), render: (r) => <Due date={r.sewingStart} open={r.steps.PP_MEETING !== 'DONE'} /> },
    { key: 'shipDate', header: 'CCD', width: 95, value: (r) => fmtDate(r.shipDate) },
  ], []);
  if (!ready) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const today = todayDhaka(), soon = todayDhaka(7);
  const cards: [string, number, string, Tab][] = [
    ['Size set running', groups.SIZE_SET.length, 'amber', 'SIZE_SET'], ['Size set late', groups.SIZE_SET.filter((r) => late(r.sizeDue)).length, 'red', 'SIZE_SET'],
    ['PP meeting to hold', groups.MEETING.length, 'amber', 'MEETING'], ['Meetings today', rows.filter((r) => r.meeting && !r.meeting.held && r.meeting.date === today).length, 'blue', 'MEETING'],
    ['Sewing in 7 days, no PP meeting', rows.filter((r) => r.steps.PP_MEETING !== 'DONE' && r.sewingStart && r.sewingStart <= soon).length, 'red', 'ALL'], ['PP meeting held', groups.DONE.length, 'green', 'DONE'],
  ];
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <div className="fl-kpis">{cards.map(([label, n, tone, to]) => <button type="button" key={label} className={`fl-kpi fl-${tone}`} style={{ textAlign: 'left', cursor: 'pointer', font: 'inherit' }} onClick={() => setTab(to)}><span>{label}</span><strong data-fx-count>{n}</strong><small>jobs</small></button>)}</div>
      <Tools><Tabs value={tab} onChange={setTab} items={[['SIZE_SET', 'Size set', groups.SIZE_SET.length], ['MEETING', 'PP meeting', groups.MEETING.length], ['COMING', 'File coming', groups.COMING.length], ['DONE', 'Finished', groups.DONE.length], ['ALL', 'All', rows.length]]} /></Tools>
      <DataGrid storageKey="technical" exportName="technical" rows={groups[tab]} columns={columns} rowKey={(r) => r.styleId} frozenColumns={2} onRowClick={(r) => setOpen(r.styleId)} emptyText="No jobs here" />
      {open && <JobWorkflowPanel key={open} styleId={open} onClose={close} onChanged={(t) => { toast(t); load(); }} />}
    </div>
  );
}
