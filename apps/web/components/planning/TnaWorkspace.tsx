'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { describe, PartState, partState, positionText } from '../../lib/garment-parts';
import { sum } from '../../lib/cutting';
import { fmtDate, fmtNum } from '../../lib/format';
import { canMake, isLateStep, jobChecks, JobState, Meeting, nextStep, passed, planSteps, PlanRow, stateOf, STEP_NAME, STEPS } from '../../lib/planning';
import { Kpis, LoadError, post, Status, StatusMap, statusText, Tabs, Tools } from '../fabric/kit';
import Shell from '../Shell';
import { Button, DataGrid, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { MeetingPanel } from './MeetingPanel';
import { jobText, percentText, PlanJobPanel, STATE, StepBar, useJobFilter, usePlan, weekColumn } from './parts';
import { nowColumn } from './NowStatus';
import { JobParts, PartsData, PartsPanel } from './PartsPanel';
import { TnaPanel } from './TnaPanel';
import { LeadTimes } from './LeadTimes';

type Tab = 'ta' | 'parts' | 'store' | 'meet' | 'lead';
type Plan = 'NONE' | 'AUTO' | 'DRAFT' | 'APPROVED';
type Panel = { kind: 'job' | 'ta' | 'parts'; id: string } | { kind: 'meet'; id?: string; meeting?: Meeting };
const ORDER: JobState[] = ['PASSED', 'MISS', 'LATE', 'APPROVE', 'NONE', 'OK', 'SHIPPED'], NONE: PlanRow[] = [];
const VERSION: StatusMap = { APPROVED: ['Approved', 'green'], DRAFT: ['Draft', 'amber'], AUTO: ['To review', 'blue'], NONE: ['No T&A', null] };
const planOf = (j: PlanRow): Plan => (j.auto ? 'AUTO' : j.ta);
const READY: StatusMap = { YES: ['In house', 'green'], PART: ['Partly', 'amber'], NO: ['Not in', 'red'], NA: ['No data', null] };
const Red = ({ on, children }: { on: boolean; children: React.ReactNode }) => <span style={on ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{children}</span>;

export default function TnaPage() { return <Shell title="T&A Plan"><ToastProvider><Workspace /></ToastProvider></Shell>; }

function Workspace() {
  const { data, error, load } = usePlan(), { show: toast } = useToast(), f = useJobFilter(data?.jobs || NONE), [tab, setTab] = useState<Tab>('ta'), [state, setState] = useState<JobState | ''>(''), [step, setStep] = useState(''), [plan, setPlan] = useState<Plan | ''>(''), [busy, setBusy] = useState(false), [panel, setPanel] = useState<Panel | null>(null), [stamp, setStamp] = useState(0);
  const today = data?.today || '', counts = useMemo(() => { const m = {} as Record<JobState, number>; for (const j of f.shown) { const s = stateOf(j, today); m[s] = (m[s] || 0) + 1; } return m; }, [f.shown, today]);
  const rows = useMemo(() => f.shown.filter((j) => (!state || stateOf(j, today) === state) && (!step || nextStep(j)?.key === step) && (!plan || planOf(j) === plan)).sort((a, b) => Number(a.shipped) - Number(b.shipped) || (a.ccd || '9').localeCompare(b.ccd || '9')), [f.shown, state, step, plan, today]);
  const make = useMemo(() => f.shown.filter((j) => canMake(j, today)), [f.shown, today]), plans = useMemo(() => { const m: Partial<Record<Plan, number>> = {}; for (const j of f.shown) if (!j.shipped) m[planOf(j)] = (m[planOf(j)] || 0) + 1; return m; }, [f.shown]);
  const close = () => setPanel(null), saved = (t: string) => { toast(t); close(); setStamp((n) => n + 1); load(); },
    // After one automatic T&A is looked at, the next one of the list opens.
    checked = (t: string) => { const next = job?.auto ? rows[rows.findIndex((r) => r.id === job.id) + 1] || rows.find((r) => r.auto && r.id !== job.id) : undefined; saved(t); if (next?.auto && next.id !== job?.id) setPanel({ kind: 'ta', id: next.id }); },
    auto = async () => { setBusy(true); try { const r = await post('/planning/ta/generate-pending', { styleIds: make.map((j) => j.id) }); toast([`${fmtNum(r.made)} T&A made`, r.short && `${fmtNum(r.short)} too short for the ship date`].filter(Boolean).join(' · ')); await load(); setTab('ta'); setState(''); setStep(''); setPlan('AUTO'); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); } }, job = panel?.id ? data?.jobs.find((j) => j.id === panel.id) : undefined;
  return (
    <div className="fl-page">
      <Tools>
        {data?.canMeet && <Button variant={tab === 'meet' ? 'primary' : 'secondary'} onClick={() => setPanel({ kind: 'meet' })}>+ Meeting</Button>}
        {data?.can && make.length > 0 && <Button variant={tab === 'ta' ? 'primary' : 'secondary'} disabled={busy} onClick={auto}>{busy ? 'Making T&A…' : `Auto T&A (${fmtNum(make.length)})`}</Button>}
        <span className="spacer" />
        <Tabs<Tab> value={tab} onChange={setTab} items={[['ta', 'T&A'], ['parts', 'Print and emb'], ['store', 'Fabric and trims'], ['meet', 'Meetings'], ['lead', 'Lead times']]} />
      </Tools>
      {tab !== 'lead' && f.bar(tab === 'ta' && <>
        <FilterSelect aria-label="T&A" value={plan} onChange={(e) => setPlan(e.target.value as Plan | '')}><option value="">All T&amp;A</option>{(['NONE', 'AUTO', 'DRAFT', 'APPROVED'] as Plan[]).filter((k) => plans[k] || k === plan).map((k) => <option key={k} value={k}>{VERSION[k][0]} ({fmtNum(plans[k] || 0)})</option>)}</FilterSelect>
        <FilterSelect aria-label="Shipment status" value={state} onChange={(e) => setState(e.target.value as JobState | '')}><option value="">All shipment status</option>{ORDER.filter((s) => counts[s] || s === state).map((s) => <option key={s} value={s}>{STATE[s][0]} ({fmtNum(counts[s] || 0)})</option>)}</FilterSelect>
        <FilterSelect aria-label="Next step" value={step} onChange={(e) => setStep(e.target.value)}><option value="">Any next step</option>{STEPS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</FilterSelect>
      </>, !!state || !!step || !!plan, () => { setState(''); setStep(''); setPlan(''); })}
      <LoadError error={error} retry={load} />
      {tab === 'lead' ? <LeadTimes /> : !data ? !error && <SkeletonTable rows={8} /> : tab === 'ta' ? <Plans rows={rows} today={today} onOpen={(id) => setPanel({ kind: data.can ? 'ta' : 'job', id })} /> : tab === 'parts' ? <Parts rows={f.shown.filter((j) => !j.shipped)} stamp={stamp} onOpen={(id) => setPanel({ kind: 'parts', id })} /> : tab === 'store' ? <Material rows={f.shown.filter((j) => !j.shipped)} today={today} onOpen={(id) => setPanel({ kind: 'job', id })} />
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

function Plans({ rows, today, onOpen }: { rows: PlanRow[]; today: string; onOpen: (id: string) => void }) {
  const columns = useMemo<GridColumn<PlanRow>[]>(() => [
    ...HEAD, { key: 'state', header: 'Shipment Status', width: 150, hiddenByDefault: true, value: (r) => STATE[stateOf(r, today)][0], render: (r) => <Status map={STATE} value={stateOf(r, today)} /> }, { key: 'orderQty', header: 'Order', width: 90, numeric: true, total: true, value: (r) => r.orderQty }, shipDate(today), weekColumn<PlanRow>((r) => r.ccd), { key: 'ta', header: 'T&A', width: 95, value: (r) => statusText(VERSION, planOf(r)), render: (r) => <Status map={VERSION} value={planOf(r)} /> }, { key: 'check', header: 'Check', width: 230, value: (r) => jobChecks(r).join(' · '), render: (r) => <Red on>{jobChecks(r).join(' · ')}</Red> }, nowColumn<PlanRow>((r) => r.made || {}),
    { key: 'slip', header: 'Days over', width: 90, numeric: true, value: (r) => r.slip || '', render: (r) => <Red on={r.slip > 0}>{r.slip || ''}</Red> }, { key: 'steps', header: 'Steps', width: 170, filterable: false, value: (r) => planSteps(r).filter((s) => s.done).length, render: (r) => <StepBar job={r} today={today} /> },
    { key: 'next', header: 'Next step', width: 145, value: (r) => STEP_NAME[nextStep(r)?.key || ''] || '' }, { key: 'due', header: 'Due', width: 90, value: (r) => fmtDate(nextStep(r)?.end), render: (r) => { const s = nextStep(r); return s && <Red on={isLateStep(s, today)}>{fmtDate(s.end)}</Red>; } },
    { key: 'line', header: 'Line', width: 75, value: (r) => r.lineName || '' }, { key: 'start', header: 'Sewing start', width: 110, value: (r) => fmtDate(r.start) }, { key: 'version', header: 'Version', width: 80, numeric: true, value: (r) => (r.ta === 'NONE' ? '' : r.version) }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
  ], [today]);
  return <DataGrid storageKey="planning-ta" exportName="t-and-a" rows={rows} columns={columns} rowKey={(r) => r.id} frozenColumns={2} onRowClick={(r) => onOpen(r.id)} emptyText="No job found" />;
}

const PART_STATE: StatusMap = { DUE: ['Due', 'red'], CHECK: ['To check', 'amber'], DONE: ['Entered', 'green'], NONE: ['No print or emb', null], OPEN: ['Not marked', null] };
/** Item, print and embroidery of every job by part of the garment. Merchandising marks print and embroidery; "Due" is marked without part and type, "To check" is read from the T&A report. Both wait for Planning. */
function Parts({ rows, stamp, onOpen }: { rows: PlanRow[]; /** changes after a save */ stamp: number; onOpen: (id: string) => void }) {
  const [data, setData] = useState<PartsData | null>(null), [error, setError] = useState(''), [state, setState] = useState<PartState | ''>('');
  const load = useCallback(async () => { try { const d = await api('/planning/parts'); if (!Array.isArray(d?.jobs)) throw new Error('The ERP server is not connected'); setData(d); setError(''); } catch (e: any) { setError(e.message); } }, []);
  useEffect(() => { load(); }, [load, stamp]);
  const by = useMemo(() => new Map(data?.jobs.map((p) => [p.id, p])), [data]), shown = useMemo(() => rows.filter((r) => !state || partState(by.get(r.id)) === state), [rows, by, state]);
  const columns = useMemo<GridColumn<PlanRow>[]>(() => {
    const of = (r: PlanRow) => by.get(r.id), list = (r: PlanRow) => of(r)?.rows.filter((x) => x.part) || [];
    return [
      ...HEAD, { key: 'item', header: 'Item', width: 110, value: (r) => of(r)?.item || '' }, { key: 'desc', header: 'Item description', width: 200, value: (r) => of(r)?.desc || '' }, { key: 'mark', header: 'Print / emb', width: 150, value: (r) => (of(r)?.type === 'None' ? '' : of(r)?.type || '') }, { key: 'pe', header: 'Status', width: 130, value: (r) => statusText(PART_STATE, partState(of(r))), render: (r) => <Status map={PART_STATE} value={partState(of(r))} /> },
      { key: 'print', header: 'Print position', width: 140, value: (r) => positionText(list(r), 'PRINT') }, { key: 'emb', header: 'Emb position', width: 125, value: (r) => positionText(list(r), 'EMB') }, { key: 'text', header: 'Print & emb description', width: 380, value: (r) => of(r)?.text || describe(list(r)) },
      { key: 'orderQty', header: 'Order', width: 90, numeric: true, total: true, value: (r) => r.orderQty }, { key: 'ccd', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd) }, weekColumn<PlanRow>((r) => r.ccd), { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
    ];
  }, [by]);
  if (!data) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const count = (s: PartState) => rows.filter((r) => partState(by.get(r.id)) === s).length;
  return <><LoadError error={error} retry={load} /><Tools><Tabs<PartState | ''> value={state} onChange={setState} items={[['', 'All'], ...(['DUE', 'CHECK', 'DONE', 'NONE', 'OPEN'] as PartState[]).map((s) => [s, PART_STATE[s][0], count(s)] as [PartState, string, number])]} /></Tools>
    <DataGrid storageKey="planning-parts" exportName="print-and-embroidery" rows={shown} columns={columns} rowKey={(r) => r.id} frozenColumns={2} onRowClick={(r) => onOpen(r.id)} emptyText="No job found" /></>;
}

const fabricState = (r: PlanRow) => (r.fabricPct === null ? 'NA' : r.fabricPct >= 97 ? 'YES' : r.fabricPct > 0 ? 'PART' : 'NO'), trimsState = (r: PlanRow) => (!r.trims?.items ? 'NA' : r.trims.inHouse >= r.trims.items ? 'YES' : r.trims.inHouse > 0 ? 'PART' : 'NO');
/** Fabric and trims as the two stores have received them. Nothing is typed here. */
function Material({ rows, today, onOpen }: { rows: PlanRow[]; today: string; onOpen: (id: string) => void }) {
  const columns = useMemo<GridColumn<PlanRow>[]>(() => [
    ...HEAD, { key: 'orderQty', header: 'Order', width: 90, numeric: true, total: true, value: (r) => r.orderQty }, { key: 'start', header: 'Sewing start', width: 110, value: (r) => fmtDate(r.start) }, shipDate(today),
    { key: 'fs', header: 'Fabric', width: 95, value: (r) => statusText(READY, fabricState(r)), render: (r) => <Status map={READY} value={fabricState(r)} /> }, { key: 'need', header: 'Needed kg', width: 100, numeric: true, total: true, value: (r) => Math.round(r.fabricRequired) || '' }, { key: 'got', header: 'Received kg', width: 110, numeric: true, total: true, value: (r) => Math.round(r.fabricDelivered) || '' }, { key: 'fp', header: 'Fabric %', width: 90, align: 'right', value: (r) => (r.fabricPct === null ? '' : percentText(r.fabricPct)) },
    { key: 'ts', header: 'Trims', width: 95, value: (r) => statusText(READY, trimsState(r)), render: (r) => <Status map={READY} value={trimsState(r)} /> }, { key: 'items', header: 'Trims items', width: 100, numeric: true, value: (r) => r.trims?.items || '' }, { key: 'inHouse', header: 'In house', width: 90, numeric: true, value: (r) => (r.trims?.items ? r.trims.inHouse : '') }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
  ], [today]);
  const has = rows.filter((r) => r.fabricRequired > 0), need = sum(has, (r) => r.fabricRequired), got = sum(has, (r) => Math.min(r.fabricDelivered, r.fabricRequired));
  return <>
    <Kpis items={[{ label: 'Fabric needed', value: need, unit: 'kg', tone: 'blue' }, { label: 'Fabric received', value: need ? percentText(Math.round((got / need) * 100)) : '—', unit: `${fmtNum(Math.round(got))} kg`, tone: 'green' }, { label: 'Fabric to come', value: need - got, unit: 'kg', tone: 'amber' }, { label: 'Trims complete', value: rows.filter((r) => trimsState(r) === 'YES').length, unit: 'jobs', tone: 'green' }, { label: 'Trims missing', value: rows.filter((r) => ['NO', 'PART'].includes(trimsState(r))).length, unit: 'jobs', tone: 'red' }]} />
    <DataGrid storageKey="planning-material" exportName="fabric-and-trims" rows={rows} columns={columns} rowKey={(r) => r.id} frozenColumns={1} onRowClick={(r) => onOpen(r.id)} emptyText="No job found" />
  </>;
}

function Meetings({ rows, today, onOpen }: { rows: Meeting[]; today: string; onOpen: (m: Meeting) => void }) {
  const open = (m: Meeting) => (m.actionItems || []).filter((a) => a.status !== 'DONE'), late = (m: Meeting) => open(m).filter((a) => a.dueDate && a.dueDate < today).length;
  const columns: GridColumn<Meeting>[] = [
    { key: 'buyer', header: 'Buyer', width: 115, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText }, { key: 'meetingDate', header: 'Date', width: 95, value: (r) => fmtDate(r.meetingDate) }, { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo }, { key: 'bottleneck', header: 'Problem', width: 220, value: (r) => r.bottleneck || '' }, { key: 'decision', header: 'Decision', width: 260, value: (r) => r.decision },
    { key: 'ccd', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd) }, { key: 'rev', header: 'New ship date', width: 115, value: (r) => fmtDate(r.revisedCommitmentDate) }, { key: 'open', header: 'Open actions', width: 110, numeric: true, value: (r) => open(r).length || '' }, { key: 'late', header: 'Late actions', width: 105, numeric: true, value: (r) => late(r) || '', render: (r) => <Red on>{late(r) || ''}</Red> }, { key: 'by', header: 'Entered by', width: 130, value: (r) => r.recordedBy || '' },
  ];
  return <DataGrid storageKey="planning-meetings" exportName="shipment-meetings" rows={rows} columns={columns} rowKey={(r) => r.id} onRowClick={onOpen} emptyText="No meeting yet" />;
}
