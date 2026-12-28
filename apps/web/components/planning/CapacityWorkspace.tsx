'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { group, sum } from '../../lib/cutting';
import { fmtDate, fmtNum } from '../../lib/format';
import { BEHIND, CapacityData, cells, Head, loadPct, loadTone, slotDays, workDays } from '../../lib/planning';
import { todayDhaka } from '../production/floor';
import { slotOf } from '../../lib/ta';
import { Field, Kpis, LoadError, Pick, PickList, post, SidePanel, Text } from '../fabric/kit';
import Shell from '../Shell';
import { Button, SkeletonTable, ToastProvider, useToast, useFresh } from '../ui';
import { jobText, percentText, useJobFilter } from './parts';

type Job = Head & { id: string; floor: null; lineId: null; lineName: null };
const NONE: Job[] = [], monthNow = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 7), addMonth = (m: string, n: number) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1)).toISOString().slice(0, 7);
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }), days = (slot: string) => { const d = slotDays(slot); return `${d.from.slice(8)}–${d.to.slice(8)}`; }, unitText = (u: string) => u.toLowerCase();

export default function CapacityPage() { return <Shell title="Capacity Plan"><ToastProvider><Workspace /></ToastProvider></Shell>; }

function Workspace() {
  const { show: toast } = useToast(), [from, setFrom] = useState(monthNow), [months, setMonths] = useState('3'), [data, setData] = useState<CapacityData | null>(null), [error, setError] = useState(''), [pick, setPick] = useState(''), [settings, setSettings] = useState(false);
  const asked = useRef(0), load = useCallback(async () => { const n = ++asked.current; try { const d = await api(`/planning/capacity/load?from=${from}&months=${months}`); if (!Array.isArray(d?.sections)) throw new Error('The ERP server is not connected'); if (n === asked.current) { setData(d); setError(''); } } catch (e: any) { if (n === asked.current) setError(e.message); } }, [from, months]);
  useEffect(() => { load(); }, [load]); useFresh(load);
  const jobs = useMemo<Job[]>(() => (data ? Object.entries(data.jobs).map(([id, h]) => ({ ...h, id, floor: null, lineId: null, lineName: null })) : NONE), [data]), f = useJobFilter(jobs, false);
  const map = useMemo(() => data && cells(data, f.on ? new Set(f.shown.map((j) => j.id)) : null), [data, f.on, f.shown]);
  // what is over cannot be planned any more: the figures and the first choice look at the running period and later
  const now = slotOf(todayDhaka()), ahead = map ? [...map].filter(([k, c]) => c.pct && k.split('|')[1] >= now && !k.endsWith(BEHIND)) : [], over = ahead.filter(([, c]) => c.tone === 'due').length, near = ahead.filter(([, c]) => c.tone === 'mid').length, undated = data ? sum(data.sections, (s) => s.undated) : 0;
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
          <div className="pl-grid" data-no-export><table>
            <thead><tr><th rowSpan={2}>Section</th><th rowSpan={2} className="is-behind">Behind</th>{list.map((m) => <th key={m} colSpan={3}>{monthName(m)}</th>)}</tr><tr>{data.slots.map((s) => <th key={s} style={{ position: 'static' }}>{days(s)}</th>)}</tr></thead>
            <tbody>
              {data.sections.map((s) => <tr key={s.section}><th>{s.label}<small title={[s.auto && 'Best month of the last three', s.undated && `${fmtNum(s.undated)} jobs without a date`].filter(Boolean).join(' · ') || undefined}>{fmtNum(s.daily)} {unitText(s.unit)} a day</small></th><td><Behind c={map.get(`${s.section}|${BEHIND}`)!} s={s} on={f.on} pressed={at === `${s.section}|${BEHIND}`} onPick={() => setPick(`${s.section}|${BEHIND}`)} /></td>{data.slots.map((slot) => { const k = `${s.section}|${slot}`, c = map.get(k)!; return <td key={slot}><button type="button" className={`pl-cell ${c.tone ? `is-${c.tone}` : ''} ${f.on && !c.jobs ? 'is-dim' : ''}`} aria-pressed={at === k} aria-label={`${s.label} ${fmtDate(slotDays(slot).from)}`} title={`${fmtNum(Math.round(c.demand))} of ${fmtNum(c.capacity)} ${unitText(s.unit)} · ${c.jobs} jobs`} onClick={() => setPick(k)}><strong>{c.pct === null ? '—' : `${Math.round(c.pct)}%`}</strong><i><i style={{ width: `${Math.min(100, c.pct || 0)}%` }} /></i><small>{c.demand > 0 && fmtNum(Math.round(f.on ? c.mine : c.demand))}</small></button></td>; })}</tr>)}
              {data.samples.map((s) => <tr key={s.section}><th>{s.label}<small>{fmtNum(s.limit)} {s.unit} in 10 days</small></th><td />{s.slots.map((c) => { const pct = loadPct(c.qty, s.limit), t = loadTone(pct, data.thresholds); return <td key={c.slot}><div className={`pl-cell ${t ? `is-${t}` : ''}`} style={{ cursor: 'default' }}><strong>{pct === null ? '—' : `${Math.round(pct)}%`}</strong><i><i style={{ width: `${Math.min(100, pct || 0)}%` }} /></i><small>{c.qty > 0 && fmtNum(c.qty)}</small></div></td>; })}</tr>)}
            </tbody>
          </table></div>
          <Cell data={data} pick={at} map={map} found={f.on ? new Set(f.shown.map((j) => j.id)) : null} />
        </div>
      </>}
      {settings && <Settings onClose={() => setSettings(false)} onSaved={() => { toast('Settings saved'); setSettings(false); load(); }} />}
    </div>
  );
}

/** Open work whose last day has passed, in days of full work. */
const Behind = ({ c, s, on, pressed, onPick }: { c: { demand: number; mine: number; jobs: number }; s: CapacityData['sections'][number]; on: boolean; pressed: boolean; onPick: () => void }) => { const q = Math.round(on ? c.mine : c.demand); return <button type="button" className={`pl-cell ${q ? 'is-due' : ''}`} aria-pressed={pressed} aria-label={`${s.label} behind`} title={`${fmtNum(q)} ${unitText(s.unit)} · ${c.jobs} jobs`} onClick={onPick}><strong>{q ? `${workDays(q, s.daily)} days` : '—'}</strong><small>{q > 0 && fmtNum(q)}</small></button>; };

/** The jobs of the pressed period, the largest first. At first the fullest one that is still to come. */
function Cell({ data, pick, map, found }: { data: CapacityData; pick: string; map: ReturnType<typeof cells>; found: Set<string> | null }) {
  const [section, slot] = pick.split('|'), s = data.sections.find((x) => x.section === section), c = map.get(pick);
  if (!s || !c) return <aside className="pl-side"><p>No job here</p></aside>;
  const by = [...group(data.rows.filter((r) => r.section === section && r.slot === slot && (!found || found.has(r.styleId))), (r) => r.styleId)].map(([id, l]) => ({ id, part: sum(l, (r) => r.part), start: l.map((r) => r.start).sort()[0], end: l.map((r) => r.end).sort().at(-1)!, h: data.jobs[id] })).sort((a, b) => b.part - a.part), free = c.capacity - c.demand;
  return <aside className="pl-side">
    <h3>{s.label} · {slot === BEHIND ? 'Behind' : `${fmtDate(slotDays(slot).from)} to ${fmtDate(slotDays(slot).to)}`}</h3>
    <p>{slot === BEHIND ? `${fmtNum(Math.round(c.demand))} ${unitText(s.unit)} · ${workDays(c.demand, s.daily)} days of work` : <>{fmtNum(Math.round(c.demand))} of {fmtNum(c.capacity)} {unitText(s.unit)} · {fmtNum(Math.abs(Math.round(free)))} {free < 0 ? 'too much' : 'free'}</>}</p>
    <ul>{by.map((j) => <li key={j.id}><button type="button" onClick={() => { window.location.href = `/jobs/${encodeURIComponent(j.h.jobNo)}`; }}><span><b>{jobText(j.h)}</b> {j.h.styleNo}</span><b>{fmtNum(Math.round(j.part))}</b><small>{fmtDate(j.start)} to {fmtDate(j.end)} · Ship {fmtDate(j.h.ccd) || '—'}{j.h.merchandiser ? ` · ${j.h.merchandiser}` : ''}</small></button></li>)}</ul>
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
