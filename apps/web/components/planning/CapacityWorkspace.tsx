'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { jobWithBuyer } from '../../lib/display';
import { api } from '../../lib/api';
import { group, sum } from '../../lib/cutting';
import { fmtDate, fmtNum } from '../../lib/format';
import { Advice, BEHIND, CapacityData, Cell, cells, clearBy, Head, loadPct, loadTone, outside, slotDays, suggest, workDays } from '../../lib/planning';
import { todayDhaka } from '../production/floor';
import { slotOf } from '../../lib/ta';
import { Field, Kpis, LoadError, Pick, PickList, post, SidePanel, Text } from '../fabric/kit';
import Shell from '../Shell';
import { Button, SkeletonTable, ToastProvider, useToast, useFresh } from '../ui';
import { MovePanel } from './MovePanel';
import { jobText, percentText, useJobFilter } from './parts';

type Job = Head & { id: string; floor: null; lineId: null; lineName: null };
/** These always show what their suppliers do; the others only when something is outside. */
const ALWAYS_OUT = ['knitting', 'dyeing', 'printing', 'embroidery'];
const NONE: Job[] = [], monthNow = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 7), addMonth = (m: string, n: number) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1)).toISOString().slice(0, 7);
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }), days = (slot: string) => { const d = slotDays(slot); return `${d.from.slice(8)}–${d.to.slice(8)}`; }, unitText = (u: string) => u.toLowerCase();

export default function CapacityPage() { return <Shell title="Capacity"><ToastProvider><Workspace /></ToastProvider></Shell>; }

function Workspace() {
  const { show: toast } = useToast(), [from, setFrom] = useState(monthNow), [months, setMonths] = useState('3'), [data, setData] = useState<CapacityData | null>(null), [error, setError] = useState(''), [pick, setPick] = useState(() => (typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('at') || '')), [move, setMove] = useState<{ section: string; id: string; advice?: Advice; out?: boolean } | null>(null), [settings, setSettings] = useState(false);
  const asked = useRef(0), load = useCallback(async () => { const n = ++asked.current; try { const d = await api(`/planning/capacity/load?from=${from}&months=${months}`); if (!Array.isArray(d?.sections)) throw new Error('The ERP server is not connected'); if (n === asked.current) { setData(d); setError(''); } } catch (e: any) { if (n === asked.current) setError(e.message); } }, [from, months]);
  useEffect(() => { load(); }, [load]); useFresh(load);
  const jobs = useMemo<Job[]>(() => (data ? Object.entries(data.jobs).map(([id, h]) => ({ ...h, id, floor: null, lineId: null, lineName: null })) : NONE), [data]), f = useJobFilter(jobs, false);
  const today = todayDhaka(), now = slotOf(today), found = useMemo(() => (f.on ? new Set(f.shown.map((j) => j.id)) : null), [f.on, f.shown]), map = useMemo(() => data && cells(data, found, now), [data, found, now]);
  // what is over cannot be planned any more: the figures and the first choice look at the running period and later
  const ahead = map ? [...map].filter(([k, c]) => c.pct && k.split('|')[1] >= now && !k.endsWith(BEHIND)) : [], over = ahead.filter(([, c]) => c.tone === 'due').length, near = ahead.filter(([, c]) => c.tone === 'mid').length, undated = data ? sum(data.sections, (s) => s.undated) : 0;
  // On a narrow screen the grid opens at the running period.
  const grid = useRef<HTMLDivElement>(null), ready = !!data;
  useEffect(() => { const el = grid.current, th = el?.querySelector<HTMLElement>('[data-now]'); if (el && th) el.scrollLeft = Math.max(0, th.offsetLeft - 118); }, [ready, from, months]);
  const peak = [...ahead].sort((a, b) => b[1].pct! - a[1].pct!)[0], peakAt = peak && data!.sections.find((s) => s.section === peak[0].split('|')[0]), at = map?.has(pick) ? pick : peak?.[0] || '';
  const sewing = data?.sections.find((s) => s.section === 'sewing'), late = map?.get(`sewing|${BEHIND}`);
  const list = data ? Array.from({ length: data.months }, (_, i) => addMonth(data.from, i)) : [];
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      {!data || !map ? !error && <SkeletonTable rows={8} /> : <>
        <Kpis items={[{ label: 'Over capacity', value: over, unit: 'periods', tone: over ? 'red' : 'green' }, { label: 'Nearly full', value: near, unit: 'periods', tone: near ? 'amber' : 'green' }, { label: 'Highest load', value: peak ? percentText(Math.round(peak[1].pct!)) : '—', unit: peakAt ? `${peakAt.label}, ${fmtDate(slotDays(peak[0].split('|')[1]).from)}` : undefined, tone: peak?.[1].tone === 'due' ? 'red' : 'blue' }, { label: 'Sewing behind', value: Math.round((f.on ? late?.mine : late?.demand) || 0), unit: `pcs · ${fmtNum(late?.jobs || 0)} jobs`, tone: late?.jobs ? 'red' : 'green' }, { label: 'Steps without a date', value: undated, unit: 'not in the load', tone: undated ? 'amber' : 'green' }]} />
        {f.bar(<><span className="pl-when"><Button aria-label="Earlier" onClick={() => setFrom(addMonth(from, -Number(months)))}>←</Button><Text type="month" aria-label="From month" value={from} onText={(v) => /^\d{4}-\d{2}$/.test(v) && setFrom(v)} /><PickList aria-label="Months" value={months} onText={setMonths} options={[['1', '1 month'], ['3', '3 months'], ['6', '6 months']]} /><Button aria-label="Later" onClick={() => setFrom(addMonth(from, Number(months)))}>→</Button></span>{data.can && <Button onClick={() => setSettings(true)}>Settings</Button>}</>)}
        <div className="pl-cap">
          <div className="pl-grid" ref={grid} data-no-export><table>
            <thead><tr><th rowSpan={2}>Section</th><th rowSpan={2} className="is-behind">Behind</th>{list.map((m) => <th key={m} colSpan={3}>{monthName(m)}</th>)}</tr><tr>{data.slots.map((s) => <th key={s} data-now={s === now || undefined} style={{ position: 'static' }}>{days(s)}</th>)}</tr></thead>
            <tbody>
              {data.sections.map((s) => { const behind = map.get(`${s.section}|${BEHIND}`)!, clear = data.from <= monthNow() ? clearBy(s, map, now) : null, away = outside(s.section), out = ALWAYS_OUT.includes(s.section) || data.rows.some((r) => r.out && r.section === s.section), byFactory = !!f.filter.factory && ['cutting', 'sewing', 'finishing'].includes(s.section); return <React.Fragment key={s.section}>
                <tr><th>{s.label}<small title={[s.auto && 'Best month of the last three', s.undated && `${fmtNum(s.undated)} jobs without a date`].filter(Boolean).join(' · ') || undefined}>{fmtNum(s.daily)} {unitText(s.unit)} a day</small></th><td><Behind c={behind} s={s} on={f.on} clear={clear} pressed={at === `${s.section}|${BEHIND}`} onPick={() => setPick(`${s.section}|${BEHIND}`)} /></td>{data.slots.map((slot) => { const k = `${s.section}|${slot}`, c = map.get(k)!, q = fmtNum(Math.round(f.on ? c.mine : c.demand)); return <td key={slot}><button type="button" className={`pl-cell ${c.tone && !byFactory ? `is-${c.tone}` : ''} ${slot < now ? 'is-past' : ''} ${f.on && !c.jobs ? 'is-dim' : ''}`} aria-pressed={at === k} aria-label={`${s.label} ${fmtDate(slotDays(slot).from)}`} title={`${fmtNum(Math.round(c.demand))} of ${fmtNum(c.capacity)} ${unitText(s.unit)} · ${c.jobs} jobs`} onClick={() => setPick(k)}>{byFactory ? <strong>{c.mine > 0 ? q : '—'}</strong> : <><strong>{c.pct === null ? '—' : `${Math.round(c.pct)}%`}</strong><i><i style={{ width: `${Math.min(100, c.pct || 0)}%` }} /></i><small>{c.demand > 0 && q}</small></>}</button></td>; })}</tr>
                {out && <tr className="is-out"><th>Outsource</th>{[BEHIND, ...data.slots].map((slot) => { const k = `${away}|${slot}`, c = map.get(k)!, q = Math.round(f.on ? c.mine : c.demand); return <td key={slot}><button type="button" className={`pl-cell ${q && slot === BEHIND ? 'is-due' : ''} ${slot < now ? 'is-past' : ''}`} aria-pressed={at === k} aria-label={`${s.label} outsource ${slot === BEHIND ? 'behind' : fmtDate(slotDays(slot).from)}`} title={`${fmtNum(q)} ${unitText(s.unit)} · ${c.jobs} jobs`} onClick={() => setPick(k)}><b>{q ? fmtNum(q) : '—'}</b></button></td>; })}</tr>}
              </React.Fragment>; })}
              {data.samples.map((s) => <tr key={s.section}><th>{s.label}<small>{fmtNum(s.limit)} {s.unit} in 10 days</small></th><td />{s.slots.map((c) => { const pct = loadPct(c.qty, s.limit), t = loadTone(pct, data.thresholds); return <td key={c.slot}><div className={`pl-cell ${t ? `is-${t}` : ''}`} style={{ cursor: 'default' }}><strong>{pct === null ? '—' : `${Math.round(pct)}%`}</strong><i><i style={{ width: `${Math.min(100, pct || 0)}%` }} /></i><small>{c.qty > 0 && fmtNum(c.qty)}</small></div></td>; })}</tr>)}
            </tbody>
          </table></div>
          <Side data={data} pick={at} map={map} found={found} today={today} onMove={(m) => { setPick(at); setMove(m); }} />
        </div>
      </>}
      {data && map && move && <MovePanel key={`${move.section}${move.id}`} {...move} data={data} map={map} today={today} onClose={() => setMove(null)} onSaved={(t) => { toast(t); setMove(null); load(); }} />}
      {settings && <Settings onClose={() => setSettings(false)} onSaved={() => { toast('Settings saved'); setSettings(false); load(); }} />}
    </div>
  );
}

/** Open work whose last day has passed, in days of full work, and the day it is caught up beside the planned work. */
const Behind = ({ c, s, on, clear, pressed, onPick }: { c: Cell; s: CapacityData['sections'][number]; on: boolean; clear: string | null; pressed: boolean; onPick: () => void }) => { const q = Math.round(on ? c.mine : c.demand); return <button type="button" className={`pl-cell ${q ? 'is-due' : ''}`} aria-pressed={pressed} aria-label={`${s.label} behind`} title={`${fmtNum(q)} ${unitText(s.unit)} · ${c.jobs} jobs`} onClick={onPick}><strong>{q ? `${workDays(q, s.daily)} days` : '—'}</strong><small>{q > 0 && <span>{fmtNum(q)}</span>}{clear && <span>till {fmtDate(clear).slice(0, 6)}</span>}</small></button>; };

/** The pressed period: how it gets back under its capacity, and its jobs, the largest first. A job opens to be moved. At first the fullest period that is still to come. */
function Side({ data, pick, map, found, today, onMove }: { data: CapacityData; pick: string; map: Map<string, Cell>; found: Set<string> | null; today: string; onMove: (m: { section: string; id: string; advice?: Advice; out?: boolean }) => void }) {
  const [name, slot] = pick.split('|'), s = data.sections.find((x) => x.section === name || outside(x.section) === name), c = map.get(pick), out = !!s && name !== s.section;
  const ideas = useMemo(() => (s && !out ? suggest(data, map, s.section, slot, today) : []), [data, map, s, out, slot, today]);
  if (!s || !c) return <aside className="pl-side"><p>No job here</p></aside>;
  const unit = unitText(s.unit), by = [...group(data.rows.filter((r) => r.section === s.section && r.slot === slot && !!r.out === out && (!found || found.has(r.styleId))), (r) => r.styleId)].map(([id, l]) => ({ id, part: sum(l, (r) => r.part), start: l.map((r) => r.start).sort()[0], end: l.map((r) => r.end).sort().at(-1)!, vendor: l.map((r) => r.vendor).find(Boolean), h: data.jobs[id] })).filter((j) => j.h).sort((a, b) => b.part - a.part), free = c.capacity - c.demand;
  return <aside className="pl-side">
    <h3>{s.label}{out && ' outsource'} · {slot === BEHIND ? 'Behind' : `${fmtDate(slotDays(slot).from)} to ${fmtDate(slotDays(slot).to)}`}</h3>
    <p>{out ? `${fmtNum(Math.round(c.demand))} ${unit} with suppliers` : slot === BEHIND ? `${fmtNum(Math.round(c.demand))} ${unit} · ${workDays(c.demand, s.daily)} days of work` : <>{fmtNum(Math.round(c.demand))} of {fmtNum(c.capacity)} {unit} · {fmtNum(Math.abs(Math.round(free)))} {free < 0 ? 'too much' : 'free'}</>}</p>
    {ideas.length > 0 && <><h4>To get under 100%</h4><ul className="is-ideas">{ideas.map((a) => <li key={a.styleId}><button type="button" onClick={() => onMove({ section: s.section, id: a.styleId, advice: a })}><span><b>{jobWithBuyer(data.jobs[a.styleId].jobNo, data.jobs[a.styleId].buyer)}</b> {a.kind === 'DATE' ? 'New dates' : 'Subcontract'}</span><b>−{fmtNum(Math.round(a.gain))}</b><small>{a.kind === 'DATE' ? `${fmtDate(a.start)} to ${fmtDate(a.end)}` : `${fmtNum(a.qty)} ${unit} to a supplier`}</small></button></li>)}</ul><h4>Jobs</h4></>}
    <ul>{by.map((j) => <li key={j.id}><button type="button" onClick={() => onMove({ section: s.section, id: j.id, out })}><span><b>{jobWithBuyer(j.h.jobNo, j.h.buyer)}</b> {j.h.styleNo}</span><b>{fmtNum(Math.round(j.part))}</b><small>{fmtDate(j.start)} to {fmtDate(j.end)} · Ship {fmtDate(j.h.ccd) || '—'}{j.vendor ? ` · ${j.vendor}` : j.h.merchandiser ? ` · ${j.h.merchandiser}` : ''}</small></button></li>)}</ul>
    {!by.length && <p>No job</p>}
  </aside>;
}

function Settings({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [p, setP] = useState<any>(null), [error, setError] = useState('');
  useEffect(() => { api('/planning/capacity/policies').then(setP).catch((e) => setError(e.message)); }, []);
  const bulk = (k: string, v: object) => setP({ ...p, bulk: { ...p.bulk, [k]: { ...p.bulk[k], ...v } } }), off: { date: string; name: string; factor?: number }[] = p?.holidays || [], day = (i: number, v: object) => setP({ ...p, holidays: off.map((h, k) => (k === i ? { ...h, ...v } : h)) });
  return (
    <SidePanel title="Capacity settings" onClose={onClose} disabled={!p} onSave={async () => { await post('/planning/capacity/policies', { bulk: p.bulk, thresholds: p.thresholds, holidays: off.filter((h) => h.date), sample: p.sample }, 'PUT'); onSaved(); }}>
      <LoadError error={error} retry={onClose} />
      {p && <>
        <Field label="Green up to (%)"><Text type="number" min={1} max={200} value={p.thresholds.greenMax} onText={(v) => setP({ ...p, thresholds: { ...p.thresholds, greenMax: Number(v) } })} /></Field>
        <Field label="Red above (%)"><Text type="number" min={1} max={200} value={p.thresholds.amberMax} onText={(v) => setP({ ...p, thresholds: { ...p.thresholds, amberMax: Number(v) } })} /></Field>
        <div className="fl-f fl-wide">Capacity a day<div className="pl-rows is-caps">{Object.entries<any>(p.bulk).map(([k, b]) => <div key={k}><span>{b.label || k}</span><Text type="number" min={0} aria-label={`${b.label || k} capacity`} value={b.auto ? '' : b.dailyCapacity} placeholder={b.auto ? fmtNum(b.dailyCapacity) : undefined} onText={(v) => bulk(k, v ? { dailyCapacity: Number(v), auto: false } : { dailyCapacity: b.auto ? b.dailyCapacity : null, auto: ['cutting', 'sewing', 'finishing'].includes(k) })} /><span>{unitText(b.unit || 'pcs')}</span><label title="Works on Sunday"><input type="checkbox" aria-label={`${b.label || k} on Sunday`} checked={Number(b.sundayFactor ?? (k === 'knitting' ? 0.5 : 0)) > 0} onChange={(e) => bulk(k, { sundayFactor: e.target.checked ? 0.5 : 0 })} /> Sunday</label></div>)}</div></div>
        <Field label="Sample dyeing, colours in 10 days"><Text type="number" min={0} value={p.sample?.dyeing?.slotCapacity ?? 185} onText={(v) => setP({ ...p, sample: { ...p.sample, dyeing: { ...p.sample?.dyeing, slotCapacity: Number(v) } } })} /></Field>
        <Field label="Sample making, styles a month"><Text type="number" min={0} value={p.sample?.making?.monthlyStyles ?? 800} onText={(v) => setP({ ...p, sample: { ...p.sample, making: { ...p.sample?.making, monthlyStyles: Number(v) } } })} /></Field>
        <div className="fl-f fl-wide">Closed days<div className="pl-rows">{off.map((h, i) => <div key={i}><Text type="date" aria-label="Date" value={h.date} onText={(v) => day(i, { date: v })} /><Text aria-label="Holiday" placeholder="Holiday" value={h.name || ''} onText={(v) => day(i, { name: v })} /><Pick aria-label="Work" value={String(h.factor ?? 0)} onText={(v) => day(i, { factor: Number(v) })} options={[['0', 'Closed'], ['0.5', 'Half day'], ['1', 'Working']]} /><Button type="button" size="sm" variant="quiet" aria-label="Remove" onClick={() => setP({ ...p, holidays: off.filter((_, k) => k !== i) })}>✕</Button></div>)}</div><Button type="button" size="sm" onClick={() => setP({ ...p, holidays: [...off, { date: '', name: '', factor: 0 }] })}>+ Day</Button></div>
      </>}
    </SidePanel>
  );
}
