'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { demoOutside } from '../../lib/demo-fill';
import { displayJobNo } from '../../lib/display';
import { api } from '../../lib/api';
import { group, sum } from '../../lib/cutting';
import { fmtDate, fmtNum } from '../../lib/format';
import { Advice, BEHIND, CapacityData, Cell, cells, clearBy, daysBetween, Head, loadPct, loadTone, outside, suggest, workDays } from '../../lib/planning';
import { todayDhaka } from '../production/floor';
import { slotName, slotOf } from '../../lib/ta';
import { monthText } from '../../lib/week';
import { Field, LoadError, Pick, PickList, post, SidePanel, Tabs, Text } from '../fabric/kit';
import Shell from '../Shell';
import { Badge, Button, SkeletonTable, ToastProvider, useToast, useFresh } from '../ui';
import { MovePanel } from './MovePanel';
import { pressable, useJobFilter } from './parts';
import './approval.css';

type Job = Head & { id: string; floor: null; lineId: null; lineName: null };
type Out = { section: string; id: string | null; jobNo: string; buyer: string; styleNo: string; ccd: string | null; factory: string; given: number; sent: number; received: number; due: string; order: boolean };
type Outside = { today: string; rows: Out[]; pending: { id: string | null; jobNo: string; buyer: string; styleNo: string; ccd: string; kg: number; days: number }[] };
/** Released fabric waits this long for its factories before it is shown as pending. */
const ALLOCATE_DAYS = 7;
const NONE: Job[] = [], monthNow = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 7), addMonth = (m: string, n: number) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1)).toISOString().slice(0, 7);
const unitText = (u: string) => u.toLowerCase(), pc = (v: number | null) => (v === null ? '—' : `${Math.round(v)}%`), qty = (v: number, unit: string) => (unit.toUpperCase() === 'KG' ? `${fmtNum(Math.round(v / 100) / 10)} ton` : fmtNum(Math.round(v)));
const openAt = (r: Out) => r.received < r.given * 0.97, lateDays = (r: Out, today: string) => (openAt(r) && r.due && r.due < today ? daysBetween(r.due, today) : 0);

export default function CapacityPage() { return <Shell title="Capacity"><ToastProvider><Workspace /></ToastProvider></Shell>; }

/** Load of every section for one ten-day slot or one month: in our own factory against outside, with the mark of our capacity. Work counts as ours until it is really given out. */
function Workspace() {
  const { show: toast } = useToast(), today = todayDhaka(), now = slotOf(today), ask = typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('at') || '', from = monthNow();
  const [kind, setKind] = useState<'slot' | 'month'>('slot'), [at, setAt] = useState(() => (/^\d{4}-\d{2}-[123]$/.test(ask.split('|')[1] || '') ? ask.split('|')[1] : now)), [section, setSection] = useState(ask.split('|')[0].replace('~out', '') || 'knitting'), [factory, setFactory] = useState(''), [data, setData] = useState<CapacityData | null>(null), [out, setOut] = useState<Outside | null>(null), [error, setError] = useState(''), [move, setMove] = useState<{ section: string; id: string; advice?: Advice; out?: boolean } | null>(null), [settings, setSettings] = useState(false);
  const load = useCallback(async () => { try { const [d, o] = await Promise.all([api(`/planning/capacity/load?from=${from}&months=6`), api('/planning/capacity/outside').catch(() => null)]); if (!Array.isArray(d?.sections)) throw new Error('The ERP server is not connected'); setData(d); if (Array.isArray(o?.rows)) setOut(o); setError(''); } catch (e: any) { setError(e.message); } }, [from]);
  useEffect(() => { load(); }, [load]); useFresh(load);
  const jobs = useMemo<Job[]>(() => (data ? Object.entries(data.jobs).map(([id, h]) => ({ ...h, id, floor: null, lineId: null, lineName: null })) : NONE), [data]), f = useJobFilter(jobs, false), found = useMemo(() => (f.on ? new Set(f.shown.map((j) => j.id)) : null), [f.on, f.shown]);
  // A request of Planning without a work order is still our own work.
  const real = useMemo(() => { if (!data) return null; const given = new Set((out?.rows || []).filter((r) => r.order && r.id).map((r) => `${r.section}|${r.id}`)); return { ...data, rows: data.rows.map((r) => (r.out && r.asked && out && !given.has(`${r.section}|${r.styleId}`) ? { ...r, out: undefined } : r)) } as CapacityData; }, [data, out]);
  const map = useMemo(() => real && cells(real, found, now), [real, found, now]);
  if (!data || !real || !map) return <div className="fl-page"><LoadError error={error} retry={load} />{!error && <SkeletonTable rows={8} />}</div>;
  const months = [...new Set(data.slots.map((s) => s.slice(0, 7)))], periods = kind === 'month' ? months : data.slots.filter((s) => s >= now || s.slice(0, 7) === now.slice(0, 7)), slotsOf = (p: string) => (kind === 'month' ? data.slots.filter((s) => s.startsWith(p)) : [p]), period = periods.includes(at) ? at : kind === 'month' ? at.slice(0, 7) : periods.find((p) => p.startsWith(at)) || now, nameOf = (p: string) => (kind === 'month' ? monthText(p) : slotName(p));
  const total = (s: string, slots: string[]) => { const own = slots.map((x) => map.get(`${s}|${x}`)!).filter(Boolean), away = slots.map((x) => map.get(`${outside(s)}|${x}`)!).filter(Boolean), pick = (c: Cell) => (found ? c.mine : c.demand); return { own: sum(own, pick), out: sum(away, pick), cap: sum(own, (c) => c.capacity) }; };
  const s = data.sections.find((x) => x.section === section) || data.sections[0], slots = slotsOf(period), i = periods.indexOf(period);
  const demo = !!out && ['printing', 'embroidery'].includes(s.section) && !out.rows.some((r) => r.section === s.section && r.order), mine: Out[] = demo ? demoOutside(s.section, today) : (out?.rows || []).filter((r) => r.section === s.section && r.order && (!found || (r.id && found.has(r.id))) && (openAt(r) || (r.due && slots.includes(slotOf(r.due))))), waiting = s.section === 'knitting' ? (out?.pending || []).filter((p) => p.days > ALLOCATE_DAYS) : [];
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      {f.bar(<><Tabs value={kind} onChange={(k) => { setKind(k); setAt(k === 'month' ? period.slice(0, 7) : period === from ? now : `${period}-1`); }} items={[['slot', 'Slot'], ['month', 'Month']]} /><span className="pl-when"><Button aria-label="Earlier" disabled={i <= 0} onClick={() => setAt(periods[i - 1])}>←</Button><PickList aria-label="Period" value={period} onText={setAt} options={periods.map((p) => [p, nameOf(p)] as [string, string])} /><Button aria-label="Later" disabled={i >= periods.length - 1} onClick={() => setAt(periods[i + 1])}>→</Button></span><Button onClick={() => { window.location.href = '/modules/subcontract'; }}>Subcontract orders</Button>{data.can && <Button onClick={() => setSettings(true)}>Settings</Button>}</>)}
      <section className="ap-card cp"><div className="cp-key"><span><i className="is-own" />In-house</span><span><i className="is-away" />Outside</span><span><i className="is-cap" />Our capacity</span></div>
        {data.sections.map((x) => { const t = total(x.section, slots), all = t.own + t.out, top = Math.max(all, t.cap) * 1.04 || 1, pct = loadPct(t.own, t.cap), tone = loadTone(pct, data.thresholds), behind = map.get(`${x.section}|${BEHIND}`)!, left = found ? behind.mine : behind.demand, clear = left > 0 ? clearBy(x, map, now) : null, near = periods.slice(Math.max(0, i - 1), i + 4);
          return <button key={x.section} type="button" className="cp-row" aria-pressed={x.section === s.section} onClick={() => { setSection(x.section); setFactory(''); }}>
            <span className="cp-name"><b>{x.label}</b><small>{qty(all, x.unit)} {x.unit.toUpperCase() === 'KG' ? '' : unitText(x.unit)} in all</small></span>
            <span className="cp-bar" title={`In-house ${fmtNum(Math.round(t.own))}, outside ${fmtNum(Math.round(t.out))}, capacity ${fmtNum(t.cap)} ${unitText(x.unit)}`}><i className="is-own" style={{ width: `${(t.own / top) * 100}%` }}>{t.own / top > 0.14 && `${qty(t.own, x.unit)}${t.out > 0 ? ` · ${Math.round((t.own / all) * 100)}%` : ''}`}</i>{t.out > 0 && <i className="is-away" style={{ width: `${(t.out / top) * 100}%` }}>{t.out / top > 0.14 && `${qty(t.out, x.unit)} · ${Math.round((t.out / all) * 100)}%`}</i>}{t.cap > 0 && <u style={{ left: `${(t.cap / top) * 100}%` }} />}</span>
            <span className={`cp-pct is-${tone || 'none'}`}><b>{pc(pct)}</b><small>of {qty(t.cap, x.unit)}</small></span>
            <span className="cp-near">{near.map((p) => { const n = total(x.section, slotsOf(p)), v = loadPct(n.own, n.cap); return <i key={p} title={`${nameOf(p)}: ${pc(v)}`} data-now={p === period || undefined}><i className={`is-${loadTone(v, data.thresholds) || 'none'}`} style={{ height: `${Math.min(100, (v || 0) / 1.5)}%` }} /></i>; })}</span>
            <span className={`cp-behind ${left > 0 ? 'is-late' : ''}`}>{left > 0 ? <><b>{workDays(left, x.daily)} days behind</b>{clear && <small>clear on {fmtDate(clear)}</small>}</> : ''}</span>
          </button>; })}
      </section>
      <div className={mine.length || waiting.length ? 'cp-two' : 'cp-two is-one'}>
        {(mine.length > 0 || waiting.length > 0) && <Factories demo={demo} rows={mine} waiting={waiting} unit={s.unit} label={s.label} today={today} picked={factory} onPick={setFactory} />}
        <Side data={real} section={s} slots={slots} name={nameOf(period)} map={map} found={found} today={today} factory={factory} given={mine} onBack={() => setFactory('')} onMove={setMove} />
      </div>
      {move && <MovePanel key={`${move.section}${move.id}`} {...move} data={real} map={map} today={today} onClose={() => setMove(null)} onSaved={(t) => { toast(t); setMove(null); load(); }} />}
      {settings && <Settings onClose={() => setSettings(false)} onSaved={() => { toast('Settings saved'); setSettings(false); load(); }} />}
    </div>
  );
}

/** The factories outside of one section: what each was given, sent and gave back, and what is late. */
function Factories({ demo, rows, waiting, unit, label, today, picked, onPick }: { demo: boolean; rows: Out[]; waiting: Outside['pending']; unit: string; label: string; today: string; picked: string; onPick: (f: string) => void }) {
  const by = [...group(rows, (r) => r.factory)].map(([name, l]) => ({ name, l, given: sum(l, (r) => r.given), sent: sum(l, (r) => r.sent), back: sum(l, (r) => r.received), at: sum(l, (r) => Math.max(0, r.sent - r.received)), late: l.filter((r) => lateDays(r, today) > 0).length })).sort((a, b) => b.given - a.given), n = (v: number) => fmtNum(Math.round(v));
  return <section className="ap-card"><h3>{label}: factories outside, {unitText(unit)} {demo && <Badge tone="quiet">Demo</Badge>}</h3>
    {!by.length ? <p>Nothing is outside</p> : <div className="ap-scroll"><table className="ap-tab"><thead><tr><th>Factory</th><th>Jobs</th><th>Given</th><th>Sent</th><th>Received</th><th>At the factory</th><th>Balance</th><th>Late jobs</th></tr></thead><tbody>
      {by.map((x) => <tr key={x.name} {...pressable(() => onPick(picked === (x.name || ' ') ? '' : x.name || ' '))} aria-selected={picked === (x.name || ' ')}><td>{x.name || 'Factory not written'}</td><td>{n(x.l.length)}</td><td>{n(x.given)}</td><td>{n(x.sent)}</td><td>{n(x.back)}</td><td>{n(x.at)}</td><td>{n(Math.max(0, x.given - x.back))}</td><td className={x.late ? 'is-late' : ''}>{x.late}</td></tr>)}
    </tbody></table></div>}
    {waiting.length > 0 && <><h3>Allocation pending</h3><div className="ap-scroll"><table className="ap-tab"><thead><tr><th>Buyer</th><th>Job</th><th>Kg</th><th>Released</th><th>Ship date</th></tr></thead><tbody>{waiting.map((p) => <tr key={p.jobNo + p.kg}><td>{p.buyer}</td><td>{displayJobNo(p.jobNo)}</td><td>{n(p.kg)}</td><td className="is-late">{p.days} days ago</td><td>{fmtDate(p.ccd) || '—'}</td></tr>)}</tbody></table></div></>}
  </section>;
}

/** The jobs of the period, the largest first, and how it gets back under its capacity. With a factory: its jobs. A job opens to be moved. */
function Side({ data, section: s, slots, name, map, found, today, factory, given, onBack, onMove }: { data: CapacityData; section: CapacityData['sections'][number]; slots: string[]; name: string; map: Map<string, Cell>; found: Set<string> | null; today: string; factory: string; given: Out[]; onBack: () => void; onMove: (m: { section: string; id: string; advice?: Advice; out?: boolean }) => void }) {
  const [all, setAll] = useState(false), ideas = useMemo(() => new Map(slots.flatMap((slot) => suggest(data, map, s.section, slot, today)).map((a) => [a.styleId, a])), [data, map, s, slots.join(), today]), unit = unitText(s.unit);
  useEffect(() => setAll(false), [s.section, factory, name]);
  if (factory) { const l = given.filter((r) => (r.factory || ' ') === factory).sort((a, b) => lateDays(b, today) - lateDays(a, today) || (a.due || '9').localeCompare(b.due || '9')); return <section className="ap-card"><h3>{factory.trim() || 'Factory not written'}, {fmtNum(l.length)} jobs <Button size="sm" onClick={onBack}>In-house jobs</Button></h3><div className="ap-scroll cp-jobs"><table className="ap-tab"><thead><tr><th>Buyer</th><th>Job</th><th>Given</th><th>Sent</th><th>Received</th><th>Due back</th><th>Status</th></tr></thead><tbody>{l.slice(0, all ? undefined : 40).map((r) => { const late = lateDays(r, today); return <tr key={`${r.id}${r.jobNo}`} {...(r.id && data.rows.some((x) => x.styleId === r.id && x.section === s.section) ? pressable(() => onMove({ section: s.section, id: r.id!, out: true })) : {})}><td>{r.buyer}</td><td>{displayJobNo(r.jobNo)}</td><td>{fmtNum(r.given)}</td><td>{fmtNum(r.sent)}</td><td>{fmtNum(r.received)}</td><td>{fmtDate(r.due) || '—'}</td><td>{late ? <Badge tone="balance">{late} days late</Badge> : !openAt(r) ? <Badge tone="done">Received</Badge> : r.received ? <Badge tone="info">Coming back</Badge> : r.sent ? <Badge tone="mid">Sent</Badge> : <Badge tone="quiet">Not sent</Badge>}</td></tr>; })}</tbody></table></div>{l.length > 40 && !all && <Button size="sm" onClick={() => setAll(true)}>All {fmtNum(l.length)} jobs</Button>}</section>; }
  const free = sum(slots, (x) => { const c = map.get(`${s.section}|${x}`); return c ? c.capacity - c.demand : 0; }), by = [...group(data.rows.filter((r) => r.section === s.section && slots.includes(r.slot) && !r.out && (!found || found.has(r.styleId))), (r) => r.styleId)].map(([id, l]) => ({ id, part: sum(l, (r) => r.part), start: l.map((r) => r.start).sort()[0], end: l.map((r) => r.end).sort().at(-1)!, h: data.jobs[id] })).filter((j) => j.h).sort((a, b) => Number(ideas.has(b.id)) - Number(ideas.has(a.id)) || b.part - a.part);
  return <section className="ap-card"><h3>{s.label} in-house, {name} <span className={free < 0 ? 'is-late' : 'is-free'}>{free < 0 ? `over by ${qty(-free, s.unit)}` : `room for ${qty(free, s.unit)}`} {s.unit.toUpperCase() === 'KG' ? '' : unit}</span></h3>
    {!by.length ? <p>No job</p> : <div className="ap-scroll cp-jobs"><table className="ap-tab"><thead><tr><th>Buyer</th><th>Job</th><th>{s.unit.toUpperCase() === 'KG' ? 'Kg' : 'Pcs'}</th><th>T&amp;A</th><th>Ship date</th><th>To get under 100%</th></tr></thead><tbody>{by.slice(0, all ? undefined : 40).map((j) => { const a = ideas.get(j.id); return <tr key={j.id} {...pressable(() => onMove({ section: s.section, id: j.id, advice: a }))}><td>{j.h.buyer}</td><td>{displayJobNo(j.h.jobNo)}</td><td>{fmtNum(Math.round(j.part))}</td><td>{fmtDate(j.start)} to {fmtDate(j.end)}</td><td>{fmtDate(j.h.ccd) || '—'}</td><td>{a ? <Badge tone="info">{a.kind === 'DATE' ? (a.start < today ? `Longer, to ${fmtDate(a.end)}` : `Move to ${fmtDate(a.start)}`) : `${fmtNum(a.qty)} ${unit} outside`}</Badge> : ''}</td></tr>; })}</tbody></table></div>}{by.length > 40 && !all && <Button size="sm" onClick={() => setAll(true)}>All {fmtNum(by.length)} jobs</Button>}</section>;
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
