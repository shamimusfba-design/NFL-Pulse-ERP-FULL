'use client';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo, jobWithBuyer } from '../../lib/display';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import { isOff } from '../../lib/gantt';
import { isWeek, weekEnd, weekName, weekOf } from '../../lib/week';
import { Facts, Field, SidePanel, Tabs, Text } from '../fabric/kit';
import { Alert, Button, Skeleton } from '../ui';
import { floorText, LineRating, RatedLine } from './LineRating';

const jobOf = (r: any) => jobWithBuyer(r.jobNo, r.buyerCode || r.buyer), day = (v: any) => String(v || '').slice(0, 10), plus = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
export type Put = (styleId: string, change: Record<string, unknown>) => Promise<void>;
export const toLine = (l: RatedLine) => ({ lineId: l.lineId, lineCode: l.line, factoryCode: l.factory, startDate: l.start, status: 'REVIEWED' });

/** What a change of the plan does to the other jobs of the line, before it is saved. */
export function useTrial(change: { styleId: string; [k: string]: unknown } | null, before: any[] = []) {
  const [state, setState] = useState<{ plans?: any[]; error?: string }>({}), key = JSON.stringify([change, before]);
  useEffect(() => { if (!change) return; let live = true; setState({}); const t = setTimeout(() => api('/planning/gantt/what-if', { method: 'POST', body: JSON.stringify({ changes: [...before, change] }) }).then((r) => live && setState({ plans: r.plans })).catch((e) => live && setState({ error: e.message })), 120); return () => { live = false; clearTimeout(t); }; }, [key]);
  return state;
}
/** The jobs a change moves: from, to, and against the ship date. */
export function Moved({ plans, rows, skip }: { plans: any[]; rows: Map<string, any>; skip?: string }) {
  const list = plans.filter((p) => p.styleId !== skip).map((p) => ({ p, r: rows.get(p.styleId) })).filter((x) => x.r);
  if (!list.length) return null;
  return <div className="gantt-table"><table><thead><tr><th>Buyer</th><th>Job</th><th>Now</th><th>After</th><th>Ship date</th></tr></thead><tbody>{list.map(({ p, r }) => { const late = r.ccd && day(p.ganttPlan.finishDate) > day(r.ccd); return <tr key={p.styleId}><td>{r.buyerCode || r.buyer}</td><td>{displayJobNo(r.jobNo)}</td><td>{fmtDay(day(r.ganttPlan.startDate))} to {fmtDay(day(r.ganttPlan.finishDate))}</td><td>{fmtDay(day(p.ganttPlan.startDate))} to {fmtDay(day(p.ganttPlan.finishDate))}</td><td className={late ? 'is-late' : ''}>{fmtDate(r.ccd) || '—'}{late && ' missed'}</td></tr>; })}</tbody></table></div>;
}

/** Two jobs with the same days on one line: both, and the ways out. */
export function ClashPanel({ line, pairs, rows, busy, onPut, onClose }: { line: string; pairs: [any, any][]; rows: Map<string, any>; busy: boolean; onPut: Put; onClose: () => void }) {
  const [at, setAt] = useState(0), [a, b] = pairs[Math.min(at, pairs.length - 1)], [how, setHow] = useState<'AFTER' | 'LINE' | 'SHARE'>('AFTER'), [picked, setPicked] = useState<RatedLine | null>(null), started = Number(b.ganttPlan.actualQty || 0) > 0 && !Number(a.ganttPlan.actualQty || 0), [first, second] = started ? [b, a] : [a, b];
  const change: any = how === 'AFTER' ? { startDate: plus(day(first.ganttPlan.finishDate), 1), keepWorkingDays: true, onOverlap: 'PUSH', status: 'REVIEWED' } : how === 'SHARE' ? { keepWorkingDays: true, onOverlap: 'ALLOW', status: 'REVIEWED' } : picked && { ...toLine(picked), onOverlap: 'PUSH' };
  const trial = useTrial(change && { styleId: second.styleId, ...change });
  return <SidePanel title={`Line ${line}: 2 jobs, same dates`} onClose={onClose} disabled={busy || !change || !trial.plans} saveLabel={how === 'SHARE' ? 'Share the line' : 'Move job'} onSave={change ? async () => { await onPut(second.styleId, change); onClose(); } : undefined}>
    {pairs.length > 1 && <div className="fl-wide"><Tabs value={String(at)} onChange={(v) => { setAt(Number(v)); setPicked(null); }} items={pairs.map((p, i) => [String(i), `${displayJobNo(p[0].jobNo)} + ${displayJobNo(p[1].jobNo)}`] as [string, string])} /></div>}
    <div className="fl-wide gantt-pair">{[first, second].map((r) => <div key={r.styleId}><b>{jobOf(r)}</b><span>{r.styleNo} · {r.itemDescription}</span><span>{fmtNum(r.orderQty)} pcs · {fmtDate(r.ganttPlan.startDate)} to {fmtDate(r.ganttPlan.finishDate)}</span><span>Ship {fmtDate(r.ccd) || '—'}</span></div>)}</div>
    <div className="fl-wide"><Tabs value={how} onChange={(v) => { setHow(v); setPicked(null); }} items={[['AFTER', `${displayJobNo(second.jobNo)} after ${displayJobNo(first.jobNo)}`], ['LINE', 'Other line'], ['SHARE', 'Share 50% / 50%']]} /></div>
    {how === 'LINE' && <div className="fl-wide"><LineRating key={second.styleId} styleId={second.styleId} start={day(second.ganttPlan.startDate)} picked={picked?.key} onPick={setPicked} /></div>}
    {change && <div className="fl-wide">{trial.error ? <Alert tone="danger">{trial.error}</Alert> : trial.plans ? <Moved plans={trial.plans} rows={rows} /> : <Skeleton height={60} />}</div>}
  </SidePanel>;
}

/** Pieces of every shipment week on the open floor, against what its lines sew in a week. */
export function WeekLoad({ rows, perDay, closed, from, onWeek }: { rows: any[]; perDay: number; closed: Set<string>; from: string; onWeek: (w: string) => void }) {
  const weeks = useMemo(() => { const m = new Map<string, { qty: number; jobs: number }>(); for (const r of rows) { const w = weekOf(r.ccd), left = Math.max(0, Number(r.orderQty || 0) - Number(r.ganttPlan?.actualQty || 0)); if (!isWeek(w) || weekEnd(w) < from || !left) continue; const x = m.get(w) || { qty: 0, jobs: 0 }; x.qty += left; x.jobs++; m.set(w, x); } return [...m].sort((a, b) => a[0].localeCompare(b[0])).slice(0, 12); }, [rows, from]);
  if (!weeks.length || !perDay) return null;
  return <div className="gantt-weeks" role="group" aria-label="Shipment weeks">{weeks.map(([w, x]) => { let days = 0; for (let d = w; d <= weekEnd(w); d = plus(d, 1)) if (!isOff(d, closed)) days++; const cap = perDay * Math.max(1, days), pct = Math.round((x.qty / cap) * 100), tone = pct > 100 ? 'r' : pct > 85 ? 'a' : 'g'; return <button key={w} type="button" data-tone={tone} title={`${fmtNum(x.qty)} pcs to sew · ${x.jobs} jobs · floor ${fmtNum(Math.round(cap))} a week`} onClick={() => onWeek(w)}><b>{weekName(w)}</b><span>{fmtNum(x.qty)} pcs</span><i><i style={{ width: `${Math.min(100, pct)}%` }} /></i><em>{pct}%</em></button>; })}</div>;
}
/** One shipment week of a floor: its jobs, the latest first, and lines on other floors for them. */
export function WeekPanel({ week, floor, rows, busy, onPut, onClose }: { week: string; floor: string; rows: any[]; busy: boolean; onPut: Put; onClose: () => void }) {
  const list = rows.filter((r) => weekOf(r.ccd) === week && Number(r.orderQty) > Number(r.ganttPlan?.actualQty || 0)).sort((a, b) => String(b.ganttPlan.finishDate).localeCompare(String(a.ganttPlan.finishDate))), [open, setOpen] = useState(''), [picked, setPicked] = useState<RatedLine | null>(null), [f, , name] = floor.split('|');
  const change = picked && { ...toLine(picked), onOverlap: 'PUSH' }, trial = useTrial(change && { styleId: open, ...change }), byId = useMemo(() => new Map(rows.map((r) => [r.styleId, r])), [rows]);
  return <SidePanel title={`Shipment ${weekName(week)}`} onClose={onClose} disabled={busy || !change || !trial.plans} saveLabel="Move job" onSave={open ? async () => { await onPut(open, change!); setOpen(''); setPicked(null); } : undefined}>
    <div className="fl-wide gantt-weekjobs"><div className="is-head"><span>Job</span><span>Pieces</span><span>Line</span><span>Sewing ends</span></div>{list.map((r) => { const late = r.ccd && day(r.ganttPlan.finishDate) > day(r.ccd); return <div key={r.styleId}><button type="button" aria-expanded={open === r.styleId} onClick={() => { setOpen(open === r.styleId ? '' : r.styleId); setPicked(null); }}><b>{jobOf(r)}</b><span>{fmtNum(r.orderQty)} pcs</span><span>Line {r.ganttPlan.lineCode}</span><span className={late ? 'is-late' : ''}>{fmtDate(r.ganttPlan.finishDate)}</span></button>
      {open === r.styleId && <><LineRating styleId={r.styleId} start={day(r.ganttPlan.startDate)} skipFloor={floor === 'ALL' ? undefined : `${f}|${name}`} picked={picked?.key} onPick={setPicked} />{picked && (trial.error ? <Alert tone="danger">{trial.error}</Alert> : trial.plans ? <Moved plans={trial.plans} rows={byId} /> : <Skeleton height={60} />)}</>}</div>; })}</div>
  </SidePanel>;
}

/** A bar that was dropped: what it does, and what to do when the line is busy. */
export function DropPanel({ row, line, start, change, before, rows, busy, hours, onHours, error, over, beside, onSave, onOther, onClose }: { row: any; /** the jobs before and after it on the line */ beside: string; /** the job needs more than the line has */ over?: string; line: string; start: string; change: Record<string, unknown>; before: any[]; rows: Map<string, any>; busy: boolean; hours: number; onHours: (h: number) => void; error: string; onSave: (how?: 'PUSH' | 'ALLOW') => void; onOther: (l: RatedLine) => void; onClose: () => void }) {
  const push = useTrial({ styleId: row.styleId, ...change, onOverlap: 'PUSH' }, before), [other, setOther] = useState(false), me = push.plans?.find((p) => p.styleId === row.styleId)?.ganttPlan, moved = (push.plans || []).filter((p) => p.styleId !== row.styleId && !before.some((b) => b.styleId === p.styleId)), late = me && row.ccd && day(me.finishDate) > day(row.ccd), blocked = push.error && /already running|is locked|also sews/.test(push.error), full = !!push.error && /the floor can run/.test(push.error);
  return <div className="gantt-move-preview" role="dialog" aria-label="Move job">
    <div className="gantt-drop"><h3>{jobOf(row)} to line {line}</h3><span>{fmtDate(me?.startDate || start)}{me && ` to ${fmtDate(me.finishDate)}`}</span><span className={late ? 'is-late' : ''}>Ship {fmtDate(row.ccd) || '—'}{late && ', missed'}</span>{beside && <span>{beside}</span>}{Number(change.overtimeHours) > 0 && <span>+{Number(change.overtimeHours)} OT</span>}<label>Hours <select aria-label="Working hours" value={hours} onChange={(e) => onHours(Number(e.target.value))}>{[...new Set([8, 9, 10, 11, 12, 13, 16, hours])].sort((a, b) => a - b).map((h) => <option key={h}>{h}</option>)}</select></label></div>
    {(moved.length > 0 || blocked) && <Alert tone="warn">{blocked ? push.error : `Line ${line} is busy on these days. ${moved.length === 1 ? '1 job moves' : `${moved.length} jobs move`} behind this one.`}</Alert>}
    {over && !full && <Alert tone="warn">{over}</Alert>}
    {push.error && !blocked && <Alert tone="danger">{push.error}</Alert>}{error && <Alert tone="danger">{error}</Alert>}
    {push.plans ? <Moved plans={moved} rows={rows} /> : !push.error && <Skeleton height={40} />}
    {(other || full) && <LineRating styleId={row.styleId} start={start} disabled={busy} onPick={onOther} />}
    <div className="gantt-drawer-actions"><Button onClick={onClose}>Cancel</Button><Button aria-pressed={other} onClick={() => setOther(!other)}>Best lines</Button>{(moved.length > 0 || blocked) && <Button disabled={busy} onClick={() => onSave('ALLOW')}>Share 50% / 50%</Button>}<Button variant="primary" disabled={busy || !push.plans} onClick={() => onSave(moved.length ? 'PUSH' : undefined)}>{moved.length ? `Move ${moved.length} ${moved.length === 1 ? 'job' : 'jobs'} behind it` : 'Save'}</Button></div>
  </div>;
}

const weekday = (d: string) => new Date(d).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
/** A Sunday or holiday worked by one floor or the whole factory, or closed again. */
export function DayPanel({ dates, name, floor, work, hours, onSaved, onClose }: { hours?: number; dates: string[]; name?: string; /** "NFL|Sewing-01"; none: all floors are shown */ floor?: string; work?: 'GENERAL' | 'OT' | 'OFF'; onSaved: (moved: number) => void; onClose: () => void }) {
  const [where, setWhere] = useState(floor ? 'FLOOR' : 'ALL'), [how, setHow] = useState<string>(work && work !== 'OFF' ? work : 'OFF'), [h, setH] = useState(String(hours || 8));
  return <SidePanel title={dates.length === 1 ? `${weekday(dates[0])}, ${fmtDate(dates[0])}` : `${dates.length} Sundays`} onClose={onClose} disabled={how !== 'OFF' && !(Number(h) >= 1 && Number(h) <= 24)} onSave={async () => { const r = await api('/planning/days', { method: 'POST', body: JSON.stringify({ dates, work: how, ...(how === 'OFF' ? {} : { hours: Number(h) }), ...(where === 'FLOOR' ? { floor } : {}) }) }); onSaved(r.moved); }}>
    {name && <p className="fl-wide">{name}</p>}{dates.length > 1 && <p className="fl-wide">{dates.map((d) => fmtDate(d)).join(', ')}</p>}
    {floor && <div className="fl-wide"><Tabs value={where} onChange={setWhere} items={[['FLOOR', floorText(...(floor.split('|') as [string, string]))], ['ALL', 'Whole factory']]} /></div>}
    <div className="fl-wide"><Tabs value={how} onChange={setHow} items={[['OFF', 'Off day'], ['GENERAL', 'General duty'], ['OT', 'Overtime']]} /></div>
    {how !== 'OFF' && <Field label="Working hours"><Text type="number" min={1} max={24} step={0.5} required value={h} onText={setH} /></Field>}
  </SidePanel>;
}

/** The days off of the chart: they have no column, so they are opened from here. */
export function OffDaysPanel({ days, floor, onPick, onClose }: { days: { day: string; name?: string; open: boolean; hours?: number }[]; floor?: string; onPick: (d: { day: string; open: boolean; hours?: number }) => void; onClose: () => void }) {
  return <SidePanel title={`Off days, ${floor ? floorText(...(floor.split('|') as [string, string])) : 'whole factory'}`} onClose={onClose}>
    <div className="fl-wide gantt-fix">{days.map((d) => <button key={d.day} type="button" onClick={() => onPick(d)}><b>{weekday(d.day)}, {fmtDate(d.day)}</b><span>{d.open ? `Working day${d.hours ? `, ${d.hours} hours` : ''}` : d.name || 'Off day'}</span></button>)}{!days.length && <span>No day off in these days</span>}</div>
  </SidePanel>;
}
/** The most machines a sewing floor can run on one day. */
export function FloorPanel({ floor, max, lines, loads, can, onSaved, onClose }: { floor: string; max: number; /** machines of its lines together */ lines: number; loads: { day: string; used: number }[]; can: boolean; onSaved: () => void; onClose: () => void }) {
  const [m, setM] = useState(max ? String(max) : ''), top = [...loads].sort((a, b) => b.used - a.used)[0], limit = Number(m), over = limit ? loads.filter((l) => l.used > limit).length : 0;
  return <SidePanel title={floorText(...(floor.split('|') as [string, string]))} onClose={onClose} onSave={can ? async () => { await api('/planning/floor-limit', { method: 'POST', body: JSON.stringify({ floor, machines: limit || 0 }) }); onSaved(); } : undefined}>
    <Field label="Highest machines in one day"><Text type="number" min={0} disabled={!can} autoFocus value={m} onText={setM} /></Field>
    <Facts rows={[['Machines of its lines', lines ? fmtNum(lines) : ''], ['Most in the plan', top?.used ? `${fmtNum(top.used)} on ${fmtDate(top.day)}` : ''], ['Days over', over ? fmtNum(over) : '']]} />
  </SidePanel>;
}
/** One sewing line: its machines and its jobs. */
export function LinePanel({ title, lineId, machines, can, rows, clashes, onClash, onJob, onSaved, onClose }: { title: string; lineId: string; machines: number; can: boolean; rows: any[]; clashes: number; onClash: () => void; onJob: (r: any) => void; onSaved: () => void; onClose: () => void }) {
  const [m, setM] = useState(machines ? String(machines) : '');
  return <SidePanel title={title} onClose={onClose} disabled={!m} onSave={can ? async () => { await api(`/masters/lines/${lineId}/machines`, { method: 'PUT', body: JSON.stringify({ machineCount: Number(m) }) }); onSaved(); } : undefined}>
    <Field label="Machines"><Text type="number" min={0} disabled={!can} value={m} onText={setM} /></Field>
    {clashes > 0 && <div className="fl-wide"><Button type="button" size="sm" onClick={onClash}>{clashes === 1 ? '2 jobs on the same dates' : `${clashes} times 2 jobs on the same dates`}</Button></div>}
    <div className="fl-wide gantt-linejobs">{[...rows].sort((a, b) => day(a.ganttPlan.startDate).localeCompare(day(b.ganttPlan.startDate))).map((r) => { const late = r.ccd ? Math.round((Date.parse(day(r.ganttPlan.finishDate)) - Date.parse(day(r.ccd))) / 864e5) : 0; return <button key={r.styleId} type="button" onClick={() => onJob(r)}><b>{jobOf(r)}</b><span>{fmtDay(day(r.ganttPlan.startDate))} to {fmtDay(day(r.ganttPlan.finishDate))}</span><span>{fmtNum(r.orderQty)} pcs</span><span>{r.itemDescription || r.styleNo}</span><span>Ship {fmtDate(r.ccd) || '–'}</span><span className={late > 0 ? 'is-late' : ''}>{late > 0 ? `${late} ${late === 1 ? 'day' : 'days'} late` : ''}</span></button>; })}{!rows.length && <span>No job in these days</span>}</div>
  </SidePanel>;
}

export type Fix = { kind: 'EARLIER' | 'BEFORE' | 'OTHER' | 'OT' | 'SUNDAY'; line: string; lineKey?: string; lineId?: string; floor?: string; start: string; finish: string; late: number; overtime?: number; sundays?: string[]; moves?: string[]; over?: string };
/** Ways to bring a late job back before its ship date. A click shows what it changes; nothing is saved yet. */
export function FixList({ styleId, trial, onPick }: { styleId: string; /** a what-if changes no calendar */ trial: boolean; onPick: (f: Fix) => void }) {
  const [d, setD] = useState<{ locked: boolean; options: Fix[] } | null>(null), [error, setError] = useState('');
  useEffect(() => { let live = true; api(`/planning/lines/fix?styleId=${encodeURIComponent(styleId)}`).then((x) => live && setD(x)).catch((e) => live && setError(e.message)); return () => { live = false; }; }, [styleId]);
  if (error) return <Alert tone="danger">{error}</Alert>; if (!d) return <Skeleton height={90} />;
  const list = d.options.filter((o) => !trial || o.kind !== 'SUNDAY'); if (!list.length) return <p className="gantt-sub">{d.locked ? 'The plan is locked' : 'No line, overtime or Sunday brings it back'}</p>;
  const text = (o: Fix) => o.kind === 'EARLIER' ? `Start ${fmtDay(o.start)} on the same line` : o.kind === 'BEFORE' ? `Start ${fmtDay(o.start)}, before ${o.moves?.length ? displayJobNo(o.moves[0]) : 'the next job'}` : o.kind === 'OTHER' ? `Line ${o.line}${o.floor ? `, ${floorText(...(o.floor.split('|') as [string, string]))}` : ''}, start ${fmtDay(o.start)}` : o.kind === 'OT' ? `${o.overtime} ${o.overtime === 1 ? 'hour' : 'hours'} overtime a day` : `Open ${o.sundays!.length === 1 ? 'Sunday' : `${o.sundays!.length} Sundays:`} ${o.sundays!.map((x) => fmtDay(x)).join(', ')}`;
  return <div className="gantt-fix">{list.map((o) => <button key={o.kind} type="button" onClick={() => onPick(o)}><b>{text(o)}</b><span>Finish {fmtDate(o.finish)}, <em className={o.late ? 'is-late' : ''}>{o.late ? `still ${o.late} ${o.late === 1 ? 'day' : 'days'} late` : 'in time'}</em></span>{!!o.moves?.length && <span>Moves {o.moves.map((x) => displayJobNo(x)).join(', ')}</span>}{o.over && <span className="is-late">{o.over}</span>}</button>)}</div>;
}

export type Revision = { floor: string; jobs: number; revision: number | null; at: string | null; by: string | null; changed: string[] };
/** The line plan of a floor as it was handed out last, and the jobs that changed since. */
export function RevisionBar({ r, can, busy, onSubmit }: { r?: Revision; can: boolean; busy: boolean; onSubmit: () => void }) {
  if (!r) return null; const next = r.revision === null ? 'Submit line plan' : `Submit revision ${r.revision + 1}`;
  return <span className="gantt-rev">{r.revision === null ? 'Not submitted' : <span title={r.by || undefined}>{r.revision ? `Revision ${r.revision}` : 'Line plan'} · {fmtDate(r.at)} · <b className={r.changed.length ? 'is-late' : ''}>{r.changed.length} changed</b></span>}{can && (r.revision === null || r.changed.length > 0) && <Button size="sm" disabled={busy} onClick={onSubmit}>{next}</Button>}</span>;
}
