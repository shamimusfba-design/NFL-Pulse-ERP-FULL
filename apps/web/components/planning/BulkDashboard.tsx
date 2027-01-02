'use client';
import { useScreenState } from '../../lib/screens';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { api } from '../../lib/api';
import { group, sum } from '../../lib/cutting';
import { byLine, type FloorLine, floorLines, linesByName, stateRows, type StateRow, statusOrder } from '../../lib/floor-state';
import { fmtNum } from '../../lib/format';
import type { GoodsPo } from '../../lib/goods';
import { nowTone } from '../../lib/job-status';
import { label } from '../../lib/labels';
import { airRisk, Insight, joinRows, linesBy, Money, periodOf, TRIMS_NAME, TrimsState } from '../../lib/plan-dash';
import { passed, PlanData, slotTitle, toShip } from '../../lib/planning';
import { filterQuality, QualityFilter } from '../../lib/quality';
import { slotName } from '../../lib/ta';
import { monthText, weekName } from '../../lib/week';
import { Kpis, LoadError, Tabs } from '../fabric/kit';
import { Button, Card, FilterSelect, SkeletonTable, useCross, useFresh, useToast } from '../ui';
import { DateInput } from '../ui/DateInput';
import { type FloorRate } from './ApprovalDesk';
import { JobTable } from './JobTable';
import { MeetingPanel } from './MeetingPanel';
import { floorText, lineCells, lineName, PlanningReport, WHO, type Who, whoOf } from './PlanningReport';
import { PlanJobPanel, pressable, useJobFilter, usePlan } from './parts';
import { TnaPanel } from './TnaPanel';
import './approval.css';

const NONE: StateRow[] = [], round = Math.round, num1 = (v: number | null) => (v === null ? '' : fmtNum(v, 1));
/** What the board does not carry. The page stands without it. */
export function useMore(/** the estimated value of the orders; the sewing floors do not read it */ money = true) {
  const [more, setMore] = useState<{ money: Money[]; insight: Insight | null; rates: FloorRate[]; goods: GoodsPo[] }>({ money: [], insight: null, rates: [], goods: [] });
  const load = useCallback(() => {
    if (money) api('/merch/dashboard?list=all').then((d) => Array.isArray(d?.jobs) && setMore((x) => ({ ...x, money: d.jobs }))).catch(() => {});
    api('/planning/insight').then((d) => Array.isArray(d?.jobs) && setMore((x) => ({ ...x, insight: d }))).catch(() => {});
    api('/planning/floor-rates').then((d) => Array.isArray(d) && setMore((x) => ({ ...x, rates: d }))).catch(() => {});
    api('/production/cartons').then((d) => Array.isArray(d?.pos) && setMore((x) => ({ ...x, goods: d.pos }))).catch(() => {});
  }, [money]);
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
  const rows = cut(), ordered = useMemo(() => byLine(rows), [rows]);
  const some = !!(slot || from || to), chosen = slot ? slotName(slot) : f.filter.week ? weekName(f.filter.week) : f.filter.month ? monthText(f.filter.month) : '';
  return <div className="fl-page pd">
    {f.bar(<><FilterSelect aria-label="Shipment slot" title={slot ? slotTitle(slot) : undefined} value={slot} onChange={(e) => setSlot(e.target.value)}><option value="">All slots</option>{slots.map((s) => <option key={s} value={s}>{slotName(s)}</option>)}</FilterSelect>
      <DateInput aria-label="Ship date from" className={`fl-input${from ? ' is-on' : ''}`} said="Ship date from" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /><DateInput aria-label="Ship date to" className={`fl-input${to ? ' is-on' : ''}`} said="Ship date to" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></>, some, () => { setSlot(''); setFrom(''); setTo(''); })}
    <Kpis {...x.cards} items={[{ label: 'To ship', value: pcs(open), unit: unit(open), tone: 'blue', pick: 'open' }, { label: 'Shipped', value: sum(cards, (j) => j.left.sent), unit: `pcs of ${fmtNum(sum(cards, (j) => j.orderQty))}${over ? ` · ${fmtNum(over)} more than ordered` : ''}`, tone: 'green', pick: 'done' }, { label: 'Late for shipment', value: pcs(late), unit: unit(late), tone: late.length ? 'red' : 'green', pick: 'late' }, { label: 'Air shipment risk', value: pcs(air), unit: unit(air), tone: air.length ? 'red' : 'green', pick: 'air' },
      { label: 'Ship date passed', value: pcs(past), unit: unit(past), tone: past.length ? 'red' : 'green', pick: 'passed' }, { label: 'No sewing line', value: pcs(noLine), unit: unit(noLine), tone: noLine.length ? 'amber' : 'green', pick: 'line' }, { label: 'Average order', value: all?.avgQty || 0, unit: `pcs · SMV ${num1(all?.smv ?? null) || '–'} · CM $${num1(all?.cm ?? null) || '–'} a dozen`, tone: 'blue' }]} />
    <Card title="Present status">{statuses.length ? <div className="ps-tiles">{statuses.map((w) => { const l = byStatus.get(w)!, c = x.chart('status'); return <button key={w} type="button" className={`is-${nowTone(w) || 'none'}`} aria-pressed={c.picked === w} onClick={() => c.onPick(w)}><b>{label(w)}</b><strong>{fmtNum(l.length)}</strong><small>{fmtNum(sum(l, (j) => j.orderQty))} pcs</small></button>; })}</div> : <p>No job here</p>}</Card>
    <Card title={`${WHO.find(([k]) => k === who)![2]}${chosen ? `, ${chosen}` : ''}`} action={<><Tabs value={who} onChange={setWho} items={WHO.map(([k, name]) => [k, name])} /><Button type="button" onClick={() => setReport(true)}><Printer size={15} aria-hidden />Report</Button></>}><FloorTable who={who} rows={shownLines} {...(who === 'at' ? x.chart('at') : { picked: f.filter[who], onPick: (id: string) => f.setFilter({ ...f.filter, [who]: f.filter[who] === id ? '' : id }) })} /></Card>
    {report && <PlanningReport rows={x.rows(ordered)} first={who} today={today} ships={ships} period={chosen} chips={x.chips.map((c) => c.text)} onClose={() => setReport(false)} />}
    <JobTable {...x.table(ordered)} today={today} onRowClick={(j) => onJob(j.id)} />
  </div>;
}

/** One line a floor, buyer or merchandiser; a click leaves only its jobs. What nobody has written stands beside the figure, never as zero. */
function FloorTable({ who, rows, picked, onPick }: { who: Who; rows: FloorLine[]; picked: string; onPick: (id: string) => void }) {
  const { head, cells, total } = lineCells(rows);
  if (!rows.length) return <p>No job here</p>;
  return <div className="ap-scroll" data-no-export><table className="ap-tab fs-tab"><thead><tr><th>{WHO.find(([k]) => k === who)![1]}</th>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r) => <tr key={r.id} {...(r.id ? pressable(() => onPick(r.id)) : {})} aria-selected={!!r.id && picked === r.id}><td>{lineName(who, r.id)}</td>{cells(r).map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody><tfoot><tr><td>Total</td>{cells(total).map((c, i) => <td key={i}>{c}</td>)}</tr></tfoot></table></div>;
}
