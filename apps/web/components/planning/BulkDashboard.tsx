'use client';
import { useScreenState } from '../../lib/screens';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import { api } from '../../lib/api';
import { group, sum } from '../../lib/cutting';
import { byLine, type FloorLine, floorLines, isOpenIn, linesByName, sectionCards, SECTIONS, stateRows, type StateRow, statusOrder } from '../../lib/floor-state';
import { fmtDate, fmtNum } from '../../lib/format';
import type { GoodsPo } from '../../lib/goods';
import { nowTone } from '../../lib/job-status';
import { label } from '../../lib/labels';
import { airRisk, Insight, joinRows, linesBy, Money, periodOf, TRIMS_NAME, TrimsState } from '../../lib/plan-dash';
import { passed, PlanData, slotTitle, toShip } from '../../lib/planning';
import type { Quick } from '../../lib/quick';
import { filterQuality, QualityFilter } from '../../lib/quality';
import { slotName } from '../../lib/ta';
import { monthText, weekName } from '../../lib/week';
import { LoadError, Tabs } from '../fabric/kit';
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
  const quick: Quick<StateRow>[] = [
    ...SECTIONS.map(({ key, name }) => ({ key, label: `${name} balance`, tone: 'blue' as const, card: true, test: isOpenIn(key) })),
    { key: 'trims', label: 'Trims due', tone: 'red', card: true, test: (j) => j.left.trims === false }, { key: 'passed', label: 'Reschedule', tone: 'red', card: true, test: (j) => passed(j, today) },
    { key: 'air', label: 'Air risk', tone: 'red', card: true, test: (j) => airRisk(j, today) }, { key: 'line', label: 'No line', tone: 'amber', card: true, test: (j) => !j.shipped && !passed(j, today) && !j.lineName },
  ], x = useCross<StateRow>(quick, { status: { of: (j) => j.status, name: label }, at: { of: (j) => j.at, name: floorText } });
  const picked = x.cards.picked, seen = (skip = '', cross = '') => x.rows(cut(skip), cross);

  const cards = seen('', 'cards'), open = cards.filter((j) => !j.shipped), past = open.filter((j) => passed(j, today)), air = open.filter((j) => airRisk(j, today)), noLine = open.filter((j) => !passed(j, today) && !j.lineName), due = open.filter((j) => j.left.trims === false).length, noTrims = open.filter((j) => j.left.trims === null).length, all = linesBy(cards, () => 'all', today)[0], over = sum(cards, (j) => j.left.over), pcs = (l: StateRow[]) => fmtNum(sum(l, toShip));
  const slots = useMemo(() => [...new Set(jobs.flatMap((j) => (j.ccd ? [periodOf('slot', j.ccd)] : [])))].sort(), [jobs]);
  const shownLines = who === 'at' ? floorLines(seen('', 'at')) : linesByName(seen(who), whoOf(who)), byStatus = group(seen('', 'status'), (j) => j.status), statuses = statusOrder(seen('', 'status'));
  const rows = cut(), ordered = useMemo(() => (picked === 'passed' ? [...rows].sort((a, b) => (a.ccd || '').localeCompare(b.ccd || '')) : byLine(rows)), [rows, picked]);
  const list = useRef<HTMLDivElement>(null), tile = { picked, onPick: (key: string) => { x.cards.onPick(key); if (key !== picked) list.current?.scrollIntoView({ block: 'start' }); } }, cardName = quick.find((q) => q.key === picked)?.label;
  const some = !!(slot || from || to), chosen = slot ? slotName(slot) : f.filter.week ? weekName(f.filter.week) : f.filter.month ? monthText(f.filter.month) : '';
  const on = [chosen, from && `From ${fmtDate(from)}`, to && `To ${fmtDate(to)}`, f.filter.factory, f.filter.floor.replace(/^.* · /, ''), f.filter.line.split('|').pop(), f.filter.buyer, f.filter.mr, f.filter.q, ...x.chips.map((c) => c.text)].filter(Boolean);
  return <div className="fl-page pd">
    {f.bar(<><FilterSelect aria-label="Shipment slot" title={slot ? slotTitle(slot) : undefined} value={slot} onChange={(e) => setSlot(e.target.value)}><option value="">All slots</option>{slots.map((s) => <option key={s} value={s}>{slotName(s)}</option>)}</FilterSelect>
      <DateInput aria-label="Ship date from" className={`fl-input${from ? ' is-on' : ''}`} said="Ship date from" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /><DateInput aria-label="Ship date to" className={`fl-input${to ? ' is-on' : ''}`} said="Ship date to" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></>, some, () => { setSlot(''); setFrom(''); setTo(''); })}
    <p className="pd-on" aria-live="polite"><b>{on.join(' · ') || 'All jobs'}</b> {fmtNum(cards.length)} jobs</p>
    <div className="pd-cards">
      {sectionCards(cards).map((c) => <Tile key={c.key} {...tile} pick={c.key} name={c.name} value={c.done} unit={c.kg ? 'kg' : 'pcs'} tone={c.left >= 0.5 ? 'blue' : 'green'} share={c.need ? c.done / c.need : 0} rows={[['Req', c.need], ['Bal', c.left, true], ['Jobs', c.jobs], ...(c.none ? [['No data', c.none] as Row] : []), ...(c.key === 'ship' && over ? [['Over', over] as Row] : [])]} />)}
    </div>
    <div className="pd-cards is-few">
      <Tile {...tile} pick="trims" name="Trims Due" value={due} unit="jobs" tone={due ? 'red' : 'green'} rows={[['OK', open.length - due - noTrims], ['No data', noTrims]]} />
      <Tile {...tile} pick="passed" name="Reschedule" value={past.length} unit="jobs" tone={past.length ? 'red' : 'green'} rows={[['Bal', `${pcs(past)} pcs`]]} />
      <Tile {...tile} pick="air" name="Air Risk" value={air.length} unit="jobs" tone={air.length ? 'red' : 'green'} rows={[['Bal', `${pcs(air)} pcs`]]} />
      <Tile {...tile} pick="line" name="No Line" value={noLine.length} unit="jobs" tone={noLine.length ? 'amber' : 'green'} rows={[['Bal', `${pcs(noLine)} pcs`]]} />
      <Tile name="Avg Order" value={all?.avgQty || 0} unit="pcs" tone="blue" rows={[['SMV', num1(all?.smv ?? null) || '–'], ['CM/dz', all?.cm ? `$${num1(all.cm)}` : '–']]} />
    </div>
    <Card title="Present status">{statuses.length ? <div className="ps-tiles">{statuses.map((w) => { const l = byStatus.get(w)!, c = x.chart('status'); return <button key={w} type="button" className={`is-${nowTone(w) || 'none'}`} aria-pressed={c.picked === w} onClick={() => c.onPick(w)}><b>{label(w)}</b><strong>{fmtNum(l.length)}</strong><small>{fmtNum(sum(l, (j) => j.orderQty))} pcs</small></button>; })}</div> : <p>No job here</p>}</Card>
    <Card title={`${WHO.find(([k]) => k === who)![2]}${chosen ? `, ${chosen}` : ''}`} action={<><Tabs value={who} onChange={setWho} items={WHO.map(([k, name]) => [k, name])} /><Button type="button" onClick={() => setReport(true)}><Printer size={15} aria-hidden />Report</Button></>}><FloorTable who={who} rows={shownLines} {...(who === 'at' ? x.chart('at') : { picked: f.filter[who], onPick: (id: string) => f.setFilter({ ...f.filter, [who]: f.filter[who] === id ? '' : id }) })} /></Card>
    {report && <PlanningReport rows={x.rows(ordered)} first={who} today={today} ships={ships} period={chosen} chips={x.chips.map((c) => c.text)} onClose={() => setReport(false)} />}
    <div ref={list} className="pd-list"><JobTable {...x.table(ordered)} {...(cardName ? { chips: [{ text: cardName, onClear: () => x.cards.onPick(picked) }, ...x.chips] } : {})} list={picked} today={today} onRowClick={(j) => onJob(j.id)} /></div>
  </div>;
}

type Row = [name: string, value: number | string, left?: boolean];
/** A card: its name and unit, one large figure, and the small ones below it. A click lists what is left. */
function Tile({ name, value, unit, tone, share, rows, pick, picked, onPick }: { name: string; value: number; unit: string; tone: 'blue' | 'green' | 'red' | 'amber'; share?: number; rows: Row[]; pick?: string; picked?: string; onPick?: (key: string) => void }) {
  const look = `fl-kpi fl-${tone} pd-tile`, body = <><span>{name}<em>{unit}</em></span><strong>{fmtNum(round(value))}</strong>{share !== undefined && <i className="pd-bar"><i style={{ width: `${Math.floor(Math.min(1, share) * 100)}%` }} /></i>}<span className="pd-rows">{rows.map(([k, v, left]) => <span key={k}>{k}<b className={left && Number(v) >= 0.5 ? 'is-left' : undefined}>{typeof v === 'number' ? fmtNum(round(v)) : v}</b></span>)}</span></>;
  return pick && onPick ? <button type="button" aria-pressed={picked === pick} className={`${look}${picked && picked !== pick ? ' is-pale' : ''}`} onClick={() => onPick(pick)}>{body}</button> : <div className={look}>{body}</div>;
}

/** One line a floor, buyer or merchandiser; a click leaves only its jobs. What nobody has written stands beside the figure, never as zero. */
function FloorTable({ who, rows, picked, onPick }: { who: Who; rows: FloorLine[]; picked: string; onPick: (id: string) => void }) {
  const { head, cells, total } = lineCells(rows);
  if (!rows.length) return <p>No job here</p>;
  return <div className="ap-scroll" data-no-export><table className="ap-tab fs-tab"><thead><tr><th>{WHO.find(([k]) => k === who)![1]}</th>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r) => <tr key={r.id} {...(r.id ? pressable(() => onPick(r.id)) : {})} aria-selected={!!r.id && picked === r.id}><td>{lineName(who, r.id)}</td>{cells(r).map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody><tfoot><tr><td>Total</td>{cells(total).map((c, i) => <td key={i}>{c}</td>)}</tr></tfoot></table></div>;
}
