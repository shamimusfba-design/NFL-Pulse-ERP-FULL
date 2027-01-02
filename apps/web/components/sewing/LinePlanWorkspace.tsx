'use client';
import { useScreenState } from '../../lib/screens';
import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { byLine, stateRows } from '../../lib/floor-state';
import { joinRows } from '../../lib/plan-dash';
import { fabricDue, isPast, isSoon, notDone, Quick, statusQuick } from '../../lib/quick';
import { Facts, Kpis, LoadError, SidePanel, Status, statusText, Tabs, Tools, useLists } from '../fabric/kit';
import { useMore } from '../planning/BulkDashboard';
import { JobTable } from '../planning/JobTable';
import { useJobFilter, usePlan } from '../planning/parts';
import Shell from '../Shell';
import { Button, SkeletonTable, useCross, useFresh } from '../ui';
import { PlanJob, SEWING } from './sewing';

type View = 'sewing' | 'shipment';
const lineOf = (r: PlanJob) => (r.line ? [r.floor, r.line, ...r.otherLines].filter(Boolean).join(' · ') : '');
const red = (on: boolean, v: React.ReactNode) => <span style={on ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{v}</span>;

const EMPTY: PlanJob[] = [];
export default function LinePlanWorkspace() {
  const router = useRouter();
  const { data, ready, error, load } = useLists({ rows: '/management/sewing-plan' });
  useFresh(load);
  const [view, setView] = useScreenState<View>('LinePlanWorkspace.view', 'sewing'), [open, setOpen] = useState<PlanJob | null>(null);
  const all: PlanJob[] = data.rows || EMPTY, f = useJobFilter(all, true, true, 'sewing'), inFloor = f.shown;
  const today = new Date(Date.now() + 6 * 36e5).toISOString().slice(0, 10);
  const live = useMemo(() => inFloor.filter((r) => (view === 'sewing' ? r.sewingStatus !== 'DONE' : r.stage !== 'SHIPPED')), [inFloor, view]);
  // The same job list as on the Planning Dashboard; the status of the line comes from the sewing plan.
  const plan = usePlan(), more = useMore(false), byId = useMemo(() => new Map(plan.data ? stateRows(joinRows(plan.data.jobs, [], more.insight), more.goods).map((j) => [j.id, j]) : []), [plan.data, more.insight, more.goods]);
  const list = useMemo(() => byLine(live.flatMap((r) => { const j = byId.get(r.id); return j ? [{ ...r, ...j }] : []; })), [live, byId]);
  const inState = (...keys: string[]) => statusQuick<PlanJob>(SEWING, (r) => r.sewingStatus, keys), quick: Quick<PlanJob>[] = view === 'sewing' ? [...inState('LATE', 'BEHIND', 'NO_LINE'), { key: 'fabric', label: 'Fabric due', tone: 'amber', test: (r) => fabricDue(r.fabricPct) && notDone(r.CUT, r.orderQty) }, ...inState('TO_START', 'RUNNING')]
    : [{ key: 'passed', label: 'CCD passed', tone: 'red', test: (r) => isPast(r.ccd, today) }, ...inState('LATE'), { key: 'soon', label: 'CCD in 14 days', tone: 'amber', test: (r) => isSoon(r.ccd, today, 14) }, ...inState('NO_LINE', 'DONE'), { key: 'packed', label: 'Packed, to ship', tone: 'green', test: (r) => r.packedStock > 0 }];
  const x = useCross(quick), seen = x.rows(live, 'cards'), of = (s: string) => seen.filter((r) => r.sewingStatus === s), sum = (l: PlanJob[], f: (r: PlanJob) => number) => l.reduce((a, r) => a + f(r), 0), toShip = (r: PlanJob) => Math.max(0, r.orderQty - r.SHIP);
  const due = seen.filter((r) => isSoon(r.ccd, today, 14)), passed = seen.filter((r) => r.ccd && r.ccd < today);
  return (
    <Shell title="Line Status & Shipment">
      <div className="fl-page">
        <LoadError error={error} retry={load} />
        {!ready && !error && <SkeletonTable rows={10} />}
        {ready && <>
          {f.bar()}
          <Kpis {...x.cards} items={view === 'sewing' ? [
            { label: 'To sew', value: sum(seen, (r) => Math.max(0, r.orderQty - r.SEW)), unit: `pcs · ${fmtNum(seen.length)} jobs`, tone: 'blue' }, { label: 'Will miss CCD', value: of('LATE').length, unit: 'jobs', tone: 'red', pick: 'LATE' }, { label: 'Behind plan', value: sum(of('BEHIND'), (r) => r.behind), unit: `pcs · ${fmtNum(of('BEHIND').length)} jobs`, tone: 'red', pick: 'BEHIND' }, { label: 'No line', value: of('NO_LINE').length, unit: 'jobs', tone: 'amber', pick: 'NO_LINE' },
          ] : [
            { label: 'To ship', value: sum(seen, toShip), unit: `pcs · ${fmtNum(seen.length)} jobs`, tone: 'blue' }, { label: 'CCD in 14 days', value: sum(due, toShip), unit: `pcs · ${due.length} jobs`, tone: 'amber', pick: 'soon' }, { label: 'CCD passed', value: sum(passed, toShip), unit: `pcs · ${passed.length} jobs`, tone: 'red', pick: 'passed' }, { label: 'Packed stock', value: sum(seen, (r) => r.packedStock), unit: 'pcs', tone: 'green', pick: 'packed' },
          ]} />
          <Tools><Tabs value={view} onChange={setView} items={[['sewing', 'Sewing'], ['shipment', 'Shipment']]} /></Tools>
          <LoadError error={plan.error} retry={plan.load} />
          {plan.data ? <JobTable key={view} {...(x.table(list) as unknown as { rows: typeof list })} exportName={view === 'sewing' ? 'line-plan' : 'shipment-follow-up'} today={today} onRowClick={(j) => setOpen(all.find((r) => r.id === j.id) || null)} /> : !plan.error && <SkeletonTable rows={10} />}
        </>}
        {open && <SidePanel title={`${displayJobNo(open.jobNo)} · ${open.styleNo}`} onClose={() => setOpen(null)} extra={<><Button type="button" onClick={() => router.push('/modules/sewing-planning')}>Sewing Line Plan</Button><Button type="button" onClick={() => router.push(`/jobs/${encodeURIComponent(open.jobNo)}`)}>Job 360</Button></>}>
          <div className="fl-wide"><Status map={SEWING} value={open.sewingStatus} /></div>
          <Facts rows={[['Buyer', open.buyer], ['Item', open.item], ['Merchandiser', open.merchandiser], ['Line', lineOf(open)], ['Plan', open.start && `${fmtDate(open.start)} to ${fmtDate(open.finish)}`], ['Sewing started', fmtDate(open.actualStart)], ['Forecast finish', fmtDate(open.forecast)], ['CCD', fmtDate(open.ccd)], ['Last input', fmtDate(open.lastInput)], ['PP meeting', open.ppMeeting ? 'Held' : 'Not held'], ['Fabric received', open.fabricRequired ? `${fmtNum(open.fabricDelivered)} of ${fmtNum(open.fabricRequired)} kg` : '']]} />
          <table className="fl-hours fl-wide"><thead><tr><th>Step</th><th>Done</th><th>Left</th></tr></thead><tbody>{([['Cut', open.CUT], ['Input', open.INPUT], ['Sewn', open.SEW], ['Packed', open.PACK], ['Shipped', open.SHIP]] as [string, number][]).map(([l, v]) => <tr key={l}><td>{l}</td><td>{fmtNum(v)}</td><td>{fmtNum(Math.max(0, open.orderQty - v))}</td></tr>)}</tbody></table>
        </SidePanel>}
      </div>
    </Shell>
  );
}
