'use client';
import { X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import { addDays, byExpected, capacityOf, cutRoom, filteredRoom, NO_ROOM, planDay, planDays, planPcs, plannable, Room, RoomFilter, RoomRow, Work } from '../../lib/room';
import { Tabs } from '../fabric/kit';
import { Button, DataGrid, GridColumn } from '../ui';
import { DateInput } from '../ui/DateInput';
import { pickColumns, RoomFilters, RoomProps, send, Words } from './room';
import { SampleBulk } from './SampleBulk';

const WEEK = 7, [HEAD, BODY, NOW, AFTER] = [['buyer', 'merchandiser', 'styleNo'], ['picture', 'kind', 'color', 'qty'], ['now'], ['sewStart', 'sewEnd', 'trims', 'expected', 'sewLeft', 'note']].map((k) => pickColumns(k));
/** As their sheet says it: that a sample is in the plan is seen from its date, and a cut one shows the day. */
const words = (r: RoomRow) => r.now.map((w) => (w === 'Sewing Plan' ? 'Ready for Sewing' : w === 'Cutting Plan' ? 'Need Cut' : w === 'Cut ok' && r.track.cut ? `Cut ok ${fmtDay(r.track.cut)}` : w));

/** The days with their jobs and pcs. The jobs that are ready for the work can be given a day. "Not planned" and the day are two choices: with "Not planned" the day is where the ticked jobs go, otherwise it shows the jobs of that day. */
export function DayPlan({ d, saved, tabs, day, setDay, onOpen, onTarget }: Omit<RoomProps, 'load'> & { tabs: React.ReactNode; day: string; setDay: (day: string) => void; onOpen: (id: string) => void; onTarget: () => void }) {
  const [work, setWork] = useState<Work>('SEW'), [f, setF] = useState<RoomFilter>(NO_ROOM), [view, setView] = useState(day), [open, setOpen] = useState(false), [least, setLeast] = useState(WEEK);
  const all = useMemo(() => cutRoom(d.rows, f).filter((r) => plannable(r, work)).sort(byExpected), [d.rows, f, work]), days = planDays(all, work, d.today, least), none = all.filter((r) => !r.plan[work]), rows = useMemo(() => all.filter((r) => open ? !r.plan[work] : !view || planDay(r, work, d.today) === view), [all, view, open, work, d.today]);
  const goals = new Map(days.map((x) => [x.day, work === 'SEW' && !filteredRoom(f) ? capacityOf(d, x.day).reduce((n, l) => n + l.capacity, 0) : 0])), top = Math.max(1, ...days.map((x) => Math.max(x.pcs, goals.get(x.day)!))) * 1.08, pcs = (l: RoomRow[]) => l.reduce((n, r) => n + planPcs(r, work), 0);
  const pick = (v: string) => { setView(v === view ? '' : v); setDay(v); };
  const planned: GridColumn<RoomRow> = { key: 'planned', header: 'Planned date', width: 160, value: (r) => fmtDate(r.plan[work]?.day), order: (r) => r.plan[work]?.day || '9', render: (r) => (d.can.room ? <PlanDate key={`${work}${r.plan[work]?.day}`} row={r} work={work} today={d.today} saved={saved} /> : fmtDate(r.plan[work]?.day)) };
  // on a phone the style and its date stand first
  const columns: GridColumn<RoomRow>[] = [...(window.innerWidth < 760 ? [HEAD[2], planned, HEAD[0], HEAD[1]] : [...HEAD, planned]), ...BODY, { ...NOW[0], value: (r) => words(r).join(' + '), render: (r) => <Words words={words(r)} late={r.late} /> }, ...(work === 'SEW' ? [{ key: 'line', header: 'Line', width: 130, value: (r: RoomRow) => d.lines.find((l) => l.id === r.plan.SEW?.line)?.name || '' }] : []), ...AFTER];
  const side = (id: boolean, name: string, l: RoomRow[]) => <button type="button" className="is-side" aria-pressed={open === id} onClick={() => setOpen(id)}><span>{name}</span><b>{fmtNum(l.length)}</b><small>{fmtNum(pcs(l))} pcs</small></button>;
  return <>
    <div className="nos-cmdbar fl-bar" style={{ margin: 0, padding: 0 }}>{tabs}<span className="spacer" /><Tabs value={work} onChange={(w: Work) => setWork(w)} items={[['SEW', 'Sewing plan'], ['CUT', 'Cutting plan']]} /></div>
    <div className="sr-days" role="group" aria-label={work === 'SEW' ? 'Sewing plan by day' : 'Cutting plan by day'}>
      {side(false, 'All jobs', all)}{side(true, 'Not planned', none)}
      {days.map((x) => { const goal = goals.get(x.day)!; return <button key={x.day} type="button" aria-pressed={view === x.day} aria-label={`${fmtDate(x.day)}: ${fmtNum(x.jobs)} jobs, ${fmtNum(x.pcs)} pcs${goal ? `, capacity ${fmtNum(goal)} pcs, ${share(x.pcs, goal)} planned, ${free(x.pcs, goal)}` : ''}`} onClick={() => pick(x.day)}><small className={goal && x.pcs > goal ? 'mj-bad' : undefined}>{x.pcs > 0 || goal ? `${fmtNum(x.pcs)}${goal ? ` / ${fmtNum(goal)}` : ''} pcs` : ''}</small><i>{goal > 0 && <u style={{ bottom: `${(goal / top) * 100}%` }} />}<i className={goal && x.pcs > goal ? 'is-over' : undefined} style={{ height: `${(x.pcs / top) * 100}%` }} /></i><b>{fmtNum(x.jobs)} {x.jobs === 1 ? 'job' : 'jobs'}{goal > 0 && ` · ${share(x.pcs, goal)}`}</b>{work === 'SEW' && <small className={goal && x.pcs > goal ? 'mj-bad' : undefined}>{goal > 0 && free(x.pcs, goal)}</small>}<span>{x.day === d.today ? 'Today' : new Date(x.day).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })} {fmtDay(x.day)}</span></button>; })}
      <button type="button" className="is-side" onClick={() => setLeast(days.length + WEEK)}><b>+ 7 days</b></button>
    </div>
    {work === 'SEW' && view && <Lines rows={capacityOf(d, view)} onTarget={onTarget} />}
    <RoomFilters d={d} f={f} set={setF} />
    <DataGrid key={`${work}${open || view}`} storageKey="sample-day-plan" exportName={`sample-${work === 'SEW' ? 'sewing' : 'cutting'}-plan${open ? '-not-planned' : view ? `-${view}` : ''}`} rows={rows} columns={columns} rowKey={(r) => r.id} frozenColumns={3} emptyText={all.length ? 'No sample here' : `No sample is ready for ${work === 'SEW' ? 'sewing' : 'cutting'}`} onRowClick={(r) => onOpen(r.id)} selectable={d.can.room} toolbarLeft={view && !open && <Button size="sm" onClick={() => setView('')}>Planned for {fmtDay(view)}<X size={14} /></Button>}
      bulkActions={(picked) => <SampleBulk key={view} d={d} picked={picked} onSaved={saved} plan={work} start={view || addDays(d.today, 1)} />} />
  </>;
}

const share = (pcs: number, cap: number) => `${Math.round((pcs / cap) * 100)}%`, free = (pcs: number, cap: number) => (pcs > cap ? `${fmtNum(pcs - cap)} too many` : `${fmtNum(cap - pcs)} free`);
/** The chosen day by sewing line: one line can be full while another is free. */
function Lines({ rows, onTarget }: { rows: Room[]; onTarget: () => void }) {
  const cap = rows.reduce((n, r) => n + r.capacity, 0), plan = rows.reduce((n, r) => n + r.plan, 0), line = (name: string, p: number, c: number) => <tr key={name}><th scope="row">{name}</th><td>{c ? fmtNum(c) : ''}</td><td>{fmtNum(p)}</td><td className={c && p > c ? 'mj-bad' : undefined}>{c ? share(p, c) : ''}</td><td className={p > c ? 'mj-bad' : undefined}>{c ? free(p, c) : p ? 'No manpower' : ''}</td></tr>;
  if (!cap) return <div><Button size="sm" onClick={onTarget}>Enter manpower</Button></div>;
  return <section className="sr-target sr-lines" data-no-export aria-label="Capacity of the day"><table><thead><tr><th scope="col">Sewing line</th><th>Capacity, pcs</th><th>Planned, pcs</th><th>Planned %</th><th>Can take, pcs</th></tr></thead><tbody>{rows.filter((r) => r.capacity || r.plan).map((r) => line(r.name, r.plan, r.capacity))}</tbody><tfoot>{line('Total', plan, cap)}</tfoot></table></section>;
}

/** The planned day of one sample. Saved a moment after the last change, because a typed date passes through other valid days. */
function PlanDate({ row, work, today, saved }: { row: RoomRow; work: Work; today: string; saved: (t: string) => void }) {
  const had = row.plan[work]?.day || '', [v, setV] = useState(had), [busy, setBusy] = useState(false), wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(wait.current), []);
  const save = async (day: string) => { clearTimeout(wait.current); if (day === had || (day && day < today)) { setV(had); return; } setBusy(true); try { saved(await send('plan', { work, keys: [row.key], on: !!day, ...(day && { day }) }, day ? `planned for ${fmtDate(day)}` : 'taken out of the plan')); } catch (e: any) { setV(had); saved(e.message); } finally { setBusy(false); } };
  return <span className="sr-date" onClick={(e) => e.stopPropagation()}><DateInput className="fl-input" aria-label={`Planned date, ${row.styleNo} ${row.color}`} min={today} disabled={busy} value={v} onChange={(e) => { const x = e.target.value; setV(x); clearTimeout(wait.current); if (x >= today) wait.current = setTimeout(() => save(x), 1200); }} onBlur={() => v !== had && save(v)} onKeyDown={(e) => e.key === 'Enter' && save(v)} /></span>;
}
