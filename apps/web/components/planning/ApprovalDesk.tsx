'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo, jobWithBuyer } from '../../lib/display';
import { group, sum } from '../../lib/cutting';
import { fmtDate, fmtNum } from '../../lib/format';
import { isOff } from '../../lib/gantt';
import { addDays, type CapacityData, daysBetween, earlier, fullRows, LOAD_ROW, loadPct, loadTone, type PlanData, type PlanRow } from '../../lib/planning';
import { isWeek, monthText, weekEnd, weekName, weekOf } from '../../lib/week';
import { post, Text } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import { type Check, QuotaBadge, QuotaCheck } from '../quota/QuotaCheck';
import { Alert, Badge, Button, SkeletonTable, useFresh, useToast } from '../ui';
import { DateInput } from '../ui/DateInput';
import { type Detail, JobWorkflowPanel, ONE_DATE, TNA_LABEL, useReleaseLines } from '../workflow/JobWorkflowPanel';
import { floorText, LineRating, type RatedLine } from './LineRating';
import { pressable } from './parts';
import { PartsPanel } from './PartsPanel';
import { SlotCells, useSections } from './SlotLoad';
import './approval.css';

type Req = { styleId: string; jobNo: string; buyer: string; styleNo: string; item: string | null; qty: number; merchandiser: string | null; shipDate: string | null; fabric: { status: string; finishKg: number | null }; tna: { status: string }; quota?: Check | null; nextAction: string; ageDays: number };
export type FloorRate = { floor: string; lines: number; perDay: number; made: number | null; madeOn: string | null };
type Rows = Record<string, { s: string; e: string; d?: number }>;
export const toSew = (j: PlanRow) => (j.shipped ? 0 : Math.max(0, j.orderQty - j.sewn)), floorOf = (j: PlanRow) => (j.floor ? `${String(j.factory || 'NFL').toUpperCase()}|${j.floor}` : ''), floorName = (k: string) => { const [f, ...r] = k.split('|'); return floorText(f, r.join('|')); };
export const closedOf = (d?: CapacityData | null) => new Set((d?.holidays || []).filter((h) => !(Number(h.factor ?? 0) > 0)).map((h) => h.date.slice(0, 10)));
export const workdays = (from: string, to: string, off: Set<string>) => { let n = 0; for (let d = from; d <= to; d = addDays(d, 1)) if (!isOff(d, off)) n++; return n; };
export const weeksFrom = (day: string, n: number) => { const out: string[] = []; for (let d = day; out.length < n; d = addDays(weekEnd(weekOf(d)), 1)) out.push(weekOf(d)); return out; };

/** Pieces still to sew by ship week and floor, against what the floor makes in that week. With a job: the load without it and with it, on every floor. */
export function FloorWeeks({ jobs, rates, off, from, count, add }: { jobs: PlanRow[]; rates: FloorRate[]; off: Set<string>; from: string; count: number; add?: { id: string; qty: number; ccd: string | null } }) {
  const weeks = weeksFrom(from, count), by = useMemo(() => { const m = new Map<string, number>(); for (const j of jobs) { const k = floorOf(j), w = weekOf(j.ccd); if (!k || !isWeek(w) || j.id === add?.id) continue; const q = toSew(j); if (q) m.set(`${k}~${w}`, (m.get(`${k}~${w}`) || 0) + q); } return m; }, [jobs, add?.id]), mine = add?.ccd ? weekOf(add.ccd) : '';
  return <div className="ap-scroll" data-no-export><table className="ap-tab"><thead><tr><th>Floor</th>{weeks.map((w) => <th key={w} className={w === mine ? 'is-own' : ''}>{weekName(w)}<br /><small>{fmtDate(w).slice(0, 6)}</small></th>)}</tr></thead><tbody>{rates.map((r) => <tr key={r.floor}><td>{floorName(r.floor)}</td>{weeks.map((w) => { const q = by.get(`${r.floor}~${w}`) || 0, cap = r.perDay * Math.max(1, workdays(w, weekEnd(w), off)), was = Math.round(loadPct(q, cap) || 0), now = w === mine ? Math.round(loadPct(q + add!.qty, cap) || 0) : was; return <td key={w} className={`sl-cell is-${loadTone(now, { greenMax: 85, amberMax: 100 }) || 'none'}`}><small>{fmtNum(q)}</small><b>{was !== now && <i>{was}%</i>}{now}%</b></td>; })}</tr>)}</tbody></table></div>;
}

/** What waits for Central Planning: the requests at the left, one job step by step at the right. Planning only checks here, it enters nothing of the order. */
export default function ApprovalDesk({ onChanged }: { onChanged: () => void }) {
  const { show: toast } = useToast(), today = todayDhaka(), [list, setList] = useState<Req[] | null>(null), [error, setError] = useState(''), [open, setOpen] = useState(''), [q, setQ] = useState(''), [plan, setPlan] = useState<PlanData | null>(null), [rates, setRates] = useState<FloorRate[]>([]), [old, setOld] = useState('');
  const load = useCallback(async () => { try { const d = await api('/planning/approvals/queue'); if (!Array.isArray(d?.bulk)) throw new Error('The ERP server is not connected'); setList(d.bulk); setError(''); } catch (e: any) { setError(e.message); } }, []);
  useEffect(() => { load(); api('/planning/board').then((d) => Array.isArray(d?.jobs) && setPlan(d)).catch(() => {}); api('/planning/floor-rates').then((d) => Array.isArray(d) && setRates(d)).catch(() => {}); }, [load]); useFresh(load);
  const sections = useSections(today.slice(0, 7)), off = useMemo(() => closedOf(sections.data), [sections.data]), shown = (list || []).filter((r) => `${r.jobNo} ${displayJobNo(r.jobNo)} ${r.buyer} ${r.styleNo} ${r.merchandiser || ''}`.toLowerCase().includes(q.toLowerCase())), row = list?.find((r) => r.styleId === open);
  const saved = (t: string, stay = false) => { toast(t); if (!stay) setOpen(''); load(); onChanged(); };
  if (!list) return error ? <Alert tone="danger" action={<Button size="sm" onClick={load}>Retry</Button>}>{error}</Alert> : <SkeletonTable rows={8} />;
  return <div className="ap">
    <aside className="ap-card"><Text aria-label="Search job, buyer or merchandiser" placeholder="Job, buyer or merchandiser" value={q} onText={setQ} style={{ marginBottom: 8, width: '100%' }} />
      <div className="ap-list"><button type="button" aria-pressed={!row} onClick={() => setOpen('')}><b>All requests</b><em>{fmtNum(list.length)}</em><small>{fmtNum(sum(list, (r) => r.qty))} pcs</small></button>
        {shown.map((r) => <button key={r.styleId} type="button" aria-pressed={open === r.styleId} onClick={() => setOpen(r.styleId)}><b>{jobWithBuyer(r.jobNo, r.buyer)}</b><em className={r.ageDays > 3 ? 'is-late' : ''}>{r.ageDays ? `${r.ageDays} days` : 'Today'}</em><small>{[r.item, `${fmtNum(r.qty)} pcs`].filter(Boolean).join(' · ')}</small><small>Ship {fmtDate(r.shipDate) || '—'} · {r.nextAction}</small></button>)}
      </div></aside>
    {row ? <Job key={row.styleId} row={row} today={today} plan={plan} rates={rates} off={off} sections={sections} onSaved={saved} onOld={() => setOld(row.styleId)} />
      : <div className="ap-main"><Summary list={list} plan={plan} today={today} onOpen={setOpen} />{plan && rates.length > 0 && <section className="ap-card"><h3>Pieces to sew by ship week and floor</h3><FloorWeeks jobs={plan.jobs} rates={rates} off={off} from={today} count={8} /></section>}</div>}
    {old && <JobWorkflowPanel styleId={old} onClose={() => { setOld(''); load(); }} onChanged={(t) => saved(t, true)} />}
  </div>;
}

/** Requests, waiting time and the load of the coming months of each buyer. */
function Summary({ list, plan, today, onOpen }: { list: Req[]; plan: PlanData | null; today: string; onOpen: (id: string) => void }) {
  const months = Array.from({ length: 5 }, (_, i) => { const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + i); return d.toISOString().slice(0, 7); }), by = [...group(list, (r) => r.buyer)].sort((a, b) => sum(b[1], (r) => r.qty) - sum(a[1], (r) => r.qty));
  return <section className="ap-card"><h3>Requests and month load by buyer</h3>{!list.length ? <p>Nothing is waiting for Planning</p> : <div className="ap-scroll" data-no-export><table className="ap-tab"><thead><tr><th>Buyer</th><th>Requests</th><th>Pcs</th><th>Longest waiting</th>{months.map((m) => <th key={m}>{monthText(m)}</th>)}</tr></thead><tbody>
    {by.map(([buyer, l]) => { const wait = Math.max(...l.map((r) => r.ageDays)); return <tr key={buyer} {...pressable(() => onOpen(l[0].styleId))}><td>{buyer}</td><td>{l.length}</td><td>{fmtNum(sum(l, (r) => r.qty))}</td><td className={wait > 3 ? 'is-late' : ''}>{wait} days</td>{months.map((m) => <td key={m}>{plan ? fmtNum(sum(plan.jobs.filter((j) => j.buyer === buyer && j.ccd?.startsWith(m) && !j.shipped), (j) => j.orderQty)) : ''}</td>)}</tr>; })}
  </tbody></table></div>}</section>;
}

const STEPS = ['Ship week load', 'T&A', 'Sewing line', 'Release'];
function Job({ row, today, plan, rates, off, sections, onSaved, onOld }: { row: Req; today: string; plan: PlanData | null; rates: FloorRate[]; off: Set<string>; sections: ReturnType<typeof useSections>; onSaved: (t: string, stay?: boolean) => void; onOld: () => void }) {
  const id = row.styleId, bulk = `/merch/bulk/jobs/${id}`, desk = `/planning/approvals/jobs/${id}`;
  const [d, setD] = useState<Detail | null>(null), [rows, setRows] = useState<Rows>({}), [step, setStep] = useState(1), [line, setLine] = useState<RatedLine | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [room, setRoom] = useState(false), [why, setWhy] = useState(''), [ticks, setTicks] = useState({ tna: false, sheet: false }), [back, setBack] = useState<{ doc: string; reason: string } | null>(null), [parts, setParts] = useState(false);
  const load = useCallback(async () => { const x: Detail = await api(bulk); if (!x?.steps) throw new Error('The ERP server is not connected'); setD(x); setRows(x.stepData.TNA?.rows || {}); return x; }, [bulk]);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [load]);
  const run = async (f: () => Promise<unknown>) => { setBusy(true); setError(''); try { await f(); } catch (e: any) { setError(e.message); await load().catch(() => {}); } finally { setBusy(false); } };
  const w = d?.steps || {}, has = (k: string) => ['SENT', 'DONE'].includes(w[k]), sheet = d?.stepData.FABRIC_SHEET || {}, tna = d?.stepData.TNA || {}, dirty = JSON.stringify(rows) !== JSON.stringify(tna.rows || {}), kg = Number(sheet.finishKg || row.fabric.finishKg || 0), dated = Object.keys(TNA_LABEL).filter((k) => rows[k]), empty = dated.some((k) => !rows[k].s || !rows[k].e);
  const edit = w.TNA === 'SENT', live = sections.data && sections.map ? { data: sections.data, map: sections.map, today } : null, full = live && !empty ? fullRows(live.data, live.map, id, rows, row.qty, kg, today) : [], easy = useMemo(() => (live && edit && !empty && full.length ? earlier(live.data, live.map, id, rows, row.qty, kg, today) : null), [sections.map, rows, edit]);
  const past = dated.filter((k) => rows[k].s && rows[k].s < today), late = row.shipDate && dated.some((k) => rows[k].e > row.shipDate!), release = useReleaseLines(desk, w.FABRIC_SHEET === 'DONE' || w.FABRIC_SHEET === 'SENT');
  const saveDates = () => post(`${bulk}/tna`, { rows: Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, ONE_DATE.includes(k) ? { ...r, e: r.s } : r])) }, 'PUT');
  const next = () => run(async () => { if (step === 2 && dirty) { await saveDates(); await load(); } setStep(step + 1); });
  /** One press: the signed papers, both approvals, the sewing line and the knitting lines. After an error it goes on from where it stood. */
  const finish = () => run(async () => {
    let x = await load();
    if (x.steps.FABRIC_SHEET === 'SENT') { if (!x.stepData.FABRIC_SHEET?.signedCopy) await post(`${desk}/signed-copy`, { doc: 'FABRIC_SHEET' }, 'PUT'); await post(`${bulk}/fabric-sheet/approve`, { quotaReason: why.trim() || undefined }); x = await load(); }
    if (x.steps.TNA === 'SENT') { if (!x.stepData.TNA?.signedCopy) await post(`${desk}/signed-copy`, { doc: 'TNA' }, 'PUT'); await post(`${bulk}/tna/approve`); x = await load(); }
    if (line && x.steps.TNA === 'DONE') await post(`/planning/gantt/styles/${id}`, { lineId: line.lineId, startDate: line.start, onOverlap: 'PUSH' }, 'PUT');
    if (!x.stepData.FABRIC_SHEET?.release) await post(`${desk}/release`, release.body);
    onSaved(`${jobWithBuyer(row.jobNo, row.buyer)} released to all sections`);
  });
  if (!d) return <div className="ap-card">{error ? <Alert tone="danger">{error}</Alert> : <SkeletonTable rows={8} />}</div>;
  const docs = [...(d.consumptions || []).map((c) => [c.name, c.done] as const), ['Fabric order sheet', has('FABRIC_SHEET')] as const, ['T&A', has('TNA')] as const, ...(w.PP_SAMPLE ? [['PP sample', w.PP_SAMPLE === 'DONE'] as const] : [])], sent = ['FABRIC_SHEET', 'TNA'].filter((k) => w[k] === 'SENT');
  const needSheet = w.FABRIC_SHEET === 'SENT' && !sheet.signedCopy, needTna = w.TNA === 'SENT' && !tna.signedCopy, can = [has('FABRIC_SHEET') && (w.FABRIC_SHEET === 'DONE' || room), !has('TNA') || (dated.length > 0 && !empty), !has('TNA') || !!line || !!d.line, (!needSheet || ticks.sheet) && (!needTna || ticks.tna) && release.ready][step - 1];
  return <section className="ap-card">
    <div className="ap-head"><h2>{jobWithBuyer(row.jobNo, row.buyer)}</h2><span>{[row.styleNo, row.item].filter(Boolean).join(' · ')}</span><b>{fmtNum(row.qty)} pcs</b><span>Ship <b>{fmtDate(row.shipDate) || '—'}</b>{row.shipDate && `, ${weekName(row.shipDate)}`}</span><span>{row.merchandiser}</span><QuotaBadge check={row.quota} /></div>
    <div className="ap-docs">{docs.map(([name, ok]) => <Badge key={name} tone={ok ? 'done' : 'mid'}>{name}{ok ? '' : ' pending'}</Badge>)}</div>
    <div className="ap-steps">{STEPS.map((s, i) => <button key={s} type="button" disabled={i + 1 > step || busy} aria-current={step === i + 1 ? 'step' : undefined} className={i + 1 < step ? 'is-done' : ''} onClick={() => setStep(i + 1)}><b>{i + 1 < step ? '✓' : i + 1}</b>{s}</button>)}</div>
    {error && <Alert tone="danger">{error}</Alert>}
    {step === 1 && <>
      {plan && rates.length > 0 ? <FloorWeeks jobs={plan.jobs} rates={rates} off={off} from={row.shipDate && addDays(row.shipDate, -14) > today ? addDays(row.shipDate, -14) : today} count={5} add={{ id, qty: row.qty, ccd: row.shipDate }} /> : <SkeletonTable rows={4} />}
      {live && dated.some((k) => LOAD_ROW[k]) && <><h3>Load of the sections</h3><div className="ap-scroll" data-no-export><table className="ap-tab"><thead><tr><th>Section</th><th>Slot before</th><th>This slot</th><th>Slot after</th></tr></thead><tbody>{dated.filter((k) => LOAD_ROW[k]).map((k) => <tr key={k}><td>{TNA_LABEL[k]}</td><SlotCells {...live} section={LOAD_ROW[k]} id={id} start={rows[k].s} end={rows[k].e} qty={k === 'knit' || k === 'dye' ? kg : row.qty} /></tr>)}</tbody></table></div></>}
      {w.FABRIC_SHEET === 'SENT' && <><h3>Quota</h3><QuotaCheck of="job" id={id} reason={why} onReason={setWhy} onState={setRoom} /></>}
      {!has('FABRIC_SHEET') && <Alert tone="warn">The merchandiser has not sent the fabric order sheet yet</Alert>}
    </>}
    {step === 2 && (!has('TNA') ? <Alert tone="warn">The merchandiser has not sent the T&amp;A yet. The fabric can be released before it.</Alert> : <>
      {edit && <div className="ap-foot" style={{ margin: '0 0 10px', padding: 0, border: 0 }}><Button disabled={busy} onClick={() => run(async () => { await post(`${bulk}/tna/generate`); await load(); })}>Auto T&amp;A</Button>{easy && <Button variant="primary" onClick={() => setRows(easy.rows)}>{easy.days} {easy.days === 1 ? 'day' : 'days'} earlier: {easy.over ? `${easy.over} sections` : 'no section'} over</Button>}{full.length > 0 && <span className="is-late">{full.map((k) => TNA_LABEL[k]).join(', ')} over 100%</span>}</div>}
      {past.length > 0 && edit && <Alert tone="warn">{past.map((k) => TNA_LABEL[k]).join(', ')}: the start is already past</Alert>}
      {late && <Alert tone="danger">A step ends after the ship date</Alert>}
      <div className="ap-scroll" data-no-export><table className="ap-tab"><thead><tr><th>Section</th><th>Start</th><th>End</th><th>Days</th><th>Slot before</th><th>This slot</th><th>Slot after</th></tr></thead><tbody>{dated.map((k) => { const r = rows[k], one = ONE_DATE.includes(k), set = (v: Partial<Rows[string]>) => setRows({ ...rows, [k]: { ...r, ...v } }); return <tr key={k}><td>{TNA_LABEL[k]}</td>
        <td colSpan={one ? 2 : 1}><DateInput className="fl-input" aria-label={`${TNA_LABEL[k]} ${one ? 'date' : 'start'}`} disabled={!edit} value={r.s} onChange={(e) => set({ s: e.target.value, ...(one || r.e < e.target.value ? { e: e.target.value } : {}) })} /></td>{!one && <td><DateInput className="fl-input" aria-label={`${TNA_LABEL[k]} end`} disabled={!edit} min={r.s} value={r.e} onChange={(e) => set({ e: e.target.value })} /></td>}<td>{one || !r.s || !r.e ? '' : daysBetween(r.s, r.e) + 1}</td>
        {live ? <SlotCells {...live} section={LOAD_ROW[k]} id={id} start={r.s} end={r.e} qty={k === 'knit' || k === 'dye' ? kg : row.qty} /> : <td colSpan={3} />}</tr>; })}</tbody></table></div>
      {row.shipDate && rows.exf?.e && <p>Ship date <b>{fmtDate(row.shipDate)}</b></p>}
    </>)}
    {step === 3 && (!has('TNA') ? <Alert tone="info">The sewing line follows with the T&amp;A</Alert> : <>
      {d.line && !line && <p>Line <b>{d.line.name}</b>, {fmtDate(d.line.start)} to {fmtDate(d.line.finish)}</p>}
      <LineRating styleId={id} start={rows.sew?.s && rows.sew.s > today ? rows.sew.s : undefined} picked={line?.key} disabled={busy} onPick={setLine} />
    </>)}
    {step === 4 && <>
      <div className="ap-facts">{([['Line', line ? `${floorText(line.factory, line.floor)}, ${line.line}` : d.line?.name || '—'], ['Sewing', line ? `${fmtDate(line.start)} to ${fmtDate(line.finish)}` : d.line ? `${fmtDate(d.line.start)} to ${fmtDate(d.line.finish)}` : '—'], ['Before ship date', line?.spare != null ? `${line.spare} days` : '—'], ['Knitting starts', fmtDate(rows.knit?.s) || '—'], ['Dyeing ends', fmtDate(rows.dye?.e) || '—']] as [string, string][]).map(([a, b]) => <div key={a}><small>{a}</small><b>{b}</b></div>)}</div>
      <div className="ap-ticks">{w.TNA === 'SENT' && <label className="fl-check"><input type="checkbox" disabled={!!tna.signedCopy} checked={!!tna.signedCopy || ticks.tna} onChange={(e) => setTicks({ ...ticks, tna: e.target.checked })} /> T&amp;A hard copy received</label>}{w.FABRIC_SHEET === 'SENT' && <label className="fl-check"><input type="checkbox" disabled={!!sheet.signedCopy} checked={!!sheet.signedCopy || ticks.sheet} onChange={(e) => setTicks({ ...ticks, sheet: e.target.checked })} /> Fabric order sheet hard copy received</label>}</div>
      <h3>Fabric to knit <Button size="sm" onClick={() => setParts(true)}>Item, print and emb</Button></h3>{release.view}
    </>}
    {back ? <div className="ap-foot">{sent.length > 1 && <select className="fl-input" aria-label="What is returned" value={back.doc} onChange={(e) => setBack({ ...back, doc: e.target.value })}><option value="TNA">T&amp;A</option><option value="FABRIC_SHEET">Fabric order sheet</option></select>}<Text autoFocus aria-label="Reason for returning" placeholder="Reason" maxLength={300} value={back.reason} onText={(reason) => setBack({ ...back, reason })} /><Button variant="danger" disabled={busy || !back.reason.trim()} onClick={() => run(async () => { await post(`${desk}/return`, back); onSaved('Returned to the merchandiser'); })}>Return</Button><Button onClick={() => setBack(null)}>Cancel</Button></div>
      : <div className="ap-foot">{sent.length > 0 && <Button disabled={busy} onClick={() => setBack({ doc: sent.at(-1)!, reason: '' })}>Return</Button>}<Button variant="quiet" onClick={onOld}>Job workflow</Button><span className="spacer" />{step > 1 && <Button disabled={busy} onClick={() => setStep(step - 1)}>Back</Button>}{step < 4 ? <Button variant="primary" disabled={busy || !can} onClick={next}>Ok, next</Button> : <Button variant="primary" disabled={busy || !can} onClick={finish}>{has('TNA') ? 'Release to all sections' : 'Release the fabric'}</Button>}</div>}
    {parts && <PartsPanel styleId={id} title={`${jobWithBuyer(row.jobNo, row.buyer)} · ${row.styleNo}`} onClose={() => setParts(false)} onSaved={(t) => { setParts(false); onSaved(t, true); load().catch(() => {}); }} />}
  </section>;
}

type SampleReq = { id: string; buyer: string; sampleType: string; qty: number; ageDays: number };
/** The sample work orders that wait, by buyer and type. Every type stands alone. */
export function SampleSummary({ stamp }: { stamp: number }) {
  const [list, setList] = useState<SampleReq[]>([]);
  useEffect(() => { api('/planning/approvals/queue').then((d) => Array.isArray(d?.sample) && setList(d.sample)).catch(() => {}); }, [stamp]);
  if (!list.length) return null;
  const types = [...new Set(list.map((r) => r.sampleType))].sort();
  return <section className="ap-card"><h3>Requests by buyer and type, styles</h3><div className="ap-scroll" data-no-export><table className="ap-tab"><thead><tr><th>Buyer</th>{types.map((t) => <th key={t}>{t}</th>)}<th>Styles</th><th>Pcs</th><th>Longest waiting</th></tr></thead><tbody>{[...group(list, (r) => r.buyer)].map(([buyer, l]) => <tr key={buyer}><td>{buyer}</td>{types.map((t) => <td key={t}>{l.filter((r) => r.sampleType === t).length || ''}</td>)}<td>{l.length}</td><td>{fmtNum(sum(l, (r) => r.qty))}</td><td>{Math.max(...l.map((r) => r.ageDays))} days</td></tr>)}</tbody></table></div></section>;
}
