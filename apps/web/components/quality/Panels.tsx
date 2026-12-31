'use client';
import Link from 'next/link';
import React, { useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { mostFor } from '../../lib/floor-entry';
import { Check, CHECK_NAME, dhuTone, FollowUp, Limits, oqlTone, SHEET_COLUMNS, sheetToChecks, showPct } from '../../lib/quality';
import { Facts, Field, Num, Pick, post, SidePanel, Text } from '../fabric/kit';
import type { LineOption } from '../production/EntryPanel';
import { StyleHit, todayDhaka } from '../production/floor';
import { StylePicker } from '../production/StylePicker';
import { Alert, Button } from '../ui';

const int = (v: string) => Math.max(0, Math.round(Number(v) || 0));
const share = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
type Done = { onClose: () => void; onDone: (text: string, keepOpen?: boolean) => void };

/** One hour of a line, or a final audit. A tap on a defect adds one. After a line check the panel stays open for the next hour. */
export function CheckPanel({ audit, start, lines, defects: names, limits, onClose, onDone }: Done & { audit: boolean; start?: { style?: StyleHit; color?: string }; lines: LineOption[]; defects: string[]; limits: Limits }) {
  const [style, setStyle] = useState<StyleHit | null>(start?.style || null), [type, setType] = useState<'END_LINE' | 'IN_LINE'>('END_LINE');
  const [f, setF] = useState({ date: todayDhaka(), lineId: '', color: start?.color || '', hour: '', lotQty: '', checkedQty: '', defectiveQty: '', remarks: '' });
  const [found, setFound] = useState<Record<string, number>>({}), [other, setOther] = useState(''), [fail, setFail] = useState(false), [note, setNote] = useState('');
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const add = (name: string, by: number) => setFound((x) => ({ ...x, [name]: Math.max(0, (x[name] || 0) + by) }));
  const total = Object.values(found).reduce((a, b) => a + b, 0), checked = int(f.checkedQty), value = share(total, checked), most = mostFor('FINAL', checked), over = audit && checked > 0 && int(f.defectiveQty) > most;
  const tone = !audit ? dhuTone(value, limits.dhu) : over ? 'due' : value === null ? '' : oqlTone(value, limits.oql) === 'due' ? 'mid' : 'done'; // over the OQL goal but passed: amber
  async function save() {
    const r = await post('/production/quality', {
      date: f.date, checkType: audit ? 'AUDIT' : type, styleId: style!.styleId, color: f.color || undefined, lineId: (!audit && f.lineId) || undefined, hour: audit || !f.hour ? undefined : int(f.hour), lotQty: audit && f.lotQty ? int(f.lotQty) : undefined, checkedQty: checked, defectiveQty: int(f.defectiveQty),
      defects: Object.entries(found).filter(([, qty]) => qty > 0).map(([name, qty]) => ({ name, qty })), result: audit && fail ? 'FAIL' : undefined, remarks: f.remarks || undefined,
    });
    if (audit) return onDone(`Audit saved: ${r.result === 'PASS' ? 'pass' : 'fail'}`);
    setNote(r.warning ? `${r.warning}. Both are counted now: cancel one if it is a repeat.` : ''); setFound({});
    setF((x) => ({ ...x, hour: x.hour && int(x.hour) < 16 ? String(int(x.hour) + 1) : x.hour, defectiveQty: '', remarks: '' })); onDone('Quality check saved', true);
  }
  return (
    <SidePanel title={audit ? 'Final audit' : 'Line check'} onClose={onClose} onSave={save} disabled={!style}>
      <StylePicker value={style} onChange={(s) => { setStyle(s); set('color')(''); }} />
      {note && <div className="fl-wide"><Alert tone="warn">{note}</Alert></div>}
      {style && <>
        {!audit && <div className="fl-f fl-wide">Check<div className="fl-seg">{(['END_LINE', 'IN_LINE'] as const).map((t) => <button type="button" key={t} aria-pressed={type === t} onClick={() => setType(t)}>{CHECK_NAME[t]}</button>)}</div></div>}
        <Field label="Date"><Text type="date" required max={todayDhaka()} value={f.date} onText={set('date')} /></Field>
        {audit ? <Field label="Lot (pcs)"><Num step={1} min={1} value={f.lotQty} onText={set('lotQty')} /></Field> : <Field label="Hour"><Pick value={f.hour} empty="Whole day" onText={set('hour')} options={Array.from({ length: 16 }, (_, i) => String(i + 1))} /></Field>}
        {!audit && <Field label="Line" wide={!style.colors.length}><Pick required value={f.lineId} empty="Select" onText={set('lineId')} options={lines.map((l) => [l.id, l.label])} /></Field>}
        {style.colors.length > 0 && <Field label="Colour" wide={audit}><Pick value={f.color} empty="All colours" onText={set('color')} options={style.colors.map((c) => c.color)} /></Field>}
        <Field label={audit ? 'Audited (pcs)' : 'Checked (pcs)'}><Num step={1} min={1} required value={f.checkedQty} onText={set('checkedQty')} /></Field>
        <Field label="Defective (pcs)"><Num step={1} required value={f.defectiveQty} onText={set('defectiveQty')} /></Field>
        <div className="fl-f fl-wide">Defects<div className="qc-defects">{[...new Set([...names, ...Object.keys(found)])].map((n) => <div key={n} className={found[n] ? 'is-on' : ''}><button type="button" onClick={() => add(n, 1)}>{n}{found[n] ? <b>{found[n]}</b> : null}</button>{found[n] ? <button type="button" aria-label={`One less ${n}`} onClick={() => add(n, -1)}>−</button> : null}</div>)}</div></div>
        <div className="fl-f fl-wide">Other defect<span style={{ display: 'flex', gap: 6 }}><Text aria-label="Other defect" maxLength={80} value={other} onText={setOther} /><Button type="button" disabled={!other.trim()} onClick={() => { add(other.trim(), 1); setOther(''); }}>Add</Button></span></div>
        <div className={`fl-job fl-wide qc-live is-${tone || 'none'}`}><span>{audit ? `OQL · goal ${limits.oql}%${checked > 0 ? ` · most ${most} defective` : ''}` : `DHU · limit ${limits.dhu}%`}</span><b>{showPct(value)}{audit && value !== null ? (over || fail ? ' · Fail' : ' · Pass') : ''}</b></div>
        {audit && !over && value !== null && <label className="fl-wide" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input type="checkbox" checked={fail} onChange={(e) => setFail(e.target.checked)} />Fail for another reason</label>}
        <Field label="Remarks" wide><Text required={audit && fail && !over} maxLength={300} value={f.remarks} onText={set('remarks')} /></Field>
      </>}
    </SidePanel>
  );
}

/** One saved check: what was found, and for a failed audit the written release. A wrong check is cancelled here. */
export function CheckView({ row, canWrite, onAction, onClose, onDone }: Done & { row: Check; canWrite: boolean; onAction?: () => void }) {
  const failed = row.checkType === 'AUDIT' && row.result === 'FAIL' && !row.releasedAt && !row.voidedAt, [mode, setMode] = useState<'' | 'void' | 'release'>(''), [reason, setReason] = useState('');
  const save = async () => { await post(`/production/quality/${row.id}/${mode}`, { reason }); onDone(mode === 'void' ? 'Quality check cancelled' : 'Released for shipment'); };
  return (
    <SidePanel title={CHECK_NAME[row.checkType]} onClose={onClose} onSave={mode ? save : undefined} saveLabel={mode === 'void' ? 'Cancel check' : 'Release'} tone={mode === 'void' ? 'danger' : 'primary'} disabled={!reason.trim()}
      extra={canWrite && !row.voidedAt && (mode ? <Button type="button" onClick={() => setMode('')}>Back</Button> : <><Button type="button" onClick={() => setMode('void')}>Cancel check</Button>{failed && <Button type="button" onClick={() => setMode('release')}>Release</Button>}{failed && onAction && <Button type="button" onClick={onAction}>Action</Button>}</>)}>
      <Facts rows={[['Job', <Link key="j" href={`/jobs/${encodeURIComponent(row.jobNo)}`}>{displayJobNo(row.jobNo)}</Link>], ['Style', row.styleNo], ['Buyer', row.buyer], ['Colour', row.color || 'All colours'], ['Date', fmtDate(row.date)], ['Line', row.lineName], ['Hour', row.hour], ['Lot', row.lotQty && `${fmtNum(row.lotQty)} pcs`], ['Checked', `${fmtNum(row.checkedQty)} pcs`], ['Defective', `${fmtNum(row.defectiveQty)} pcs`],
        row.checkType === 'AUDIT' ? ['OQL', showPct(share(row.totalDefects, row.checkedQty))] : ['DHU', showPct(share(row.totalDefects, row.checkedQty))], ['Result', row.result && (row.result === 'PASS' ? 'Pass' : 'Fail')], ['Remarks', row.remarks], ['Released', row.releasedAt && `${row.releaseNote} · ${row.releasedByName || ''}`], ['Cancelled', row.voidedAt && row.voidReason], ['Entered by', row.createdByName]]} />
      {row.defects.map((d) => <div key={d.name} className="fl-job fl-wide"><span>{d.name}</span><b>{fmtNum(d.qty)}</b></div>)}
      {mode && <Field label={mode === 'void' ? 'Reason for cancelling' : 'Who approved the release, and why'} wide><Text autoFocus required maxLength={300} value={reason} onText={setReason} /></Field>}
    </SidePanel>
  );
}

/** Cause, action, person and date. Done closes it. */
export function ActionPanel({ item, canWrite, onClose, onDone }: Done & { item: FollowUp; canWrite: boolean }) {
  const a = item.action, [f, setF] = useState({ cause: a?.cause || '', action: a?.action || '', owner: a?.owner || '', dueDate: a?.dueDate || todayDhaka(1), doneNote: a?.doneNote || '' }), [done, setDone] = useState(Boolean(a?.doneAt));
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <SidePanel title={item.kind === 'LINE' ? `Line ${item.lineName}` : 'Failed audit'} onClose={onClose} onSave={canWrite ? async () => { await post('/production/quality/actions', { refKey: item.refKey, ...f, doneNote: done ? f.doneNote : undefined, done }, 'PUT'); onDone(done ? 'Follow-up closed' : 'Follow-up saved'); } : undefined}>
      <Facts rows={[['Date', fmtDate(item.date)], ['Job', item.jobs.map(displayJobNo).join(', ')], ['Buyer', item.buyer], [item.kind === 'LINE' ? 'DHU' : 'OQL', item.value === null ? '' : showPct(item.value)], ['Main defect', item.top], ['Closed by', a?.doneByName]]} />
      <Field label="Cause" wide><Text required readOnly={!canWrite} maxLength={300} value={f.cause} onText={set('cause')} /></Field>
      <Field label="Action" wide><Text required readOnly={!canWrite} maxLength={300} value={f.action} onText={set('action')} /></Field>
      <Field label="Responsible"><Text required readOnly={!canWrite} maxLength={80} value={f.owner} onText={set('owner')} /></Field>
      <Field label="Due"><Text type="date" required readOnly={!canWrite} value={f.dueDate} onText={set('dueDate')} /></Field>
      {canWrite && <label className="fl-wide" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} />Done</label>}
      {done && <Field label="Result" wide><Text required readOnly={!canWrite} maxLength={300} value={f.doneNote} onText={set('doneNote')} /></Field>}
    </SidePanel>
  );
}

export function SettingsPanel({ limits, defects, canLimits, onClose, onDone }: Done & { limits: Limits; defects: string[]; canLimits: boolean }) {
  const [d, setD] = useState(String(limits.dhu)), [o, setO] = useState(String(limits.oql)), [list, setList] = useState([...defects, '']);
  return (
    <SidePanel title="Quality settings" onClose={onClose} onSave={async () => { await post('/production/quality/settings', { ...(canLimits ? { dhuLimit: Number(d), oqlLimit: Number(o) } : {}), defects: list.map((x) => x.trim()).filter(Boolean) }, 'PUT'); onDone('Settings saved'); }}>
      <Field label="DHU stays below (%)"><Num required min={0.1} max={100} readOnly={!canLimits} value={d} onText={setD} /></Field><Field label="OQL goal (%)"><Num required min={0.1} max={100} readOnly={!canLimits} value={o} onText={setO} /></Field>
      <div className="fl-f fl-wide">Defects<div className="qc-list">{list.map((x, i) => <div key={i}><Text aria-label={`Defect ${i + 1}`} maxLength={80} value={x} onText={(v) => setList((l) => { const n = l.map((y, k) => (k === i ? v : y)); return n[n.length - 1] ? [...n, ''] : n; })} /><Button type="button" size="sm" variant="quiet" aria-label={`Remove ${x || 'empty line'}`} disabled={!x} onClick={() => setList((l) => l.filter((_, k) => k !== i))}>✕</Button></div>)}</div></div>
    </SidePanel>
  );
}

/** Hourly sheet from Excel. The server checks every row first; nothing is saved while one row is wrong. */
export function SheetPanel({ defects, onClose, onDone }: Done & { defects: string[] }) {
  const [rows, setRows] = useState<Record<string, any>[]>([]), [check, setCheck] = useState<{ valid: number; errors: string[]; warnings: string[] } | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [file, setFile] = useState(''), pick = async (from?: File) => {
    if (!from) return; setFile(from.name);
    setBusy(true); setError(''); setCheck(null); setRows([]);
    try {
      const XLSX = await import('xlsx'), book = XLSX.read(await from.arrayBuffer(), { cellDates: true }), found = sheetToChecks(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, raw: true }) as unknown[][]);
      if (!found.length) throw new Error('The sheet has no rows');
      if (found.length > 2000) throw new Error('One file can have up to 2,000 rows');
      setRows(found); setCheck(await post('/production/quality/import', { checks: found, dryRun: true }));
    } catch (e: any) { setError(e.message || 'Could not read the file'); } finally { setBusy(false); }
  };
  const blank = async () => { const XLSX = await import('xlsx'), book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[...SHEET_COLUMNS, ...defects]]), 'Quality'); XLSX.writeFile(book, 'quality-checks.xlsx'); };
  return (
    <SidePanel title="Import from Excel" onClose={onClose} disabled={busy || !check || check.errors.length > 0} saveLabel={check ? `Save ${fmtNum(check.valid)} rows` : 'Save'} onSave={async () => { const r = await post('/production/quality/import', { checks: rows, file }); onDone(`${fmtNum(r.saved)} rows saved`); }} extra={<Button type="button" onClick={blank}>Blank sheet</Button>}>
      <label className="fl-f fl-wide">File<input className="fl-input" type="file" accept=".xlsx,.xls,.csv" onChange={(e) => pick(e.target.files?.[0])} /></label>
      {busy && <div className="fl-wide">Checking…</div>}{error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
      {check && <div className="fl-wide" style={{ display: 'grid', gap: 8 }}><Alert tone={check.errors.length ? 'warn' : 'info'}>{fmtNum(check.valid)} of {fmtNum(rows.length)} rows are correct</Alert>{check.errors.slice(0, 50).map((x) => <div key={x} style={{ fontSize: 13, color: 'var(--nos-balance)' }}>{x}</div>)}</div>}
    </SidePanel>
  );
}
