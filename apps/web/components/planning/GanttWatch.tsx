'use client';
import { useState } from 'react';
import { displayJobNo, floorText, jobWithBuyer } from '../../lib/display';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import { SidePanel, Tabs } from '../fabric/kit';
import { Button } from '../ui';

type Key = 'SHIP' | 'FABRIC' | 'PRINT' | 'EMB' | 'OUTPUT';
export type Reason = { key: Key; days?: number; text?: string; finish?: string };
export type Replan = { row: any; /** "NFL|Sewing-01" */ floor?: string; reasons: Reason[]; forecast: string | null; /** the next job of the line, whose material is here */ next: any };
export type Better = { row: any; lineId: string; line: string; floor: string; start: string; finish: string; beside: string; item: string };
export type Watch = { replan: Replan[]; better: Better[] };
export const betterKey = (b: Better) => `${b.row.styleId}>${b.floor}|${b.line}`;

const NAMES: [Key, string][] = [['SHIP', 'Shipment'], ['FABRIC', 'Fabric'], ['PRINT', 'Print'], ['EMB', 'Embroidery'], ['OUTPUT', 'Production']];
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`, floorOf = (f: string) => floorText(...(f.split('|') as [string, string])), jobOf = (r: any) => jobWithBuyer(r.jobNo, r.buyerCode || r.buyer);
const why = (r: Reason) => r.key === 'SHIP' ? `Shipment ${days(r.days!)} late` : r.key === 'OUTPUT' ? `Production ${r.text}${r.days ? `, ${days(r.days)} late` : `, ends ${fmtDay(r.finish!)}`}` : `${NAMES.find(([k]) => k === r.key)![1]} ${r.text}${r.days ? `, ${days(r.days)} late` : ''}`;

/** Jobs that need another plan: why, and the ways out of it. */
export function ReplanPanel({ list, can, fixes, onNext, onChange, onShow, onClose }: { list: Replan[]; can: boolean; fixes: (r: Replan) => React.ReactNode; onNext: (r: Replan) => void; onChange: (row: any) => void; onShow: (r: Replan) => void; onClose: () => void }) {
  const [picked, setTab] = useState<Key | 'ALL'>('ALL'), [open, setOpen] = useState(''), of = (k: Key) => list.filter((x) => x.reasons.some((r) => r.key === k)), tab = picked !== 'ALL' && of(picked).length ? picked : 'ALL', shown = tab === 'ALL' ? list : of(tab);
  return <SidePanel title="Replan" onClose={onClose}>
    <div className="fl-wide"><Tabs value={tab} onChange={setTab} items={[['ALL', 'All', list.length], ...NAMES.map(([k, name]) => [k, name, of(k).length] as [Key, string, number]).filter(([, , n]) => n)]} /></div>
    <div className="fl-wide gantt-watch">{shown.map((x) => { const r = x.row, on = open === r.styleId, late = x.reasons.some((y) => y.key === 'SHIP' || y.key === 'OUTPUT'); return <div key={r.styleId}>
      <button type="button" aria-expanded={on} onClick={() => setOpen(on ? '' : r.styleId)}><b>{jobOf(r)}</b><span>Line {r.ganttPlan.lineCode} · {fmtDay(r.ganttPlan.startDate)} to {fmtDay(r.ganttPlan.finishDate)}</span><span>Ship {fmtDate(r.ccd) || '–'}</span><em>{x.reasons.map((y) => <i key={y.key} data-tone={y.key === 'SHIP' || y.days ? 'r' : 'a'}>{why(y)}</i>)}</em></button>
      {on && <div className="gantt-watch-do">{can && late && r.ccd && fixes(x)}
        {can && x.next && <div className="gantt-fix"><button type="button" onClick={() => onNext(x)}><b>Sew {displayJobNo(x.next.jobNo)} first</b><span>{x.next.itemGroup}, {fmtNum(x.next.orderQty)} pcs, material ready</span></button></div>}
        <div><Button type="button" size="sm" onClick={() => onShow(x)}>Show on plan</Button>{can && <Button type="button" size="sm" onClick={() => onChange(r)}>Change</Button>}</div></div>}
    </div>; })}{!shown.length && <span>No job</span>}</div>
  </SidePanel>;
}

/** Free days beside the same item on another line. A click shows the move; nothing is saved yet. */
export function BetterPanel({ list, seen, can, onPick, onClose }: { list: Better[]; /** shown to this person before */ seen: Set<string>; can: boolean; onPick: (b: Better) => void; onClose: () => void }) {
  return <SidePanel title="Better line" onClose={onClose}>
    <div className="fl-wide gantt-fix">{list.map((b) => <button key={betterKey(b)} type="button" disabled={!can} onClick={() => onPick(b)}><b>{jobOf(b.row)}: line {b.row.ganttPlan.lineCode} to line {b.line}, {floorOf(b.floor)}{!seen.has(betterKey(b)) && <i className="gantt-new">New</i>}</b><span>{b.item}, beside {displayJobNo(b.beside)}</span><span>{fmtDay(b.start)} to {fmtDay(b.finish)} · Ship {fmtDate(b.row.ccd) || '–'}</span></button>)}{!list.length && <span>No better line now</span>}</div>
  </SidePanel>;
}
