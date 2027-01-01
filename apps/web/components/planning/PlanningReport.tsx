'use client';
/** The Planning Dashboard on paper: a summary, or the jobs, by floor, buyer or merchandiser. It takes the jobs that the dashboard shows. */
import React, { useMemo, useState } from 'react';
import { group, sum } from '../../lib/cutting';
import { demoOrders, demoWeeks } from '../../lib/demo-fill';
import { type FloorLine, floorLines, lineOfFloor, linesByName, NO_LINE, type StateRow } from '../../lib/floor-state';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import { factoryOf } from '../../lib/quality';
import { slotName } from '../../lib/ta';
import { monthText, weekOf, weekText } from '../../lib/week';
import type { GridColumn } from '../ui';
import { type Insight, type Line, linesBy, type Period, periodOf, TRIMS_NAME } from '../../lib/plan-dash';
import { shownFilters } from '../print/page-facts';
import { type PaperCell, type PaperTable, TablePrint } from '../print/TablePrint';
import { floorName } from './ApprovalDesk';
import { nowText } from './NowStatus';
import { jobText } from './parts';

export type Who = 'at' | 'buyer' | 'mr';
export const WHO: [Who, string, string][] = [['at', 'Floor', 'Floors'], ['buyer', 'Buyer', 'Buyers'], ['mr', 'Merchandiser', 'Merchandisers']];
export const whoOf = (who: Who) => (j: StateRow) => (who === 'at' ? j.at : who === 'buyer' ? j.buyer || '' : j.merchandiser || '');
export const floorText = (id: string) => (id === NO_LINE ? 'No line' : floorName(id));
export const lineName = (who: Who, id: string) => (who === 'at' ? floorText(id) : id || 'Not given');

const HEAD: [Exclude<keyof FloorLine, 'id' | 'noFabric' | 'noTrims'>, string][] = [['jobs', 'Jobs'], ['load', 'Load'], ['sent', 'Shipped'], ['short', 'Closed short'], ['balance', 'Balance'], ['pass', 'Ready for shipment'], ['ready', 'Ready for final insp.'], ['sew', 'Sewing balance'], ['cutting', 'Cutting balance'], ['print', 'Print balance'], ['emb', 'Emb balance'], ['fabric', 'Fabric balance, kg'], ['trims', 'Trims due, jobs']];
/** The columns, the figures of a line and the total. "Closed short" stands only where there is some. What nobody has written is named, never a zero. */
export function lineCells(rows: FloorLine[]) {
  const total = { ...lineOfFloor('', []) }; for (const r of rows) for (const k of Object.keys(total) as (keyof FloorLine)[]) if (k !== 'id') total[k] += r[k] as number;
  const keys = HEAD.filter(([k]) => k !== 'short' || total.short);
  const cells = (r: FloorLine) => keys.map(([k]) => { const none = k === 'fabric' ? r.noFabric : k === 'trims' ? r.noTrims : 0; return <React.Fragment key={k}>{r[k] ? fmtNum(Math.round(r[k])) : none ? '' : '–'}{none > 0 && <small>{fmtNum(none)} not updated</small>}</React.Fragment>; });
  return { head: keys.map(([, name]) => name), cells, total };
}

type By = Period | 'buyer' | 'mr' | 'factory' | 'floor';
const PERIODS: [Period, string][] = [['month', 'Month'], ['week', 'Week'], ['slot', 'Slot']], BY: [By, string][] = [...PERIODS, ['buyer', 'Buyer'], ['mr', 'Merchandiser'], ['factory', 'Factory'], ['floor', 'Floor']], isPeriod = (b: By): b is Period => b === 'month' || b === 'week' || b === 'slot';
const round = Math.round;
/** The Order Execution Summary: one line a month, week, slot, buyer, merchandiser, factory or floor. */
function summaryOf(by: By): GridColumn<Line>[] {
  const n = (key: keyof Line, header: string, width = 92, o: Partial<GridColumn<Line>> = {}): GridColumn<Line> => ({ key, header, width, numeric: true, total: true, value: (r) => (r[key] as number) || null, render: (r) => (r[key] ? fmtNum(round(r[key] as number)) : ''), ...o });
  const mean = (key: 'smv' | 'cm' | 'lead' | 'avgQty', header: string, digits: number): GridColumn<Line> => ({ key, header, width: 88, numeric: true, value: (r) => r[key], render: (r) => (r[key] === null ? '' : fmtNum(r[key]!, digits)) });
  const name = (r: Line) => (!r.id ? (isPeriod(by) ? 'No date' : by === 'floor' ? 'No line' : 'Not given') : by === 'month' ? monthText(r.id) : by === 'week' ? weekText(r.id) : by === 'slot' ? slotName(r.id) : r.id);
  return [{ key: 'id', header: BY.find(([k]) => k === by)![1], width: by === 'week' ? 190 : 140, value: name, order: (r) => (isPeriod(by) ? r.id || '9' : name(r)) }, n('jobs', 'Jobs', 70), n('pcs', 'Order'), n('onLine', 'On a line'), n('cut', 'Cut'), n('sewn', 'Sewn'), n('packed', 'Packed'), n('shipped', 'Shipped'), n('left', 'To ship'),
    { key: 'pct', header: 'Shipped, %', width: 88, numeric: true, value: (r) => (r.pcs ? round((r.shipped / r.pcs) * 100) : null), totalOf: (l) => { const q = sum(l, (r) => r.pcs); return q ? `${round((sum(l, (r) => r.shipped) / q) * 100)}` : ''; } }, n('late', 'Late jobs', 84, { render: (r) => (r.late ? <span className="mj-bad">{fmtNum(r.late)}</span> : '') }), mean('avgQty', 'Average order', 0), mean('smv', 'SMV', 1), mean('cm', 'CM, $/dz', 1), mean('lead', 'Lead time, days', 0)];
}
const keyOf = (by: By) => (j: StateRow) => (by === 'buyer' ? j.buyer : by === 'mr' ? j.merchandiser || '' : by === 'factory' ? factoryOf(j) : by === 'floor' ? j.floor || '' : periodOf(by, j.ccd) === 'none' ? '' : periodOf(by, j.ccd));
/** Ordered by month, this year and last; shipped by week, sea and air. */
function ordersOf(rows: StateRow[], today: string): PaperTable {
  const year = today.slice(0, 4), got = rows.filter((j) => j.orderedOn), of = (y: string, m: string) => sum(got.filter((j) => j.orderedOn!.startsWith(`${y}-${m}`)), (j) => j.orderQty), last = String(+year - 1);
  const l = demoOrders(Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((m) => ({ m, now: of(year, m), last: of(last, m) })), today.slice(5, 7)), n = (v: number): PaperCell => ({ t: v ? fmtNum(v) : '', n: true });
  return { title: 'Orders received by month, pcs', head: [[{ t: 'Month' }, { t: last }, { t: year }]], parts: [{ rows: l.map((x) => [{ t: fmtDay(`${year}-${x.m}-01`).slice(-3) }, n(x.last), n(x.now)]) }], foot: [[{ t: 'Total' }, n(sum(l, (x) => x.last)), n(sum(l, (x) => x.now))]] };
}
function shippedOf(rows: StateRow[], ships: Insight['ships']): PaperTable {
  const mine = new Set(rows.map((j) => j.id)), l = demoWeeks([...group(ships.filter((s) => mine.has(s.id)), (s) => weekOf(s.date))].sort((a, b) => a[0].localeCompare(b[0])).map(([w, x]) => ({ w, sea: sum(x.filter((s) => !/AIR/.test(s.mode)), (s) => s.qty), air: sum(x.filter((s) => /AIR/.test(s.mode)), (s) => s.qty) }))), n = (v: number): PaperCell => ({ t: v ? fmtNum(v) : '', n: true });
  return { title: 'Shipped by week, pcs', head: [[{ t: 'Week' }, { t: 'Sea' }, { t: 'Air' }, { t: 'Total' }]], parts: [{ rows: l.map((x) => [{ t: weekText(x.w) }, n(x.sea), n(x.air), n(x.sea + x.air)]) }], foot: [[{ t: 'Total' }, n(sum(l, (x) => x.sea)), n(sum(l, (x) => x.air)), n(sum(l, (x) => x.sea + x.air))]] };
}
function executionOf(rows: StateRow[], by: By, today: string): PaperTable {
  const cols = summaryOf(by), lines = linesBy(rows, keyOf(by), today).sort((a, b) => (isPeriod(by) ? (a.id || '9').localeCompare(b.id || '9') : b.pcs - a.pcs)), all = linesBy(rows, () => 'all', today)[0];
  const row = (r: Line, name?: string) => cols.map((c, i): PaperCell => (i ? { t: c.render ? c.render(r) : String(c.value!(r) ?? ''), n: true } : { t: name ?? String(c.value!(r) ?? '') }));
  return { title: `Order Execution Summary by ${BY.find(([k]) => k === by)![1].toLowerCase()}`, head: [cols.map((c) => ({ t: c.header }))], parts: [{ rows: lines.map((r) => row(r)) }], foot: all ? [row(all, 'Total')] : undefined };
}

const REPORTS = WHO.flatMap(([k, name]) => [[`sum-${k}`, `Summary by ${name.toLowerCase()}`], [`job-${k}`, `Job list by ${name.toLowerCase()}`]]).concat([['job', 'Job list']]).sort((a, b) => b[0].slice(0, 3).localeCompare(a[0].slice(0, 3))).concat(BY.map(([k, name]) => [`exe-${k}`, `Order Execution Summary by ${name.toLowerCase()}`]), [['ord', 'Orders received by month'], ['shp', 'Shipped by week']]);
const blank = (v: number) => (v ? fmtNum(Math.round(v)) : '');
export function PlanningReport({ rows, first, today, ships, period, chips, onClose }: { rows: StateRow[]; first: Who; today: string; ships: Insight['ships']; period: string; chips: string[]; onClose: () => void }) {
  const [kind, setKind] = useState(`sum-${first}`), [shown] = useState(() => [...new Set([shownFilters(), ...chips])].filter(Boolean).join(' · ')), who = (kind.startsWith('exe') ? '' : kind.split('-')[1] || '') as Who | '', jobs = kind.startsWith('job');
  const table = useMemo((): PaperTable => {
    const one = kind === 'ord' ? ordersOf(rows, today) : kind === 'shp' ? shippedOf(rows, ships) : kind.startsWith('exe') ? executionOf(rows, kind.split('-')[1] as By, today) : null;
    if (one) return { ...one, title: `${one.title}${period ? `, ${period}` : ''}` };
    const title = `${REPORTS.find(([k]) => k === kind)![1]}${period ? `, ${period}` : ''}`, texts = (l: React.ReactNode[]): PaperCell[] => l.map((t) => ({ t, n: true }));
    if (!jobs) {
      const lines = who === 'at' ? floorLines(rows) : linesByName(rows, whoOf(who as Who)), { head, cells, total } = lineCells(lines);
      return { title, head: [[{ t: WHO.find(([k]) => k === who)![1] }, ...head.map((t) => ({ t }))]], parts: [{ rows: lines.map((r) => [{ t: lineName(who as Who, r.id) }, ...texts(cells(r))]) }], foot: [[{ t: 'Total' }, ...texts(cells(total))]] };
    }
    const own = [['Buyer', (j: StateRow) => j.buyer], ['Merchandiser', (j: StateRow) => j.merchandiser || ''], ['Job', jobText], ['Style', (j: StateRow) => j.styleNo], ['Present Status', nowText], ['Ship date', (j: StateRow) => fmtDate(j.ccd)], ['Floor', (j: StateRow) => floorText(j.at)], ['Line', (j: StateRow) => j.lineName || '']] as [string, (j: StateRow) => string][];
    const figures = HEAD.filter(([k]) => k !== 'jobs' && k !== 'trims' && k !== 'fabric' && (k !== 'short' || rows.some((j) => j.left.short))), of = (j: StateRow, k: string) => (k === 'load' ? j.orderQty : (j.left as unknown as Record<string, number>)[k]);
    const rowOf = (j: StateRow): PaperCell[] => [...own.map(([, v]) => ({ t: v(j) })), ...texts([...figures.map(([k]) => blank(of(j, k))), j.left.fabric === null ? 'Not updated' : blank(j.left.fabric)]), { t: j.shipped ? '' : TRIMS_NAME[j.trimsNow] }];
    const sums = (name: string, l: StateRow[]): PaperCell[] => { const r = lineOfFloor('', l); return [{ t: `${name}, ${fmtNum(l.length)} ${l.length === 1 ? 'job' : 'jobs'}`, cols: own.length }, ...texts([...figures.map(([k]) => blank(r[k])), blank(r.fabric)]), { t: r.trims ? `${fmtNum(r.trims)} due` : '' }]; };
    const lines = who ? (who === 'at' ? floorLines(rows) : linesByName(rows, whoOf(who))) : [], by = who ? group(rows, whoOf(who)) : null;
    return {
      title, head: [[...own.map(([t]) => ({ t })), ...figures.map(([, t]) => ({ t })), { t: 'Fabric balance, kg' }, { t: 'Trims' }]],
      parts: who ? lines.map((r) => { const l = by!.get(r.id)!; return { name: lineName(who, r.id), rows: l.map(rowOf), foot: sums('Total', l) }; }) : [{ rows: rows.map(rowOf) }], foot: [sums(who ? 'All' : 'Total', rows)],
    };
  }, [rows, kind, jobs, who, period, today, ships]);
  return <TablePrint table={table} shown={shown} remember="planning" apart={jobs && !!who} onClose={onClose}
    tools={<select aria-label="Report" value={kind} onChange={(e) => setKind(e.target.value)}>{REPORTS.map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select>} />;
}
