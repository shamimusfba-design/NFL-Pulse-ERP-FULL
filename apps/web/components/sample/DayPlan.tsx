'use client';
import { X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import { addDays, byExpected, cutLoads, cutRateOf, cutRoom, isPlanned, NO_ROOM, planDay, planDays, planPcs, plannable, RoomFilter, RoomRow, targetRows, Work } from '../../lib/room';
import { Tabs } from '../fabric/kit';
import { Button, DataGrid, GridColumn } from '../ui';
import { DateInput } from '../ui/DateInput';
import { pickColumns, RoomFilters, RoomProps, send, Words } from './room';
import { cutName, SampleBulk } from './SampleBulk';
import { WorkHours } from './WorkHours';

const WEEK = 7, [HEAD, BODY, NOW, AFTER] = [['buyer', 'merchandiser', 'styleNo'], ['picture', 'kind', 'color', 'qty'], ['now'], ['sewStart', 'sewEnd', 'trims', 'expected', 'sewLeft', 'note']].map((k) => pickColumns(k));
/** As their sheet says it: that a sample is in the plan is seen from its date, and a cut one shows the day. */
const words = (r: RoomRow) => r.now.map((w) => (w === 'Sewing Plan' ? 'Ready for Sewing' : w === 'Cutting Plan' ? 'Need Cut' : w === 'Cut ok' && r.track.cut ? `Cut ok ${fmtDay(r.track.cut)}` : w));

/** The days with their jobs and pcs. The jobs that are ready for the work can be given a day. "Not planned" and the day are two choices: with "Not planned" the day is where the ticked jobs go, otherwise it shows the jobs of that day. */
export function DayPlan({ d, saved, tabs, day, setDay, onOpen, onTarget }: Omit<RoomProps, 'load'> & { tabs: React.ReactNode; day: string; setDay: (day: string) => void; onOpen: (id: string) => void; onTarget: (work: Work) => void }) {
  const [work, setWork] = useState<Work>('SEW'), [f, setF] = useState<RoomFilter>(NO_ROOM), [view, setView] = useState(day), [open, setOpen] = useState(false), [least, setLeast] = useState(WEEK);
  const all = useMemo(() => d.rows.filter((r) => plannable(r, work)).sort(byExpected), [d.rows, work]), days = planDays(all, work, d.today, least), none = all.filter((r) => !r.plan[work]), rows = useMemo(() => cutRoom(all, f).filter((r) => open ? !r.plan[work] : !view || planDay(r, work, d.today) === view), [all, f, view, open, work, d.today]);
  // Sewing is loaded in pcs, cutting in hours, because its rates are in styles and in pcs.
  const loads: Load[][] = days.map((x) => (work === 'SEW' ? targetRows(d, x.day).map((t) => ({ id: t.line, name: t.name.replace('Salesman, Sample ', ''), used: t.plan, can: t.target, text: `${fmtNum(t.plan)} / ${fmtNum(t.target)}` })) : cutLoads(d, x.day, all.filter((r) => isPlanned(d, r, 'CUT', x.day))).map((t) => ({ id: t.team, name: t.name, used: t.used, can: t.can, text: t.unit === 'pcs' ? `${fmtNum(t.pcs)} pcs` : styles(t.styles), n: t[t.unit] }))));
  const sum = (l: number[]) => l.reduce((n, x) => n + x, 0), used = loads.map((l, i) => (work === 'SEW' ? days[i].pcs : sum(l.map((t) => t.used)))), goals = loads.map((l) => sum(l.map((t) => t.can))), top = Math.max(1, ...used, ...goals) * 1.08, pcs = (l: RoomRow[]) => sum(l.map((r) => planPcs(r, work))), week = sum(days.map((x) => x.pcs)), can = sum(goals);
  const pick = (v: string) => { setView(v === view ? '' : v); setDay(v); };
  const planned: GridColumn<RoomRow> = { key: 'planned', header: 'Planned date', width: 160, value: (r) => fmtDate(r.plan[work]?.day), order: (r) => r.plan[work]?.day || '9', render: (r) => (d.can.room ? <PlanDate key={work} row={r} work={work} today={d.today} saved={saved} /> : fmtDate(r.plan[work]?.day)) };
  // on a phone buyer, style and its date stand first
  const columns: GridColumn<RoomRow>[] = [...(window.innerWidth < 760 ? [HEAD[0], HEAD[2], planned, HEAD[1]] : [...HEAD, planned]), ...BODY, { ...NOW[0], value: (r) => words(r).join(' + '), render: (r) => <Words words={words(r)} late={r.late} /> }, work === 'SEW' ? { key: 'line', header: 'Line', width: 130, value: (r) => d.lines.find((l) => l.id === r.plan.SEW?.line)?.name || '' } : { key: 'rate', header: 'Cutting rate', width: 170, value: (r) => cutName(d, cutRateOf(r)) }, ...(work === 'CUT' ? [{ key: 'gsm', header: 'GSM', width: 80, value: (r: RoomRow) => r.gsm || '' }] : []), ...AFTER];
  const side = (id: boolean, name: string, l: RoomRow[]) => <button type="button" className="is-side" aria-pressed={open === id} onClick={() => setOpen(id)}><span>{name}</span><b>{fmtNum(l.length)}</b><small>{fmtNum(pcs(l))} pcs</small></button>;
  return <>
    <div className="nos-cmdbar fl-bar" style={{ margin: 0, padding: 0 }}>{tabs}<Tabs value={work} onChange={(w: Work) => setWork(w)} items={[['SEW', 'Sewing plan'], ['CUT', 'Cutting plan']]} /><WorkHours d={d} saved={saved} /><span className="spacer" />{work === 'SEW' && !can && d.can.room && <Button variant="primary" onClick={() => onTarget('SEW')}>Enter manpower</Button>}{work === 'CUT' && <Button onClick={() => onTarget('CUT')}>Cutting capacity</Button>}<Button onClick={() => setLeast(days.length + WEEK)}>+ 7 days</Button></div>
    <div className="sr-plan" data-no-export>
      <div className="sr-days" role="group" aria-label={work === 'SEW' ? 'Sewing plan by day' : 'Cutting plan by day'}>
        <div className="sr-side">{side(false, 'All jobs', all)}{side(true, 'Not planned', none)}</div>
        {days.map((x, i) => { const goal = goals[i] || 0; return <button key={x.day} type="button" aria-pressed={view === x.day} onClick={() => pick(x.day)}><Share pcs={x.pcs} used={used[i]} can={goal} of={work === 'SEW'} /><i>{goal > 0 && <u style={{ bottom: `${(goal / top) * 100}%` }} />}<i className={goal && used[i] > goal ? 'is-over' : undefined} style={{ height: `${(used[i] / top) * 100}%` }} /></i><b>{styles(x.styles)}</b><span>{x.day === d.today ? 'Today' : new Date(x.day).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })} {fmtDay(x.day)}</span></button>; })}
        <div className="is-sum"><Share pcs={week} used={sum(used)} can={can} of={work === 'SEW'} /><b>{styles(sum(days.map((x) => x.styles)))}</b><span>{days.length} days</span></div>
      </div>
      {can > 0 && loads[0].map((l, n) => { const at = loads.map((x) => x[n]), all = { ...l, used: sum(at.map((t) => t.used)), can: sum(at.map((t) => t.can)) }; return (all.used > 0 || all.can > 0) && <div key={l.id} className="sr-load"><b>{l.name}</b>{at.map((t, i) => <span key={days[i].day} className={view === days[i].day ? 'is-on' : undefined}><Cell t={t} /></span>)}<span className="is-sum"><Cell t={{ ...all, text: work === 'SEW' ? `${fmtNum(all.used)} / ${fmtNum(all.can)}` : (/pcs/.test(l.text) ? (n: number) => `${fmtNum(n)} pcs` : styles)(sum(at.map((t) => t.n || 0))) }} /></span></div>; })}
    </div>
    {view && can > 0 && <div><WorkHours d={d} saved={saved} day={view} /></div>}
    <RoomFilters d={d} f={f} set={setF} />
    <DataGrid key={`${work}${open || view}`} storageKey="sample-day-plan" exportName={`sample-${work === 'SEW' ? 'sewing' : 'cutting'}-plan${open ? '-not-planned' : view ? `-${view}` : ''}`} rows={rows} columns={columns} rowKey={(r) => r.id} frozenColumns={3} emptyText={all.length ? 'No sample here' : `No sample is ready for ${work === 'SEW' ? 'sewing' : 'cutting'}`} onRowClick={(r) => onOpen(r.id)} selectable={d.can.room} toolbarLeft={view && !open && <Button size="sm" onClick={() => setView('')}>Planned for {fmtDay(view)}<X size={14} /></Button>}
      bulkActions={(picked) => <SampleBulk key={view} d={d} picked={picked} onSaved={saved} plan={work} start={view || addDays(d.today, 1)} />} />
  </>;
}

type Load = { id: string; name: string; used: number; can: number; text: string; n?: number };
const share = (used: number, can: number) => `${Math.round((used / can) * 100)}%`, styles = (n: number) => `${fmtNum(n)} ${n === 1 ? 'style' : 'styles'}`;
/** Load of a day: what is planned of what can be made. `of`: the capacity is in pcs too. */
const Share = ({ pcs, used, can, of }: { pcs: number; used: number; can: number; of: boolean }) => <><strong className={can && used > can ? 'mj-bad' : undefined}>{can ? share(used, can) : '–'}</strong><small>{fmtNum(pcs)}{of && can > 0 && ` / ${fmtNum(can)}`} pcs</small></>;
const Cell = ({ t }: { t: Load }) => <span className={t.used > t.can ? 'mj-bad' : undefined}><b>{t.can ? share(t.used, t.can) : '–'}</b>{(t.can > 0 || t.used > 0) && <small>{t.text}</small>}</span>;

/** The planned day of one sample. Saved a moment after the last change, because a typed date passes through other valid days. */
function PlanDate({ row, work, today, saved }: { row: RoomRow; work: Work; today: string; saved: (t: string) => void }) {
  const had = row.plan[work]?.day || '', [v, setV] = useState(had), busy = useRef(false), wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => setV(had), [had]); useEffect(() => () => clearTimeout(wait.current), []);
  const save = async (day: string) => { clearTimeout(wait.current); if (busy.current) return; if (day === had || (day && day < today)) { setV(had); return; } busy.current = true; try { saved(await send('plan', { work, keys: [row.key], on: !!day, ...(day && { day }) }, day ? `planned for ${fmtDate(day)}` : 'taken out of the plan')); } catch (e: any) { setV(had); saved(e.message); } finally { busy.current = false; } };
  // Enter saves and goes on to the date of the next sample: this one can leave the list.
  const enter = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key !== 'Enter') return; e.preventDefault(); if (e.repeat) return; save(v); e.currentTarget.closest('tr')?.nextElementSibling?.querySelector<HTMLElement>('.sr-date input')?.focus(); };
  return <span className="sr-date" onClick={(e) => e.stopPropagation()}><DateInput className="fl-input" aria-label={`Planned date, ${row.styleNo} ${row.color}`} min={today} value={v} onChange={(e) => { const x = e.target.value; setV(x); clearTimeout(wait.current); if (x >= today) wait.current = setTimeout(() => save(x), 1200); }} onBlur={() => v !== had && save(v)} onKeyDown={enter} /></span>;
}
