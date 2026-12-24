'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Alert, Badge, Button } from '../ui';
import '../production/production.css';
import { Files } from '../sample/Files';
import { SamplePanel } from '../sample/SamplePanel';
import type { JobFile, SampleRow } from '../sample/sample';
import './workflow.css';

export const STEP_LABEL: Record<string, string> = {
  ORDER: 'Order', CAD: 'CAD', IE: 'IE', PP_SAMPLE: 'PP sample', THREAD: 'Thread', FABRIC_SHEET: 'Fabric sheet', TNA: 'TNA', FILE_HANDOVER: 'File handover', PRE_PRODUCTION: 'Pre-production', SIZE_SET: 'Size set', PP_MEETING: 'PP meeting',
};
export const STEP_KEYS = Object.keys(STEP_LABEL);
export const STEP_TONE: Record<string, 'quiet' | 'info' | 'mid' | 'done' | 'balance'> = { WAIT: 'quiet', READY: 'info', SENT: 'mid', DONE: 'done', REVIEW: 'balance' };
const STATUS_TEXT: Record<string, string> = { WAIT: 'Not started', READY: 'Due', SENT: 'With Planning', DONE: 'Done', REVIEW: 'Check again' };
const TNA_LABEL: Record<string, string> = { yd: 'Yarn dyeing', knit: 'Knitting', dye: 'Dyeing', aop: 'AOP / peach / brush', trims: 'Trims in-house', file: 'File handover', size: 'Size set', pp: 'PP meeting', cut: 'Cutting', print: 'Printing', emb: 'Embroidery', sew: 'Sewing', wash: 'Garment wash', fin: 'Finishing', prefinal: 'Pre-final', final: 'Final inspection', exf: 'Ex-factory' };
const ONE_DATE = ['trims', 'file', 'size', 'pp', 'prefinal', 'final', 'exf'];
const FABRIC_PROCESSES = ['AOP', 'Peach Finish', 'Brush'];
const DEPARTMENTS = ['CAD', 'Sample', 'Trims store', 'Cutting', 'Sewing', 'Finishing', 'Quality', 'IE'];

type Detail = { can: Record<string, boolean>; files: JobFile[]; sizeSetChecks: string[]; line: { name: string; start: string; finish: string } | null; style: any; steps: Record<string, string>; stage: string; stepData: Record<string, any>; history: { at: string; by: string | null; action: string }[] };
type Send = (label: string, path: string, body?: unknown, method?: string) => Promise<void>;

/** One job's path from order to PP meeting. Shows only the form of the step that is due now. */
export function JobWorkflowPanel({ styleId, onClose, onChanged }: { styleId: string; onClose: () => void; onChanged: (text: string) => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sample, setSample] = useState<SampleRow | null>(null);
  const load = useCallback(async () => {
    try { const x = await api(`/merch/bulk/jobs/${styleId}`); if (!x?.steps || !x.can) throw new Error('The ERP server is not connected'); setD(x); } catch (e: any) { setError(e.message); }
  }, [styleId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const esc = (e: KeyboardEvent) => e.key === 'Escape' && !sample && onClose(); window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc); }, [onClose, sample]);

  const send: Send = async (label, path, body, method = 'POST') => {
    setBusy(true); setError('');
    try { await api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) }); onChanged(label); await load(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  const s = d?.style, w = d?.steps || {}, can = d?.can || {}, bulk = `/merch/bulk/jobs/${styleId}`, desk = `/planning/approvals/jobs/${styleId}`;
  const data = (k: string) => d?.stepData?.[k] || {};
  const common = { d: d!, busy, send, bulk, desk, reload: load };
  const openSample = async () => { setBusy(true); setError(''); try { setSample(await api(`/merch/samples/jobs/${styleId}`, { method: 'POST' })); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  if (sample) return <SamplePanel key={`${sample.stage}|${sample.state}|${sample.sheets.length}`} row={sample} onClose={() => { setSample(null); load(); }} onDone={(t, row) => { onChanged(t); setSample(row); }} onReload={async () => { const row = await api(`/merch/samples/${sample.id}`); setSample(row); return row; }} />;

  return (
    <div className="fl-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fl-panel wf-panel" role="dialog" aria-modal="true" aria-label="Job workflow">
        <header><h2>{s ? `${displayJobNo(s.order.jobNo, s.order.buyer?.name)} · ${s.styleNo}` : 'Job'}</h2><Button variant="quiet" size="sm" aria-label="Close" onClick={onClose}>✕</Button></header>
        <div className="body" style={{ display: 'block' }}>
          {error && <Alert tone="danger">{error}</Alert>}
          {d && <>
            <div className="wf-meta">{s.order.buyer?.name} · {fmtNum(s.quantity)} pcs · CCD {fmtDate(s.purchaseOrders?.[0]?.ccd) || '—'}</div>
            {d.line && <div className="wf-meta">Sewing: {d.line.name} · {fmtDate(d.line.start)} to {fmtDate(d.line.finish)}</div>}
            {!d.line && w.TNA === 'DONE' && <div className="wf-meta">Sewing line not set</div>}
            <div className="wf-steps">{STEP_KEYS.map((k) => <Badge key={k} tone={STEP_TONE[w[k]] || 'quiet'}>{STEP_LABEL[k]}</Badge>)}</div>
            {w.CAD === 'READY' && can.CAD && <CadForm {...common} />}
            {w.IE === 'READY' && can.IE && <IeForm {...common} />}
            {w.PP_SAMPLE && w.PP_SAMPLE !== 'DONE' && (can.PP_SAMPLE || w.PP_SAMPLE === 'SENT') && <PpSample {...common} onOpen={openSample} />}
            {w.THREAD === 'READY' && can.THREAD && <ThreadForm {...common} />}
            {['FABRIC_SHEET', 'TNA'].map((k) => data(k).returned && w[k] === 'READY' && <Alert key={k} tone="warn">{STEP_LABEL[k]} returned: {data(k).returned.reason}</Alert>)}
            {w.FABRIC_SHEET === 'READY' && can.FABRIC_SHEET && <FabricForm {...common} />}
            {w.FABRIC_SHEET === 'SENT' && can.PLANNING && <Approval {...common} doc="FABRIC_SHEET" />}
            {w.TNA === 'READY' && can.TNA && <Section title="TNA"><Button variant="primary" disabled={busy} onClick={() => send('TNA sent to Planning', `${bulk}/tna/send`)}>Send to Planning</Button></Section>}
            {w.TNA === 'SENT' && can.PLANNING && <Approval {...common} doc="TNA" />}
            {w.FABRIC_SHEET === 'DONE' && w.TNA === 'DONE' && can.PLANNING && !data('FABRIC_SHEET').release && <ReleaseForm {...common} />}
            {w.FILE_HANDOVER === 'READY' && can.FILE_HANDOVER && <HandoverForm {...common} />}
            {w.PRE_PRODUCTION === 'READY' && can.PRE_PRODUCTION && <PreProductionForm {...common} />}
            {w.SIZE_SET === 'READY' && can.SIZE_SET && <SizeSetForm {...common} />}
            {w.FILE_HANDOVER === 'DONE' && w.PP_MEETING !== 'DONE' && can.PLAN_MEETING && <PlanMeeting {...common} />}
            {w.PP_MEETING === 'READY' && can.PP_MEETING && <NoteForm {...common} title="PP meeting" button="Meeting held" path={`${bulk}/pp-meeting`} withDate />}
            {d.stage === 'In production' && <Alert tone="info">All steps are done. The job is in production.</Alert>}
            {d.history.length > 0 && <Section title="History">{d.history.slice(0, 12).map((h, i) => <div key={i} className="wf-hist"><span>{h.action.replace(/^(MERCH_STEP_|MERCH_|PLANNING_)/, '').replace(/_/g, ' ').toLowerCase()}</span><span>{h.by || ''} · {fmtDate(h.at)}</span></div>)}</Section>}
          </>}
        </div>
      </div>
    </div>
  );
}

type P = { d: Detail; busy: boolean; send: Send; bulk: string; desk: string; reload: () => unknown };
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="wf-sec"><h3>{title}</h3>{children}</section>;
const Num = ({ value, onChange, label, step = 'any' }: { value: string; onChange: (v: string) => void; label: string; step?: string }) => <input className="fl-input fl-num" type="number" min={0} step={step} aria-label={label} placeholder={label} value={value} onWheel={(e) => e.currentTarget.blur()} onChange={(e) => onChange(e.target.value)} />;

/** Editable rows; a new empty row appears when the last one is filled. */
function useRows<T extends Record<string, string>>(empty: T, firstKey: keyof T) {
  const [rows, setRows] = useState<T[]>([empty]);
  const edit = (i: number, k: keyof T, v: string) => setRows((xs) => { const n = xs.map((x, j) => (j === i ? { ...x, [k]: v } : x)); return n[n.length - 1][firstKey] ? [...n, empty] : n; });
  return { rows, edit, filled: rows.filter((r) => String(r[firstKey]).trim()) };
}

function CadForm({ busy, send, bulk }: P) {
  const { rows, edit, filled } = useRows({ part: '', fabric: '', gsm: '', comp: '', consKgDz: '' }, 'part');
  return (
    <Section title="CAD consumption">
      {rows.map((r, i) => <div key={i} className="wf-row wf-cad">
        <input className="fl-input" placeholder="Part" aria-label="Part" value={r.part} onChange={(e) => edit(i, 'part', e.target.value)} />
        <input className="fl-input" placeholder="Fabric" aria-label="Fabric" value={r.fabric} onChange={(e) => edit(i, 'fabric', e.target.value)} />
        <Num label="GSM" value={r.gsm} onChange={(v) => edit(i, 'gsm', v)} />
        <input className="fl-input" placeholder="Composition" aria-label="Composition" value={r.comp} onChange={(e) => edit(i, 'comp', e.target.value)} />
        <Num label="Kg / dozen" value={r.consKgDz} onChange={(v) => edit(i, 'consKgDz', v)} />
      </div>)}
      <Button variant="primary" disabled={busy || !filled.length} onClick={() => send('CAD consumption saved', `${bulk}/cad`, { parts: filled.map((r) => ({ part: r.part, fabric: r.fabric, comp: r.comp, gsm: Number(r.gsm) || undefined, consKgDz: Number(r.consKgDz) || 0 })) })}>Save CAD</Button>
    </Section>
  );
}
function IeForm({ busy, send, bulk }: P) {
  const [f, setF] = useState({ smv: '', operations: '', machines: '' }); const [collected, setCollected] = useState(false);
  return (
    <Section title="IE bulletin">
      <div className="wf-row"><Num label="SMV" value={f.smv} onChange={(v) => setF({ ...f, smv: v })} /><Num label="Operations" step="1" value={f.operations} onChange={(v) => setF({ ...f, operations: v })} /><Num label="Machines" step="1" value={f.machines} onChange={(v) => setF({ ...f, machines: v })} /></div>
      <div className="fl-chips"><button type="button" aria-pressed={collected} onClick={() => setCollected(!collected)}>Sample collected</button></div>
      <Button variant="primary" disabled={busy || !(Number(f.smv) > 0)} onClick={() => send('IE bulletin saved', `${bulk}/ie`, { smv: Number(f.smv), operations: Number(f.operations) || undefined, machines: Number(f.machines) || undefined, sampleCollected: collected })}>Save IE</Button>
    </Section>
  );
}
function ThreadForm({ busy, send, bulk }: P) {
  const { rows, edit, filled } = useRows({ name: '', metersPerPc: '' }, 'name');
  return (
    <Section title="Thread consumption">
      {rows.map((r, i) => <div key={i} className="wf-row"><input className="fl-input" placeholder="Thread" aria-label="Thread" value={r.name} onChange={(e) => edit(i, 'name', e.target.value)} /><Num label="Metres / pc" value={r.metersPerPc} onChange={(v) => edit(i, 'metersPerPc', v)} /></div>)}
      <Button variant="primary" disabled={busy || !filled.length} onClick={() => send('Thread consumption saved', `${bulk}/thread`, { lines: filled.map((r) => ({ name: r.name, metersPerPc: Number(r.metersPerPc) || 0 })) })}>Save thread</Button>
    </Section>
  );
}
function FabricForm({ d, busy, send, bulk }: P) {
  const colours: string[] = [...new Set<string>((d.style.breakdowns || []).map((b: any) => String(b.color)))];
  const [codes, setCodes] = useState<Record<string, string>>(d.stepData.FABRIC_SHEET?.colorCodes || Object.fromEntries((d.style.breakdowns || []).filter((b: any) => b.colorCode).map((b: any) => [b.color, b.colorCode])));
  const [loss, setLoss] = useState(String(d.stepData.FABRIC_SHEET?.lossPct ?? ''));
  const [note, setNote] = useState(d.stepData.FABRIC_SHEET?.instructions || '');
  const [finishing, setFinishing] = useState<string[]>(d.stepData.FABRIC_SHEET?.finishing || []);
  return (
    <Section title="Fabric order sheet">
      <div className="wf-meta">Finish fabric {fmtNum(d.stepData.CAD?.finishKg)} kg</div>
      {colours.map((c) => <label key={c} className="wf-row wf-two"><span>{c}</span><input className="fl-input" placeholder="Colour code" value={codes[c] || ''} onChange={(e) => setCodes({ ...codes, [c]: e.target.value })} /></label>)}
      <div className="wf-row"><Num label="Process loss %" value={loss} onChange={setLoss} /><input className="fl-input" placeholder="Instructions" aria-label="Instructions" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <div className="fl-chips" aria-label="Extra finishing">{FABRIC_PROCESSES.map((x) => <button type="button" key={x} aria-pressed={finishing.includes(x)} onClick={() => setFinishing(finishing.includes(x) ? finishing.filter((y) => y !== x) : [...finishing, x])}>{x}</button>)}</div>
      <Button variant="primary" disabled={busy || loss === ''} onClick={() => send('Fabric order sheet sent to Planning', `${bulk}/fabric-sheet`, { colorCodes: codes, lossPct: Number(loss), instructions: note, finishing })}>Send to Planning</Button>
    </Section>
  );
}

/** Planning's side of a sent document: signed copy first, then approve; or return with a reason. */
function Approval({ d, busy, send, bulk, desk, doc }: P & { doc: 'FABRIC_SHEET' | 'TNA' }) {
  const x = d.stepData[doc] || {};
  const [reason, setReason] = useState('');
  const [returning, setReturning] = useState(false);
  const [rows, setRows] = useState<Record<string, { s: string; e: string; d?: number }>>(x.rows || {});
  useEffect(() => setRows(x.rows || {}), [x.rows]);
  const isTna = doc === 'TNA', path = isTna ? 'tna' : 'fabric-sheet';
  const dated = Object.keys(TNA_LABEL).filter((k) => rows[k]).map((k) => [k, rows[k]] as const);
  const dirty = JSON.stringify(rows) !== JSON.stringify(x.rows || {});
  return (
    <Section title={isTna ? 'TNA' : 'Fabric order sheet'}>
      {!isTna && <div className="wf-meta">Finish {fmtNum(x.finishKg)} kg · Greige {fmtNum(x.greyKg)} kg · Loss {x.lossPct}%{x.finishing?.length ? ` · ${x.finishing.join(', ')}` : ''}</div>}
      {isTna && dated.map(([k, r]) => (
        <div key={k} className="wf-row wf-three"><span>{TNA_LABEL[k]}</span>
          <input className="fl-input" type="date" aria-label={`${TNA_LABEL[k]} ${ONE_DATE.includes(k) ? 'date' : 'start'}`} value={r.s} onChange={(e) => setRows({ ...rows, [k]: { ...r, s: e.target.value, ...(ONE_DATE.includes(k) ? { e: e.target.value } : {}) } })} />
          {!ONE_DATE.includes(k) && <input className="fl-input" type="date" aria-label={`${TNA_LABEL[k]} finish`} value={r.e} onChange={(e) => setRows({ ...rows, [k]: { ...r, e: e.target.value } })} />}
        </div>
      ))}
      <div className="wf-actions">
        {isTna && !x.rows && <Button variant="primary" disabled={busy} onClick={() => send('TNA dates generated', `${bulk}/tna/generate`)}>Generate dates</Button>}
        {isTna && x.rows && dirty && <Button variant="primary" disabled={busy} onClick={() => send('TNA dates saved', `${bulk}/tna`, { rows: Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, ONE_DATE.includes(k) ? { ...r, e: r.s } : r])) }, 'PUT')}>Save dates</Button>}
        {(!isTna || x.rows) && !dirty && !x.signedCopy && <Button variant="primary" disabled={busy} onClick={() => send('Signed copy recorded', `${desk}/signed-copy`, { doc }, 'PUT')}>Signed copy received</Button>}
        {x.signedCopy && !dirty && <Button variant="primary" disabled={busy} onClick={() => send(`${STEP_LABEL[doc]} approved`, `${bulk}/${path}/approve`)}>Approve</Button>}
        {!returning && <Button disabled={busy} onClick={() => setReturning(true)}>Return</Button>}
      </div>
      {x.signedCopy && <div className="wf-meta">Signed copy: {x.signedCopy.receivedBy} · {fmtDate(x.signedCopy.receivedAt)}</div>}
      {returning && <div className="wf-row wf-two"><input className="fl-input" autoFocus placeholder="Reason" aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} /><Button variant="danger" disabled={busy || !reason.trim()} onClick={() => send(`${STEP_LABEL[doc]} returned`, `${desk}/return`, { doc, reason })}>Return to merchandiser</Button></div>}
    </Section>
  );
}

// An order entered without a colour breakdown gives no draft lines: Planning types the colour and fabric.
const NEW_LINE = { colour: '', part: '', fabric: '', typed: true };
function ReleaseForm({ d, busy, send, desk, bulk }: P) {
  const [lines, setLines] = useState<any[] | null>(null);
  const [approved, setApproved] = useState(0);
  const [error, setError] = useState('');
  const [desc, setDesc] = useState({ itemDescription: d.style.planningItemDesc || d.style.itemDescription || '', printEmbDescription: d.style.printEmbDesc || '' });
  useEffect(() => { api(`${desk}/release-draft`).then((x) => { setLines(x.lines?.length ? x.lines : [{ ...NEW_LINE, finishKg: x.approvedFinishKg || 0 }]); setApproved(x.approvedFinishKg || 0); }).catch((e) => setError(e.message)); }, [desk]);
  const total = Math.round((lines || []).reduce((s, l) => s + (Number(l.finishKg) || 0), 0) * 10) / 10;
  return (
    <Section title="Release to knitting">
      {error && <Alert tone="danger">{error}</Alert>}
      {!d.style.planningItemDesc && <div className="wf-row"><input className="fl-input" aria-label="Item description" placeholder="Item description" value={desc.itemDescription} onChange={(e) => setDesc({ ...desc, itemDescription: e.target.value })} /><input className="fl-input" aria-label="Print / embroidery description" placeholder="Print / embroidery description" value={desc.printEmbDescription} onChange={(e) => setDesc({ ...desc, printEmbDescription: e.target.value })} /><Button disabled={busy || !desc.itemDescription.trim()} onClick={() => send('Description saved', `${bulk}/descriptions`, desc, 'PUT')}>Save</Button></div>}
      {(lines || []).map((l, i) => <div key={i} className="wf-row wf-three">{l.typed
        ? (['colour', 'fabric'] as const).map((k) => <input key={k} className="fl-input" placeholder={k === 'colour' ? 'Colour' : 'Fabric'} aria-label={k === 'colour' ? 'Colour' : 'Fabric'} value={l[k]} onChange={(e) => setLines(lines!.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} />)
        : <><span>{l.colour}{l.part ? ` · ${l.part}` : ''}</span><span>{l.fabric}</span></>}<Num label="Finish kg" value={String(l.finishKg)} onChange={(v) => setLines(lines!.map((x, j) => (j === i ? { ...x, finishKg: v } : x)))} /></div>)}
      {lines?.[0]?.typed && <Button size="sm" onClick={() => setLines([...lines, { ...NEW_LINE, finishKg: '' }])}>+ Colour</Button>}
      <div className="wf-meta">Total {fmtNum(total, 1)} kg · approved sheet {fmtNum(approved, 1)} kg</div>
      <Button variant="primary" disabled={busy || !lines?.length || lines.some((l) => !String(l.colour).trim() || !String(l.fabric).trim())} onClick={() => send('Released to knitting', `${desk}/release`, { lines: lines!.map((l) => ({ colour: l.colour, colourCode: l.colourCode, part: l.part, fabric: l.fabric, gsm: l.gsm, composition: l.composition, finishKg: Number(l.finishKg) })) })}>Release</Button>
    </Section>
  );
}
function PpSample({ d, busy, send, bulk, onOpen }: P & { onOpen: () => void }) {
  const x = d.stepData.PP_SAMPLE || {}, sent = d.steps.PP_SAMPLE === 'SENT';
  const [skip, setSkip] = useState<string | null>(null);
  return (
    <Section title="PP sample">
      {sent ? <div className="wf-meta">With the buyer since {fmtDate(x.sentAt)}</div> : x.comments && <Alert tone="warn">{x.comments}</Alert>}
      <div className="wf-actions">{d.can.PP_SAMPLE && <Button variant="primary" disabled={busy} onClick={onOpen}>{sent ? "Buyer's answer" : 'Open PP sample'}</Button>}{!sent && d.can.SKIP_PP && skip === null && <Button disabled={busy} onClick={() => setSkip('')}>Skip</Button>}</div>
      {skip !== null && !sent && <div className="wf-row wf-two"><input className="fl-input" autoFocus placeholder="Reason" aria-label="Reason" value={skip} onChange={(e) => setSkip(e.target.value)} /><Button disabled={busy || !skip.trim()} onClick={() => send('PP sample skipped', `${bulk}/pp-sample/waive`, { reason: skip })}>Skip PP sample</Button></div>}
    </Section>
  );
}
const PAPERS: [string, string][] = [['MEASUREMENT', 'Measurement sheet'], ['ARTWORK', 'Artwork'], ['BUYER_COMMENTS', 'Buyer comments'], ['OTHER', 'Other']];
function HandoverForm({ d, busy, send, bulk, reload }: P) {
  const [on, setOn] = useState<string[]>(DEPARTMENTS);
  const [paper, setPaper] = useState<string[]>([]);
  const [fixed, setFixed] = useState(false);
  const comments = d.stepData.PP_SAMPLE?.comments, needed = PAPERS.filter(([k]) => k === 'MEASUREMENT' || (k === 'ARTWORK' && d.style.printEmbType && d.style.printEmbType !== 'None'));
  const has = (k: string) => d.files.some((f) => f.kind === k) || paper.includes(k), flip = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  return (
    <Section title="File handover">
      {comments && <><Alert tone="warn">Buyer: {comments}</Alert><div className="fl-chips"><button type="button" aria-pressed={fixed} onClick={() => setFixed(!fixed)}>Comments corrected</button></div></>}
      <Files files={d.files} owner={{ styleId: d.style.id }} readOnly={!d.can.FILES} kinds={PAPERS} onChange={reload} />
      <div className="fl-chips">{needed.map(([k, l]) => <button type="button" key={k} disabled={d.files.some((f) => f.kind === k)} aria-pressed={has(k)} onClick={() => setPaper(flip(paper, k))}>{l}{d.files.some((f) => f.kind === k) ? '' : <small>paper copy</small>}</button>)}</div>
      <div className="fl-chips">{DEPARTMENTS.map((x) => <button type="button" key={x} aria-pressed={on.includes(x)} onClick={() => setOn(flip(on, x))}>{x}</button>)}</div>
      <Button variant="primary" disabled={busy || !on.length || needed.some(([k]) => !has(k)) || (Boolean(comments) && !fixed)} onClick={() => send('File handed over', `${bulk}/file-handover`, { departments: on, documents: PAPERS.map(([k]) => k).filter(has), commentsDone: fixed })}>Hand over</Button>
    </Section>
  );
}
function SizeSetForm({ d, busy, send, bulk, reload }: P) {
  const x = d.stepData.SIZE_SET || {};
  const [done, setDone] = useState<Record<string, boolean>>(x.checks || {});
  const [note, setNote] = useState(x.note || '');
  const all = d.sizeSetChecks.every((k) => done[k]);
  return (
    <Section title="Size set">
      <div className="fl-chips">{d.sizeSetChecks.map((k) => <button type="button" key={k} aria-pressed={!!done[k]} onClick={() => setDone({ ...done, [k]: !done[k] })}>{k}</button>)}</div>
      <textarea className="fl-input" rows={3} placeholder="Report" aria-label="Report" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      <Files files={d.files.filter((f) => f.kind === 'SIZE_SET')} owner={{ styleId: d.style.id }} readOnly={!d.can.FILES} kinds={[['SIZE_SET', 'Size set report']]} onChange={reload} />
      <Button variant="primary" disabled={busy || (all && !note.trim())} onClick={() => send(all ? 'Size set finished' : 'Size set saved', `${bulk}/size-set`, { checks: done, note })}>{all ? 'Finish size set' : 'Save'}</Button>
    </Section>
  );
}
function PreProductionForm({ d, busy, send, bulk }: P) {
  const depts: string[] = d.stepData.FILE_HANDOVER?.departments || [];
  const [done, setDone] = useState<Record<string, boolean>>(d.stepData.PRE_PRODUCTION?.done || {});
  return (
    <Section title="Pre-production">
      <div className="fl-chips">{depts.map((x) => <button type="button" key={x} aria-pressed={!!done[x]} onClick={() => setDone({ ...done, [x]: !done[x] })}>{x}</button>)}</div>
      <Button variant="primary" disabled={busy} onClick={() => send('Pre-production saved', `${bulk}/pre-production`, { done })}>Save</Button>
    </Section>
  );
}
function PlanMeeting({ d, busy, send, bulk }: P) {
  const p = d.stepData.PP_MEETING?.planned;
  const [f, setF] = useState({ date: p?.date || '', time: p?.time || '' });
  return (
    <Section title="PP meeting call">
      <div className="wf-row wf-three"><input className="fl-input" type="date" aria-label="Meeting day" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /><input className="fl-input" type="time" aria-label="Meeting time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} />
        <Button disabled={busy || !f.date || (f.date === p?.date && f.time === (p?.time || ''))} onClick={() => send('PP meeting called', `${bulk}/pp-meeting/plan`, f, 'PUT')}>{p ? 'Change' : 'Call'}</Button></div>
    </Section>
  );
}
function NoteForm({ busy, send, title, button, path, withDate }: P & { title: string; button: string; path: string; withDate?: boolean }) {
  const [f, setF] = useState({ date: '', time: '', note: '' });
  return (
    <Section title={title}>
      <div className="wf-row">{withDate && <><input className="fl-input" type="date" aria-label="Date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /><input className="fl-input" type="time" aria-label="Time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></>}<input className="fl-input" placeholder="Note" aria-label="Note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
      <Button variant="primary" disabled={busy || (withDate && !f.date)} onClick={() => send(`${title} saved`, path, withDate ? f : { note: f.note })}>{button}</Button>
    </Section>
  );
}
