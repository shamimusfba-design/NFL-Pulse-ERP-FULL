'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { PrintHouse, PrintRow, PrintRun, readyOf } from '../../lib/print-desk';
import { hoursNeeded, isOutside, OUTSIDE, targetPerHour, WASHES } from '../../lib/print-house';
import { Facts, Field, LinePicker, Num, Pick, post, SidePanel, Status, Text } from '../fabric/kit';
import { StyleHit, todayDhaka } from '../production/floor';
import { StylePicker } from '../production/StylePicker';
import { Badge, Button } from '../ui';
import { PRINT_STATE } from './states';

const num = (v: string) => (Number(v) > 0 ? Number(v) : undefined), text = (v: number | null | undefined) => (v ? String(v) : ''), NUMBERS = [['screens', 'Screens'], ['strokes', 'Strokes'], ['cycles', 'Cycles'], ['workers', 'Workers'], ['sizeSets', 'Size sets']] as const;
const Chips = ({ label, items, on, toggle }: { label: string; items: string[]; on: string[]; toggle: (v: string) => void }) => <div className="fl-f fl-wide">{label}<div className="fl-chips">{items.map((v) => <button type="button" key={v} aria-pressed={on.includes(v)} onClick={() => toggle(v)}>{v}</button>)}</div></div>;
const flip = (l: string[], v: string) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);

/** A new printed part, or the setup of one that is there. The target follows while typing. */
export function SetupPanel({ house, row, jobs, onClose, onSaved }: { house: PrintHouse; row?: PrintRow; jobs: PrintRow[]; onClose: () => void; onSaved: (t: string) => void }) {
  const [style, setStyle] = useState<StyleHit | null>(null), [colors, setColors] = useState<string[]>([]), [places, setPlaces] = useState<string[]>(row?.places || []), [all, setAll] = useState(true);
  const [f, setF] = useState({ part: row?.part || '', perGarment: text(row?.perGarment) || '1', qty: text(row?.qty), bodySize: text(row?.bodySize) || '1', screens: text(row?.screens), strokes: text(row?.strokes), cycles: text(row?.cycles) || '1', workers: text(row?.workers), sizeSets: text(row?.sizeSets), remarks: row?.remarks || '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v })), away = places.includes(OUTSIDE), others = row ? jobs.filter((r) => r.styleId === row.styleId && r.part === row.part && r.id !== row.id).length : 0;
  useEffect(() => { setColors(style ? style.colors.map((c) => c.color) : []); }, [style]);
  const setup = { screens: num(f.screens) ?? null, strokes: num(f.strokes) ?? null, cycles: num(f.cycles) ?? null, bodySize: Number(f.bodySize), workers: num(f.workers) ?? null, sizeSets: num(f.sizeSets) ?? null };
  const garments = row ? num(f.qty) || row.qty : style?.colors.length ? style.colors.filter((c) => colors.includes(c.color)).reduce((s, c) => s + c.qty, 0) : style?.orderQty || 0, panels = garments * (num(f.perGarment) || 1), target = targetPerHour(setup), hours = hoursNeeded(setup, panels);
  const save = async () => {
    const body = { part: f.part, perGarment: num(f.perGarment) || 1, places, qty: row ? num(f.qty) : undefined, screens: num(f.screens), strokes: num(f.strokes), cycles: num(f.cycles), bodySize: Number(f.bodySize), workers: num(f.workers), sizeSets: num(f.sizeSets), remarks: f.remarks || undefined };
    const res = row ? await post(`/production/print-house/programs/${row.id}`, { ...body, all: others > 0 && all }, 'PUT') : await post('/production/print-house/programs', { ...body, styleId: style!.styleId, colors: style!.colors.length ? colors : ['ALL COLOURS'] });
    onSaved(`${f.part} saved for ${res.saved} ${res.saved === 1 ? 'colour' : 'colours'}`);
  };
  return (
    <SidePanel title={row ? 'Print setup' : 'New printed part'} onClose={onClose} onSave={save} disabled={!f.part.trim() || !places.length || (!row && (!style || (style.colors.length > 0 && !colors.length)))}>
      {row ? <div className="fl-job fl-wide"><span><b>{displayJobNo(row.jobNo, row.buyer)}</b> · {row.color}<br />{row.buyer} · {row.styleNo}</span></div> : <StylePicker value={style} onChange={setStyle} />}
      {(row || style) && <>
        {!row && style!.colors.length > 0 && <Chips label="Colours" items={style!.colors.map((c) => c.color)} on={colors} toggle={(v) => setColors(flip(colors, v))} />}
        <Field label="Printed part"><Text value={f.part} onText={set('part')} maxLength={60} list="print-parts" required /><datalist id="print-parts">{[...new Set(['Chest', 'Back', 'Sleeve', ...jobs.map((r) => r.part)])].map((p) => <option key={p} value={p} />)}</datalist></Field>
        <Field label="Panels in a garment"><Num min={1} max={20} step={1} value={f.perGarment} onText={set('perGarment')} disabled={!!row?.printed} /></Field>
        <Chips label="Table / machine" items={[...house.places, OUTSIDE]} on={places} toggle={(v) => setPlaces(v === OUTSIDE ? flip(places, v).filter((x) => x === OUTSIDE) : flip(places, v).filter((x) => x !== OUTSIDE))} />
        {row && <Field label="Garments"><Num min={1} step={1} value={f.qty} onText={set('qty')} /></Field>}
        {!away && <><Field label="Body size"><Pick value={f.bodySize} onText={set('bodySize')} options={['1', '2', '3']} /></Field>
        {NUMBERS.map(([k, label]) => <Field key={k} label={label}><Num step={1} value={f[k]} onText={set(k)} /></Field>)}</>}
        <Field label="Remarks" wide><Text value={f.remarks} onText={set('remarks')} maxLength={300} /></Field>
        {others > 0 && <label className="fl-wide" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Same setup for the other {others} {others === 1 ? 'colour' : 'colours'}</label>}
        <Facts rows={[['Panels', fmtNum(panels)], ['Target', !away && target ? `${fmtNum(target)} an hour` : '—'], ['Hours', away || hours === null ? '—' : fmtNum(hours)]]} />
      </>}
    </SidePanel>
  );
}

/** Panels printed at one table or machine, for an hour or a whole shift. After saving the part stays, so the next hour is quick to type. */
export function RunPanel({ house, rows, start, onClose, onSaved }: { house: PrintHouse; rows: PrintRow[]; start?: PrintRow; onClose: () => void; onSaved: (t: string) => void }) {
  const [id, setId] = useState(start?.id || ''), row = rows.find((r) => r.id === id) || null, open = useMemo(() => rows.filter((r) => r.now > 0).sort((a, b) => (a.sewingStart || '9').localeCompare(b.sewingStart || '9')), [rows]);
  const [f, setF] = useState({ date: todayDhaka(), place: '', hour: '', hours: '', workers: '', qty: '', rejectQty: '', remarks: '' }), set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => { setF((x) => ({ ...x, place: row?.places[0] || '', workers: text(row?.workers), hour: '', hours: '', qty: '', rejectQty: '' })); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const target = row && targetPerHour(row, num(f.workers) ?? row.workers), hours = num(f.hours) ?? (f.hour ? 1 : undefined), goal = target && hours ? Math.round(target * hours) : null;
  const save = async () => {
    const res = await post('/production/print-house/runs', { programId: id, date: f.date, place: f.place, hour: num(f.hour), hours: num(f.hours), workers: num(f.workers), qty: Number(f.qty) || 0, rejectQty: num(f.rejectQty), remarks: f.remarks || undefined });
    onSaved([`${fmtNum(Number(f.qty) || 0)} panels saved`, ...(res.warnings || [])].join('. ')); setF((x) => ({ ...x, qty: '', rejectQty: '', remarks: '', hour: x.hour ? String(Math.min(16, Number(x.hour) + 1)) : '' }));
  };
  return (
    <SidePanel title="Print production" onClose={onClose} onSave={save} disabled={!row || !f.place || !(Number(f.qty) > 0 || Number(f.rejectQty) > 0)}>
      <LinePicker rows={open} value={row} onPick={(r) => setId(r?.id || '')} id={(r) => r.id} label="Job, colour or part" text={(r) => `${displayJobNo(r.jobNo, r.buyer)} · ${r.color} · ${r.part}`} sub={(r) => `${r.buyer} · ${fmtNum(r.now)} panels to print`} />
      {row && <>
        <Field label="Date"><Text type="date" max={todayDhaka()} value={f.date} onText={set('date')} required /></Field>
        <Field label="Table / machine"><Pick value={f.place} onText={set('place')} empty="Select" options={[...new Set([...row.places, ...house.places])]} required /></Field>
        <Field label="Hour"><Pick value={f.hour} onText={set('hour')} empty="Whole shift" options={Array.from({ length: 16 }, (_, i) => String(i + 1))} /></Field>
        <Field label="Hours worked"><Num max={f.hour ? 1 : 24} value={f.hours} placeholder={f.hour ? '1' : ''} onText={set('hours')} /></Field>
        <Field label="Workers"><Num step={1} value={f.workers} onText={set('workers')} /></Field>
        <Field label="Good panels"><Num step={1} max={row.now} value={f.qty} onText={set('qty')} /></Field>
        <Field label="Reject panels"><Num step={1} value={f.rejectQty} onText={set('rejectQty')} /></Field>
        <Field label="Remarks" wide><Text value={f.remarks} onText={set('remarks')} maxLength={300} /></Field>
        <Facts rows={[['To print', `${fmtNum(row.now)} panels`], ['Target', goal ? `${fmtNum(goal)} panels` : target ? `${fmtNum(target)} an hour` : '—'], ['Bulk approval', row.bulkOk ? fmtDate(row.bulkOk) : 'Due'], ['Buyer approval', row.buyerOk ? fmtDate(row.buyerOk) : 'Due']]} />
      </>}
    </SidePanel>
  );
}

/** One printed part: figures, approvals, the other parts of the colour, and every entry. */
export function PartPanel({ house, row, rows, onSetup, onRun, onHand, onClose, onSaved }: { house: PrintHouse; row: PrintRow; rows: PrintRow[]; onSetup: () => void; onRun: () => void; onHand?: () => void; onClose: () => void; onSaved: (t: string) => void }) {
  const [list, setList] = useState<PrintRun[]>([]), [day, setDay] = useState(todayDhaka()), [washes, setWashes] = useState(String(WASHES)), [undo, setUndo] = useState<PrintRun | null>(null), [reason, setReason] = useState(''), [error, setError] = useState('');
  const load = useCallback(() => { api(`/production/print-house/programs/${row.id}/runs`).then((r) => Array.isArray(r) && setList(r)).catch(() => {}); }, [row.id]); useEffect(load, [load, row.printed, row.reject]);
  const parts = rows.filter((r) => r.styleId === row.styleId && r.color === row.color), ready = readyOf(parts), many = rows.filter((r) => r.styleId === row.styleId && r.part === row.part).length > 1;
  const wash = async (passed?: boolean) => { setError(''); try { await post(`/production/print-house/programs/${row.id}/approval`, { kind: 'WASH', date: passed === undefined ? undefined : day, passed, washes: Number(washes) || undefined, all: many }); onSaved(passed === undefined ? 'Wash test is due again' : 'Wash test saved'); } catch (e: any) { setError(e.message); } };
  const approve = async (kind: 'BULK' | 'BUYER', date?: string) => { setError(''); try { await post(`/production/print-house/programs/${row.id}/approval`, { kind, date, all: many }); onSaved(date ? 'Approval saved' : 'Approval is due again'); } catch (e: any) { setError(e.message); } };
  const remove = async () => { setError(''); try { await api(`/production/print-house/programs/${row.id}`, { method: 'DELETE' }); onClose(); onSaved('Part removed'); } catch (e: any) { setError(e.message); } };
  const approval = (kind: 'BULK' | 'BUYER', label: string, on: string | null) => <tr><td>{label}</td><td>{on ? <Badge tone="done">{fmtDate(on)}</Badge> : <Badge tone="mid">Due</Badge>}</td><td>{house.canApprove && (on ? <Button type="button" size="sm" variant="quiet" onClick={() => approve(kind)}>Undo</Button> : <Button type="button" size="sm" onClick={() => approve(kind, day)}>Approved</Button>)}</td></tr>;
  return (
    <SidePanel title={displayJobNo(row.jobNo, row.buyer)} onClose={onClose} tone="danger" saveLabel="Reverse this entry" disabled={!reason.trim()} onSave={undo ? async () => { await post(`/production/print-house/runs/${undo.id}/reverse`, { reason }); setUndo(null); setReason(''); load(); onSaved('Entry corrected'); } : undefined}
      extra={!undo && house.canWork && <>{!isOutside(row) && <Button type="button" variant="primary" disabled={!row.now} onClick={onRun}>+ Production</Button>}<Button type="button" onClick={onSetup}>Setup</Button>{onHand && !isOutside(row) && <Button type="button" disabled={!ready} onClick={onHand}>Hand over</Button>}</>}>
      <div className="fl-job fl-wide"><span><b>{row.color}</b> · {row.part}<br />{[row.buyer, row.styleNo, row.merchandiser].filter(Boolean).join(' · ')}</span><Status map={PRINT_STATE} value={row.state} /></div>
      <Facts rows={[['Table / machine', row.places.join(' + ')], ['Panels', `${fmtNum(row.panels)} (${row.perGarment} in a garment)`], ['Target', row.target ? `${fmtNum(row.target)} an hour` : '—'], ['Hours left', row.hours === null ? '—' : fmtNum(row.hours)], ['Screens × strokes', row.screens && row.strokes ? `${row.screens} × ${row.strokes}` : '—'], ['Workers', row.workers], ['Needed by', fmtDate(row.neededBy) || '—'], ['Sewing', fmtDate(row.sewingStart) || '—'], ['To hand over', `${fmtNum(ready)} garments`], ['Remarks', row.remarks]]} />
      <div className="fl-wide" style={{ overflowX: 'auto' }}><table className="ct-size"><thead><tr><th>Part</th><th>Panels</th><th>From cutting</th><th>Printed</th><th>Reject</th><th>To print</th></tr></thead><tbody>{parts.map((p) => <tr key={p.id} className={p.id === row.id && parts.length > 1 ? 'is-sum' : ''}><td>{p.part}</td><td>{fmtNum(p.panels)}</td><td>{fmtNum(p.came)}</td><td>{fmtNum(p.printed)}</td><td>{p.reject ? fmtNum(p.reject) : ''}</td><td className={p.now ? 'r' : ''}>{fmtNum(p.now)}</td></tr>)}</tbody></table></div>
      <div className="fl-wide" style={{ overflowX: 'auto' }}><table className="ct-size"><thead><tr><th>Approval</th><th>{many ? 'All colours' : 'Date'}</th><th /></tr></thead><tbody>{approval('BUYER', 'Buyer', row.buyerOk)}<tr><td>Wash test</td><td>{row.washPassed === null ? <Badge tone="mid">Due</Badge> : <Badge tone={row.washPassed ? 'done' : 'balance'}>{row.washPassed ? 'Pass' : 'Fail'}, {row.washes} washes, {fmtDate(row.washOn)}</Badge>}</td><td>{house.canApprove && (row.washPassed ? <Button type="button" size="sm" variant="quiet" onClick={() => wash()}>Undo</Button> : <><Button type="button" size="sm" onClick={() => wash(true)}>Pass</Button>{row.washPassed === null && <> <Button type="button" size="sm" onClick={() => wash(false)}>Fail</Button></>}</>)}</td></tr>{approval('BULK', 'Bulk', row.bulkOk)}</tbody></table></div>
      {house.canApprove && (!row.bulkOk || !row.buyerOk || !row.washPassed) && <Field label="Approval or test date"><Text type="date" max={todayDhaka()} value={day} onText={(v) => v && setDay(v)} /></Field>}
      {house.canApprove && !row.washPassed && <Field label="Washes"><Num step={1} min={1} max={50} value={washes} onText={setWashes} /></Field>}
      {house.canWork && !list.length && !(isOutside(row) && row.came > 0) && <div className="fl-wide"><Button type="button" size="sm" variant="quiet" onClick={remove}>Remove this part</Button></div>}
      {error && <p className="fl-wide" role="alert" style={{ color: 'var(--nos-balance)', margin: 0 }}>{error}</p>}
      {list.length > 0 && <div className="fl-wide" style={{ overflowX: 'auto' }}><table className="ct-size"><thead><tr><th>Date</th><th>Table / machine</th><th>Good</th><th>Reject</th><th>Target</th><th /></tr></thead><tbody>{list.map((r) => <tr key={r.id} className={undo?.id === r.id ? 'is-sum' : ''}><td>{fmtDate(r.date)}{r.hour ? `, hour ${r.hour}` : ''}</td><td>{r.place}</td><td>{fmtNum(r.qty)}</td><td>{r.rejectQty ? fmtNum(r.rejectQty) : ''}</td><td>{r.target ? fmtNum(r.target) : ''}</td><td>{r.opening ? 'Before' : r.reversalOfId ? 'Correction' : r.reversed ? 'Reversed' : house.canWork && <Button type="button" size="sm" variant="quiet" onClick={() => setUndo(undo?.id === r.id ? null : r)}>{undo?.id === r.id ? 'Keep' : 'Reverse'}</Button>}</td></tr>)}</tbody></table></div>}
      {undo && <Field label={`Reason for reversing ${fmtNum(undo.qty)} panels of ${fmtDate(undo.date)}`} wide><Text value={reason} onText={setReason} maxLength={300} /></Field>}
    </SidePanel>
  );
}
