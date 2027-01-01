'use client';
import { useScreenState } from '../../lib/screens';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { api } from '../../lib/api';
import { group, sum } from '../../lib/cutting';
import { type FloorLine, floorLines, linesByName, NO_LINE, stateRows, type StateRow, statusOrder } from '../../lib/floor-state';
import { fmtDate, fmtNum } from '../../lib/format';
import type { GoodsPo } from '../../lib/goods';
import { nowTone } from '../../lib/job-status';
import { label } from '../../lib/labels';
import { airRisk, Insight, joinRows, linesBy, Money, periodOf, TRIMS_NAME, TrimsState } from '../../lib/plan-dash';
import { isLateStep, passed, PlanData, planSteps, stateOf, slotTitle, STEP_NAME, toShip } from '../../lib/planning';
import { filterQuality, QualityFilter } from '../../lib/quality';
import { slotName } from '../../lib/ta';
import { monthText, weekName } from '../../lib/week';
import { Kpis, LoadError, Status, statusText, Tabs } from '../fabric/kit';
import { Button, Card, DataGrid, FilterSelect, GridColumn, SkeletonTable, useCross, useFresh, useToast } from '../ui';
import { DateInput } from '../ui/DateInput';
import { floorName, type FloorRate } from './ApprovalDesk';
import { MeetingPanel } from './MeetingPanel';
import { floorText, lineCells, lineName, PlanningReport, WHO, type Who, whoOf } from './PlanningReport';
import { nowColumn } from './NowStatus';
import { jobText, PlanJobPanel, pressable, STATE, StepBar, useJobFilter, usePlan, weekColumn } from './parts';

import { TnaPanel } from './TnaPanel';
import './approval.css';

const NONE: StateRow[] = [], round = Math.round, num1 = (v: number | null) => (v === null ? '' : fmtNum(v, 1));
/** What the board does not carry. The page stands without it. */
export function useMore() {
  const [more, setMore] = useState<{ money: Money[]; insight: Insight | null; rates: FloorRate[]; goods: GoodsPo[] }>({ money: [], insight: null, rates: [], goods: [] });
  const load = useCallback(() => {
    api('/merch/dashboard?list=all').then((d) => Array.isArray(d?.jobs) && setMore((x) => ({ ...x, money: d.jobs }))).catch(() => {});
    api('/planning/insight').then((d) => Array.isArray(d?.jobs) && setMore((x) => ({ ...x, insight: d }))).catch(() => {});
    api('/planning/floor-rates').then((d) => Array.isArray(d) && setMore((x) => ({ ...x, rates: d }))).catch(() => {});
    api('/production/cartons').then((d) => Array.isArray(d?.pos) && setMore((x) => ({ ...x, goods: d.pos }))).catch(() => {});
  }, []);
  useEffect(load, [load]); useFresh(load);
  return more;
}

export function BulkDashboard() {
  const { data, error, load } = usePlan(), more = useMore(), { show: toast } = useToast(), [open, setOpen] = useState<{ kind: 'job' | 'ta' | 'meet'; id: string } | null>(null);
  const jobs = useMemo(() => (data ? stateRows(joinRows(data.jobs, more.money, more.insight), more.goods) : NONE), [data, more]), job = open && jobs.find((j) => j.id === open.id), close = () => setOpen(null), saved = (t: string) => { toast(t); close(); load(); };
  return <>
    <LoadError error={error} retry={load} />
    {!data ? !error && <SkeletonTable rows={8} /> : <Board data={data} jobs={jobs} ships={more.insight?.ships || []} onJob={(id) => setOpen({ kind: 'job', id })} />}
    {data && job && (open.kind === 'job' ? <PlanJobPanel job={job} today={data.today} can={data.can} canMeet={data.canMeet} onEdit={() => setOpen({ kind: 'ta', id: job.id })} onMeet={() => setOpen({ kind: 'meet', id: job.id })} onClose={close} />
      : open.kind === 'ta' ? <TnaPanel job={job} can={data.can} today={data.today} onClose={close} onSaved={saved} /> : <MeetingPanel jobs={data.jobs} job={job} today={data.today} can onClose={close} onSaved={saved} />)}
  </>;
}

const TRIMS: Record<TrimsState, [string, 'green' | 'blue' | 'red' | 'amber']> = { IN: [TRIMS_NAME.IN, 'green'], ORDERED: [TRIMS_NAME.ORDERED, 'blue'], DUE: [TRIMS_NAME.DUE, 'red'], NONE: [TRIMS_NAME.NONE, 'amber'] };

function Board({ data, jobs, ships, onJob }: { data: PlanData; jobs: StateRow[]; ships: Insight['ships']; onJob: (id: string) => void }) {
  const { today } = data, f = useJobFilter(jobs, true, true, '', true), [slot, setSlot] = useState(''), [from, setFrom] = useScreenState('BulkDashboard.Board.from', ''), [to, setTo] = useScreenState('BulkDashboard.Board.to', ''), [who, setWho] = useScreenState<Who>('BulkDashboard.Board.who', 'at'), [report, setReport] = useState(false);
  const cut = useCallback((skip = '') => filterQuality(jobs, f.filter, skip as keyof QualityFilter).filter((j) => (!slot || skip === 'slot' || periodOf('slot', j.ccd) === slot) && (!from || (!!j.ccd && j.ccd >= from)) && (!to || (!!j.ccd && j.ccd <= to))), [jobs, f.filter, slot, from, to]);
  const x = useCross<StateRow>([
    { key: 'late', label: 'Late for shipment', tone: 'red', card: true, test: (j) => !j.shipped && !passed(j, today) && j.slip > 0 }, { key: 'air', label: 'Air shipment risk', tone: 'red', card: true, test: (j) => airRisk(j, today) }, { key: 'passed', label: 'Ship date passed', tone: 'red', card: true, test: (j) => passed(j, today) },
    { key: 'line', label: 'No sewing line', tone: 'amber', card: true, test: (j) => !j.shipped && !passed(j, today) && !j.lineName }, { key: 'open', label: 'To ship', tone: 'blue', card: true, test: (j) => !j.shipped }, { key: 'done', label: 'Shipped', tone: 'green', card: true, test: (j) => j.ship > 0 },
  ], { status: { of: (j) => j.status, name: label }, at: { of: (j) => j.at, name: floorText } });
  const seen = (skip = '', cross = '') => x.rows(cut(skip), cross);

  const cards = seen('', 'cards'), open = cards.filter((j) => !j.shipped), of = (t: (j: StateRow) => boolean) => open.filter(t), late = of((j) => !passed(j, today) && j.slip > 0), air = of((j) => airRisk(j, today)), past = of((j) => passed(j, today)), noLine = of((j) => !passed(j, today) && !j.lineName), all = linesBy(cards, () => 'all', today)[0], over = sum(cards, (j) => j.left.over), pcs = (l: StateRow[]) => sum(l, toShip), unit = (l: StateRow[]) => `pcs · ${fmtNum(l.length)} jobs`;
  const slots = useMemo(() => [...new Set(jobs.flatMap((j) => (j.ccd ? [periodOf('slot', j.ccd)] : [])))].sort(), [jobs]);
  const shownLines = who === 'at' ? floorLines(seen('', 'at')) : linesByName(seen(who), whoOf(who)), byStatus = group(seen('', 'status'), (j) => j.status), statuses = statusOrder(seen('', 'status'));
  const rows = cut(), ordered = useMemo(() => [...rows].sort((a, b) => Number(a.shipped) - Number(b.shipped) || (a.ccd || '9').localeCompare(b.ccd || '9')), [rows, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => jobsOf(today), [today]);
  const some = !!(slot || from || to), chosen = slot ? slotName(slot) : f.filter.week ? weekName(f.filter.week) : f.filter.month ? monthText(f.filter.month) : '';
  return <div className="fl-page pd">
    {f.bar(<><FilterSelect aria-label="Shipment slot" title={slot ? slotTitle(slot) : undefined} value={slot} onChange={(e) => setSlot(e.target.value)}><option value="">All slots</option>{slots.map((s) => <option key={s} value={s}>{slotName(s)}</option>)}</FilterSelect>
      <DateInput aria-label="Ship date from" className={`fl-input${from ? ' is-on' : ''}`} said="Ship date from" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /><DateInput aria-label="Ship date to" className={`fl-input${to ? ' is-on' : ''}`} said="Ship date to" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></>, some, () => { setSlot(''); setFrom(''); setTo(''); })}
    <Kpis {...x.cards} items={[{ label: 'To ship', value: pcs(open), unit: unit(open), tone: 'blue', pick: 'open' }, { label: 'Shipped', value: sum(cards, (j) => j.left.sent), unit: `pcs of ${fmtNum(sum(cards, (j) => j.orderQty))}${over ? ` · ${fmtNum(over)} more than ordered` : ''}`, tone: 'green', pick: 'done' }, { label: 'Late for shipment', value: pcs(late), unit: unit(late), tone: late.length ? 'red' : 'green', pick: 'late' }, { label: 'Air shipment risk', value: pcs(air), unit: unit(air), tone: air.length ? 'red' : 'green', pick: 'air' },
      { label: 'Ship date passed', value: pcs(past), unit: unit(past), tone: past.length ? 'red' : 'green', pick: 'passed' }, { label: 'No sewing line', value: pcs(noLine), unit: unit(noLine), tone: noLine.length ? 'amber' : 'green', pick: 'line' }, { label: 'Average order', value: all?.avgQty || 0, unit: `pcs · SMV ${num1(all?.smv ?? null) || '–'} · CM $${num1(all?.cm ?? null) || '–'} a dozen`, tone: 'blue' }]} />
    <Card title="Present status">{statuses.length ? <div className="ps-tiles">{statuses.map((w) => { const l = byStatus.get(w)!, c = x.chart('status'); return <button key={w} type="button" className={`is-${nowTone(w) || 'none'}`} aria-pressed={c.picked === w} onClick={() => c.onPick(w)}><b>{label(w)}</b><strong>{fmtNum(l.length)}</strong><small>{fmtNum(sum(l, (j) => j.orderQty))} pcs</small></button>; })}</div> : <p>No job here</p>}</Card>
    <Card title={`${WHO.find(([k]) => k === who)![2]}${chosen ? `, ${chosen}` : ''}`} action={<><Tabs value={who} onChange={setWho} items={WHO.map(([k, name]) => [k, name])} /><Button type="button" onClick={() => setReport(true)}><Printer size={15} aria-hidden />Report</Button></>}><FloorTable who={who} rows={shownLines} {...(who === 'at' ? x.chart('at') : { picked: f.filter[who], onPick: (id: string) => f.setFilter({ ...f.filter, [who]: f.filter[who] === id ? '' : id }) })} /></Card>
    {report && <PlanningReport rows={x.rows(ordered)} first={who} today={today} ships={ships} period={chosen} chips={x.chips.map((c) => c.text)} onClose={() => setReport(false)} />}
    <DataGrid storageKey="planning-jobs-2" exportName="planning" {...x.table(ordered)} columns={list} rowKey={(j) => j.id} frozenColumns={2} emptyText="No job here" onRowClick={(j) => onJob(j.id)} toolbarLeft={<b className="sr-title">Job list</b>} />
  </div>;
}

/** One line a floor, buyer or merchandiser; a click leaves only its jobs. What nobody has written stands beside the figure, never as zero. */
function FloorTable({ who, rows, picked, onPick }: { who: Who; rows: FloorLine[]; picked: string; onPick: (id: string) => void }) {
  const { head, cells, total } = lineCells(rows);
  if (!rows.length) return <p>No job here</p>;
  return <div className="ap-scroll" data-no-export><table className="ap-tab fs-tab"><thead><tr><th>{WHO.find(([k]) => k === who)![1]}</th>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r) => <tr key={r.id} {...(r.id ? pressable(() => onPick(r.id)) : {})} aria-selected={!!r.id && picked === r.id}><td>{lineName(who, r.id)}</td>{cells(r).map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody><tfoot><tr><td>Total</td>{cells(total).map((c, i) => <td key={i}>{c}</td>)}</tr></tfoot></table></div>;
}
function jobsOf(today: string): GridColumn<StateRow>[] {
  const pcs = (key: string, header: string, f: (j: StateRow) => number): GridColumn<StateRow> => ({ key, header, width: 90, numeric: true, total: true, value: (j) => f(j) || '' }), lateSteps = (j: StateRow) => (j.shipped ? [] : planSteps(j).filter((s) => isLateStep(s, today)));
  return [
    { key: 'buyer', header: 'Buyer', width: 120, value: (j) => j.buyer }, { key: 'jobNo', header: 'Job', width: 115, value: jobText }, { ...nowColumn<StateRow>((j) => j.made || {}), key: 'now2', width: 250 }, { key: 'ccd', header: 'Ship date', width: 95, value: (j) => fmtDate(j.ccd), order: (j) => j.ccd }, { key: 'floor', header: 'Floor', width: 128, value: (j) => (j.at === NO_LINE ? 'No line' : floorName(j.at)) }, { key: 'line', header: 'Line', width: 65, value: (j) => j.lineName || '' },
    pcs('orderQty', 'Load', (j) => j.orderQty), pcs('sent', 'Shipped', (j) => j.left.sent), pcs('balance', 'Balance', (j) => j.left.balance), pcs('pass', 'Ready for shipment', (j) => j.left.pass), pcs('ready', 'Ready for final insp.', (j) => j.left.ready), pcs('sew', 'Sewing bal.', (j) => j.left.sew), pcs('cutting', 'Cutting bal.', (j) => j.left.cutting), pcs('print', 'Print bal.', (j) => j.left.print), pcs('emb', 'Emb bal.', (j) => j.left.emb),
    { key: 'fabricLeft', header: 'Fabric bal., kg', width: 100, numeric: true, value: (j) => (j.left.fabric === null ? 'Not updated' : j.left.fabric || ''), order: (j) => j.left.fabric ?? -1, totalOf: (l) => fmtNum(round(sum(l, (j) => j.left.fabric || 0))) }, { key: 'trims', header: 'Trims', width: 150, value: (j) => (j.shipped ? '' : j.trimsText || TRIMS[j.trimsNow][0]) },
    { key: 'state', header: 'Against ship date', width: 150, value: (j) => statusText(STATE, stateOf(j, today)), render: (j) => <Status map={STATE} value={stateOf(j, today)} /> }, { key: 'styleNo', header: 'Style', width: 130, value: (j) => j.styleNo }, { key: 'item', header: 'Item', width: 150, value: (j) => j.item || '' }, 
    weekColumn<StateRow>((j) => j.ccd), { key: 'slip', header: 'Days late', width: 90, numeric: true, value: (j) => (j.slip > 0 && !j.shipped ? j.slip : ''), render: (j) => (j.slip > 0 && !j.shipped ? <b style={{ color: 'var(--nos-balance)' }}>{j.slip}</b> : '') },
    { key: 'steps', header: 'Steps', width: 150, value: (j) => `${planSteps(j).filter((s) => s.done || j.shipped).length} of ${planSteps(j).length}`, render: (j) => <StepBar job={j} today={today} /> }, { key: 'late', header: 'Late steps', width: 220, value: (j) => lateSteps(j).map((s) => STEP_NAME[s.key]).join(', ') }, { key: 'start', header: 'Sewing start', width: 105, value: (j) => fmtDate(j.start), order: (j) => j.start }, { key: 'finish', header: 'Sewing end', width: 105, value: (j) => fmtDate(j.finish), order: (j) => j.finish }, { key: 'forecast', header: 'Expected end', width: 112, value: (j) => fmtDate(j.forecast), order: (j) => j.forecast },
    { key: 'fabric', header: 'Fabric', width: 80, numeric: true, unit: '%', value: (j) => j.fabricPct }, pcs('cut', 'Cut', (j) => j.cut), pcs('input', 'Input', (j) => j.input), pcs('sewn', 'Sewn', (j) => j.sewn), pcs('packed', 'Packed', (j) => j.packed), { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (j) => j.merchandiser || '' },
  ];
}
