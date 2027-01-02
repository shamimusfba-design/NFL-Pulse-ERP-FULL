'use client';
import { useScreenState } from '../../lib/screens';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo, jobWithBuyer } from '../../lib/display';
import { group, sum } from '../../lib/cutting';
import { floorLoad, LOAD_VIEWS, type LoadView, periodCapacity, periodNote, periodOf, periods } from '../../lib/floor-load';
import { fmtDate, fmtNum } from '../../lib/format';
import { addDays, type CapacityData, daysBetween, earlier, fullRows, LOAD_ROW, loadPct, loadTone, type PlanData, type PlanRow } from '../../lib/planning';
import { PAPER, slackOf } from '../../lib/tna-view';
import { monthText, weekName } from '../../lib/week';
import { post, Tabs, Text } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import { Files } from '../sample/Files';
import { type Check, QuotaBadge, QuotaCheck } from '../quota/QuotaCheck';
import { Alert, Badge, Button, SkeletonTable, useFresh, useToast } from '../ui';
import { focusBox } from '../shell/keyboard';
import { DateInput } from '../ui/DateInput';
import { type Detail, ONE_DATE, TNA_LABEL, useReleaseLines } from '../workflow/JobWorkflowPanel';
import { closedDays } from '../../lib/gantt';
import { deskKeys } from './desk-keys';
import { JobBrief } from './JobBrief';
import { floorText, LineRating, type RatedLine } from './LineRating';
import { pressable } from './parts';
import { usePartsForm } from './PartsPanel';
import { SlotCells, SlotHead, SLOTS, useFloor, useSections } from './SlotLoad';
import './approval.css';

type Req = { styleId: string; jobNo: string; buyer: string; styleNo: string; item: string | null; qty: number; merchandiser: string | null; shipDate: string | null; fabric: { status: string; finishKg: number | null }; tna: { status: string }; quota?: Check | null; nextAction: string; ageDays: number };
export type FloorRate = { floor: string; lines: number; perDay: number; made: number | null; madeOn: string | null };
type Rows = Record<string, { s: string; e: string; d?: number }>;
export const floorName = (k: string) => { const [f, ...r] = k.split('|'); return floorText(f, r.join('|')); };
export const closedOf = (d?: CapacityData | null) => closedDays(d?.holidays);

/** Pieces still to sew by ship week, slot or month and floor, against what the floor makes in that time. With a job: the load without it and with it, on every floor. */
export function FloorLoad({ jobs, rates, off, from, count, add }: { jobs: PlanRow[]; rates: FloorRate[]; off: Set<string>; from: string; count: number; add?: { id: string; qty: number; ccd: string | null } }) {
  const today = todayDhaka(), [view, setView] = useScreenState<LoadView>('ApprovalDesk.FloorLoad.view', 'Week'), cols = periods(view, from, view === 'Month' ? Math.min(count, 6) : count), by = useMemo(() => floorLoad(jobs, view, add?.id), [jobs, view, add?.id]), mine = periodOf(view, add?.ccd);
  return <><div className="ap-view"><h3>Pieces to sew by ship {view.toLowerCase()} and floor</h3><Tabs<LoadView> items={LOAD_VIEWS.map((v) => [v, v])} value={view} onChange={setView} /></div>
    <div className="ap-scroll" data-no-export><table className="ap-tab"><thead><tr><th>Floor</th>{cols.map((p) => <th key={p.key} className={p.key === mine ? 'is-own' : ''}>{p.name}{view !== 'Month' && <><br /><small>{periodNote(view, p)}</small></>}</th>)}</tr></thead><tbody>{rates.map((r) => <tr key={r.floor}><td>{floorName(r.floor)}</td>{cols.map((p) => { const q = by.get(`${r.floor}~${p.key}`) || 0, cap = periodCapacity(p, r.perDay, off, today), was = Math.round(loadPct(q, cap) || 0), now = p.key === mine ? Math.round(loadPct(q + add!.qty, cap) || 0) : was; return <td key={p.key} className={`sl-cell is-${loadTone(now, { greenMax: 85, amberMax: 100 }) || 'none'}`}><small>{fmtNum(q)}</small><b>{was !== now && <i>{was}%</i>}{now}%</b></td>; })}</tr>)}</tbody></table></div></>;
}

/** What waits for Central Planning: the requests at the left, one job step by step at the right. Planning checks the papers and adds the print types and the processes. */
export default function ApprovalDesk({ onChanged }: { onChanged: () => void }) {
  const { show: toast } = useToast(), today = todayDhaka(), [list, setList] = useState<Req[] | null>(null), [error, setError] = useState(''), [open, setOpen] = useState(''), [q, setQ] = useState(''), [plan, setPlan] = useState<PlanData | null>(null), [rates, setRates] = useState<FloorRate[]>([]);
  const load = useCallback(async () => { try { const d = await api('/planning/approvals/queue'); if (!Array.isArray(d?.bulk)) throw new Error('The ERP server is not connected'); setList(d.bulk); setError(''); } catch (e: any) { setError(e.message); } }, []);
  useEffect(() => { load(); api('/planning/board').then((d) => Array.isArray(d?.jobs) && setPlan(d)).catch(() => {}); api('/planning/floor-rates').then((d) => Array.isArray(d) && setRates(d)).catch(() => {}); }, [load]); useFresh(load);
  const sections = useSections(today.slice(0, 7)), off = useMemo(() => closedOf(sections.data), [sections.data]), shown = (list || []).filter((r) => `${r.jobNo} ${displayJobNo(r.jobNo)} ${r.buyer} ${r.styleNo} ${r.merchandiser || ''}`.toLowerCase().includes(q.toLowerCase())), row = list?.find((r) => r.styleId === open);
  const saved = (t: string, stay = false) => { toast(t); if (!stay) { setOpen(''); setTimeout(() => document.querySelector<HTMLElement>('.ap-list button')?.focus(), 100); } load(); onChanged(); };
  if (!list) return error ? <Alert tone="danger" action={<Button size="sm" onClick={load}>Retry</Button>}>{error}</Alert> : <SkeletonTable rows={8} />;
  return <div className="ap" onKeyDown={deskKeys}>
    <aside className="ap-card"><Text aria-label="Search job, buyer or merchandiser" placeholder="Job, buyer or merchandiser" value={q} onText={setQ} style={{ marginBottom: 8, width: '100%' }} />
      <div className="ap-list"><button type="button" aria-pressed={!row} onClick={() => setOpen('')}><b>All requests</b><em>{fmtNum(list.length)}</em><small>{fmtNum(sum(list, (r) => r.qty))} pcs</small></button>
        {shown.map((r) => <button key={r.styleId} type="button" aria-pressed={open === r.styleId} onClick={() => setOpen(r.styleId)}><b>{jobWithBuyer(r.jobNo, r.buyer)}</b><em className={r.ageDays > 3 ? 'is-late' : ''}>{r.ageDays ? `${r.ageDays} days` : 'Today'}</em><small>{[r.item, `${fmtNum(r.qty)} pcs`].filter(Boolean).join(' · ')}</small><small>Ship {fmtDate(r.shipDate) || '—'} · {r.nextAction}</small></button>)}
      </div></aside>
    {row ? <Job key={row.styleId} row={row} today={today} plan={plan} rates={rates} off={off} sections={sections} onSaved={saved} />
      : <div className="ap-main"><Summary list={list} plan={plan} today={today} onOpen={setOpen} />{plan && rates.length > 0 && <section className="ap-card"><FloorLoad jobs={plan.jobs} rates={rates} off={off} from={today} count={8} /></section>}</div>}
  </div>;
}

/** Requests, waiting time and the load of the coming months of each buyer. */
function Summary({ list, plan, today, onOpen }: { list: Req[]; plan: PlanData | null; today: string; onOpen: (id: string) => void }) {
  const months = Array.from({ length: 5 }, (_, i) => { const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + i); return d.toISOString().slice(0, 7); }), by = [...group(list, (r) => r.buyer)].sort((a, b) => sum(b[1], (r) => r.qty) - sum(a[1], (r) => r.qty));
  return <section className="ap-card"><h3>Requests and month load by buyer</h3>{!list.length ? <p>Nothing is waiting for Planning</p> : <div className="ap-scroll" data-no-export><table className="ap-tab"><thead><tr><th>Buyer</th><th>Requests</th><th>Pcs</th><th>Longest waiting</th>{months.map((m) => <th key={m}>{monthText(m)}</th>)}</tr></thead><tbody>
    {by.map(([buyer, l]) => { const wait = Math.max(...l.map((r) => r.ageDays)); return <tr key={buyer} {...pressable(() => onOpen(l[0].styleId))}><td>{buyer}</td><td>{l.length}</td><td>{fmtNum(sum(l, (r) => r.qty))}</td><td className={wait > 3 ? 'is-late' : ''}>{wait} days</td>{months.map((m) => <td key={m}>{plan ? fmtNum(sum(plan.jobs.filter((j) => j.buyer === buyer && j.ccd?.startsWith(m) && !j.shipped), (j) => j.orderQty)) : ''}</td>)}</tr>; })}
  </tbody></table></div>}</section>;
}

const STEPS = ['Job', 'Ship week load', 'T&A', 'Line plan and release'];
/** The lines of the T&A paper and the row of the order workflow that holds their dates. "Slack Time" is counted. */
const TA_KEY: Record<string, string> = { yarnDyeing: 'yd', knitting: 'knit', dyeing: 'dye', aop: 'aop', trims: 'trims', file: 'file', pp: 'pp', cutting: 'cut', printing: 'print', stone: 'stone', embroidery: 'emb', sewing: 'sew', garmentWash: 'wash', finishing: 'fin', preFinal: 'prefinal', final: 'final', exFactory: 'exf' };
function Job({ row, today, plan, rates, off, sections, onSaved }: { row: Req; today: string; plan: PlanData | null; rates: FloorRate[]; off: Set<string>; sections: ReturnType<typeof useSections>; onSaved: (t: string, stay?: boolean) => void }) {
  const id = row.styleId, bulk = `/merch/bulk/jobs/${id}`, desk = `/planning/approvals/jobs/${id}`, form = usePartsForm(id, true);
  const [d, setD] = useState<Detail | null>(null), [rows, setRows] = useState<Rows>({}), [step, setStep] = useState(1), [far, setFar] = useState(1), [again, setAgain] = useState(false), [line, setLine] = useState<RatedLine | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [room, setRoom] = useState(false), [why, setWhy] = useState(''), [ticks, setTicks] = useState({ tna: false, sheet: false }), [back, setBack] = useState<{ doc: string; reason: string } | null>(null);
  const load = useCallback(async () => { const x: Detail = await api(bulk); if (!x?.steps) throw new Error('The ERP server is not connected'); setD(x); setRows(x.stepData.TNA?.rows || {}); return x; }, [bulk]);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [load]);
  const run = async (f: () => Promise<unknown>) => { setBusy(true); setError(''); try { await f(); } catch (e: any) { setError(e.message); await load().catch(() => {}); } finally { setBusy(false); } };
  const w = d?.steps || {}, has = (k: string) => ['SENT', 'DONE'].includes(w[k]), sheet = d?.stepData.FABRIC_SHEET || {}, tna = d?.stepData.TNA || {}, dirty = JSON.stringify(rows) !== JSON.stringify(tna.rows || {}), kg = Number(sheet.finishKg || row.fabric.finishKg || d?.stepData.CAD?.finishKg || 0), dated = Object.keys(TNA_LABEL).filter((k) => rows[k]), empty = dated.some((k) => !rows[k].s || !rows[k].e);
  const byFloor = useFloor(sections.data, sections.map, id), seen = byFloor.data && byFloor.map ? { data: byFloor.data, map: byFloor.map, today } : null;
  const edit = w.TNA === 'SENT' || (w.TNA === 'DONE' && !sheet.release), live = sections.data && sections.map ? { data: sections.data, map: sections.map, today } : null, full = live && !empty ? fullRows(live.data, live.map, id, rows, row.qty, kg, today) : [], easy = useMemo(() => (live && edit && !empty && full.length ? earlier(live.data, live.map, id, rows, row.qty, kg, today) : null), [sections.map, rows, edit]); // eslint-disable-line react-hooks/exhaustive-deps
  const past = dated.filter((k) => rows[k].s && rows[k].s < today), late = row.shipDate && dated.some((k) => rows[k].e > row.shipDate!), release = useReleaseLines(desk, has('FABRIC_SHEET'));
  // The keyboard goes on in the new step: its tab, its first date, else the main button.
  const area = useRef<HTMLElement>(null), stood = useRef(0);
  useEffect(() => {
    if (!d || busy) return; const now = document.activeElement, moved = stood.current !== step; stood.current = step;
    if (!moved && now && now !== document.body) return;
    let left = 20; const look = () => { if (step === 4 && left-- > 0 && !area.current?.querySelector('.lr-line')) { at = setTimeout(look, 250); return; } const el = area.current?.querySelector<HTMLElement>(step === 1 ? '.fb-tabs button' : step === 3 ? '.ap-ta input:not(:disabled)' : step === 4 ? '.lr-line' : '[data-enter=save]:not(:disabled)') || area.current?.querySelector<HTMLElement>('[data-enter=save]:not(:disabled)') || area.current?.querySelector<HTMLElement>('.ap-foot button:not(:disabled)'); if (el && window.matchMedia('(pointer:fine)').matches) focusBox(el); }; let at = setTimeout(look, 60);
    return () => clearTimeout(at);
  }, [step, busy, !!d]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return <div className="ap-card">{error ? <Alert tone="danger">{error}</Alert> : <SkeletonTable rows={8} />}</div>;

  const list = d.style.trimsChecklist?.status, papers: [string, boolean][] = [['Fabric order sheet', has('FABRIC_SHEET')], ['Trims checklist', !!list && list !== 'DRAFT'], ...(d.consumptions || []).map((c): [string, boolean] => [c.name, c.done])];
  /** The T&A can be made: the fabric order sheet is here. A paper that is missing stops the release only. */
  const returned = !has('TNA') && !!tna.returned, makes = w.TNA === 'SENT' || (has('FABRIC_SHEET') && !(w.TNA === 'DONE' && sheet.release)), generate = async (anew = true) => { await post(`${bulk}/tna/generate?plan=${anew ? 'new' : 1}`); setAgain(false); await load(); };
  const saveDates = () => post(`${bulk}/tna`, { rows: Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, ONE_DATE.includes(k) ? { ...r, e: r.s } : r])) }, 'PUT');
  const next = () => run(async () => {
    if (step === 1 && form.can && form.dirty) { const steps = form.stepped; await form.save(); await load(); if (steps) setAgain(true); }
    if (step === 2 && makes && !returned && (again || !has('TNA') || !dated.length)) await generate(again);
    if (step === 3 && edit && dirty) { await saveDates(); await load(); }
    setStep(step + 1); setFar(Math.max(far, step + 1));
  });
  /** One press: the signed papers, the checklist, both approvals, the sewing line and the knitting lines. After an error it goes on from where it stood. */
  const finish = (all: boolean) => run(async () => {
    let x = await load();
    if (x.steps.FABRIC_SHEET === 'SENT') { if (!x.stepData.FABRIC_SHEET?.signedCopy) await post(`${desk}/signed-copy`, { doc: 'FABRIC_SHEET' }, 'PUT'); await post(`${bulk}/fabric-sheet/approve`, { quotaReason: why.trim() || undefined }); x = await load(); }
    if (all && x.style.trimsChecklist?.status === 'SUBMITTED') { const r = await post(`${desk}/checklist/approve`); await (await import('../trims/browserStore')).arriveInBrowser(r.list, today); }
    if (all && x.steps.TNA === 'SENT') { if (!x.stepData.TNA?.signedCopy) await post(`${desk}/signed-copy`, { doc: 'TNA' }, 'PUT'); await post(`${bulk}/tna/approve`); x = await load(); }
    if (all && line && x.steps.TNA === 'DONE') await post(`/planning/gantt/styles/${id}`, { lineId: line.lineId, startDate: line.start, onOverlap: 'PUSH' }, 'PUT');
    if (!x.stepData.FABRIC_SHEET?.release) await post(`${desk}/release`, release.body);
    onSaved(`${jobWithBuyer(row.jobNo, row.buyer)} ${all ? 'released to all sections' : 'fabric released'}`);
  });
  const sent = ['FABRIC_SHEET', 'TNA'].filter((k) => w[k] === 'SENT'), needSheet = w.FABRIC_SHEET === 'SENT' && !sheet.signedCopy, needTna = w.TNA === 'SENT' && !tna.signedCopy;
  const missing = [...papers.filter(([, ok]) => !ok).map(([n]) => n), ...(has('TNA') && dated.length && !empty ? [] : ['T&A']), ...(line || d.line ? [] : ['Sewing line'])], fabricOk = has('FABRIC_SHEET') && (w.FABRIC_SHEET === 'DONE' || room) && (!needSheet || ticks.sheet) && (!!sheet.release || release.ready);
  const setDate = (k: string, v: { s: string; e: string }) => { const { [k]: _, ...rest } = rows; setRows(v.s || v.e ? { ...rest, [k]: { ...rows[k], ...v } } : rest); }, paper = PAPER.map(([key]) => ({ key, start: rows[TA_KEY[key]]?.s, end: rows[TA_KEY[key]]?.e })), slack = slackOf(paper), total = rows.exf?.e && dated.length ? daysBetween(dated.map((k) => rows[k].s).filter(Boolean).sort()[0], rows.exf.e) + 1 : null;
  const facts = (l: [string, React.ReactNode][]) => <div className="ap-facts">{l.map(([a, b]) => <div key={a}><small>{a}</small><b>{b || '—'}</b></div>)}</div>;
  return <section className="ap-card" data-enter-area ref={area}>
    <div className="ap-head"><h2>{jobWithBuyer(row.jobNo, row.buyer)}</h2><span>{[row.styleNo, row.item].filter(Boolean).join(' · ')}</span><b>{fmtNum(row.qty)} pcs</b><span>Ship <b>{fmtDate(row.shipDate) || '—'}</b>{row.shipDate && `, ${weekName(row.shipDate)}`}</span><span>{row.merchandiser}</span><QuotaBadge check={row.quota} /></div>
    <div className="ap-steps">{STEPS.map((s, i) => <button key={s} type="button" disabled={i + 1 > far || busy} aria-current={step === i + 1 ? 'step' : undefined} className={i + 1 < step ? 'is-done' : ''} onClick={() => setStep(i + 1)}><b>{i + 1 < step ? '✓' : i + 1}</b>{s}</button>)}</div>
    {error && <Alert tone="danger">{error}</Alert>}
    {step === 1 && <JobBrief d={d} desk={desk} shipDate={row.shipDate} form={form.view} formDue={form.can && form.dirty && !form.ready} />}
    {step === 2 && <>
      {plan && rates.length > 0 ? <FloorLoad jobs={plan.jobs} rates={rates} off={off} from={row.shipDate && addDays(row.shipDate, -14) > today ? addDays(row.shipDate, -14) : today} count={5} add={{ id, qty: row.qty, ccd: row.shipDate }} /> : <SkeletonTable rows={4} />}
      {w.FABRIC_SHEET === 'SENT' && <><h3>Quota</h3><QuotaCheck of="job" id={id} reason={why} onReason={setWhy} onState={setRoom} /></>}
    </>}
    {step === 3 && <>
      {!has('TNA') && <Alert tone="warn">{has('FABRIC_SHEET') ? 'The T&A is with the merchandiser' : 'The T&A opens after the fabric order sheet'}</Alert>}
      {makes && <div className="ap-foot" style={{ margin: '0 0 10px', padding: 0, border: 0 }}><Button disabled={busy} onClick={() => run(() => generate())}>Auto T&amp;A</Button>{easy && <Button variant="primary" onClick={() => setRows(easy.rows)}>{easy.days} {easy.days === 1 ? 'day' : 'days'} earlier: {easy.over ? `${easy.over} sections` : 'no section'} over</Button>}{full.length > 0 && <span className="is-late">{full.map((k) => TNA_LABEL[k]).join(', ')} over 100%</span>}</div>}
      {past.length > 0 && edit && <Alert tone="warn">{past.map((k) => TNA_LABEL[k]).join(', ')}: the start is already past</Alert>}
      {late && <Alert tone="danger">A step ends after the ship date</Alert>}
      {byFloor.buttons}
      <div className="ap-scroll" data-no-export><table className="ap-tab ap-ta"><thead><tr><th>Activity / Work</th><th>Start</th><th>End</th><th>Slack time</th><th>Lead time</th><SlotHead /></tr></thead><tbody>{PAPER.map(([key, name]) => { const k = TA_KEY[key], r = rows[k] || { s: '', e: '' }, one = ONE_DATE.includes(k), /* print and embroidery without a date: the slot in which cutting ends, without this job */ near = !(r.s && r.e) && (k === 'print' || k === 'emb') ? rows.cut?.e : ''; return key === 'slack' ? <tr key={key}><td>{name}</td><td colSpan={2} /><td><b>{slack.slack ?? ''}</b></td><td /><td colSpan={SLOTS} /></tr> : <tr key={key}><td>{name}</td>
        <td><DateInput said="–" className="fl-input" aria-label={`${name} ${one ? 'date' : 'start'}`} disabled={!edit} value={r.s} onChange={(e) => { const s = e.target.value; setDate(k, { s, e: one || !s || r.e < s ? s : r.e }); }} /></td>{one ? <td /> : <td><DateInput said="–" className="fl-input" aria-label={`${name} end`} disabled={!edit} min={r.s || undefined} value={r.e} onChange={(e) => setDate(k, { s: r.s, e: e.target.value })} /></td>}
        <td>{slack[key] ?? ''}</td><td>{one || !r.s || !r.e ? '' : daysBetween(r.s, r.e) + 1}</td>
        {seen && ((r.s && r.e) || near) ? <SlotCells {...seen} section={LOAD_ROW[k]} id={id} start={near || r.s} end={near || r.e} outside={!!near} qty={k === 'knit' || k === 'dye' ? kg : row.qty} /> : <td colSpan={SLOTS} />}</tr>; })}</tbody><tfoot><tr><td>Total Production Time</td><td colSpan={3} /><td><b>{total ?? ''}</b></td><td colSpan={SLOTS} /></tr></tfoot></table></div>
    </>}
    {step === 4 && <>
      {d.line && !line && <p>Line <b>{d.line.name}</b>, {fmtDate(d.line.start)} to {fmtDate(d.line.finish)}</p>}
      <LineRating styleId={id} start={rows.sew?.s && rows.sew.s > today ? rows.sew.s : undefined} picked={line?.key} disabled={busy} onPick={setLine} />
      <h3>Release</h3>
      {facts([['Line', line ? `${floorText(line.factory, line.floor)}, ${line.line}` : d.line?.name], ['Sewing', line ? `${fmtDate(line.start)} to ${fmtDate(line.finish)}` : d.line ? `${fmtDate(d.line.start)} to ${fmtDate(d.line.finish)}` : ''], ['Before ship date', line?.spare != null ? `${line.spare} days` : ''], ['Knitting starts', fmtDate(rows.knit?.s)], ['Dyeing ends', fmtDate(rows.dye?.e)]])}
      <div className="ap-docs">{[...papers, ['T&A', !missing.includes('T&A')] as [string, boolean], ['Sewing line', !missing.includes('Sewing line')] as [string, boolean]].map(([name, ok]) => <Badge key={name} tone={ok ? 'done' : 'balance'}>{ok ? `✓ ${name}` : `${name} not done`}</Badge>)}</div>
      {d.files?.length > 0 && <><h3>Attachments</h3><Files files={d.files} owner={{ styleId: id }} readOnly onChange={() => {}} /></>}
      <div className="ap-ticks">{w.TNA === 'SENT' && <label className="fl-check"><input type="checkbox" disabled={!!tna.signedCopy} checked={!!tna.signedCopy || ticks.tna} onChange={(e) => setTicks({ ...ticks, tna: e.target.checked })} /> T&amp;A hard copy received</label>}{w.FABRIC_SHEET === 'SENT' && <label className="fl-check"><input type="checkbox" disabled={!!sheet.signedCopy} checked={!!sheet.signedCopy || ticks.sheet} onChange={(e) => setTicks({ ...ticks, sheet: e.target.checked })} /> Fabric order sheet hard copy received</label>}</div>
      {has('FABRIC_SHEET') && !sheet.release && <><h3>Fabric to knit</h3>{release.view}</>}
    </>}
    {back ? <div className="ap-foot">{sent.length > 1 && <select className="fl-input" aria-label="What is returned" value={back.doc} onChange={(e) => setBack({ ...back, doc: e.target.value })}><option value="TNA">T&amp;A</option><option value="FABRIC_SHEET">Fabric order sheet</option></select>}<Text autoFocus aria-label="Reason for returning" placeholder="Reason" maxLength={300} value={back.reason} onText={(reason) => setBack({ ...back, reason })} /><Button variant="danger" data-enter="save" disabled={busy || !back.reason.trim()} onClick={() => run(async () => { await post(`${desk}/return`, back); onSaved('Returned to the merchandiser'); })}>Return</Button><Button onClick={() => setBack(null)}>Cancel</Button></div>
      : <div className="ap-foot">{sent.length > 0 && <Button disabled={busy} onClick={() => setBack({ doc: sent.at(-1)!, reason: '' })}>Return</Button>}<span className="spacer" />{step === 1 && form.can && form.dirty && !form.ready && <span className="is-late">{form.missing}</span>}{step > 1 && <Button disabled={busy} onClick={() => setStep(step - 1)}>Back</Button>}
        {step < 4 ? <Button variant="primary" disabled={busy || (step === 1 && form.can && form.dirty && !form.ready) || (step === 3 && edit && dirty && empty)} data-enter="save" onClick={next}>Next</Button> : <>{missing.length > 0 && !sheet.release && <Button disabled={busy || !fabricOk} onClick={() => finish(false)}>Release fabric only</Button>}<Button variant="primary" disabled={busy || missing.length > 0 || !fabricOk || (needTna && !ticks.tna)} data-enter="save" onClick={() => finish(true)}>Release</Button></>}</div>}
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
