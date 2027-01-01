'use client';
import { useScreenState } from '../../lib/screens';
import React, { useMemo, useState } from 'react';
import { jobWithBuyer } from '../../lib/display';


import { sum } from '../../lib/cutting';
import { fmtDate, fmtNum } from '../../lib/format';
import { canMake, isLateStep, jobChecks, Meeting, nextStep, passed, planSteps, PlanRow, stateOf, STEP_NAME, STEPS, toShip } from '../../lib/planning';
import { isSoon, Quick, statusQuick } from '../../lib/quick';
import { Kpis, LoadError, post, Status, StatusMap, statusText, Tools } from '../fabric/kit';

import '../merch/merch.css';
import Shell from '../Shell';
import { Button, DataGrid, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useCross, useToast } from '../ui';
import { MeetingPanel } from './MeetingPanel';
import { jobText, JobMore, PlanJobPanel, STATE, StepBar, useJobFilter, usePlan, weekColumn } from './parts';
import { nowColumn } from './NowStatus';
import { PartsPanel } from './PartsPanel';
import { TnaPanel } from './TnaPanel';


type Plan = 'NONE' | 'AUTO' | 'DRAFT' | 'APPROVED';
type Panel = { kind: 'job' | 'ta' | 'parts'; id: string } | { kind: 'meet'; id?: string; meeting?: Meeting };
const NONE: PlanRow[] = [];
const VERSION: StatusMap = { APPROVED: ['Approved', 'green'], DRAFT: ['Draft', 'amber'], AUTO: ['To review', 'blue'], NONE: ['No T&A', null] };
const planOf = (j: PlanRow): Plan => (j.auto ? 'AUTO' : j.ta);
const Red = ({ on, children }: { on: boolean; children: React.ReactNode }) => <span style={on ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{children}</span>;

export default function TnaPage() { return <Shell title="T&A"><ToastProvider><Workspace /></ToastProvider></Shell>; }

function Workspace() {
  const { data, error, load } = usePlan(), { show: toast } = useToast(), f = useJobFilter(data?.jobs || NONE), [step, setStep] = useScreenState('TnaWorkspace.step', ''), [plan, setPlan] = useScreenState<Plan | ''>('TnaWorkspace.plan', ''), [busy, setBusy] = useState(false), [panel, setPanel] = useState<Panel | null>(null);
  const today = data?.today || '';
  const rows = useMemo(() => f.shown.filter((j) => (!step || nextStep(j)?.key === step) && (!plan || planOf(j) === plan)).sort((a, b) => Number(a.shipped) - Number(b.shipped) || (a.ccd || '9').localeCompare(b.ccd || '9')), [f.shown, step, plan]);
  const make = useMemo(() => f.shown.filter((j) => canMake(j, today)), [f.shown, today]), plans = useMemo(() => { const m: Partial<Record<Plan, number>> = {}; for (const j of f.shown) if (!j.shipped) m[planOf(j)] = (m[planOf(j)] || 0) + 1; return m; }, [f.shown]);
  const close = () => setPanel(null), saved = (t: string) => { toast(t); close(); load(); },
    // After one automatic T&A is looked at, the next one of the list opens.
    checked = (t: string) => { const next = job?.auto ? rows.slice(rows.findIndex((r) => r.id === job.id) + 1).find((r) => r.auto) || rows.find((r) => r.auto && r.id !== job.id) : undefined; saved(t); if (next?.auto && next.id !== job?.id) setPanel({ kind: 'ta', id: next.id }); },
    auto = async () => { setBusy(true); try { const r = await post('/planning/ta/generate-pending', { styleIds: make.map((j) => j.id) }); toast([`${fmtNum(r.made)} T&A made`, r.short && `${fmtNum(r.short)} too short for the ship date`].filter(Boolean).join(' · ')); await load(); setStep(''); setPlan('AUTO'); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); } }, job = panel?.id ? data?.jobs.find((j) => j.id === panel.id) : undefined;
  const more = data && job && <JobMore job={job} meetings={data.meetings.filter((m) => m.styleId === job.id)} canMeet={data.canMeet} onParts={() => setPanel({ kind: 'parts', id: job.id })} onMeet={(meeting) => setPanel({ kind: 'meet', id: job.id, meeting })} />;
  return (
    <div className="fl-page">
      <Tools>
        {data?.can && make.length > 0 && <Button variant="primary" disabled={busy} onClick={auto}>{busy ? 'Making T&A…' : `Auto T&A (${fmtNum(make.length)})`}</Button>}
      </Tools>
      {f.bar(<>
        <FilterSelect aria-label="T&A status" value={plan} onChange={(e) => setPlan(e.target.value as Plan | '')}><option value="">All T&amp;A status</option>{(['NONE', 'AUTO', 'DRAFT', 'APPROVED'] as Plan[]).filter((k) => plans[k] || k === plan).map((k) => <option key={k} value={k}>{VERSION[k][0]} ({fmtNum(plans[k] || 0)})</option>)}</FilterSelect>
        <FilterSelect aria-label="Next step" value={step} onChange={(e) => setStep(e.target.value)}><option value="">Any next step</option>{STEPS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</FilterSelect>
      </>, !!step || !!plan, () => { setStep(''); setPlan(''); })}
      <LoadError error={error} retry={load} />
      {!data ? !error && <SkeletonTable rows={8} /> : <Plans rows={rows} today={today} onOpen={(id) => setPanel({ kind: data.can ? 'ta' : 'job', id })} />}
      {data && panel?.kind === 'meet' && <MeetingPanel jobs={data.jobs} job={job} meeting={panel.meeting} today={today} can={data.canMeet} onClose={close} onSaved={saved} />}
      {data && job && panel?.kind === 'ta' && <TnaPanel key={job.id} job={job} more={more} can={data.can} today={today} onClose={close} onSaved={checked} />}
      {data && job && panel?.kind === 'parts' && <PartsPanel key={job.id} styleId={job.id} title={`${jobWithBuyer(job.jobNo, job.buyer)} · ${job.styleNo}`} onClose={close} onSaved={saved} />}
      {data && job && panel?.kind === 'job' && <PlanJobPanel more={more} job={job} today={today} can={data.can} canMeet={data.canMeet} onEdit={() => setPanel({ kind: 'ta', id: job.id })} onMeet={() => setPanel({ kind: 'meet', id: job.id })} onClose={close} />}
    </div>
  );
}

const HEAD: GridColumn<PlanRow>[] = [{ key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }, { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo }];
const shipDate = (today: string): GridColumn<PlanRow> => ({ key: 'ccd', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd), render: (r) => <Red on={passed(r, today)}>{fmtDate(r.ccd)}</Red> });

const dangerOf = (j: PlanRow, today: string) => { const n = nextStep(j); return !!n && isLateStep(n, today); };
/** Which jobs still need their T&A or are late, and every job with its plan. */
function Plans({ rows, today, onOpen }: { rows: PlanRow[]; today: string; onOpen: (id: string) => void }) {
  const /* a T&A helps only a job whose ship date is still to come */ coming = (j: PlanRow) => !j.shipped && !passed(j, today), live = (q: Quick<PlanRow>[]) => q.map((s) => ({ ...s, test: (j: PlanRow) => coming(j) && s.test(j) }));
  const x = useCross<PlanRow>([{ key: 'none', label: 'No T&A', tone: 'red', card: true, test: (j) => coming(j) && planOf(j) === 'NONE' }, { key: 'step', label: 'Next step late', tone: 'red', card: true, test: (j) => dangerOf(j, today) }, ...statusQuick<PlanRow>(STATE, (j) => stateOf(j, today), ['MISS', 'PASSED']).map((q) => ({ ...q, card: q.key === 'MISS' })), { key: 'check', label: 'To check', tone: 'amber', test: (j) => jobChecks(j).length > 0 }, { key: 'soon', label: 'Ships in 14 days', tone: 'amber', test: (j) => coming(j) && isSoon(j.ccd, today, 14) }, ...live(statusQuick<PlanRow>(VERSION, planOf, ['APPROVED'])), { key: 'review', label: 'T&A to review', tone: 'amber', card: true, test: (j) => coming(j) && ['AUTO', 'DRAFT'].includes(planOf(j)) }]);
  const open = x.rows(rows, 'cards').filter((j) => !j.shipped), of = (p: Plan) => open.filter((j) => coming(j) && planOf(j) === p), miss = open.filter((j) => stateOf(j, today) === 'MISS'), kpi = (label: string, l: PlanRow[], tone: 'red' | 'amber' | 'blue', pick: string) => ({ label, pick, value: l.length, unit: `jobs · ${fmtNum(sum(l, toShip))} pcs`, tone });
  const columns = useMemo<GridColumn<PlanRow>[]>(() => [
    ...HEAD, { key: 'state', header: 'Shipment Status', width: 150, hiddenByDefault: true, value: (r) => STATE[stateOf(r, today)][0], render: (r) => <Status map={STATE} value={stateOf(r, today)} /> }, { key: 'orderQty', header: 'Order', width: 90, numeric: true, total: true, value: (r) => r.orderQty }, shipDate(today), weekColumn<PlanRow>((r) => r.ccd), { key: 'ta', header: 'T&A', width: 95, value: (r) => statusText(VERSION, planOf(r)), render: (r) => <Status map={VERSION} value={planOf(r)} /> }, { key: 'check', header: 'Check', width: 230, value: (r) => jobChecks(r).join(' · '), render: (r) => <Red on>{jobChecks(r).join(' · ')}</Red> }, nowColumn<PlanRow>((r) => r.made || {}),
    { key: 'slip', header: 'Days over', width: 90, numeric: true, value: (r) => r.slip || '', render: (r) => <Red on={r.slip > 0}>{r.slip || ''}</Red> }, { key: 'steps', header: 'Steps', width: 170, filterable: false, value: (r) => planSteps(r).filter((s) => s.done).length, render: (r) => <StepBar job={r} today={today} /> },
    { key: 'next', header: 'Next step', width: 145, value: (r) => STEP_NAME[nextStep(r)?.key || ''] || '' }, { key: 'due', header: 'Due', width: 90, value: (r) => fmtDate(nextStep(r)?.end), render: (r) => { const s = nextStep(r); return s && <Red on={isLateStep(s, today)}>{fmtDate(s.end)}</Red>; } },
    { key: 'line', header: 'Line', width: 75, value: (r) => r.lineName || '' }, { key: 'start', header: 'Sewing start', width: 110, value: (r) => fmtDate(r.start) }, { key: 'version', header: 'Version', width: 80, numeric: true, value: (r) => (r.ta === 'NONE' ? '' : r.version) }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
  ], [today]);
  return <>
    <Kpis {...x.cards} items={[kpi('No T&A', of('NONE'), 'red', 'none'), kpi('T&A to review', [...of('AUTO'), ...of('DRAFT')], 'amber', 'review'), kpi('Next step late', open.filter((j) => dangerOf(j, today)), 'red', 'step'), kpi('Late for shipment', miss, 'red', 'MISS')]} />
    <DataGrid storageKey="planning-ta" exportName="t-and-a" {...x.table(rows)} columns={columns} rowKey={(r) => r.id} frozenColumns={2} quickBase={(j) => !j.shipped} onRowClick={(r) => onOpen(r.id)} emptyText="No job found" />
  </>;
}
