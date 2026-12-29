'use client';
import { DateInput } from '../ui/DateInput';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import { CapacityData, cells, daysBetween, loadPct, planChecks, PlanRow, slotDays, STEPS, stepTone } from '../../lib/planning';
import { Field, post, SidePanel, Text } from '../fabric/kit';
import { Alert, Button, Choice, SkeletonTable } from '../ui';

import { SUPPLIER_LIST } from './MovePanel';
import { jobText } from './parts';

/** step → the two date fields, the switch that turns it on, whether it can be done outside, and its capacity section */
const FIELD: Record<string, { f: [string, string]; on?: string; out?: string; cap?: string }> = {
  yarnDyeing: { f: ['yarnDyeingStart', 'yarnDyeingEnd'], on: 'yarnDyeing', out: 'yarnDyeing' }, knitting: { f: ['knittingStart', 'knittingEnd'], on: 'knitting', out: 'knitting', cap: 'knitting' }, dyeing: { f: ['dyeingFinishingStart', 'dyeingFinishingEnd'], on: 'dyeing', out: 'dyeing', cap: 'dyeing' }, aop: { f: ['aopStart', 'aopEnd'], on: 'aop', out: 'aop' },
  trims: { f: ['trimsInhouseDate', 'trimsInhouseDate'] }, file: { f: ['fileHandoverDate', 'fileHandoverDate'] }, testCutting: { f: ['testCuttingDate', 'testCuttingDate'] }, pp: { f: ['ppMeetingDate', 'ppMeetingDate'] },
  cutting: { f: ['cuttingStart', 'cuttingEnd'], cap: 'cutting' }, printing: { f: ['printingStart', 'printingEnd'], on: 'printing', out: 'printing', cap: 'printing' }, stone: { f: ['stoneStart', 'stoneEnd'], on: 'stone' }, embroidery: { f: ['embroideryStart', 'embroideryEnd'], on: 'embroidery', out: 'embroidery', cap: 'embroidery' }, sewing: { f: ['sewingStartDate', 'sewingEnd'], cap: 'sewing' },
  garmentWash: { f: ['garmentWashStart', 'garmentWashEnd'], on: 'wash', out: 'garmentWash' }, finishing: { f: ['finishingStart', 'finishingEnd'], cap: 'finishing' }, preFinal: { f: ['preFinalInspection', 'preFinalInspection'] }, final: { f: ['finalInspection', 'finalInspection'] }, exFactory: { f: ['exFactoryDate', 'exFactoryDate'] },
};
const day = (v: unknown) => (v ? String(v).slice(0, 10) : ''), slotOf = (d: string) => `${d.slice(0, 7)}-${d.slice(8) <= '10' ? 1 : d.slice(8) <= '20' ? 2 : 3}`;
type Form = { dates: Record<string, string>; on: Record<string, boolean>; outside: Record<string, { outside?: boolean; vendor?: string; /** only a part, from the capacity plan */ qty?: number; from?: string; to?: string }>; actual: Record<string, string>; reason: Record<string, string>; kg: string };

/** The T&A of one job: plan dates, what happened, load of the section, and the approval. */
export function TnaPanel({ job, can, today, onClose, onSaved }: { job: PlanRow; can: boolean; today: string; onClose: () => void; onSaved: (t: string) => void }) {
  const [style, setStyle] = useState<any>(null), [form, setForm] = useState<Form | null>(null), [load, setLoad] = useState<CapacityData | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [replan, setReplan] = useState(''), [signed, setSigned] = useState(false), [over, setOver] = useState<{ section: string; slot: string; loadPct: number }[] | null>(null), [why, setWhy] = useState('');
  const read = useCallback(async () => {
    try {
      const o = await api(`/planning/ta/orders/${job.orderId}`), s = o?.styles?.find((x: any) => x.id === job.id); if (!s) throw new Error('The ERP server is not connected');
      const p = s.planning || {}, has = (k: string) => Boolean(p[FIELD[k].f[0]]), set = p.applicableProcesses || {};
      setStyle(s); setOver(null);
      setForm({
        dates: Object.fromEntries(Object.values(FIELD).flatMap(({ f }) => f.map((x) => [x, day(p[x])]))), outside: { ...(p.outsideProcesses || {}) }, kg: p.fabricRequiredKg ? String(p.fabricRequiredKg) : '',
        on: Object.fromEntries(Object.entries(FIELD).filter(([, v]) => v.on).map(([k, v]) => [k, set[v.on!] ?? (has(k) || (k === 'knitting' || k === 'dyeing' ? true : k === 'printing' ? !!s.needs?.print : k === 'embroidery' ? !!s.needs?.emb : false))])),
        actual: Object.fromEntries(Object.entries(FIELD).map(([k, { f }]) => [k, day(p.activityTracking?.[k]?.actualFinish || p.actualDates?.[f[1]])])), reason: Object.fromEntries(Object.keys(FIELD).map((k) => [k, p.activityTracking?.[k]?.delayReason || ''])),
      });
    } catch (e: any) { setError(e.message); }
  }, [job.id, job.orderId]);
  useEffect(() => { read(); }, [read]);
  const p = style?.planning || {}, approved = p.taStatus === 'APPROVED', base = p.baselinePlan || {}, first = useMemo(() => Object.values(form?.dates || {}).filter(Boolean).sort()[0]?.slice(0, 7), [form?.dates]);
  useEffect(() => { if (!first) return; let live = true; api(`/planning/capacity/load?from=${first}&months=6`).then((d) => live && Array.isArray(d?.sections) && setLoad(d)).catch(() => {}); return () => { live = false; }; }, [first]);
  const cell = useMemo(() => (load ? cells(load, null) : null), [load]);
  /** Load of the slot in which the step starts, with this job where it stands on the screen. */
  const pctOf = (k: string) => { const cap = FIELD[k].cap, start = form!.dates[FIELD[k].f[0]]; if (!cap || !start || !cell || form!.outside[k]?.outside) return null; const c = cell.get(`${cap}|${slotOf(start)}`); if (!c) return null; const mine = load!.rows.filter((r) => r.styleId === job.id && r.section === cap && !r.out && r.slot === slotOf(start)).reduce((a, r) => a + r.part, 0); return loadPct(mine ? c.demand : c.demand + (['knitting', 'dyeing'].includes(cap) ? Number(form!.kg) || job.fabricRequired : job.orderQty), c.capacity); };
  const changed = !!form && approved && Object.values(FIELD).some(({ f }) => f.some((x) => form.dates[x] && day(p[x]) && form.dates[x] !== day(p[x])));
  const setDate = (k: string, i: 0 | 1, v: string) => { const { f } = FIELD[k]; setForm({ ...form!, dates: { ...form!.dates, ...(f[0] === f[1] ? { [f[0]]: v } : { [f[i]]: v, ...(i === 0 && v && (form!.dates[f[1]] || '') < v ? { [f[1]]: v } : {}) }) } }); };
  const save = async (approve: boolean) => {
    if (!form) return;
    setBusy(true); setError('');
    try {
      const keys = Object.keys(FIELD).filter((k) => !FIELD[k].on || form.on[k]), old = p.activityTracking || {};
      const body = {
        approve, capacityOverride: approve && !!over && !!why.trim(), signedCopy: signed || undefined, replanReason: replan.trim() || undefined, remarks: over ? why.trim() || undefined : undefined,
        styles: [{
          styleId: job.id, ...Object.fromEntries(keys.flatMap((k) => FIELD[k].f.flatMap((x) => (form.dates[x] ? [[x, form.dates[x]]] : [])))), applicableProcesses: Object.fromEntries(Object.entries(FIELD).filter(([, v]) => v.on).map(([k, v]) => [v.on!, !!form.on[k]])), outsideProcesses: form.outside, fabricRequiredKg: Number(form.kg) || undefined,
          actualDates: { ...(p.actualDates || {}), ...Object.fromEntries(Object.keys(FIELD).map((k) => [FIELD[k].f[1], form.actual[k] || ''])) }, activityTracking: Object.fromEntries(Object.keys(FIELD).flatMap((k) => (form.actual[k] || form.reason[k] || old[k] ? [[k, { actualFinish: form.actual[k] || undefined, delayReason: form.reason[k] || undefined }]] : []))),
        }],
      };
      await post(`/planning/ta/orders/${job.orderId}`, body, 'PUT');
      onSaved(`${jobText(job)}: T&A ${approve ? 'approved' : 'saved'}`);
    } catch (e: any) { if (e.data?.code === 'CAPACITY') setOver(e.data.slots); setError(e.message); } finally { setBusy(false); }
  };
  const calculate = async () => { setBusy(true); setError(''); try { await post(`/planning/ta/orders/${job.orderId}/generate`, { styleId: job.id, applicableProcesses: Object.fromEntries(Object.entries(FIELD).filter(([, v]) => v.on).map(([k, v]) => [v.on!, !!form?.on[k]])), fabricRequiredKg: Number(form?.kg) || undefined }); await read(); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  const basis = new Map<string, string>((p.taGeneration?.processBasis || []).map((x: any) => [x.key, x.basis])), dateOf = (i: 0 | 1) => Object.fromEntries(Object.entries(FIELD).map(([k, { f, on }]) => [k, on && !form?.on[k] ? '' : form?.dates[f[i]]]));
  const checks = form && !job.shipped && !job.cut ? planChecks(dateOf(1), dateOf(0), approved ? 0 : Number(p.taGeneration?.remainingGapDays || 0)) : [];
  const rows = form ? STEPS.filter(([k]) => !FIELD[k].on || form.on[k]) : [];
  return (
    <SidePanel title={`T&A · ${jobText(job)}`} onClose={onClose} extra={can && form && <>
      <Button type="button" disabled={busy || (changed && !replan.trim())} onClick={() => save(false)}>{job.auto ? 'Save and next' : 'Save'}</Button>
      {(!approved || changed) && <Button type="button" variant="primary" disabled={busy || (changed && !replan.trim()) || (!approved && !style.signedCopy && !signed) || (!!over && !why.trim())} onClick={() => save(true)}>{over ? 'Approve over capacity' : 'Approve'}</Button>}
      {!approved && <Button type="button" disabled={busy} onClick={calculate}>Dates from ship date</Button>}
    </>}>
      <div className="fl-job fl-wide"><span><b>{job.styleNo}</b> · {fmtNum(job.orderQty)} pcs · Ship {fmtDate(job.ccd) || '—'}<br />{[job.buyer, job.merchandiser, approved ? `Approved, version ${p.taVersion || 1}` : job.auto ? 'Automatic T&A, to review' : p.taStatus ? 'Draft' : 'No T&A yet'].filter(Boolean).join(' · ')}</span></div>
      {error && <div className="fl-wide"><Alert tone="danger">{error}{over && <>: {over.map((s) => `${s.section} ${fmtDate(slotDays(s.slot).from)} to ${fmtDate(slotDays(s.slot).to)} ${s.loadPct}%`).join(', ')}</>}</Alert></div>}
      {checks.length > 0 && <div className="fl-wide"><Alert tone="warn">{checks.join(' · ')}</Alert></div>}
      {!form ? !error && <div className="fl-wide"><SkeletonTable rows={8} /></div> : <>
        <div className="fl-wide fl-chips">{Object.entries(FIELD).filter(([, v]) => v.on).map(([k]) => <button type="button" key={k} disabled={!can} aria-pressed={form.on[k]} onClick={() => setForm({ ...form, on: { ...form.on, [k]: !form.on[k] } })}>{STEPS.find((s) => s[0] === k)![1]}</button>)}</div>
        <div className="fl-wide pl-ta-wrap" style={{ overflowX: 'auto' }}><table className="pl-ta"><thead><tr><th>Step</th><th>Start</th><th>Finish</th><th>Days</th><th>Load</th><th>Actual</th><th>Late</th><th>Reason</th><th>Outside</th></tr></thead><tbody>
          {rows.map(([k, name]) => {
            const { f, out } = FIELD[k], one = f[0] === f[1], a = style.actuals?.[k], typed = form.actual[k], end = form.dates[f[1]], on = typed || a?.finish || null, done = !!on || !!a?.done, late = end ? (on ? daysBetween(end, on) : !done && end < today ? daysBetween(end, today) : 0) : 0, pct = pctOf(k), was = day(base[f[1]]), tone = end ? stepTone({ key: k, start: null, end, done, on, days: late }, today) : '';
            return <tr key={k} className={tone && `is-${tone}`}>
              <td>{name}</td>
              <td colSpan={one ? 2 : 1}><DateInput className="fl-input" aria-label={`${name}${one ? '' : ' start'}`} disabled={!can} value={form.dates[f[0]]} onChange={(e) => setDate(k, 0, e.target.value)} />{one && was && was !== end && <s>{fmtDate(was)}</s>}</td>
              {!one && <td><DateInput className="fl-input" aria-label={`${name} finish`} disabled={!can} min={form.dates[f[0]] || undefined} value={end} onChange={(e) => setDate(k, 1, e.target.value)} />{was && was !== end && <s>{fmtDate(was)}</s>}</td>}
              <td title={basis.get(k)}>{!one && form.dates[f[0]] && end ? daysBetween(form.dates[f[0]], end) + 1 : ''}</td>
              <td className={pct === null ? '' : pct > (load?.thresholds.amberMax ?? 100) ? 'r' : pct > (load?.thresholds.greenMax ?? 85) ? 'a' : 'g'}>{pct === null ? '' : `${Math.round(pct)}%`}</td>
              <td>{a?.finish && !typed ? <span className="g">{fmtDate(a.finish)}</span> : a?.done && !typed ? <span className="g">Done</span> : <DateInput className="fl-input" aria-label={`${name} actual`} disabled={!can} max={today} value={typed} onChange={(e) => setForm({ ...form, actual: { ...form.actual, [k]: e.target.value } })} />}</td>
              <td className={late > 0 ? (done ? 'a' : 'r') : ''}>{late > 0 ? `${late} d` : ''}</td>
              <td>{(late > 0 || form.reason[k]) && <input className="fl-input" type="text" aria-label={`${name} reason`} disabled={!can} value={form.reason[k]} onChange={(e) => setForm({ ...form, reason: { ...form.reason, [k]: e.target.value } })} />}</td>
              <td>{out && <><input type="checkbox" aria-label={`${name} outside`} disabled={!can} checked={!!form.outside[k]?.outside} onChange={(e) => setForm({ ...form, outside: { ...form.outside, [k]: { vendor: form.outside[k]?.vendor, outside: e.target.checked } } })} /> {!form.outside[k]?.outside && !!form.outside[k]?.qty && <small>{fmtNum(form.outside[k].qty)} {form.outside[k].vendor}</small>}{form.outside[k]?.outside && <Choice cell list={SUPPLIER_LIST[k] || 'SUPPLIER_OTHER'} aria-label={`${name} supplier`} placeholder="Supplier" disabled={!can} value={form.outside[k]?.vendor || ''} onText={(vendor) => setForm({ ...form, outside: { ...form.outside, [k]: { ...form.outside[k], vendor } } })} />}</>}</td>
            </tr>;
          })}
        </tbody></table></div>
        {can && <>
          <Field label="Fabric needed (kg)"><Text type="number" min={0} value={form.kg} onText={(kg) => setForm({ ...form, kg })} /></Field>
          {changed && <Field label="Why the dates change"><Text value={replan} onText={setReplan} autoFocus /></Field>}
          {over && <Field label="Why the capacity limit is passed" wide><Text value={why} onText={setWhy} autoFocus /></Field>}
          {!approved && (style.signedCopy ? <div className="fl-f">Signed paper T&amp;A<b style={{ color: 'var(--nos-done)' }}>Received</b></div> : <label className="fl-check" style={{ alignSelf: 'end' }}><input type="checkbox" checked={signed} onChange={(e) => setSigned(e.target.checked)} /> Signed paper T&amp;A received</label>)}
        </>}
        {Array.isArray(p.replanHistory) && p.replanHistory.length > 0 && <table className="ct-size fl-wide"><thead><tr><th>Changed</th><th>By</th><th>Why</th></tr></thead><tbody>{p.replanHistory.map((h: any) => <tr key={h.version}><td>{fmtDate(h.replannedAt)}</td><td>{h.replannedByName}</td><td>{h.reason}</td></tr>)}</tbody></table>}
      </>}
    </SidePanel>
  );
}
