'use client';
/** The Planning Dashboard on paper: a summary, or the jobs, by floor, buyer or merchandiser. It takes the jobs that the dashboard shows. */
import React, { useMemo, useState } from 'react';
import { group } from '../../lib/cutting';
import { type FloorLine, floorLines, lineOfFloor, linesByName, NO_LINE, type StateRow } from '../../lib/floor-state';
import { fmtDate, fmtNum } from '../../lib/format';
import { TRIMS_NAME } from '../../lib/plan-dash';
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

const REPORTS = WHO.flatMap(([k, name]) => [[`sum-${k}`, `Summary by ${name.toLowerCase()}`], [`job-${k}`, `Job list by ${name.toLowerCase()}`]]).concat([['job', 'Job list']]).sort((a, b) => b[0].slice(0, 3).localeCompare(a[0].slice(0, 3)));
const blank = (v: number) => (v ? fmtNum(Math.round(v)) : '');
export function PlanningReport({ rows, first, period, chips, onClose }: { rows: StateRow[]; first: Who; period: string; chips: string[]; onClose: () => void }) {
  const [kind, setKind] = useState(`sum-${first}`), [shown] = useState(() => [...new Set([shownFilters(), ...chips])].filter(Boolean).join(' · ')), who = (kind.split('-')[1] || '') as Who | '', jobs = kind.startsWith('job');
  const table = useMemo((): PaperTable => {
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
  }, [rows, kind, jobs, who, period]);
  return <TablePrint table={table} shown={shown} remember="planning" apart={jobs && !!who} onClose={onClose}
    tools={<select aria-label="Report" value={kind} onChange={(e) => setKind(e.target.value)}>{REPORTS.map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select>} />;
}
