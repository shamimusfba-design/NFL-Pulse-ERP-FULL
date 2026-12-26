'use client';
import React, { useMemo, useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { isSoon, Quick, statusQuick } from '../../lib/quick';
import { isLive, isOpen, leftOf, needs, readyOf } from '../../lib/sample-room';
import { sum } from '../../lib/yarn';
import { Kpis, LoadError, Status, statusText, Tabs, Tools } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { outside, TrackDate } from '../../lib/sample-track';
import { useLineFilter, useSchedule } from './parts';
import { CATEGORY, DELIVERY, ScheduleRow } from './schedule';
import { AddPanel, ImportPanel, LinePanel } from './SchedulePanels';
import { StylePanel } from './StylePanel';

export default function ScheduleWorkspace() { return <Shell title="Sample Schedule"><ToastProvider><Workspace /></ToastProvider></Shell>; }

const NONE: ScheduleRow[] = [];
function Workspace() {
  const { show } = useToast(), today = todayDhaka(), { data: d, error, load, month, setMonth, pick } = useSchedule(), [cat, setCat] = useState(''), [open, setOpen] = useState<ScheduleRow | null>(null), [panel, setPanel] = useState<'' | 'add' | 'import'>('');
  const all = d?.rows || NONE, part = useMemo(() => (cat ? all.filter((r) => r.category === cat) : all), [all, cat]), f = useLineFilter(part, today);
  if (!d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  const scope = f.shown, of = (s: string) => scope.filter((r) => r.delivery === s), live = scope.filter(isLive), wait = scope.filter((r) => needs(r, 'wait', today)), lines = (l: ScheduleRow[]) => `pcs · ${fmtNum(l.length)} ${l.length === 1 ? 'line' : 'lines'}`;
  const date = (key: keyof ScheduleRow, header: string, width = 95): GridColumn<ScheduleRow> => ({ key, header, width, value: (r) => fmtDate(r[key] as string) }), step = (key: TrackDate, header: string, width = 95): GridColumn<ScheduleRow> => ({ key, header, width, value: (r) => fmtDate(r.track?.[key] || null) }), text = (key: keyof ScheduleRow, header: string, width: number): GridColumn<ScheduleRow> => ({ key, header, width, value: (r) => (r[key] as string) || '' });
  const columns: GridColumn<ScheduleRow>[] = [
    text('buyer', 'Buyer', 125), text('styleNo', 'Style', 130), text('brand', 'Brand', 120), { key: 'types', header: 'Type', width: 110, value: (r) => r.types.join(' + ') }, text('color', 'Colour', 160), text('merchandiser', 'Merchandiser', 120), { key: 'qty', header: 'Qty', width: 75, numeric: true, total: true, value: (r) => r.qty },
    text('stage', 'Status', 130), { key: 'delivery', header: 'Delivery', width: 175, value: (r) => statusText(DELIVERY, r.delivery), render: (r) => <Status map={DELIVERY} value={r.delivery} /> }, date('dueOn', 'Due'),
    step('fabric', 'Fabric in'), step('cut', 'Cut on'), text('finish', 'Print / emb', 100), { key: 'out', header: 'Days at print', width: 110, numeric: true, value: (r) => (isOpen(r) ? outside(r.track, today)?.days ?? '' : '') },
    { key: 'sewnQty', header: 'Sewn', width: 75, numeric: true, total: true, value: (r) => r.sewnQty }, { key: 'deliveredQty', header: 'Delivered', width: 100, numeric: true, total: true, value: (r) => r.deliveredQty }, date('deliveredOn', 'Delivered on', 115),
    text('delayReason', 'Reason', 130), { key: 'note', header: 'Note', width: 220, value: (r) => r.note || '' }, text('place', 'Place', 110), text('coll', 'Coll', 70), date('receivedOn', 'Order sheet', 105), date('dyeClose', 'Dyeing end', 105), date('sewStart', 'Sewing start', 110), date('sewClose', 'Sewing end', 105), { key: 'sheetNo', header: 'ERP order', width: 130, value: (r) => r.sheetNo || '' },
  ];
  const status = (...keys: string[]) => statusQuick<ScheduleRow>(DELIVERY, (r) => r.delivery, keys), quick: Quick<ScheduleRow>[] = [...status('LATE'), { key: 'soon', label: `Due in ${LIMIT.sampleSoon} days`, tone: 'amber', test: (r) => isOpen(r) && isSoon(r.dueOn, today, LIMIT.sampleSoon) }, ...status('PENDING', 'PARTLY', 'DELIVERED', 'CLOSED')];
  const saved = (t: string) => { show(t); setOpen(null); setPanel(''); load(); };
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Tools>{pick}<Tabs value={cat} onChange={setCat} items={[['', 'All', all.length], ...Object.entries(CATEGORY).map(([k, v]) => [k, v, all.filter((r) => r.category === k).length] as [string, string, number])]} /><span className="spacer" />{d.can && <><Button onClick={() => setPanel('import')}>Import Excel</Button><Button variant="primary" onClick={() => setPanel('add')}>+ Sample</Button></>}</Tools>
      {f.bar}
      <Kpis items={[{ label: 'Samples', value: sum(live, (r) => r.qty), unit: lines(live), tone: 'blue' }, { label: 'Delivered', value: sum(scope, (r) => r.deliveredQty), unit: 'pcs', tone: 'green' }, { label: 'Late', value: sum(of('LATE'), leftOf), unit: lines(of('LATE')), tone: 'red' }, { label: 'To deliver', value: sum(scope, leftOf), unit: lines(scope.filter(isOpen)), tone: 'amber' }, { label: 'Waiting', value: sum(wait, leftOf), unit: 'pcs, fabric, trims or comments', tone: 'amber' }, { label: 'Sewn, not delivered', value: sum(scope, readyOf), unit: 'pcs', tone: 'blue' }]} />
      <DataGrid storageKey="sample-schedule" exportName={`sample-schedule-${month}`} rows={scope} columns={columns} quick={quick} rowKey={(r) => r.id} frozenColumns={2} emptyText="No samples here" onRowClick={setOpen} />
      {open && (open.sampleStyleId ? <StylePanel id={open.sampleStyleId} onClose={() => setOpen(null)} onChanged={(t) => { show(t); load(); }} /> : <LinePanel key={open.id} row={open} rows={all} can={d.can} onClose={() => setOpen(null)} onSaved={saved} />)}
      {panel === 'add' && <AddPanel rows={all} onClose={() => setPanel('')} onSaved={saved} />}
      {panel === 'import' && <ImportPanel onClose={() => setPanel('')} onSaved={(t, m) => { saved(t); setMonth(m); }} />}
    </div>
  );
}
