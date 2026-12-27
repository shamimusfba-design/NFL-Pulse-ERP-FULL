'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { group, sum } from '../../lib/cutting';
import { fmtDate, fmtNum } from '../../lib/format';
import { CapacityData, cells, Head, loadPct, loadTone, slotDays } from '../../lib/planning';
import { Field, Kpis, LoadError, Pick, PickList, post, SidePanel, Text, Tools } from '../fabric/kit';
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
  const over = map ? [...map.values()].filter((c) => c.tone === 'due').length : 0, near = map ? [...map.values()].filter((c) => c.tone === 'mid').length : 0, undated = data ? sum(data.sections, (s) => s.undated) : 0;
  const peak = map && [...map].filter(([, c]) => c.pct).sort((a, b) => b[1].pct! - a[1].pct!)[0], peakAt = peak && data!.sections.find((s) => s.section === peak[0].split('|')[0]);
  const list = data ? Array.from({ length: data.months }, (_, i) => addMonth(data.from, i)) : [];
  return (
    <div className="fl-page">
      <Tools>
        <Button aria-label="Earlier" onClick={() => setFrom(addMonth(from, -Number(months)))}>←</Button><Text type="month" aria-label="From month" value={from} onText={(v) => /^\d{4}-\d{2}$/.test(v) && setFrom(v)} style={{ width: 160 }} /><PickList aria-label="Months" value={months} onText={setMonths} options={[['1', '1 month'], ['3', '3 months'], ['6', '6 months']]} /><Button aria-label="Later" onClick={() => setFrom(addMonth(from, Number(months)))}>→</Button>
        <span className="spacer" />{data?.can && <Button onClick={() => setSettings(true)}>Settings</Button>}
      </Tools>
      {f.bar()}
      <LoadError error={error} retry={load} />
      {!data || !map ? !error && <SkeletonTable rows={8} /> : <>
        <Kpis items={[{ label: 'Over capacity', value: over, unit: 'periods', tone: over ? 'red' : 'green' }, { label: 'Nearly full', value: near, unit: 'periods', tone: near ? 'amber' : 'green' }, { label: 'Highest load', value: peak ? percentText(Math.round(peak[1].pct!)) : '—', unit: peakAt ? `${peakAt.label}, ${fmtDate(slotDays(peak![0].split('|')[1]).from)}` : undefined, tone: peak?.[1].tone === 'due' ? 'red' : 'blue' }, { label: f.on ? 'Jobs found' : 'Jobs in the plan', value: f.shown.length, unit: 'jobs', tone: 'blue' }, { label: 'Steps without a date', value: undated, unit: 'not in the load', tone: undated ? 'amber' : 'green' }]} />
        <div className="pl-cap">
          <div className="pl-grid" data-no-export><table>
            <thead><tr><th rowSpan={2}>Section</th>{list.map((m) => <th key={m} colSpan={3}>{monthName(m)}</th>)}</tr><tr>{data.slots.map((s) => <th key={s} style={{ position: 'static' }}>{days(s)}</th>)}</tr></thead>
            <tbody>
              {data.sections.map((s) => <tr key={s.section}><th>{s.label}<small>{fmtNum(s.daily)} {unitText(s.unit)} a day{s.undated ? ` · ${fmtNum(s.undated)} no date` : ''}</small></th>{data.slots.map((slot) => { const k = `${s.section}|${slot}`, c = map.get(k)!; return <td key={slot}><button type="button" className={`pl-cell ${c.tone ? `is-${c.tone}` : ''} ${f.on && !c.jobs ? 'is-dim' : ''}`} aria-pressed={pick === k} aria-label={`${s.label} ${fmtDate(slotDays(slot).from)}`} title={`${fmtNum(Math.round(c.demand))} of ${fmtNum(c.capacity)} ${unitText(s.unit)}`} onClick={() => setPick(pick === k ? '' : k)}><strong>{c.pct === null ? '—' : `${Math.round(c.pct)}%`}</strong><i><i style={{ width: `${Math.min(100, c.pct || 0)}%` }} /></i><small>{c.demand > 0 && <><span>{fmtNum(Math.round(f.on ? c.mine : c.demand))}</span><span>{c.jobs} jobs</span></>}</small></button></td>; })}</tr>)}
              {data.samples.map((s) => <tr key={s.section}><th>{s.label}<small>{fmtNum(s.limit)} {s.unit} in 10 days</small></th>{s.slots.map((c) => { const pct = loadPct(c.qty, s.limit), t = loadTone(pct, data.thresholds); return <td key={c.slot}><div className={`pl-cell ${t ? `is-${t}` : ''}`} style={{ cursor: 'default' }}><strong>{pct === null ? '—' : `${Math.round(pct)}%`}</strong><i><i style={{ width: `${Math.min(100, pct || 0)}%` }} /></i><small>{c.qty > 0 && fmtNum(c.qty)}</small></div></td>; })}</tr>)}
            </tbody>
          </table></div>
          <Cell data={data} pick={pick} map={map} found={f.on ? new Set(f.shown.map((j) => j.id)) : null} />
        </div>
      </>}
      {settings && <Settings onClose={() => setSettings(false)} onSaved={() => { toast('Settings saved'); setSettings(false); load(); }} />}
    </div>
  );
}

/** The jobs behind the pressed period, or the fullest periods. */
function Cell({ data, pick, map, found }: { data: CapacityData; pick: string; map: ReturnType<typeof cells>; found: Set<string> | null }) {
  const [section, slot] = pick.split('|'), s = data.sections.find((x) => x.section === section), c = map.get(pick);
  if (!s || !c) {
    const full = [...map].filter(([, x]) => x.pct && x.pct > data.thresholds.greenMax).sort((a, b) => b[1].pct! - a[1].pct!).slice(0, 12);
    return <aside className="pl-side"><h3>Fullest periods</h3>{full.length ? <ul>{full.map(([k, x]) => { const [a, b] = k.split('|'); return <li key={k}><button type="button" disabled style={{ cursor: 'default' }}><span>{data.sections.find((y) => y.section === a)!.label}</span><b style={{ color: `var(--nos-${x.tone === 'due' ? 'balance' : 'mid'})` }}>{Math.round(x.pct!)}%</b><small>{fmtDate(slotDays(b).from)} to {fmtDate(slotDays(b).to)}</small></button></li>; })}</ul> : <p>No period is full</p>}</aside>;
  }
  const by = [...group(data.rows.filter((r) => r.section === section && r.slot === slot && (!found || found.has(r.styleId))), (r) => r.styleId)].map(([id, l]) => ({ id, part: sum(l, (r) => r.part), start: l.map((r) => r.start).sort()[0], end: l.map((r) => r.end).sort().at(-1)!, h: data.jobs[id] })).sort((a, b) => b.part - a.part), free = c.capacity - c.demand;
  return <aside className="pl-side">
    <h3>{s.label} · {fmtDate(slotDays(slot).from)} to {fmtDate(slotDays(slot).to)}</h3>
    <p>{fmtNum(Math.round(c.demand))} of {fmtNum(c.capacity)} {unitText(s.unit)} · {fmtNum(Math.abs(Math.round(free)))} {free < 0 ? 'too much' : 'free'}</p>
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
        <div className="fl-f fl-wide">Capacity a day<div className="pl-rows is-caps">{Object.entries<any>(p.bulk).map(([k, b]) => <div key={k}><span>{b.label || k}</span><Text type="number" min={0} aria-label={`${b.label || k} capacity`} value={b.dailyCapacity} onText={(v) => bulk(k, { dailyCapacity: Number(v) })} /><span>{unitText(b.unit || 'pcs')}</span><label title="Works on Sunday"><input type="checkbox" aria-label={`${b.label || k} on Sunday`} checked={Number(b.sundayFactor ?? (k === 'knitting' ? 0.5 : 0)) > 0} onChange={(e) => bulk(k, { sundayFactor: e.target.checked ? 0.5 : 0 })} /> Sunday</label></div>)}</div></div>
        <Field label="Sample dyeing, colours in 10 days"><Text type="number" min={0} value={p.sample?.dyeing?.slotCapacity ?? 185} onText={(v) => setP({ ...p, sample: { ...p.sample, dyeing: { ...p.sample?.dyeing, slotCapacity: Number(v) } } })} /></Field>
        <Field label="Sample making, styles a month"><Text type="number" min={0} value={p.sample?.making?.monthlyStyles ?? 800} onText={(v) => setP({ ...p, sample: { ...p.sample, making: { ...p.sample?.making, monthlyStyles: Number(v) } } })} /></Field>
        <div className="fl-f fl-wide">Closed days<div className="pl-rows">{off.map((h, i) => <div key={i}><Text type="date" aria-label="Date" value={h.date} onText={(v) => day(i, { date: v })} /><Text aria-label="Holiday" placeholder="Holiday" value={h.name || ''} onText={(v) => day(i, { name: v })} /><Pick aria-label="Work" value={String(h.factor ?? 0)} onText={(v) => day(i, { factor: Number(v) })} options={[['0', 'Closed'], ['0.5', 'Half day'], ['1', 'Working']]} /><Button type="button" size="sm" variant="quiet" aria-label="Remove" onClick={() => setP({ ...p, holidays: off.filter((_, k) => k !== i) })}>✕</Button></div>)}</div><Button type="button" size="sm" onClick={() => setP({ ...p, holidays: [...off, { date: '', name: '', factor: 0 }] })}>+ Day</Button></div>
      </>}
    </SidePanel>
  );
}
