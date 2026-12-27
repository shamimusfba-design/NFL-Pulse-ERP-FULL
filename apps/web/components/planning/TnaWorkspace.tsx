'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { barsBy } from '../../lib/bars';
import { toggle } from '../../lib/cross-filter';
import { describe, partState, positionText } from '../../lib/garment-parts';
import { sum } from '../../lib/cutting';
import { fmtDate, fmtNum } from '../../lib/format';
import { canMake, isLateStep, jobChecks, Meeting, nextStep, passed, planSteps, PlanRow, stateOf, STEP_NAME, STEPS, toShip } from '../../lib/planning';
import { filterQuality } from '../../lib/quality';
import { isSoon, Quick, statusQuick } from '../../lib/quick';
import { weekName, weekOf } from '../../lib/week';
import { Kpis, LoadError, post, Status, StatusMap, statusText, Tabs, Tools } from '../fabric/kit';
import { useFxScope } from '../fx';
import '../merch/merch.css';
import Shell from '../Shell';
import { BarKey, BarList, Button, Card, DataGrid, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useCross, useToast } from '../ui';
import { MeetingPanel } from './MeetingPanel';
import { jobText, percentText, PlanJobPanel, STATE, StepBar, useJobFilter, usePlan, weekColumn } from './parts';
import { nowColumn } from './NowStatus';
import { PartsData, PartsPanel } from './PartsPanel';
import { TnaPanel } from './TnaPanel';
import { LeadTimes } from './LeadTimes';

type Tab = 'ta' | 'parts' | 'store' | 'meet' | 'lead';
type Plan = 'NONE' | 'AUTO' | 'DRAFT' | 'APPROVED';
type Panel = { kind: 'job' | 'ta' | 'parts'; id: string } | { kind: 'meet'; id?: string; meeting?: Meeting };
const NONE: PlanRow[] = [];
const VERSION: StatusMap = { APPROVED: ['Approved', 'green'], DRAFT: ['Draft', 'amber'], AUTO: ['To review', 'blue'], NONE: ['No T&A', null] };
const planOf = (j: PlanRow): Plan => (j.auto ? 'AUTO' : j.ta);
const READY: StatusMap = { YES: ['In house', 'green'], PART: ['Partly', 'amber'], NO: ['Not in', 'red'], NA: ['No data', null] };
const Red = ({ on, children }: { on: boolean; children: React.ReactNode }) => <span style={on ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{children}</span>;

export default function TnaPage() { return <Shell title="T&A Plan"><ToastProvider><Workspace /></ToastProvider></Shell>; }

function Workspace() {
  const { data, error, load } = usePlan(), { show: toast } = useToast(), f = useJobFilter(data?.jobs || NONE), [tab, setTab] = useState<Tab>('ta'), [step, setStep] = useState(''), [plan, setPlan] = useState<Plan | ''>(''), [busy, setBusy] = useState(false), [panel, setPanel] = useState<Panel | null>(null), [stamp, setStamp] = useState(0);
  const today = data?.today || '';
  const rows = useMemo(() => f.shown.filter((j) => (!step || nextStep(j)?.key === step) && (!plan || planOf(j) === plan)).sort((a, b) => Number(a.shipped) - Number(b.shipped) || (a.ccd || '9').localeCompare(b.ccd || '9')), [f.shown, step, plan]);
  const make = useMemo(() => f.shown.filter((j) => canMake(j, today)), [f.shown, today]), plans = useMemo(() => { const m: Partial<Record<Plan, number>> = {}; for (const j of f.shown) if (!j.shipped) m[planOf(j)] = (m[planOf(j)] || 0) + 1; return m; }, [f.shown]);
  const close = () => setPanel(null), saved = (t: string) => { toast(t); close(); setStamp((n) => n + 1); load(); },
    // After one automatic T&A is looked at, the next one of the list opens.
    checked = (t: string) => { const next = job?.auto ? rows[rows.findIndex((r) => r.id === job.id) + 1] || rows.find((r) => r.auto && r.id !== job.id) : undefined; saved(t); if (next?.auto && next.id !== job?.id) setPanel({ kind: 'ta', id: next.id }); },
    auto = async () => { setBusy(true); try { const r = await post('/planning/ta/generate-pending', { styleIds: make.map((j) => j.id) }); toast([`${fmtNum(r.made)} T&A made`, r.short && `${fmtNum(r.short)} too short for the ship date`].filter(Boolean).join(' · ')); await load(); setTab('ta'); setStep(''); setPlan('AUTO'); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); } }, job = panel?.id ? data?.jobs.find((j) => j.id === panel.id) : undefined;
  return (
    <div className="fl-page">
      <Tools>
        {data?.canMeet && <Button variant={tab === 'meet' ? 'primary' : 'secondary'} onClick={() => setPanel({ kind: 'meet' })}>+ Meeting</Button>}
        {data?.can && make.length > 0 && <Button variant={tab === 'ta' ? 'primary' : 'secondary'} disabled={busy} onClick={auto}>{busy ? 'Making T&A…' : `Auto T&A (${fmtNum(make.length)})`}</Button>}
        <span className="spacer" />
        <Tabs<Tab> value={tab} onChange={setTab} items={[['ta', 'T&A'], ['parts', 'Print and emb'], ['store', 'Fabric and trims'], ['meet', 'Meetings'], ['lead', 'Lead times']]} />
      </Tools>
      {tab !== 'lead' && f.bar(tab === 'ta' && <>
        <FilterSelect aria-label="T&A status" value={plan} onChange={(e) => setPlan(e.target.value as Plan | '')}><option value="">All T&amp;A status</option>{(['NONE', 'AUTO', 'DRAFT', 'APPROVED'] as Plan[]).filter((k) => plans[k] || k === plan).map((k) => <option key={k} value={k}>{VERSION[k][0]} ({fmtNum(plans[k] || 0)})</option>)}</FilterSelect>
        <FilterSelect aria-label="Next step" value={step} onChange={(e) => setStep(e.target.value)}><option value="">Any next step</option>{STEPS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</FilterSelect>
      </>, !!step || !!plan, () => { setStep(''); setPlan(''); })}
      <LoadError error={error} retry={load} />
      {tab === 'lead' ? <LeadTimes /> : !data ? !error && <SkeletonTable rows={8} /> : tab === 'ta' ? <Plans all={data.jobs} rows={rows} f={f} step={step} setStep={setStep} plan={plan} today={today} onOpen={(id) => setPanel({ kind: data.can ? 'ta' : 'job', id })} /> : tab === 'parts' ? <Parts rows={f.shown.filter((j) => !j.shipped)} stamp={stamp} onOpen={(id) => setPanel({ kind: 'parts', id })} /> : tab === 'store' ? <Material rows={f.shown.filter((j) => !j.shipped)} today={today} onOpen={(id) => setPanel({ kind: 'job', id })} />
        : <Meetings rows={data.meetings.filter((m) => f.shown.some((j) => j.id === m.styleId))} today={today} onOpen={(meeting) => setPanel({ kind: 'meet', meeting })} />}
      {data && panel?.kind === 'meet' && <MeetingPanel jobs={data.jobs} job={job} meeting={panel.meeting} today={today} can={data.canMeet} onClose={close} onSaved={saved} />}
      {data && job && panel?.kind === 'ta' && <TnaPanel key={job.id} job={job} can={data.can} today={today} onClose={close} onSaved={checked} />}
      {data && job && panel?.kind === 'parts' && <PartsPanel key={job.id} styleId={job.id} title={`${jobText(job)} · ${job.styleNo}`} onClose={close} onSaved={saved} />}
      {data && job && panel?.kind === 'job' && <PlanJobPanel job={job} today={today} can={data.can} canMeet={data.canMeet} onEdit={() => setPanel({ kind: 'ta', id: job.id })} onMeet={() => setPanel({ kind: 'meet', id: job.id })} onClose={close} />}
    </div>
  );
}

const HEAD: GridColumn<PlanRow>[] = [{ key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }, { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo }];
const shipDate = (today: string): GridColumn<PlanRow> => ({ key: 'ccd', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd), render: (r) => <Red on={passed(r, today)}>{fmtDate(r.ccd)}</Red> });

const dangerOf = (j: PlanRow, today: string) => { const n = nextStep(j); return !!n && isLateStep(n, today); };
/** Which jobs still need their T&A, where the running jobs stand, and every job with its plan. */
function Plans({ all, rows, f, step, setStep, plan, today, onOpen }: { all: PlanRow[]; rows: PlanRow[]; f: ReturnType<typeof useJobFilter<PlanRow>>; step: string; setStep: (s: string) => void; plan: Plan | ''; today: string; onOpen: (id: string) => void }) {
  const { filter, setFilter } = f, fx = useFxScope(), /* a T&A helps only a job whose ship date is still to come */ coming = (j: PlanRow) => !j.shipped && !passed(j, today), live = (q: Quick<PlanRow>[]) => q.map((s) => ({ ...s, test: (j: PlanRow) => coming(j) && s.test(j) }));
  const x = useCross<PlanRow>([{ key: 'none', label: 'No T&A', tone: 'red', test: (j) => coming(j) && planOf(j) === 'NONE' }, ...live(statusQuick<PlanRow>(VERSION, planOf, ['AUTO', 'DRAFT'])), { key: 'step', label: 'Next step late', tone: 'red', test: (j) => dangerOf(j, today) }, ...statusQuick<PlanRow>(STATE, (j) => stateOf(j, today), ['MISS', 'PASSED']), { key: 'check', label: 'To check', tone: 'amber', test: (j) => jobChecks(j).length > 0 }, { key: 'soon', label: 'Ships in 14 days', tone: 'amber', test: (j) => coming(j) && isSoon(j.ccd, today, 14) }, ...live(statusQuick<PlanRow>(VERSION, planOf, ['APPROVED'])), { key: 'review', label: 'T&A to review', tone: 'amber', card: true, test: (j) => coming(j) && ['AUTO', 'DRAFT'].includes(planOf(j)) }]);
  const open = x.rows(rows, 'cards').filter((j) => !j.shipped), of = (p: Plan) => open.filter((j) => coming(j) && planOf(j) === p), miss = open.filter((j) => stateOf(j, today) === 'MISS'), kpi = (label: string, l: PlanRow[], tone: 'red' | 'amber' | 'blue', pick: string) => ({ label, pick, value: l.length, unit: `jobs · ${fmtNum(sum(l, toShip))} pcs`, tone });
  // Each chart is added up without its own choice.
  const ofWeek = useMemo(() => filterQuality(all, filter, 'week').filter((j) => !j.shipped && !passed(j, today) && (!step || nextStep(j)?.key === step) && (!plan || planOf(j) === plan)), [all, filter, step, plan, today]), is = (...p: Plan[]) => (j: PlanRow) => (p.includes(planOf(j)) ? 1 : 0);
  const weeks = barsBy(x.rows(ofWeek), (j) => (j.ccd ? weekOf(j.ccd) : ''), [['green', is('APPROVED')], ['amber', is('AUTO', 'DRAFT')], ['red', is('NONE')]], { unit: 'jobs', sort: 'id', keep: filter.week, name: weekName, none: 'No ship date', rest: (n) => (n === 1 ? '1 later week' : `${n} later weeks`), sub: (l) => `${fmtNum(sum(l, toShip))} pcs` });
  const steps = barsBy(x.rows(f.shown).filter((j) => nextStep(j) && (!plan || planOf(j) === plan)), (j) => nextStep(j)!.key, [['red', (j) => (dangerOf(j, today) ? 1 : 0)], ['blue', (j) => (dangerOf(j, today) ? 0 : 1)]], { unit: 'jobs', keep: step, name: (k) => STEP_NAME[k] || k, sub: (l) => { const n = l.filter((j) => dangerOf(j, today)).length; return n ? `${fmtNum(n)} late` : ''; } });
  const columns = useMemo<GridColumn<PlanRow>[]>(() => [
    ...HEAD, { key: 'state', header: 'Shipment Status', width: 150, hiddenByDefault: true, value: (r) => STATE[stateOf(r, today)][0], render: (r) => <Status map={STATE} value={stateOf(r, today)} /> }, { key: 'orderQty', header: 'Order', width: 90, numeric: true, total: true, value: (r) => r.orderQty }, shipDate(today), weekColumn<PlanRow>((r) => r.ccd), { key: 'ta', header: 'T&A', width: 95, value: (r) => statusText(VERSION, planOf(r)), render: (r) => <Status map={VERSION} value={planOf(r)} /> }, { key: 'check', header: 'Check', width: 230, value: (r) => jobChecks(r).join(' · '), render: (r) => <Red on>{jobChecks(r).join(' · ')}</Red> }, nowColumn<PlanRow>((r) => r.made || {}),
    { key: 'slip', header: 'Days over', width: 90, numeric: true, value: (r) => r.slip || '', render: (r) => <Red on={r.slip > 0}>{r.slip || ''}</Red> }, { key: 'steps', header: 'Steps', width: 170, filterable: false, value: (r) => planSteps(r).filter((s) => s.done).length, render: (r) => <StepBar job={r} today={today} /> },
    { key: 'next', header: 'Next step', width: 145, value: (r) => STEP_NAME[nextStep(r)?.key || ''] || '' }, { key: 'due', header: 'Due', width: 90, value: (r) => fmtDate(nextStep(r)?.end), render: (r) => { const s = nextStep(r); return s && <Red on={isLateStep(s, today)}>{fmtDate(s.end)}</Red>; } },
    { key: 'line', header: 'Line', width: 75, value: (r) => r.lineName || '' }, { key: 'start', header: 'Sewing start', width: 110, value: (r) => fmtDate(r.start) }, { key: 'version', header: 'Version', width: 80, numeric: true, value: (r) => (r.ta === 'NONE' ? '' : r.version) }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
  ], [today]);
  return <>
    <Kpis {...x.cards} items={[kpi('No T&A', of('NONE'), 'red', 'none'), kpi('T&A to review', [...of('AUTO'), ...of('DRAFT')], 'amber', 'review'), kpi('Next step late', open.filter((j) => dangerOf(j, today)), 'red', 'step'), kpi('Will miss ship date', miss, 'red', 'MISS')]} />
    <div className="mh-two" {...fx}>
      <Card title="T&A of the coming shipments, by week" action={<BarKey items={[['green', 'Approved'], ['amber', 'To review'], ['red', 'No T&A']]} />}><BarList items={weeks} picked={filter.week} onPick={(id) => setFilter(toggle(filter, 'week', id))} /></Card>
      <Card title="Next step of the open jobs" action={<BarKey items={[['red', 'Late'], ['blue', 'In time']]} />}><BarList items={steps} picked={step} empty="No open step" onPick={(id) => setStep(step === id ? '' : id)} /></Card>
    </div>
    <DataGrid storageKey="planning-ta" exportName="t-and-a" {...x.table(rows)} columns={columns} rowKey={(r) => r.id} frozenColumns={2} quickBase={(j) => !j.shipped} onRowClick={(r) => onOpen(r.id)} emptyText="No job found" />
  </>;
}

const PART_STATE: StatusMap = { DUE: ['Due', 'red'], CHECK: ['To check', 'amber'], DONE: ['Entered', 'green'], NONE: ['No print or emb', null], OPEN: ['Not marked', null] };
/** Item, print and embroidery of every job by part of the garment. Merchandising marks print and embroidery; "Due" is marked without part and type, "To check" is read from the T&A report. Both wait for Planning. */
function Parts({ rows, stamp, onOpen }: { rows: PlanRow[]; /** changes after a save */ stamp: number; onOpen: (id: string) => void }) {
  const [data, setData] = useState<PartsData | null>(null), [error, setError] = useState('');
  const load = useCallback(async () => { try { const d = await api('/planning/parts'); if (!Array.isArray(d?.jobs)) throw new Error('The ERP server is not connected'); setData(d); setError(''); } catch (e: any) { setError(e.message); } }, []);
  useEffect(() => { load(); }, [load, stamp]);
  const by = useMemo(() => new Map(data?.jobs.map((p) => [p.id, p])), [data]);
  const columns = useMemo<GridColumn<PlanRow>[]>(() => {
    const of = (r: PlanRow) => by.get(r.id), list = (r: PlanRow) => of(r)?.rows.filter((x) => x.part) || [];
    return [
      ...HEAD, { key: 'item', header: 'Item', width: 110, value: (r) => of(r)?.item || '' }, { key: 'desc', header: 'Item description', width: 200, value: (r) => of(r)?.desc || '' }, { key: 'mark', header: 'Print / emb', width: 150, value: (r) => (of(r)?.type === 'None' ? '' : of(r)?.type || '') }, { key: 'pe', header: 'Status', width: 130, value: (r) => statusText(PART_STATE, partState(of(r))), render: (r) => <Status map={PART_STATE} value={partState(of(r))} /> },
      { key: 'print', header: 'Print position', width: 140, value: (r) => positionText(list(r), 'PRINT') }, { key: 'emb', header: 'Emb position', width: 125, value: (r) => positionText(list(r), 'EMB') }, { key: 'text', header: 'Print & emb description', width: 380, value: (r) => of(r)?.text || describe(list(r)) },
      { key: 'orderQty', header: 'Order', width: 90, numeric: true, total: true, value: (r) => r.orderQty }, { key: 'ccd', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd) }, weekColumn<PlanRow>((r) => r.ccd), { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
    ];
  }, [by]);
  if (!data) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  return <><LoadError error={error} retry={load} />
    <DataGrid storageKey="planning-parts" exportName="print-and-embroidery" quick={statusQuick<PlanRow>(PART_STATE, (r) => partState(by.get(r.id)), ['DUE', 'CHECK', 'DONE', 'NONE', 'OPEN'])} rows={rows} columns={columns} rowKey={(r) => r.id} frozenColumns={2} onRowClick={(r) => onOpen(r.id)} emptyText="No job found" /></>;
}

const fabricState = (r: PlanRow) => (r.fabricPct === null ? 'NA' : r.fabricPct >= 97 ? 'YES' : r.fabricPct > 0 ? 'PART' : 'NO'), trimsState = (r: PlanRow) => (!r.trims?.items ? 'NA' : r.trims.inHouse >= r.trims.items ? 'YES' : r.trims.inHouse > 0 ? 'PART' : 'NO');
/** Fabric and trims as the two stores have received them. Nothing is typed here. */
function Material({ rows, today, onOpen }: { rows: PlanRow[]; today: string; onOpen: (id: string) => void }) {
  const columns = useMemo<GridColumn<PlanRow>[]>(() => [
    ...HEAD, { key: 'orderQty', header: 'Order', width: 90, numeric: true, total: true, value: (r) => r.orderQty }, { key: 'start', header: 'Sewing start', width: 110, value: (r) => fmtDate(r.start) }, shipDate(today),
    { key: 'fs', header: 'Fabric', width: 95, value: (r) => statusText(READY, fabricState(r)), render: (r) => <Status map={READY} value={fabricState(r)} /> }, { key: 'need', header: 'Needed kg', width: 100, numeric: true, total: true, value: (r) => Math.round(r.fabricRequired) || '' }, { key: 'got', header: 'Received kg', width: 110, numeric: true, total: true, value: (r) => Math.round(r.fabricDelivered) || '' }, { key: 'fp', header: 'Fabric %', width: 90, align: 'right', value: (r) => (r.fabricPct === null ? '' : percentText(r.fabricPct)) },
    { key: 'ts', header: 'Trims', width: 95, value: (r) => statusText(READY, trimsState(r)), render: (r) => <Status map={READY} value={trimsState(r)} /> }, { key: 'items', header: 'Trims items', width: 100, numeric: true, value: (r) => r.trims?.items || '' }, { key: 'inHouse', header: 'In house', width: 90, numeric: true, value: (r) => (r.trims?.items ? r.trims.inHouse : '') }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
  ], [today]);
  const bad = (v: string) => v === 'NO' || v === 'PART', x = useCross<PlanRow>([{ key: 'soon', label: 'Sewing in 7 days, not complete', tone: 'red', test: (r) => isSoon(r.start, today, 7) && (bad(fabricState(r)) || bad(trimsState(r))) }, { key: 'fabric', label: 'Fabric not in', tone: 'red', test: (r) => fabricState(r) === 'NO' }, { key: 'part', label: 'Fabric partly in', tone: 'amber', test: (r) => fabricState(r) === 'PART' }, { key: 'trims', label: 'Trims missing', tone: 'red', test: (r) => bad(trimsState(r)) }, { key: 'ready', label: 'Both in house', tone: 'green', test: (r) => fabricState(r) === 'YES' && trimsState(r) === 'YES' }, { key: 'come', label: 'Fabric to come', tone: 'amber', card: true, test: (r) => r.fabricRequired > r.fabricDelivered }, { key: 'trimsIn', label: 'Trims complete', tone: 'green', card: true, test: (r) => trimsState(r) === 'YES' }]), seen = x.rows(rows, 'cards');
  const has = seen.filter((r) => r.fabricRequired > 0), need = sum(has, (r) => r.fabricRequired), got = sum(has, (r) => Math.min(r.fabricDelivered, r.fabricRequired));
  return <>
    <Kpis {...x.cards} items={[{ label: 'Fabric received', value: need ? percentText(Math.round((got / need) * 100)) : '—', unit: `${fmtNum(Math.round(got))} of ${fmtNum(Math.round(need))} kg`, tone: 'green' }, { label: 'Fabric to come', value: need - got, unit: 'kg', tone: 'amber', pick: 'come' }, { label: 'Trims complete', value: seen.filter((r) => trimsState(r) === 'YES').length, unit: 'jobs', tone: 'green', pick: 'trimsIn' }, { label: 'Trims missing', value: seen.filter((r) => bad(trimsState(r))).length, unit: 'jobs', tone: 'red', pick: 'trims' }]} />
    <DataGrid storageKey="planning-material" exportName="fabric-and-trims" {...x.table(rows)} columns={columns} rowKey={(r) => r.id} frozenColumns={1} onRowClick={(r) => onOpen(r.id)} emptyText="No job found" />
  </>;
}

function Meetings({ rows, today, onOpen }: { rows: Meeting[]; today: string; onOpen: (m: Meeting) => void }) {
  const open = (m: Meeting) => (m.actionItems || []).filter((a) => a.status !== 'DONE'), late = (m: Meeting) => open(m).filter((a) => a.dueDate && a.dueDate < today).length;
  const columns: GridColumn<Meeting>[] = [
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }, { key: 'meetingDate', header: 'Date', width: 95, value: (r) => fmtDate(r.meetingDate) }, { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo }, { key: 'bottleneck', header: 'Problem', width: 220, value: (r) => r.bottleneck || '' }, { key: 'decision', header: 'Decision', width: 260, value: (r) => r.decision },
    { key: 'ccd', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd) }, { key: 'rev', header: 'New ship date', width: 115, value: (r) => fmtDate(r.revisedCommitmentDate) }, { key: 'open', header: 'Open actions', width: 110, numeric: true, value: (r) => open(r).length || '' }, { key: 'late', header: 'Late actions', width: 105, numeric: true, value: (r) => late(r) || '', render: (r) => <Red on>{late(r) || ''}</Red> }, { key: 'by', header: 'Entered by', width: 130, value: (r) => r.recordedBy || '' },
  ];
  return <DataGrid storageKey="planning-meetings" exportName="shipment-meetings" quick={[{ key: 'late', label: 'Late actions', tone: 'red', test: (m) => late(m) > 0 }, { key: 'open', label: 'Open actions', tone: 'amber', test: (m) => open(m).length > 0 }]} rows={rows} columns={columns} rowKey={(r) => r.id} onRowClick={onOpen} emptyText="No meeting yet" />;
}
