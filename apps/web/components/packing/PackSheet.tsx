'use client';
import { PageSheet } from '../ui/PageSheet';
import React, { useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { audited, ColorRow, dueTone, num, poOf, sheetEntries, sum, Typed } from '../../lib/packing';
import { Field, Pick, post, Text } from '../fabric/kit';
import { SHIP_MODE, todayDhaka } from '../production/floor';
import { Alert, Badge, Button, Choice } from '../ui';

type Key = keyof Typed[string];
export type Sheet = { typed: Typed; date: string; mode: string; challanNo: string; party: string; remarks: string };
export const EMPTY_SHEET = (): Sheet => ({ typed: {}, date: todayDhaka(), mode: '', challanNo: '', party: '', remarks: '' });
const PAGE = 200;

/** Everything that leaves on one challan, many jobs on one sheet. All rows are saved together, or none. */
export default function PackSheet({ rows, all, today, sheet, setSheet, onSaved }: { /** what the filter shows */ rows: ColorRow[]; all: ColorRow[]; today: string; sheet: Sheet; setSheet: (s: Sheet) => void; onSaved: (t: string) => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [count, setCount] = useState(PAGE);
  const { typed } = sheet, set = (id: string, k: Key) => (v: string) => setSheet({ ...sheet, typed: { ...typed, [id]: { ...typed[id], [k]: v } } });
  // Typed rows stay on the sheet when the filter changes, so nothing is saved out of sight.
  const has = (id: string) => Object.entries(typed[id] || {}).some(([k, v]) => k !== 'po' && v && v !== '0'), seen = new Set(rows.map((r) => r.id));
  const list = [...all.filter((r) => has(r.id) && !seen.has(r.id)), ...rows.filter((r) => r.stock > 0 || has(r.id))].sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || a.jobNo.localeCompare(b.jobNo));
  const { entries, wrong } = sheetEntries(all, typed, sheet), stopped = all.filter((r) => has(r.id) && r.audit === 'FAILED'), add = (k: Key) => sum(Object.values(typed), (t) => num(t[k]));
  const cell = (r: ColorRow, k: Key, max?: number, off = false) => <input type="number" min={0} inputMode="numeric" aria-label={`${displayJobNo(r.jobNo)} ${r.color} ${k}`} disabled={off} value={typed[r.id]?.[k] || ''} aria-invalid={max !== undefined && num(typed[r.id]?.[k]) > max} onWheel={(e) => e.currentTarget.blur()} onChange={(e) => set(r.id, k)(e.target.value)} />;
  const fill = (r: ColorRow, k: Key, n: number, off = false) => (n > 0 && !off ? <button type="button" title="Take all" onClick={() => set(r.id, k)(String(n))}>{fmtNum(n)}</button> : fmtNum(n));
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const res = await post('/production/entries', { entries });
      onSaved([`${fmtNum(sum(entries, (x) => Number(x.qty)))} pcs saved`, ...(res.warnings || []).slice(0, 3)].join('. ')); setSheet({ ...EMPTY_SHEET(), date: sheet.date });
    } catch (err: any) { setError(err.message || 'Could not save'); } finally { setBusy(false); }
  }
  const message = error || wrong.slice(0, 3).join('. ');
  return (
    <form className="fl-page" onSubmit={save}>
      <div className="pk-head">
        <Field label="Date"><Text type="date" required value={sheet.date} max={today} onText={(date) => setSheet({ ...sheet, date })} /></Field>
        <Field label="Challan / invoice no."><Text required maxLength={60} value={sheet.challanNo} onText={(challanNo) => setSheet({ ...sheet, challanNo })} /></Field><Field label="Mode"><Pick required value={sheet.mode} onText={(mode) => setSheet({ ...sheet, mode })} empty="Select" options={SHIP_MODE} /></Field><Field label="Forwarder"><Choice maxLength={120} list="FORWARDER" value={sheet.party} onText={(party) => setSheet({ ...sheet, party })} /></Field><Field label="Vehicle, remarks"><Text maxLength={300} value={sheet.remarks} onText={(remarks) => setSheet({ ...sheet, remarks })} /></Field>
      </div>
      <PageSheet className="pk-sheet"><table>
        <thead><tr><th>Buyer</th><th>Job</th><th>Colour</th><th>Style</th><th>Ship date</th><th>PO</th><th>Audit</th><th>Packed stock</th><th>Ship pcs</th><th>Cartons</th></tr></thead>
        <tbody>{!list.length && <tr><td colSpan={10}>No packed stock</td></tr>}{list.slice(0, count).map((r) => { const t = typed[r.id] || {}, c = dueTone(r.due, today), off = r.audit === 'FAILED'; return <tr key={r.id}>
          <td>{r.buyer}</td><td>{displayJobNo(r.jobNo)}</td><td>{r.color}</td><td>{r.styleNo}</td><td className={c === 'due' ? 'r' : c === 'mid' ? 'a' : ''}>{fmtDate(r.due) || '—'}</td>
          <td>{r.pos.length ? <select aria-label={`${displayJobNo(r.jobNo)} ${r.color} PO`} disabled={off} value={poOf(r, t)} onChange={(e) => set(r.id, 'po')(e.target.value)}><option value="">By ship date</option>{r.pos.map((p) => <option key={p.no} value={p.no}>{`${p.no} · ${fmtNum(p.left)}`}</option>)}</select> : '—'}</td><td><Badge tone={audited(r) ? 'done' : r.audit === 'FAILED' ? 'balance' : 'mid'}>{AUDIT[r.audit]}</Badge></td><td>{fill(r, 'ship', r.stock, off)}</td><td>{cell(r, 'ship', r.stock, off)}</td><td>{cell(r, 'shipCartons', undefined, off)}</td>
        </tr>; })}</tbody>
        <tfoot><tr><td>Total</td><td /><td /><td /><td /><td /><td /><td>{fmtNum(sum(list, (r) => r.stock))}</td><td>{fmtNum(add('ship'))}</td><td>{fmtNum(add('shipCartons'))}</td></tr></tfoot>
      </table></PageSheet>
      {list.length > count && <Button type="button" variant="quiet" onClick={() => setCount(count + PAGE)}>{fmtNum(list.length - count)} more</Button>}
      {(message || stopped.length > 0) && <Alert tone="danger">{message || `${stopped[0].jobNo} ${stopped[0].color}: the final audit failed`}</Alert>}
      <div className="pk-save"><span>{entries.length ? `${fmtNum(entries.length)} ${entries.length === 1 ? 'row' : 'rows'} to save` : ''}</span>{entries.length > 0 && <Button type="button" variant="quiet" onClick={() => { setSheet({ ...sheet, typed: {} }); setError(''); }}>Clear</Button>}<Button type="submit" variant="primary" disabled={busy || !entries.length || wrong.length > 0 || stopped.length > 0}>{busy ? 'Saving…' : 'Save'}</Button></div>
    </form>
  );
}
export const AUDIT: Record<ColorRow['audit'], string> = { PASSED: 'Passed', RELEASED: 'Released', FAILED: 'Failed', NONE: 'Not audited' };
