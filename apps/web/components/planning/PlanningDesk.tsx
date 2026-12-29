'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { jobsText } from '../../lib/bars';
import { sum } from '../../lib/cutting';
import { fmtDate, fmtNum } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { BEHIND, byStep, CapacityData, cells, isLateStep, JobState, nextStep, passed, PlanData, PlanRow, planSteps, slotDays, stateOf, STEP_NAME, toShip, withStep, workDays } from '../../lib/planning';
import { isSoon, statusQuick } from '../../lib/quick';
import { slotOf } from '../../lib/ta';
import { Kpis, LoadError, Status, statusText, Tabs, Tools } from '../fabric/kit';
import { useFxScope } from '../fx';
import Shell from '../Shell';
import { DataGrid, GridColumn, type NameRow, NameTable, SkeletonTable, ToastProvider, useCross, useFresh, useToast } from '../ui';
import { MeetingPanel } from './MeetingPanel';
import { SampleLoad } from './SampleLoad';
import { jobText, PlanJobPanel, STATE, StepBar, useJobFilter, usePlan, weekColumn } from './parts';
import { TnaPanel } from './TnaPanel';
import '../merch/merch.css';

const NONE: PlanRow[] = [];
export default function PlanningDeskPage() { return <Shell title="Dashboard"><ToastProvider><Views /></ToastProvider></Shell>; }
/** Production and samples each have their own load, dates and people, so each has its own view. */
function Views() {
  const [view, setView] = useState<'bulk' | 'sample'>(useSearchParams().get('view') === 'sample' ? 'sample' : 'bulk'), pick = (v: 'bulk' | 'sample') => { setView(v); window.history.replaceState(null, '', v === 'bulk' ? window.location.pathname : `${window.location.pathname}?view=sample`); };
  return <div className="fl-page"><Tools><Tabs value={view} onChange={pick} items={[['bulk', 'Production'], ['sample', 'Sample']]} /></Tools>{view === 'bulk' ? <Desk /> : <SampleLoad />}</div>;
}

function Desk() {
  const { data, error, load } = usePlan(), { show: toast } = useToast(), f = useJobFilter(data?.jobs || NONE), [step, setStep] = useState(''), [open, setOpen] = useState<{ kind: 'job' | 'ta' | 'meet'; id: string } | null>(null);
  const job = open && data?.jobs.find((j) => j.id === open.id), close = () => setOpen(null), saved = (t: string) => { toast(t); close(); load(); };
  return (
    <div className="fl-page">
      {f.bar(undefined, !!step, () => setStep(''))}
      <LoadError error={error} retry={load} />
      {!data ? !error && <SkeletonTable rows={8} /> : <Board data={data} f={f} step={step} setStep={setStep} onJob={(id) => setOpen({ kind: 'job', id })} />}
      {data && job && (open.kind === 'job' ? <PlanJobPanel job={job} today={data.today} can={data.can} canMeet={data.canMeet} onEdit={() => setOpen({ kind: 'ta', id: job.id })} onMeet={() => setOpen({ kind: 'meet', id: job.id })} onClose={close} />
        : open.kind === 'ta' ? <TnaPanel job={job} can={data.can} today={data.today} onClose={close} onSaved={saved} /> : <MeetingPanel jobs={data.jobs} job={job} today={data.today} can onClose={close} onSaved={saved} />)}
    </div>
  );
}

/** What waits for approval and how full the coming periods are. Without an answer the page stands without them. */
function useAhead(today: string) {
  const [waiting, setWaiting] = useState<{ bulk: number; sample: number; checklist: number } | null>(null), [cap, setCap] = useState<CapacityData | null>(null);
  const load = useCallback(() => { api('/planning/approvals/count').then(setWaiting).catch(() => {}); api('/planning/capacity/load?months=3').then((d) => Array.isArray(d?.sections) && setCap(d)).catch(() => {}); }, []);
  useEffect(load, [load]); useFresh(load);
  const now = slotOf(today), map = useMemo(() => cap && cells(cap, null, now), [cap, now]);
  return { waiting, cap, map, slots: cap ? cap.slots.filter((s) => s >= now) : [] };
}

type State = JobState | '';
const columnsOf = (today: string): GridColumn<PlanRow>[] => {
  const pcs = (key: string, header: string, f: (j: PlanRow) => number): GridColumn<PlanRow> => ({ key, header, width: 95, numeric: true, total: true, value: (j) => f(j) || '' }), late = (j: PlanRow) => (j.shipped ? [] : planSteps(j).filter((s) => isLateStep(s, today)));
  return [
    { key: 'buyer', header: 'Buyer', width: 120, value: (j) => j.buyer }, { key: 'jobNo', header: 'Job', width: 115, value: jobText }, { key: 'state', header: 'Status', width: 160, value: (j) => statusText(STATE, stateOf(j, today)), render: (j) => <Status map={STATE} value={stateOf(j, today)} /> }, { key: 'styleNo', header: 'Style', width: 130, value: (j) => j.styleNo }, { key: 'orderQty', header: 'Order', width: 95, numeric: true, total: true, value: (j) => j.orderQty },
    { key: 'ccd', header: 'Ship date', width: 100, value: (j) => fmtDate(j.ccd), order: (j) => j.ccd }, weekColumn<PlanRow>((j) => j.ccd), { key: 'slip', header: 'Days late', width: 100, numeric: true, value: (j) => (j.slip > 0 && !j.shipped ? j.slip : ''), render: (j) => (j.slip > 0 && !j.shipped ? <b style={{ color: 'var(--nos-balance)' }}>{j.slip}</b> : '') },
    { key: 'steps', header: 'Steps', width: 150, value: (j) => `${planSteps(j).filter((s) => s.done || j.shipped).length} of ${planSteps(j).length}`, render: (j) => <StepBar job={j} today={today} /> }, { key: 'next', header: 'Next step', width: 150, value: (j) => { const s = nextStep(j); return s ? STEP_NAME[s.key] : ''; } }, { key: 'nextEnd', header: 'Next step ends', width: 130, value: (j) => fmtDate(nextStep(j)?.end), order: (j) => nextStep(j)?.end, render: (j) => { const s = nextStep(j); return s ? <span style={isLateStep(s, today) ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{fmtDate(s.end)}</span> : ''; } },
    { key: 'late', header: 'Late steps', width: 220, value: (j) => late(j).map((s) => STEP_NAME[s.key]).join(', ') }, { key: 'floor', header: 'Floor', width: 120, value: (j) => j.floor || '' }, { key: 'line', header: 'Line', width: 80, value: (j) => j.lineName || '' }, { key: 'start', header: 'Sewing start', width: 115, value: (j) => fmtDate(j.start), order: (j) => j.start }, { key: 'finish', header: 'Sewing end', width: 110, value: (j) => fmtDate(j.finish), order: (j) => j.finish }, { key: 'forecast', header: 'Expected end', width: 118, value: (j) => fmtDate(j.forecast), order: (j) => j.forecast },
    { key: 'fabric', header: 'Fabric', width: 85, numeric: true, unit: '%', value: (j) => j.fabricPct }, { key: 'trims', header: 'Trims in', width: 95, value: (j) => (j.trims ? `${j.trims.inHouse} of ${j.trims.items}` : '') }, pcs('cut', 'Cut', (j) => j.cut), pcs('input', 'Input', (j) => j.input), pcs('sewn', 'Sewn', (j) => j.sewn), pcs('packed', 'Packed', (j) => j.packed), pcs('ship', 'Shipped', (j) => j.ship), pcs('left', 'To ship', toShip), { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (j) => j.merchandiser || '' },
  ];
};
/** What must ship and when, which step of the T&A is late, and every job with its plan. */
function Board({ data, f, step, setStep, onJob }: { data: PlanData; f: ReturnType<typeof useJobFilter<PlanRow>>; step: string; setStep: (s: string) => void; onJob: (id: string) => void }) {
  const { today } = data, { shown } = f, ahead = useAhead(today), router = useRouter(), fx = useFxScope(), columns = useMemo(() => columnsOf(today), [today]);
  const x = useCross<PlanRow>([...statusQuick<PlanRow>(STATE, (j) => stateOf(j, today), ['PASSED', 'MISS', 'LATE', 'NONE', 'APPROVE']), { key: 'soon', label: 'Ships in 14 days', tone: 'amber', test: (j) => !j.shipped && isSoon(j.ccd, today, 14) }, { key: 'line', label: 'No sewing line', tone: 'amber', test: (j) => !j.shipped && !passed(j, today) && !j.lineName }, ...statusQuick<PlanRow>(STATE, (j) => stateOf(j, today), ['OK', 'SHIPPED'])]);
  const steps = byStep(x.rows(shown), today).filter((s) => s.late || s.due || s.key === step).sort((a, b) => b.late - a.late).filter((s, i) => i < 8 || s.key === step);
  // what can still ship in time stands first; shipment follows up what is past its date
  const rows = useMemo(() => (step ? withStep(shown, step, today).map((x) => x.j) : [...shown].sort((a, b) => Number(passed(a, today)) - Number(passed(b, today)) || (a.ccd || '9').localeCompare(b.ccd || '9'))), [shown, step, today]);
  const open = x.rows(rows, 'cards').filter((j) => !j.shipped), of = (s: State) => open.filter((j) => stateOf(j, today) === s), miss = of('MISS'), late = of('LATE'), none = of('NONE'), live = open.filter((j) => !passed(j, today)), noLine = live.filter((j) => !j.lineName), pcs = (l: PlanRow[]) => sum(l, toShip), jobs = (l: PlanRow[]) => `pcs · ${jobsText(l.length)}`;
  const over = ahead.map && ahead.cap ? ahead.cap.sections.flatMap((s) => ahead.slots.filter((slot) => ahead.map!.get(`${s.section}|${slot}`)?.tone === 'due')).length : null, pctOf = (id: string, slot: string) => ahead.map!.get(`${id}|${slot}`)!;
  return <>
    <Kpis {...x.cards} onPick={(k) => (k.startsWith('/') ? router.push(k) : x.cards.onPick(k))} items={[...(ahead.waiting ? [{ label: 'Pending approval', value: ahead.waiting.bulk + ahead.waiting.sample + ahead.waiting.checklist, unit: `${fmtNum(ahead.waiting.bulk)} production · ${fmtNum(ahead.waiting.sample)} sample · ${fmtNum(ahead.waiting.checklist)} checklist`, tone: ahead.waiting.bulk + ahead.waiting.sample + ahead.waiting.checklist ? 'amber' as const : 'green' as const, pick: '/modules/planning-approvals' }] : []), { label: 'Will miss ship date', value: pcs(miss), unit: jobs(miss), tone: 'red', pick: 'MISS' }, { label: 'Step late, still in time', value: pcs(late), unit: jobs(late), tone: 'amber', pick: 'LATE' }, { label: 'No sewing line', value: pcs(noLine), unit: jobs(noLine), tone: 'amber', pick: 'line' }, { label: 'No T&A', value: pcs(none), unit: jobs(none), tone: none.length ? 'amber' : 'green', pick: 'NONE' }, ...(over === null ? [] : [{ label: 'Over capacity', value: over, unit: 'periods in 3 months', tone: over ? 'red' as const : 'green' as const, pick: '/modules/capacity' }])]} />
    <div className="sh-band" {...fx}>
      <NameTable title="Open steps of the T&A" items={steps.map((s) => ({ id: s.key, name: s.name, parts: [[s.late, 'red'], [s.due, 'amber']], value: String(s.worst || '') }))} picked={step} empty="No late or due step" onPick={(id) => setStep(step === id ? '' : id)} rows={[['Late jobs', (r) => fmtNum(r.parts[0][0]), 'red'], [`Due in ${LIMIT.stepDue} days`, (r) => fmtNum(r.parts[1][0]), 'amber'], ['Longest late, days', (r) => r.value]]} />
      {ahead.cap && ahead.map && <NameTable title="Capacity" items={ahead.cap.sections.map((s) => ({ id: s.section, name: s.label, parts: [], value: '' }))} onPick={(id) => router.push(`/modules/capacity?at=${id}|${ahead.slots.find((s) => pctOf(id, s).tone === 'due') || ahead.slots[0]}`)}
        rows={[['Behind, days', (r) => { const q = ahead.map!.get(`${r.id}|${BEHIND}`)!.demand; return q > 0 ? fmtNum(workDays(q, ahead.cap!.sections.find((s) => s.section === r.id)!.daily)) : ''; }, 'red'], ...ahead.slots.slice(0, 5).map((slot): NameRow => [`${slotDays(slot).from.slice(8)}–${fmtDate(slotDays(slot).to).slice(0, 6).replace('-', ' ')}`, (r) => { const p = pctOf(r.id, slot).pct; return p === null ? '' : `${Math.round(p)}%`; }, (r) => ({ due: 'red', mid: 'amber' } as Record<string, 'red' | 'amber'>)[pctOf(r.id, slot).tone] || ''])]} />}
    </div>
    <DataGrid storageKey="planning-jobs" exportName="planning" {...x.table(rows)} columns={columns} rowKey={(j) => j.id} frozenColumns={2} quickBase={(j) => !j.shipped} emptyText="No job here" onRowClick={(j) => onJob(j.id)} />
  </>;
}
