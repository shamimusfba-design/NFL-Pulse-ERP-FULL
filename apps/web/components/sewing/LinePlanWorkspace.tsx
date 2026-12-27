'use client';
import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { fabricDue, isPast, isSoon, notDone, Quick, statusQuick } from '../../lib/quick';
import { Facts, Kpis, LoadError, SidePanel, Status, statusText, Tabs, Tools, useLists } from '../fabric/kit';
import { useJobFilter } from '../planning/parts';
import Shell from '../Shell';
import { Button, DataGrid, GridColumn, SkeletonTable } from '../ui';
import { PlanJob, SEWING } from './sewing';

type View = 'sewing' | 'shipment';
const pcs = (key: keyof PlanJob, header: string, width = 95): GridColumn<PlanJob> => ({ key, header, width, numeric: true, total: true, unit: 'pcs', value: (r) => Number(r[key]) || 0, render: (r) => fmtNum(Number(r[key]) || 0) });
const lineOf = (r: PlanJob) => (r.line ? [r.floor, r.line, ...r.otherLines].filter(Boolean).join(' · ') : '');
const red = (on: boolean, v: React.ReactNode) => <span style={on ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{v}</span>;

const EMPTY: PlanJob[] = [];
export default function LinePlanWorkspace() {
  const router = useRouter();
  const { data, ready, error, load } = useLists({ rows: '/management/sewing-plan' });
  const [view, setView] = useState<View>('sewing'), [open, setOpen] = useState<PlanJob | null>(null);
  const all: PlanJob[] = data.rows || EMPTY, f = useJobFilter(all, true, true, 'sewing'), inFloor = f.shown;
  const today = new Date(Date.now() + 6 * 36e5).toISOString().slice(0, 10), soon = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
  const live = inFloor.filter((r) => (view === 'sewing' ? r.sewingStatus !== 'DONE' : r.stage !== 'SHIPPED')), shown = [...live].sort((a, b) => (a[view === 'sewing' ? 'start' : 'ccd'] || '9').localeCompare(b[view === 'sewing' ? 'start' : 'ccd'] || '9'));
  const head: GridColumn<PlanJob>[] = [{ key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 115, value: (r) => displayJobNo(r.jobNo, r.buyer) }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo }, { key: 'line', header: 'Line', width: 135, value: lineOf }];
  const ccd: GridColumn<PlanJob> = { key: 'ccd', header: 'CCD', width: 90, value: (r) => fmtDate(r.ccd), render: (r) => red(!!r.ccd && r.ccd < today, fmtDate(r.ccd)) };
  const status: GridColumn<PlanJob> = { key: 'sewingStatus', header: 'Sewing', width: 110, value: (r) => statusText(SEWING, r.sewingStatus), render: (r) => <Status map={SEWING} value={r.sewingStatus} /> };
  const columns: GridColumn<PlanJob>[] = view === 'sewing' ? [
    ...head, status, pcs('orderQty', 'Order'), { key: 'start', header: 'Plan start', width: 95, value: (r) => fmtDate(r.start) }, { key: 'finish', header: 'Plan finish', width: 100, value: (r) => fmtDate(r.finish) }, { key: 'actualStart', header: 'Started', width: 95, value: (r) => fmtDate(r.actualStart) },
    { key: 'forecast', header: 'Forecast finish', width: 125, value: (r) => fmtDate(r.forecast), render: (r) => red(r.sewingStatus === 'LATE', fmtDate(r.forecast)) }, ccd, { key: 'fabricPct', header: 'Fabric %', width: 95, numeric: true, value: (r) => r.fabricPct }, pcs('CUT', 'Cut'), pcs('INPUT', 'Input'), pcs('plannedToDate', 'Planned to date', 130), pcs('SEW', 'Sewn'),
    { ...pcs('behind', 'Behind plan', 115), render: (r) => red(r.behind > 0, fmtNum(r.behind)) }, pcs('dailyTarget', 'Target / day', 110), { key: 'rate', header: 'Output / day', width: 115, numeric: true, value: (r) => r.rate }, { key: 'pp', header: 'PP meeting', width: 110, value: (r) => (r.ppMeeting ? 'Held' : 'Not held') },
  ] : [
    ...head, ccd, { key: 'daysLeft', header: 'Days left', width: 95, numeric: true, value: (r) => r.daysLeft, render: (r) => red((r.daysLeft ?? 0) < 0, r.daysLeft) }, pcs('orderQty', 'Order'), pcs('SEW', 'Sewn'), pcs('FINISH', 'Finished'), pcs('PACK', 'Packed'), pcs('SHIP', 'Shipped'),
    { key: 'toShip', header: 'To ship', width: 95, numeric: true, total: true, unit: 'pcs', value: (r) => Math.max(0, r.orderQty - r.SHIP) }, pcs('packedStock', 'Packed stock', 115), status, { key: 'forecast', header: 'Sewing finish', width: 115, value: (r) => fmtDate(r.forecast), render: (r) => red(r.sewingStatus === 'LATE', fmtDate(r.forecast)) }, { key: 'merchandiser', header: 'Merchandiser', width: 140, value: (r) => r.merchandiser || '' },
  ];
  const of = (s: string) => live.filter((r) => r.sewingStatus === s), sum = (l: PlanJob[], f: (r: PlanJob) => number) => l.reduce((a, r) => a + f(r), 0), toShip = (r: PlanJob) => Math.max(0, r.orderQty - r.SHIP);
  const inState = (...keys: string[]) => statusQuick<PlanJob>(SEWING, (r) => r.sewingStatus, keys), quick: Quick<PlanJob>[] = view === 'sewing' ? [...inState('LATE', 'BEHIND', 'NO_LINE'), { key: 'fabric', label: 'Fabric due', tone: 'amber', test: (r) => fabricDue(r.fabricPct) && notDone(r.CUT, r.orderQty) }, ...inState('TO_START', 'RUNNING')]
    : [{ key: 'passed', label: 'CCD passed', tone: 'red', test: (r) => isPast(r.ccd, today) }, ...inState('LATE'), { key: 'soon', label: 'CCD in 14 days', tone: 'amber', test: (r) => isSoon(r.ccd, today, 14) }, ...inState('NO_LINE', 'DONE'), { key: 'packed', label: 'Packed, to ship', tone: 'green', test: (r) => r.packedStock > 0 }];
  const due = live.filter((r) => r.ccd && r.ccd >= today && r.ccd <= soon), passed = live.filter((r) => r.ccd && r.ccd < today);
  return (
    <Shell title="Line Plan & Shipment Follow-up">
      <div className="fl-page">
        <LoadError error={error} retry={load} />
        {!ready && !error && <SkeletonTable rows={10} />}
        {ready && <>
          {f.bar()}
          <Kpis items={view === 'sewing' ? [
            { label: 'To sew', value: sum(live, (r) => Math.max(0, r.orderQty - r.SEW)), unit: `pcs · ${fmtNum(live.length)} jobs`, tone: 'blue' }, { label: 'On the line', value: sum(live, (r) => r.sewingWip), unit: 'pcs', tone: 'amber' }, { label: 'Will miss CCD', value: of('LATE').length, unit: 'jobs', tone: 'red' }, { label: 'Behind plan', value: sum(live, (r) => r.behind), unit: 'pcs', tone: 'red' }, { label: 'No line', value: of('NO_LINE').length, unit: 'jobs', tone: 'amber' },
          ] : [
            { label: 'To ship', value: sum(live, toShip), unit: `pcs · ${fmtNum(live.length)} jobs`, tone: 'blue' }, { label: 'CCD in 14 days', value: sum(due, toShip), unit: `pcs · ${due.length} jobs`, tone: 'amber' }, { label: 'CCD passed', value: sum(passed, toShip), unit: `pcs · ${passed.length} jobs`, tone: 'red' }, { label: 'Packed stock', value: sum(live, (r) => r.packedStock), unit: 'pcs', tone: 'green' }, { label: 'Shipped', value: sum(inFloor, (r) => r.SHIP), unit: 'pcs', tone: 'green' },
          ]} />
          <Tools><Tabs value={view} onChange={setView} items={[['sewing', 'Line plan'], ['shipment', 'Shipment']]} /></Tools>
          <DataGrid key={view} storageKey={`line-plan-${view}`} exportName={view === 'sewing' ? 'line-plan' : 'shipment-follow-up'} rows={shown} columns={columns} rowKey={(r) => r.id} frozenColumns={2} emptyText="No jobs here" onRowClick={setOpen} quick={quick} />
        </>}
        {open && <SidePanel title={`${displayJobNo(open.jobNo, open.buyer)} · ${open.styleNo}`} onClose={() => setOpen(null)} extra={<><Button type="button" onClick={() => router.push('/modules/sewing-planning')}>Gantt chart</Button><Button type="button" onClick={() => router.push(`/jobs/${encodeURIComponent(open.jobNo)}`)}>Job 360</Button></>}>
          <div className="fl-wide"><Status map={SEWING} value={open.sewingStatus} /></div>
          <Facts rows={[['Buyer', open.buyer], ['Item', open.item], ['Merchandiser', open.merchandiser], ['Line', lineOf(open)], ['Plan', open.start && `${fmtDate(open.start)} to ${fmtDate(open.finish)}`], ['Sewing started', fmtDate(open.actualStart)], ['Forecast finish', fmtDate(open.forecast)], ['CCD', fmtDate(open.ccd)], ['Last input', fmtDate(open.lastInput)], ['PP meeting', open.ppMeeting ? 'Held' : 'Not held'], ['Fabric received', open.fabricRequired ? `${fmtNum(open.fabricDelivered)} of ${fmtNum(open.fabricRequired)} kg` : '']]} />
          <table className="fl-hours fl-wide"><thead><tr><th>Step</th><th>Done</th><th>Left</th></tr></thead><tbody>{([['Cut', open.CUT], ['Input', open.INPUT], ['Sewn', open.SEW], ['Finished', open.FINISH], ['Packed', open.PACK], ['Shipped', open.SHIP]] as [string, number][]).map(([l, v]) => <tr key={l}><td>{l}</td><td>{fmtNum(v)}</td><td>{fmtNum(Math.max(0, open.orderQty - v))}</td></tr>)}</tbody></table>
        </SidePanel>}
      </div>
    </Shell>
  );
}
