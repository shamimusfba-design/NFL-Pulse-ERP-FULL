'use client';
import React, { useMemo, useState } from 'react';
import { fmtNum } from '../../lib/format';
import { isLive, isOpen, leftOf, needs, readyOf } from '../../lib/sample-room';
import { sum } from '../../lib/yarn';
import { Kpis, LoadError, Tabs, Tools } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Button, DataGrid, SkeletonTable, ToastProvider, useToast } from '../ui';
import { lineColumns, lineQuick } from './lines';
import { useLineFilter, useSchedule } from './parts';
import { CATEGORY, ScheduleRow } from './schedule';
import { AddPanel, ImportPanel, LinePanel } from './SchedulePanels';
import { StylePanel } from './StylePanel';

export default function ScheduleWorkspace() { return <Shell title="Sample Schedule"><ToastProvider><Workspace /></ToastProvider></Shell>; }

const NONE: ScheduleRow[] = [];
function Workspace() {
  const { show } = useToast(), today = todayDhaka(), { data: d, error, load, month, setMonth, pick } = useSchedule(), [cat, setCat] = useState(''), [open, setOpen] = useState<ScheduleRow | null>(null), [panel, setPanel] = useState<'' | 'add' | 'import'>('');
  const all = d?.rows || NONE, part = useMemo(() => (cat ? all.filter((r) => r.category === cat) : all), [all, cat]), f = useLineFilter(part, today);
  if (!d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  const scope = f.shown, of = (s: string) => scope.filter((r) => r.delivery === s), live = scope.filter(isLive), wait = scope.filter((r) => needs(r, 'wait', today)), lines = (l: ScheduleRow[]) => `pcs · ${fmtNum(l.length)} ${l.length === 1 ? 'line' : 'lines'}`;
  const columns = lineColumns(today), quick = lineQuick(today);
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
