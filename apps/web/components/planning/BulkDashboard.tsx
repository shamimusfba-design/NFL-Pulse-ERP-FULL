'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { group, sum } from '../../lib/cutting';
import { demoOrders, demoWeeks } from '../../lib/demo-fill';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import { actionOf, airRisk, DashRow, FloorWeek, Insight, isLate, joinRows, Line, linesBy, Money, overloads, Period, periodDays, periodOf, TrimsState, waitsFor } from '../../lib/plan-dash';
import { addDays, byStep, isLateStep, passed, PlanData, planSteps, stateOf, STEP_NAME, toShip, withStep } from '../../lib/planning';
import { factoryOf, filterQuality, QualityFilter } from '../../lib/quality';
import { slotName } from '../../lib/ta';
import { isWeek, monthText, weekName, weekOf, weekText } from '../../lib/week';
import { Kpis, LoadError, Status, statusText, Tabs } from '../fabric/kit';
import { useFxScope } from '../fx';
import { QuotaBlock } from '../quota/QuotaWorkspace';
import { BarKey, BarList, Card, ColumnChart, Columns, DataGrid, FilterSelect, GridColumn, NameTable, Share, SkeletonTable, useCross, useFresh, useToast } from '../ui';
import { DateInput } from '../ui/DateInput';
import { closedOf, floorName, floorOf, type FloorRate, toSew, workdays } from './ApprovalDesk';
import { MeetingPanel } from './MeetingPanel';
import { jobText, PlanJobPanel, pressable, STATE, StepBar, useJobFilter, usePlan, weekColumn } from './parts';
import { useSections } from './SlotLoad';
import { TnaPanel } from './TnaPanel';
import './approval.css';

const NONE: DashRow[] = [], round = Math.round, money = (v: number) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${fmtNum(round(v / 1000))}k`), num1 = (v: number | null) => (v === null ? '' : fmtNum(v, 1));
const hours = (n: number) => `${n} ${n > 1 ? 'hours' : 'hour'} a day`;
const nameOf = (p: Period, id: string) => (p === 'month' ? monthText(id) : p === 'week' ? (isWeek(id) ? weekName(id) : 'No date') : id ? slotName(id) : 'No date');
/** What the board does not carry. The page stands without it. */
export function useMore() {
  const [more, setMore] = useState<{ money: Money[]; insight: Insight | null; rates: FloorRate[] }>({ money: [], insight: null, rates: [] });
  const load = useCallback(() => {
    api('/merch/dashboard?list=all').then((d) => Array.isArray(d?.jobs) && setMore((x) => ({ ...x, money: d.jobs }))).catch(() => {});
    api('/planning/insight').then((d) => Array.isArray(d?.jobs) && setMore((x) => ({ ...x, insight: d }))).catch(() => {});
    api('/planning/floor-rates').then((d) => Array.isArray(d) && setMore((x) => ({ ...x, rates: d }))).catch(() => {});
  }, []);
  useEffect(load, [load]); useFresh(load);
  return more;
}

export function BulkDashboard() {
  const { data, error, load } = usePlan(), more = useMore(), { show: toast } = useToast(), [open, setOpen] = useState<{ kind: 'job' | 'ta' | 'meet'; id: string } | null>(null);
  const jobs = useMemo(() => (data ? joinRows(data.jobs, more.money, more.insight) : NONE), [data, more.money, more.insight]), job = open && jobs.find((j) => j.id === open.id), close = () => setOpen(null), saved = (t: string) => { toast(t); close(); load(); };
  return <>
    <LoadError error={error} retry={load} />
    {!data ? !error && <SkeletonTable rows={8} /> : <Board data={data} jobs={jobs} rates={more.rates} ships={more.insight?.ships || []} onJob={(id) => setOpen({ kind: 'job', id })} />}
    {data && job && (open.kind === 'job' ? <PlanJobPanel job={job} today={data.today} can={data.can} canMeet={data.canMeet} onEdit={() => setOpen({ kind: 'ta', id: job.id })} onMeet={() => setOpen({ kind: 'meet', id: job.id })} onClose={close} />
      : open.kind === 'ta' ? <TnaPanel job={job} can={data.can} today={data.today} onClose={close} onSaved={saved} /> : <MeetingPanel jobs={data.jobs} job={job} today={data.today} can onClose={close} onSaved={saved} />)}
  </>;
}

type By = Period | 'buyer' | 'mr' | 'factory' | 'floor';
const PERIODS: [Period, string][] = [['month', 'Month'], ['week', 'Week'], ['slot', 'Slot']], BY: [By, string][] = [...PERIODS, ['buyer', 'Buyer'], ['mr', 'Merchandiser'], ['factory', 'Factory'], ['floor', 'Floor']], isPeriod = (b: By): b is Period => b === 'month' || b === 'week' || b === 'slot';
const TRIMS: Record<TrimsState, [string, 'green' | 'blue' | 'red' | 'amber']> = { IN: ['In-house', 'green'], ORDERED: ['Ordered', 'blue'], DUE: ['Due', 'red'], NONE: ['Not updated', 'amber'] };

function Board({ data, jobs, rates, ships, onJob }: { data: PlanData; jobs: DashRow[]; rates: FloorRate[]; ships: Insight['ships']; onJob: (id: string) => void }) {
  const { today } = data, f = useJobFilter(jobs, true, true, '', true), fx = useFxScope(), [slot, setSlot] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState(''), [step, setStep] = useState(''), [period, setPeriod] = useState<Period>('month'), [by, setBy] = useState<By>('month');
  const sections = useSections(today.slice(0, 7), 6), off = useMemo(() => closedOf(sections.data), [sections.data]);
  const cut = useCallback((skip = '') => filterQuality(jobs, f.filter, skip as keyof QualityFilter).filter((j) => (!slot || skip === 'slot' || periodOf('slot', j.ccd) === slot) && (!from || (!!j.ccd && j.ccd >= from)) && (!to || (!!j.ccd && j.ccd <= to))), [jobs, f.filter, slot, from, to]);
  const x = useCross<DashRow>([
    { key: 'late', label: 'Late for shipment', tone: 'red', test: (j) => !j.shipped && !passed(j, today) && j.slip > 0 }, { key: 'air', label: 'Air shipment risk', tone: 'red', test: (j) => airRisk(j, today) }, { key: 'passed', label: 'Ship date passed', tone: 'red', test: (j) => passed(j, today) },
    { key: 'line', label: 'No sewing line', tone: 'amber', test: (j) => !j.shipped && !passed(j, today) && !j.lineName }, { key: 'open', label: 'To ship', tone: 'blue', test: (j) => !j.shipped }, { key: 'done', label: 'Shipped', tone: 'green', test: (j) => j.ship > 0 },
  ], { trims: { of: (j) => (j.shipped ? '' : j.trimsNow), name: (k) => TRIMS[k as TrimsState]?.[0] || k }, wait: { of: (j) => (isLate(j, today) && !passed(j, today) ? waitsFor(j, today) : '') } });
  const stepped = (l: DashRow[]) => (step ? withStep(l, step, today).map((r) => r.j as DashRow) : l), seen = (skip = '', cross = '') => x.rows(stepped(cut(skip)), cross);
  const pickPeriod = (p: Period, id: string) => (p === 'slot' ? setSlot(slot === id ? '' : id) : f.setFilter({ ...f.filter, [p]: f.filter[p] === id ? '' : id })), chosen = (b: By) => (b === 'slot' ? slot : f.filter[b]);
  const pick = (b: By, id: string) => { if (id && id !== 'none') isPeriod(b) ? pickPeriod(b, id) : f.setFilter({ ...f.filter, [b]: f.filter[b] === id ? '' : id }); };

  const cards = seen('', 'cards'), open = cards.filter((j) => !j.shipped), of = (t: (j: DashRow) => boolean) => open.filter(t), late = of((j) => !passed(j, today) && j.slip > 0), air = of((j) => airRisk(j, today)), past = of((j) => passed(j, today)), noLine = of((j) => !passed(j, today) && !j.lineName), all = linesBy(cards, () => 'all', today)[0], pcs = (l: DashRow[]) => sum(l, toShip), unit = (l: DashRow[], v = true) => `pcs · ${fmtNum(l.length)} jobs${v ? ` · ${money(sum(l, (j) => (j.orderQty ? (j.value * toShip(j)) / j.orderQty : 0)))}` : ''}`;
  const slots = useMemo(() => [...new Set(jobs.flatMap((j) => (j.ccd ? [periodOf('slot', j.ccd)] : [])))].sort(), [jobs]);
  // shipment by period: the last two and what comes
  const now = periodOf(period, today), byPeriod = group(seen(period, 'load'), (j) => periodOf(period, j.ccd)), ids = [...byPeriod.keys()].filter((k) => k && k !== 'none').sort(), start = Math.max(0, ids.findIndex((k) => k >= now) - 2), show = ids.slice(start < 0 ? 0 : start, start + (period === 'month' ? 9 : 14));
  const bars = show.map((id) => { const l = byPeriod.get(id)!, gone = l.filter((j) => passed(j, today)); return { id, name: nameOf(period, id), parts: [[sum(l, (j) => Math.min(j.ship, j.orderQty)), 'green'], [pcs(l) - pcs(gone), 'blue'], [pcs(gone), 'red']] as [number, 'green' | 'blue' | 'red'][], value: `${fmtNum(sum(l, (j) => j.orderQty))} pcs`, sub: `${fmtNum(l.length)} jobs` }; });
  // floors: the same coming periods, against what each floor makes
  const coming = ids.filter((k) => k >= now).slice(0, period === 'month' ? 5 : 8), floorJobs = seen('floor', 'floor').filter((j) => !passed(j, today) && toSew(j) > 0 && floorOf(j)), can = (r: FloorRate, id: string) => { const d = periodDays(period, id); return r.perDay * workdays(d.from > today ? d.from : today, d.to, off); };
  const floors = rates.filter((r) => (!f.filter.factory || r.floor.startsWith(`${f.filter.factory}|`)) && (!f.filter.floor || r.floor.split('|')[1] === f.filter.floor)), cells: FloorWeek[] = floors.flatMap((r) => coming.map((week) => ({ floor: r.floor, week, load: sum(floorJobs.filter((j) => floorOf(j) === r.floor && periodOf(period, j.ccd) === week), toSew), can: can(r, week) }))), over = overloads(cells);
  const until = addDays(today, 27), days4 = Math.max(1, workdays(today, until, off));
  const steps = byStep(seen('', 'steps'), today).filter((s) => s.late || s.due || s.key === step).sort((a, b) => b.late - a.late).slice(0, 9);
  const risk = seen().filter((j) => airRisk(j, today)).sort((a, b) => (a.ccd || '').localeCompare(b.ccd || '') || b.slip - a.slip), waits = [...group(seen('', 'wait').filter((j) => isLate(j, today) && !passed(j, today)), (j) => waitsFor(j, today))].filter(([k]) => k).sort((a, b) => pcs(b[1]) - pcs(a[1])).slice(0, 8);
  const trims = group(seen('', 'trims').filter((j) => !j.shipped), (j) => j.trimsNow), rows = stepped(cut()), ordered = useMemo(() => [...rows].sort((a, b) => Number(passed(a, today)) - Number(passed(b, today)) || (a.ccd || '9').localeCompare(b.ccd || '9')), [rows, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const keyOf = (j: DashRow) => (by === 'buyer' ? j.buyer : by === 'mr' ? j.merchandiser || '' : by === 'factory' ? factoryOf(j) : by === 'floor' ? j.floor || '' : periodOf(by, j.ccd) === 'none' ? '' : periodOf(by, j.ccd));
  const lines = linesBy(seen(by, 'sum'), keyOf, today).sort((a, b) => (isPeriod(by) ? (a.id || '9').localeCompare(b.id || '9') : b.pcs - a.pcs)), columns = useMemo(() => summaryOf(by), [by]), list = useMemo(() => jobsOf(today), [today]);
  const year = today.slice(0, 4), got = seen().filter((j) => j.orderedOn), last = got.some((j) => j.orderedOn!.startsWith(String(+year - 1))), months = demoOrders(Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((m) => ({ m, now: sum(got.filter((j) => j.orderedOn!.startsWith(`${year}-${m}`)), (j) => j.orderQty), last: sum(got.filter((j) => j.orderedOn!.startsWith(`${+year - 1}-${m}`)), (j) => j.orderQty) })), today.slice(5, 7)), nowDemo = months.some((x) => x.nowDemo);
  const mine = new Set(seen().map((j) => j.id)), weeks = demoWeeks([...group(ships.filter((s) => mine.has(s.id)), (s) => weekOf(s.date))].sort((a, b) => a[0].localeCompare(b[0])).slice(-10).map(([w, l]) => ({ w, sea: sum(l.filter((s) => !/AIR/.test(s.mode)), (s) => s.qty), air: sum(l.filter((s) => /AIR/.test(s.mode)), (s) => s.qty) })));
  const some = !!(slot || from || to || step);
  return <div className="fl-page pd">
    {f.bar(<><FilterSelect aria-label="Shipment slot" value={slot} onChange={(e) => setSlot(e.target.value)}><option value="">All slots</option>{slots.map((s) => <option key={s} value={s}>{slotName(s)}</option>)}</FilterSelect>
      <DateInput aria-label="Ship date from" className={`fl-input${from ? ' is-on' : ''}`} said="Ship date from" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /><DateInput aria-label="Ship date to" className={`fl-input${to ? ' is-on' : ''}`} said="Ship date to" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></>, some, () => { setSlot(''); setFrom(''); setTo(''); setStep(''); })}
    <Kpis {...x.cards} items={[{ label: 'To ship', value: pcs(open), unit: unit(open), tone: 'blue', pick: 'open' }, { label: 'Shipped', value: sum(cards, (j) => j.ship), unit: `pcs of ${fmtNum(sum(cards, (j) => j.orderQty))}`, tone: 'green', pick: 'done' }, { label: 'Late for shipment', value: pcs(late), unit: unit(late), tone: late.length ? 'red' : 'green', pick: 'late' }, { label: 'Air shipment risk', value: pcs(air), unit: unit(air), tone: air.length ? 'red' : 'green', pick: 'air' },
      { label: 'Ship date passed', value: pcs(past), unit: unit(past), tone: past.length ? 'red' : 'green', pick: 'passed' }, { label: 'No sewing line', value: pcs(noLine), unit: unit(noLine), tone: noLine.length ? 'amber' : 'green', pick: 'line' }, { label: 'Average order', value: all?.avgQty || 0, unit: `pcs · SMV ${num1(all?.smv ?? null) || '–'} · CM $${num1(all?.cm ?? null) || '–'} a dozen`, tone: 'blue' }]} />
    <div className="cp-two">
      <Card title="Shipment load" action={<Tabs value={period} onChange={setPeriod} items={PERIODS} />}><Columns items={bars} picked={chosen(period)} onPick={(id) => pickPeriod(period, id)} empty="No job here" /><BarKey items={[['green', 'Shipped'], ['blue', 'To ship'], ['red', 'Ship date passed']]} /></Card>
      <Card title="Floor pace, pcs a day"><div className="ap-scroll" data-no-export><table className="ap-tab"><thead><tr><th>Floor</th><th>Needed, 4 weeks</th><th>Sewn now</th><th>Line plan</th><th>Gap</th><th>Action</th></tr></thead><tbody>{floors.map((r) => {
        const need = round(sum(floorJobs.filter((j) => floorOf(j) === r.floor && j.ccd! <= until), toSew) / days4), gap = (r.made || 0) - need, more = r.made && gap < 0 ? Math.ceil((-gap / r.made) * 20) / 2 : 0;
        return <tr key={r.floor} {...pressable(() => pick('floor', r.floor.split('|')[1]))} aria-selected={f.filter.floor === r.floor.split('|')[1]}><td>{floorName(r.floor)}</td><td>{fmtNum(need)}</td><td>{r.made === null ? '–' : fmtNum(r.made)}{r.madeOn && r.madeOn < addDays(today, -4) && <small>up to {fmtDate(r.madeOn)}</small>}</td><td>{fmtNum(r.perDay)}</td><td className={gap < 0 ? 'is-late' : ''}>{r.made === null ? '–' : `${gap > 0 ? '+' : ''}${fmtNum(gap)}`}</td><td>{r.made === null ? '–' : gap >= 0 ? 'Room for more work' : more <= 2 ? `+${hours(more)}` : 'Move work or add lines'}</td></tr>; })}</tbody></table></div></Card>
    </div>
    <div className="cp-two">
      <Card title={`Sewing load of the floors by ship ${period}`}><div className="ap-scroll" data-no-export><table className="ap-tab"><thead><tr><th>Floor</th>{coming.map((id) => <th key={id}>{nameOf(period, id)}</th>)}</tr></thead><tbody>{floors.map((r) => <tr key={r.floor}><td>{floorName(r.floor)}</td>{coming.map((id) => { const c = cells.find((y) => y.floor === r.floor && y.week === id)!, p = c.can ? round((c.load / c.can) * 100) : null; return <td key={id} className={`sl-cell is-${!c.load || p === null ? 'none' : p > 100 ? 'due' : p > 90 ? 'mid' : 'done'}`}>{c.load ? <><b>{p === null ? '–' : `${fmtNum(p)}%`}</b><small>{fmtNum(round(c.load))}</small></> : ''}</td>; })}</tr>)}</tbody></table></div></Card>
      <Card title="Overload and what to do"><div className="ap-scroll cp-jobs"><table className="ap-tab"><thead><tr><th>Floor</th><th>{PERIODS.find(([p]) => p === period)![1]}</th><th>Load</th><th>Over, pcs</th><th>Action</th></tr></thead><tbody>{over.map((o) => { const a = o.action; return <tr key={o.floor + o.week} {...pressable(() => { f.setFilter({ ...f.filter, floor: o.floor.split('|')[1], ...(period === 'slot' ? {} : { [period]: o.week }) }); if (period === 'slot') setSlot(o.week); })}><td>{floorName(o.floor)}</td><td>{nameOf(period, o.week)}</td><td className="is-late">{fmtNum(o.pct)}%</td><td>{fmtNum(o.over)}</td>
        <td className="pd-do">{a.kind === 'overtime' ? `+${hours(a.hours)}` : a.kind === 'out' ? `Move the ship date or subcontract ${fmtNum(a.out)}` : [`${fmtNum(a.qty)} to ${floorName(a.to)}`, a.hours ? `+${hours(a.hours)}` : '', a.out ? `subcontract ${fmtNum(a.out)}` : ''].filter(Boolean).join(', ')}</td></tr>; })}{!over.length && <tr><td colSpan={5}>No floor over its capacity</td></tr>}</tbody></table></div></Card>
    </div>
    <Card title={`Air shipment risk, ${fmtNum(risk.length)} jobs`}><div className="ap-scroll cp-jobs"><table className="ap-tab"><thead><tr><th>Buyer</th><th>Job</th><th>To ship</th><th>Ship date</th><th>Expected</th><th>Days late</th><th>Line</th><th>Waits for</th><th>Action</th></tr></thead><tbody>{risk.map((j) => <tr key={j.id} {...pressable(() => onJob(j.id))}><td>{j.buyer}</td><td>{jobText(j)}</td><td>{fmtNum(toShip(j))}</td><td>{fmtDate(j.ccd)}</td><td>{fmtDate(addDays(j.ccd!, j.slip))}</td><td className="is-late">{fmtNum(j.slip)}</td><td>{j.lineName ? `${j.floor || ''} · ${j.lineName}` : '–'}</td><td>{waitsFor(j, today) || '–'}</td><td>{actionOf(j)}</td></tr>)}{!risk.length && <tr><td colSpan={9}>No job here</td></tr>}</tbody></table></div></Card>
    <DataGrid key={by} storageKey={`planning-summary-${by}`} exportName={`order-execution-by-${by}`} rows={lines} columns={columns} rowKey={(r) => r.id || 'none'} frozenColumns={1} selectedRowKey={chosen(by) || null} onRowClick={(r) => pick(by, r.id)} emptyText="No job here" toolbarLeft={<><b className="sr-title">Order Execution Summary</b><Tabs value={by} onChange={setBy} items={BY} /></>} />
    <div className="sh-band" {...fx}>
      <ColumnChart title="Orders received by month, pcs" rows={months} x="m" name={(m) => fmtDay(`${year}-${m}-01`).slice(-3)} bars={[[last ? 'last' : 'lastDemo', last ? String(+year - 1) : `${+year - 1}, Demo`, '#cbd5e1'], ...(nowDemo ? [['nowDemo', `${year}, Demo`, '#93c5fd'] as [string, string, string]] : []), ['now', year, '#2563eb']]} />
      <ColumnChart title="Shipped by week, pcs" rows={weeks} x="w" name={weekName} bars={[...(weeks.some((w) => w.demo) ? [['demo', 'Demo', '#cbd5e1'] as [string, string, string]] : []), ['sea', 'Sea', '#16a34a'], ['air', 'Air', '#ea580c']]} />
    </div>
    <div className="sh-band" {...fx}>
      <Card title="Trims, jobs not shipped"><Share items={[...(Object.keys(TRIMS) as TrimsState[]).filter((k) => k !== 'NONE').map((k) => [k, k, trims.get(k) || [], ''] as const), ...[...group(trims.get('NONE') || [], (j) => j.trimsDemo || 'NONE')].map(([k, l]) => ['NONE', k as TrimsState, l, ', Demo'] as const)].map(([id, k, l, demo]) => { return { id, name: `${TRIMS[k][0]}${k === 'NONE' ? '' : demo}`, parts: [[l.length, TRIMS[k][1]]], value: `${fmtNum(l.length)} jobs`, sub: `${fmtNum(pcs(l))} pcs` }; })} {...x.chart('trims')} empty="No job here" /></Card>
      <Card title="Late jobs wait for, pcs"><BarList items={waits.map(([k, l]) => ({ id: k, name: k, parts: [[pcs(l), 'red']], value: fmtNum(pcs(l)), sub: `${fmtNum(l.length)} jobs` }))} {...x.chart('wait')} empty="No late job" /></Card>
    </div>
    <NameTable title="Sections against the T&A" items={steps.map((s) => ({ id: s.key, name: s.name, parts: [[s.late, 'red'], [s.due, 'amber']], value: String(s.worst || '') }))} picked={step} empty="No late or due step" onPick={(id) => setStep(step === id ? '' : id)} rows={[['Open jobs', (r) => fmtNum(steps.find((s) => s.key === r.id)!.open)], ['Late jobs', (r) => fmtNum(r.parts[0][0]), 'red'], ['Due soon', (r) => fmtNum(r.parts[1][0]), 'amber'], ['Longest late, days', (r) => r.value]]} />
    <QuotaBlock buyer={f.filter.buyer} />
    <DataGrid storageKey="planning-jobs" exportName="planning" {...x.table(ordered)} columns={list} rowKey={(j) => j.id} frozenColumns={2} quickBase={(j) => !j.shipped} emptyText="No job here" onRowClick={(j) => onJob(j.id)} toolbarLeft={<b className="sr-title">Job list</b>} />
  </div>;
}

function summaryOf(by: By): GridColumn<Line>[] {
  const n = (key: keyof Line, header: string, width = 92, o: Partial<GridColumn<Line>> = {}): GridColumn<Line> => ({ key, header, width, numeric: true, total: true, value: (r) => (r[key] as number) || null, render: (r) => (r[key] ? fmtNum(round(r[key] as number)) : ''), ...o });
  const mean = (key: 'smv' | 'cm' | 'lead' | 'avgQty', header: string, digits: number): GridColumn<Line> => ({ key, header, width: 88, numeric: true, value: (r) => r[key], render: (r) => (r[key] === null ? '' : fmtNum(r[key]!, digits)) });
  const name = (r: Line) => (!r.id ? (isPeriod(by) ? 'No date' : by === 'floor' ? 'No line' : 'Not given') : by === 'month' ? monthText(r.id) : by === 'week' ? weekText(r.id) : by === 'slot' ? slotName(r.id) : r.id);
  return [{ key: 'id', header: BY.find(([k]) => k === by)![1], width: by === 'week' ? 190 : 140, value: name, order: (r) => (isPeriod(by) ? r.id || '9' : name(r)) }, n('jobs', 'Jobs', 70), n('pcs', 'Order'), n('value', 'Value, $ est.', 110), n('onLine', 'On a line'), n('cut', 'Cut'), n('sewn', 'Sewn'), n('packed', 'Packed'), n('shipped', 'Shipped'), n('left', 'To ship'),
    { key: 'pct', header: 'Shipped, %', width: 88, numeric: true, value: (r) => (r.pcs ? round((r.shipped / r.pcs) * 100) : null), totalOf: (l) => { const q = sum(l, (r) => r.pcs); return q ? `${round((sum(l, (r) => r.shipped) / q) * 100)}` : ''; } }, n('late', 'Late jobs', 84, { render: (r) => (r.late ? <span className="mj-bad">{fmtNum(r.late)}</span> : '') }), mean('avgQty', 'Average order', 0), mean('smv', 'SMV', 1), mean('cm', 'CM, $/dz', 1), mean('lead', 'Lead time, days', 0)];
}
function jobsOf(today: string): GridColumn<DashRow>[] {
  const pcs = (key: string, header: string, f: (j: DashRow) => number): GridColumn<DashRow> => ({ key, header, width: 90, numeric: true, total: true, value: (j) => f(j) || '' }), lateSteps = (j: DashRow) => (j.shipped ? [] : planSteps(j).filter((s) => isLateStep(s, today)));
  return [
    { key: 'buyer', header: 'Buyer', width: 120, value: (j) => j.buyer }, { key: 'jobNo', header: 'Job', width: 115, value: jobText }, { key: 'state', header: 'Status', width: 150, value: (j) => statusText(STATE, stateOf(j, today)), render: (j) => <Status map={STATE} value={stateOf(j, today)} /> }, { key: 'styleNo', header: 'Style', width: 130, value: (j) => j.styleNo }, { key: 'item', header: 'Item', width: 150, value: (j) => j.item || '' }, pcs('orderQty', 'Order', (j) => j.orderQty),
    { key: 'ccd', header: 'Ship date', width: 100, value: (j) => fmtDate(j.ccd), order: (j) => j.ccd }, weekColumn<DashRow>((j) => j.ccd), { key: 'slip', header: 'Days late', width: 90, numeric: true, value: (j) => (j.slip > 0 && !j.shipped ? j.slip : ''), render: (j) => (j.slip > 0 && !j.shipped ? <b style={{ color: 'var(--nos-balance)' }}>{j.slip}</b> : '') }, { key: 'action', header: 'Action', width: 180, value: (j) => (isLate(j, today) && !passed(j, today) ? actionOf(j) : '') },
    { key: 'steps', header: 'Steps', width: 150, value: (j) => `${planSteps(j).filter((s) => s.done || j.shipped).length} of ${planSteps(j).length}`, render: (j) => <StepBar job={j} today={today} /> }, { key: 'late', header: 'Late steps', width: 220, value: (j) => lateSteps(j).map((s) => STEP_NAME[s.key]).join(', ') }, { key: 'floor', header: 'Floor', width: 105, value: (j) => j.floor || '' }, { key: 'line', header: 'Line', width: 75, value: (j) => j.lineName || '' }, { key: 'start', header: 'Sewing start', width: 105, value: (j) => fmtDate(j.start), order: (j) => j.start }, { key: 'finish', header: 'Sewing end', width: 105, value: (j) => fmtDate(j.finish), order: (j) => j.finish }, { key: 'forecast', header: 'Expected end', width: 112, value: (j) => fmtDate(j.forecast), order: (j) => j.forecast },
    { key: 'fabric', header: 'Fabric', width: 80, numeric: true, unit: '%', value: (j) => j.fabricPct }, { key: 'trims', header: 'Trims', width: 170, value: (j) => (j.shipped ? '' : j.trimsText || (j.trimsDemo ? `${TRIMS[j.trimsDemo][0]}, Demo` : TRIMS[j.trimsNow][0])) }, pcs('cut', 'Cut', (j) => j.cut), pcs('input', 'Input', (j) => j.input), pcs('sewn', 'Sewn', (j) => j.sewn), pcs('packed', 'Packed', (j) => j.packed), pcs('ship', 'Shipped', (j) => j.ship), pcs('left', 'To ship', toShip), { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (j) => j.merchandiser || '' },
  ];
}
