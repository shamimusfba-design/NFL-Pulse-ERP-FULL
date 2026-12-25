'use client';
import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { fmtNum } from '../../lib/format';
import { ENTRY_NAME, FormId, formOf, Forms, mostDefective, overLimit, rateOf } from '../../lib/floor-entry';
import { dhuTone, oqlTone, showPct } from '../../lib/quality';
import { Facts, Field, kg, LinePicker, N, Num, Pick, post, SidePanel, Text } from '../fabric/kit';
import { StyleHit, todayDhaka } from '../production/floor';
import { StylePicker } from '../production/StylePicker';
import { Alert, Button } from '../ui';

export type Kept = { style: StyleHit | null; color: string; lineId: string };
type Done = { onClose: () => void; onDone: (text: string, keepOpen?: boolean) => void };
const int = (v: string) => Math.max(0, Math.round(N(v))), HOURS = Array.from({ length: 16 }, (_, i) => String(i + 1));
const RESULTS: [string, string][] = [['PASS', 'Pass'], ['HOLD', 'Hold'], ['FAIL', 'Fail']];
export const lineChoices = (f: Forms): [string, string][] => f.lines.map((l) => [l.id, `${l.floor} · ${l.line}`]);

/** A tap on a defect adds one; the minus takes one back. */
export function DefectPad({ names, found, onChange }: { names: string[]; found: Record<string, number>; onChange: (f: Record<string, number>) => void }) {
  const [other, setOther] = useState(''), add = (name: string, by: number) => onChange({ ...found, [name]: Math.max(0, (found[name] || 0) + by) });
  return <>
    <div className="fl-f fl-wide">Defects<div className="qc-defects">{[...new Set([...names, ...Object.keys(found)])].map((n) => <div key={n} className={found[n] ? 'is-on' : ''}><button type="button" onClick={() => add(n, 1)}>{n}{found[n] ? <b>{found[n]}</b> : null}</button>{found[n] ? <button type="button" aria-label={`One less ${n}`} onClick={() => add(n, -1)}>−</button> : null}</div>)}</div></div>
    <div className="fl-f fl-wide">Other defect<span style={{ display: 'flex', gap: 6 }}><Text aria-label="Other defect" maxLength={80} value={other} onText={setOther} /><Button type="button" disabled={!other.trim()} onClick={() => { add(other.trim(), 1); setOther(''); }}>Add</Button></span></div>
  </>;
}
function Stepper({ label, value, onText, required }: { label: string; value: string; onText: (v: string) => void; required?: boolean }) {
  return <div className="fl-f">{label}<div className="fe-step"><button type="button" aria-label={`${label}: one less`} onClick={() => onText(String(Math.max(0, int(value) - 1)))}>−</button><Num aria-label={label} step={1} inputMode="numeric" required={required} value={value} onText={onText} /><button type="button" aria-label={`${label}: one more`} onClick={() => onText(String(int(value) + 1))}>+</button></div></div>;
}

/** One check of any section. Job, colour and line stay for the next check. */
export function CheckEntry({ id, forms, kept, onKeep, onClose, onDone }: Done & { id: FormId; forms: Forms; kept: Kept; onKeep: (k: Kept) => void }) {
  const rule = formOf(forms, id), fabric = id === 'FABRIC', garment = id === 'IN_LINE' || id === 'END_LINE' || id === 'FINAL', { style, color, lineId } = kept;
  const [f, setF] = useState({ date: forms.today, place: '', hour: '', lotQty: '', checkedQty: '', defectiveQty: '', rectifiedQty: '', points: '', result: '', remarks: '' }), [found, setFound] = useState<Record<string, number>>({}), [fail, setFail] = useState(false), [final, setFinal] = useState(true), [note, setNote] = useState('');
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v })), whole = rule.unit === 'pcs', amount = (v: string) => (whole ? int(v) : N(v));
  const total = Object.values(found).reduce((a, b) => a + b, 0), checked = amount(f.checkedQty), defective = amount(f.defectiveQty), rate = rateOf(rule, checked, defective, total), lot = id === 'LINE_AUDIT', over = rule.limit && (lot ? checked > 0 && defective > mostDefective(checked) : overLimit(checked, defective, forms.limits.oql));
  const limit = rate.name === 'OQL' ? forms.limits.oql : forms.limits.dhu, tone = rate.name === 'OQL' ? (over ? 'due' : lot ? (rate.value === null ? '' : 'done') : oqlTone(rate.value, limit)) : rate.name === 'DHU' ? dhuTone(rate.value, limit) : '';
  const [lots, setLots] = useState<{ batch: string; kg: number }[]>([]), [batch, setBatch] = useState('');
  useEffect(() => { // the batches of this colour that dyeing has not delivered yet
    setLots([]); setBatch(''); if (!fabric || !style || (style.colors.length && !color)) return;
    let on = true; api(`/quality-center/batches/${style.styleId}?color=${encodeURIComponent(color)}`).then((r) => { if (on && Array.isArray(r)) { setLots(r); if (r.length === 1) setBatch(r[0].batch || '-'); } }).catch(() => {}); return () => { on = false; };
  }, [fabric, style, color]);
  async function save() {
    const same = { date: f.date, styleId: style!.styleId, color: color || undefined, lineId: lineId && (rule.line || id === 'FINAL') ? lineId : undefined, hour: rule.hour && f.hour ? int(f.hour) : undefined, lotQty: f.lotQty ? amount(f.lotQty) : undefined, checkedQty: checked, defectiveQty: defective, defects: Object.entries(found).filter(([, qty]) => qty > 0).map(([name, qty]) => ({ name, qty })), remarks: f.remarks || undefined };
    const r = garment ? await post('/production/quality', { ...same, checkType: id === 'FINAL' ? 'AUDIT' : id, result: fail ? 'FAIL' : undefined })
      : await post('/quality-center/checks', { ...same, stage: id, place: f.place || undefined, rectifiedQty: f.rectifiedQty ? int(f.rectifiedQty) : undefined, points: f.points ? N(f.points) : undefined, result: fabric ? f.result : fail ? 'FAIL' : undefined, final: fabric ? final : undefined, batch: fabric && batch ? batch : undefined });
    setNote(r.warning ? `${r.warning}.` : ''); setFound({}); setFail(false);
    setF((x) => ({ ...x, hour: x.hour && int(x.hour) < 16 ? String(int(x.hour) + 1) : x.hour, lotQty: '', checkedQty: rule.limit || fabric ? '' : x.checkedQty, defectiveQty: '', rectifiedQty: '', points: '', result: '', remarks: '' }));
    onDone(`${ENTRY_NAME[id]} saved${r.result ? `: ${String(r.result).toLowerCase()}` : ''}`, true);
  }
  const place = id === 'CUT_PANEL' ? 'Cutting table' : id === 'PRINT' ? 'Table or machine' : id === 'EMB' ? 'Machine' : id === 'FABRIC' ? 'Machine' : 'Table';
  return (
    <SidePanel title={ENTRY_NAME[id]} onClose={onClose} onSave={save} disabled={!style}>
      <StylePicker value={style} onChange={(s) => onKeep({ ...kept, style: s, color: s?.colors.length === 1 ? s.colors[0].color : '' })} />
      {note && <div className="fl-wide"><Alert tone="warn">{note}</Alert></div>}
      {style && <>
        {style.colors.length > 0 && <Field label="Colour"><Pick value={color} empty={fabric ? 'Select' : 'All colours'} required={fabric} onText={(c) => onKeep({ ...kept, color: c })} options={style.colors.map((c) => c.color)} /></Field>}
        {fabric && lots.length > 0 && <Field label="Batch"><Pick required={final} value={batch} empty="Select" onText={setBatch} options={lots.map((l) => [l.batch || '-', `${l.batch || 'No batch no.'} · ${kg(l.kg)} kg`])} /></Field>}
        {rule.line || id === 'FINAL' ? <Field label="Line" wide={!style.colors.length}><Pick required={rule.line} value={lineId} empty={rule.line ? 'Select' : 'Not one line'} onText={(l) => onKeep({ ...kept, lineId: l })} options={lineChoices(forms)} /></Field> : <Field label={place}><Text maxLength={80} value={f.place} onText={set('place')} /></Field>}
        <Field label="Date"><Text type="date" required max={todayDhaka()} value={f.date} onText={set('date')} /></Field>
        {rule.hour ? <Field label="Hour"><Pick value={f.hour} empty="Whole day" onText={set('hour')} options={HOURS} /></Field> : <Field label={fabric ? 'Rolls' : 'Lot (pcs)'}><Num step={1} min={1} value={f.lotQty} onText={set('lotQty')} /></Field>}
        {id === 'LINE_AUDIT' && <Field label="Lot (pcs)" wide><Num step={1} min={1} value={f.lotQty} onText={set('lotQty')} /></Field>}
        <Field label={`Checked (${rule.unit})`}><Num step={whole ? 1 : 'any'} min={whole ? 1 : 0.1} required inputMode={whole ? 'numeric' : 'decimal'} value={f.checkedQty} onText={set('checkedQty')} /></Field>
        {whole ? <Stepper label="Defective (pcs)" required value={f.defectiveQty} onText={set('defectiveQty')} /> : <Field label="Defective (kg)"><Num required value={f.defectiveQty} onText={set('defectiveQty')} /></Field>}
        <DefectPad names={rule.defects} found={found} onChange={setFound} />
        {id === 'CUT_FEEDBACK' && <Stepper label="Alter rectified (pcs)" value={f.rectifiedQty} onText={set('rectifiedQty')} />}
        {fabric && <><Field label="Points per 100 sq yd"><Num value={f.points} onText={set('points')} /></Field><div className="fl-f">Result<div className="fl-seg">{RESULTS.map(([v, l]) => <button type="button" key={v} aria-pressed={f.result === v} onClick={() => set('result')(v)}>{l}</button>)}</div></div>
          <label className="fl-wide" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input type="checkbox" checked={final} onChange={(e) => setFinal(e.target.checked)} />Final result of this batch, for dyeing delivery</label></>}
        <div className={`fl-job fl-wide qc-live is-${tone || 'none'}`}><span>{rate.name}{rate.name === 'Defect' ? '' : lot ? ` · most ${mostDefective(checked)} defective` : ` · limit ${limit}%`}</span><b>{showPct(rate.value)}{rule.limit && rate.value !== null ? (over || fail ? ' · Fail' : ' · Pass') : ''}</b></div>
        {rule.limit && !over && rate.value !== null && <label className="fl-wide" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input type="checkbox" checked={fail} onChange={(e) => setFail(e.target.checked)} />Fail for another reason</label>}
        <Field label="Remarks" wide><Text required={fail && !over} maxLength={300} value={f.remarks} onText={set('remarks')} /></Field>
      </>}
    </SidePanel>
  );
}

type Pending = { lineId: string; jobCode: string; colour: string; fabric: string; factory: string; toInspectKg: number };
export function KnitEntry({ forms, onClose, onDone }: Done & { forms: Forms }) {
  const [lines, setLines] = useState<Pending[] | null>(null), [error, setError] = useState(''), [l, setL] = useState<Pending | null>(null), [f, setF] = useState({ date: forms.today, machine: '', rolls: '', inspectedKg: '', defect: 'No defect', defectKg: '', rejectedKg: '', decision: 'PASS', remarks: '' });
  useEffect(() => { api('/knitting/quality/pending').then((r) => { if (!Array.isArray(r)) throw new Error('The ERP server is not connected'); setLines(r); }).catch((e) => setError(e.message)); }, []);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v })), clean = f.defect === 'No defect';
  async function save() {
    const r = await post('/knitting/quality/inspections', { lineId: l!.lineId, date: f.date, machine: f.machine || undefined, rolls: f.rolls ? int(f.rolls) : undefined, inspectedKg: N(f.inspectedKg), defect: f.defect, defectKg: clean ? 0 : N(f.defectKg), rejectedKg: N(f.rejectedKg), decision: f.decision, remarks: f.remarks || undefined });
    setLines((x) => x?.map((p) => (p.lineId === l!.lineId ? { ...p, toInspectKg: p.toInspectKg - N(f.inspectedKg) } : p)).filter((p) => p.toInspectKg > 0) || null); setL(null);
    setF((x) => ({ ...x, machine: '', rolls: '', inspectedKg: '', defect: 'No defect', defectKg: '', rejectedKg: '', decision: 'PASS', remarks: '' })); onDone(`Knitting ${r.inspNo} saved`, true);
  }
  return (
    <SidePanel title="Knitting inspection" onClose={onClose} onSave={save} disabled={!l}>
      {error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
      {lines && <LinePicker rows={lines} value={l} onPick={setL} id={(r) => r.lineId} text={(r) => `${r.jobCode} · ${r.colour}`} sub={(r) => `${r.fabric} · ${kg(r.toInspectKg)} kg to inspect`} />}
      {l && <>
        <Facts rows={[['Knitted at', l.factory], ['To inspect', `${kg(l.toInspectKg)} kg`]]} />
        <Field label="Date"><Text type="date" required max={todayDhaka()} value={f.date} onText={set('date')} /></Field><Field label="Machine"><Text maxLength={40} value={f.machine} onText={set('machine')} /></Field>
        <Field label="Rolls"><Num step={1} value={f.rolls} onText={set('rolls')} /></Field><Field label="Inspected (kg)"><Num required min={0.1} value={f.inspectedKg} onText={set('inspectedKg')} /></Field>
        <div className="fl-f fl-wide">Main defect<div className="fl-chips">{forms.knitDefects.map((d) => <button type="button" key={d} aria-pressed={f.defect === d} onClick={() => set('defect')(d)}>{d}</button>)}</div></div>
        {!clean && <Field label="Defect (kg)"><Num required value={f.defectKg} onText={set('defectKg')} /></Field>}<Field label="Rejected (kg)"><Num value={f.rejectedKg} onText={set('rejectedKg')} /></Field>
        <div className="fl-f fl-wide">Result<div className="fl-seg">{[['PASS', 'Pass'], ['HOLD', 'Hold'], ['REJECT', 'Reject']].map(([v, t]) => <button type="button" key={v} aria-pressed={f.decision === v} onClick={() => set('decision')(v)}>{t}</button>)}</div></div>
        <Field label="Remarks" wide><Text maxLength={300} value={f.remarks} onText={set('remarks')} /></Field>
      </>}
    </SidePanel>
  );
}

/** Needles changed and broken on one line. A broken piece that is not found needs a remark. */
export function NeedleEntry({ forms, kept, onKeep, onClose, onDone }: Done & { forms: Forms; kept: Kept; onKeep: (k: Kept) => void }) {
  const [f, setF] = useState({ date: forms.today, machines: '', changed: '', broken: '', missing: '', machine: '', needleSize: '', remarks: '' }), set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v })), missing = int(f.missing);
  const save = async () => { await post('/quality-center/needles', { date: f.date, lineId: kept.lineId, machines: f.machines ? int(f.machines) : undefined, changed: int(f.changed), broken: int(f.broken), missing, machine: f.machine || undefined, needleSize: f.needleSize || undefined, remarks: f.remarks || undefined }); onDone('Needle entry saved'); };
  return (
    <SidePanel title="Broken needle" onClose={onClose} onSave={save} disabled={!kept.lineId || !(int(f.changed) + int(f.broken) + missing)}>
      <Field label="Date"><Text type="date" required max={todayDhaka()} value={f.date} onText={set('date')} /></Field><Field label="Line"><Pick required value={kept.lineId} empty="Select" onText={(l) => onKeep({ ...kept, lineId: l })} options={lineChoices(forms)} /></Field>
      <Stepper label="Needles changed" value={f.changed} onText={set('changed')} /><Stepper label="Broken, all pieces found" value={f.broken} onText={set('broken')} /><Stepper label="Broken, piece missing" value={f.missing} onText={set('missing')} />
      <Field label="Machines running"><Num step={1} min={1} value={f.machines} onText={set('machines')} /></Field>
      <Field label="Machine"><Text maxLength={80} value={f.machine} onText={set('machine')} /></Field><Field label="Needle size"><Text maxLength={40} value={f.needleSize} onText={set('needleSize')} /></Field>
      <Field label={missing ? 'What was done about the missing piece' : 'Remarks'} wide><Text required={!!missing} maxLength={300} value={f.remarks} onText={set('remarks')} /></Field>
      {missing > 0 && <div className="fl-job fl-wide qc-live is-due"><span>Pieces not found</span><b>{fmtNum(missing)}</b></div>}
    </SidePanel>
  );
}
