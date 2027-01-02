'use client';
import { useState } from 'react';
import { CardBox } from './bar-card';
import { jobWithBuyer } from '../../lib/display';
import { fmtDate, fmtNum, fmtDay } from '../../lib/format';
import { Follow, delayName, lateAfter, lateBefore, Trial } from '../../lib/gantt';
import { ItemIcon } from '../ItemIcon';
import { Button } from '../ui';

const jobOf = (r: any) => jobWithBuyer(r.jobNo, r.buyerCode || r.buyer);

/** The strip of a running what-if: what it changes, and the way out. */
export function TrialBar({ trial, busy, onBack, onKeep, onDrop, onJob }: { trial: Trial; busy: boolean; onBack: () => void; onKeep: () => void; onDrop: () => void; onJob: (r: any) => void }) {
  const moved = [...trial.plans.values()].map((p) => ({ p, r: trial.saved.get(p.styleId) })).filter((x) => x.r), before = lateBefore(trial), after = lateAfter(trial);
  return <section className="gantt-trial" aria-label="What-if">
    <div className="gantt-trial-head">
      <strong>What-if</strong>
      <span>{moved.length ? `${moved.length} ${moved.length === 1 ? 'job changes' : 'jobs change'}` : 'No job moved'}</span>
      {!!moved.length && <span>Late for shipment: {before} now, <b className={after > before ? 'is-worse' : after < before ? 'is-better' : ''}>{after} in this plan</b></span>}
      <span className="spacer" />
      <Button size="sm" disabled={busy || !trial.changes.length} onClick={onBack}>Undo last</Button><Button size="sm" disabled={busy} onClick={onDrop}>Discard</Button><Button size="sm" variant="primary" disabled={busy || !trial.changes.length} onClick={onKeep}>Keep this plan</Button>
    </div>
    {!!moved.length && <div className="gantt-trial-jobs">{moved.map(({ p, r }) => <button key={p.styleId} type="button" onClick={() => onJob(r)}><strong>{jobOf(r)}</strong><span>{r.ganttPlan?.lineCode ? `${r.ganttPlan.lineCode}, ${fmtDate(r.ganttPlan.finishDate)}` : 'No line'}</span><span>to {p.ganttPlan.lineCode}, {fmtDate(p.ganttPlan.finishDate)}</span></button>)}</div>}
  </section>;
}

/** Jobs that still need a line. A card is dragged onto a line, or opened. */
export function Tray({ rows, drag, onOpen }: { rows: any[]; drag: (r: any) => object; onOpen: (r: any) => void }) {
  return <section className="gantt-tray" aria-label="Jobs without a line">
    <h3>No line yet <span>{rows.length}</span></h3>
    <div>{rows.map((r) => { const start = r.ganttPlan?.startDate || r.sewingStart; return <button key={r.styleId} type="button" {...drag(r)} onClick={() => onOpen(r)}><strong>{jobOf(r)}</strong><span>{fmtNum(r.orderQty)} pcs</span><span>{start ? `Sewing ${fmtDate(start)}` : 'No sewing date'}</span>{r.ganttPlan?.sheetPlace && <span>{r.ganttPlan.sheetPlace}</span>}</button>; })}</div>
  </section>;
}

/** What matters of the bar that was clicked; the rest under Details. */
const itemOf = (r: any) => (r.itemGroup && r.itemGroup !== 'Other' ? r.itemGroup : '');
/** The product on a bar: its picture, or a drawing of its item until a picture is uploaded. Nothing for an item nobody knows. */
export function BarPic({ row: r, size }: { row: any; size: number }) {
  if (!r.itemImageUrl && !itemOf(r)) return null;
  return <span className="gantt-bar-pic" aria-hidden="true" style={{ width: size, height: size }}>{r.itemImageUrl ? <img src={r.itemImageUrl} alt="" draggable={false} loading="lazy" /> : <ItemIcon item={itemOf(r)} size={size - 4} />}</span>;
}

export function BarCard({ row: r, box, machine, manpower, target, hours, missing, fixes, onClose, onChange }: { missing: string[]; fixes: React.ReactNode; row: any; box: DOMRect; machine: number; manpower: number; target: number; hours: number; onClose: () => void; onChange: () => void }) {
  const g = r.ganttPlan;
  const facts: [string, React.ReactNode][] = [['SMV', r.ieBulletin?.smv || g.smv], ['Target a day', target && fmtNum(target)], ['Manpower', manpower], ['Machines', machine], ['Hours', hours], ['Plan status', `${String(g.status || '').charAt(0)}${String(g.status || '').slice(1).toLowerCase()}${g.locked ? ', locked' : ''}`],
    ['T&A', r.taApproved === false && 'Not approved'], ['Before sewing', r.follow?.steps?.map((x: any) => `${x.label} ${fmtDate(x.end || x.start)}`).join(', ')], ['Line', g.sharePct ? `Shared, ${g.sharePct}%` : g.splitPlan?.length ? `${g.lineCode}, ${g.splitPlan.map((x: any) => `${x.lineCode} ${x.pct}%`).join(', ')}` : g.lineCode], ['Late because', delayName(g.delayReason)], ['Remark', g.remark || r.sectionData?.sewing?.remark]];
  const s = r.ready || {}, q = Math.max(1, Number(r.orderQty || 0)), pcs = (v: any) => (Number(v || 0) / q) * 100, steps: [string, number, string][] = [
    ...(s.fabricPct != null ? [['Fabric', s.fabricPct, `${s.fabricPct}%`] as [string, number, string]] : []), ...(s.trims?.items ? [['Trims', (s.trims.inHouse / s.trims.items) * 100, `${s.trims.inHouse} of ${s.trims.items}`] as [string, number, string]] : []),
    ...([['Cutting', s.cut], ['Print', s.print], ['Embroidery', s.emb], ['Input', s.input], ['Sewing', s.sewn]] as [string, any][]).filter(([, v]) => v != null).map(([k, v]) => [k, pcs(v), fmtNum(v)] as [string, number, string])];
  const late = r.ccd ? Math.round((Date.parse(String(g.finishDate).slice(0, 10)) - Date.parse(String(r.ccd).slice(0, 10))) / 864e5) : 0, [more, setMore] = useState(false);
  return <CardBox box={box} label={jobOf(r)} onClose={onClose} onChange={onChange}>
    <header className="has-pic is-side"><div className="gantt-card-pic">{r.itemImageUrl ? <img src={r.itemImageUrl} alt={r.itemDescription || r.styleNo} /> : <ItemIcon item={itemOf(r) || r.itemDescription || r.styleNo} size={96} />}</div><div><b>{jobOf(r)} · {r.styleNo}</b><span>{r.itemDescription}</span>{r.presentStatus && <strong>{r.presentStatus}</strong>}</div></header>
    <div className="gantt-card-steps">{steps.map(([k, v, t]) => <div key={k}><span>{k}</span><i><i style={{ width: `${Math.min(100, v)}%` }} data-tone={v >= 97 ? 'g' : v > 0 ? 'a' : 'r'} /></i><b>{t}</b></div>)}</div>
    <dl>{([['Quantity', `${fmtNum(r.orderQty)} pcs`], ['Sewing', `${fmtDate(g.startDate)} to ${fmtDate(g.finishDate)}`], ['Ship date', <>{fmtDate(r.ccd) || '–'}{late > 0 && <b className="is-late"> {late} {late === 1 ? 'day' : 'days'} late</b>}</>], ['Missing', missing.join(', ')]] as [string, React.ReactNode][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    {late > 0 && fixes}
    <div><Button type="button" size="sm" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Less' : 'Details'}</Button></div>
    {more && <dl>{facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
  </CardBox>;
}

/** Pieces the line has to sew on every working day of the plan. */
export function DayTargets({ days, dates }: { days: number[]; dates: Date[] }) {
  return <div className="gantt-days">{days.slice(0, 14).map((q, i) => <div key={i}><span>{fmtDay(dates[i])}</span><strong>{fmtNum(q)}</strong></div>)}{days.length > 14 && <div><span>then</span><strong>{days.length - 14} days</strong></div>}</div>;
}

/** Steps before sewing that move with the line plan. The approved T&A keeps its own dates. */
export function FollowTable({ follow }: { follow?: Follow | null }) {
  if (!follow?.steps.length) return null;
  const span = (a: string | null, b: string | null) => [a, b].filter(Boolean).map((x) => fmtDate(x)).join(' to ');
  return <div className="planner-popup-section"><h4>Dates before sewing</h4><div className="gantt-sub">The line plan starts {Math.abs(follow.days)} working {Math.abs(follow.days) === 1 ? 'day' : 'days'} {follow.days > 0 ? 'later' : 'earlier'} than the T&amp;A.</div>
    <div className="gantt-table"><table><thead><tr><th>Step</th><th>T&amp;A</th><th>Needed now</th></tr></thead><tbody>{follow.steps.map((s) => <tr key={s.key}><td>{s.label}</td><td>{span(s.taStart, s.taEnd)}</td><td><strong>{span(s.start, s.end)}</strong></td></tr>)}</tbody></table></div></div>;
}
