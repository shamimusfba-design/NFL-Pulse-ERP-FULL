'use client';
import React, { useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { dueTone, num, packEntries, packLine, packList, packRoom, PoRow, sum, Typed } from '../../lib/packing';
import { Field, post, Text } from '../fabric/kit';
import { Alert, Button } from '../ui';
import { PageSheet } from '../ui/PageSheet';
import { EMPTY_SHEET, Sheet } from './PackSheet';

type Key = keyof Typed[string];
const PAGE = 200;

/** The day of packing: one row for each purchase order, how many pieces, and if wanted the carton numbers and the block of the warehouse. All rows are saved together, or none. */
export default function PoPackSheet({ rows, all, blocks, today, sheet, setSheet, onSaved }: { /** what the filter shows */ rows: PoRow[]; all: PoRow[]; blocks: string[]; today: string; sheet: Sheet; setSheet: (s: Sheet) => void; onSaved: (t: string) => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [count, setCount] = useState(PAGE);
  const { typed } = sheet, set = (id: string, k: Key) => (v: string) => setSheet({ ...sheet, typed: { ...typed, [id]: { ...typed[id], [k]: v } } });
  // Typed rows stay on the sheet when the filter changes, so nothing is saved out of sight.
  const has = (r: PoRow) => Object.values(typed[r.id] || {}).some((v) => v && v !== '0'), work = new Set(packList(all).map((r) => r.id)), seen = new Set(rows.map((r) => r.id));
  const list = all.filter((r) => has(r) || (work.has(r.id) && seen.has(r.id))).sort((a, b) => (a.ccd || '9').localeCompare(b.ccd || '9') || a.jobNo.localeCompare(b.jobNo) || a.no.localeCompare(b.no));
  const { entries, wrong } = packEntries(all, typed, sheet.date), lines = list.map((r) => packLine(r, typed[r.id])), left = (r: PoRow) => r.qty - r.packed;
  const box = (r: PoRow, k: Key, name: string, more: { shown?: number; max?: number } = {}) => <input type="number" min={0} inputMode="numeric" aria-label={`${r.no || displayJobNo(r.jobNo)} ${name}`} disabled={!r.real && k !== 'pack' && k !== 'reject'} value={typed[r.id]?.[k] || more.shown || ''} data-own={typed[r.id]?.[k] ? true : undefined} aria-invalid={more.max !== undefined && num(typed[r.id]?.[k]) > more.max} onWheel={(e) => e.currentTarget.blur()} onFocus={(e) => e.currentTarget.select()} onChange={(e) => set(r.id, k)(e.target.value)} />;
  async function save(e: React.FormEvent) {
    e.preventDefault(); if (busy || !entries.length || wrong.length) return; setBusy(true); setError('');
    try {
      const res = await post('/production/entries', { entries });
      onSaved([`${fmtNum(sum(entries, (x) => Number(x.qty)))} pcs saved`, ...(res.warnings || []).slice(0, 3)].join('. ')); setSheet({ ...EMPTY_SHEET(), date: sheet.date });
    } catch (err: any) { setError(err.message || 'Could not save'); } finally { setBusy(false); }
  }
  const message = error || wrong.slice(0, 3).join('. ');
  return (
    <form className="fl-page" onSubmit={save}>
      <div className="pk-head"><Field label="Date"><Text type="date" required value={sheet.date} max={today} onText={(date) => setSheet({ ...sheet, date })} /></Field></div>
      <PageSheet className="pk-sheet pk-po"><table>
        <thead><tr><th>Buyer</th><th>Job</th><th>PO</th><th>Ship date</th><th>PO qty</th><th>Packed</th><th>Balance</th><th>Can pack</th><th>Pack now</th><th>Reject</th><th>From carton</th><th>To carton</th><th>Pcs per carton</th><th>Block</th></tr></thead>
        <tbody>{!list.length && <tr><td colSpan={14}>Nothing to pack</td></tr>}{list.slice(0, count).map((r, i) => {
          const c = dueTone(r.ccd, today), l = lines[i], room = packRoom(r, all, typed), take = Math.max(0, left(r) > 0 ? Math.min(left(r), room) : room);
          return <tr key={r.id}>
            <td>{r.buyer}</td><td>{displayJobNo(r.jobNo)}</td><td>{r.no || 'No PO number'}</td><td className={c === 'due' ? 'r' : c === 'mid' ? 'a' : ''}>{fmtDate(r.ccd) || '—'}</td>
            <td>{fmtNum(r.qty)}</td><td>{fmtNum(r.packed)}</td><td className={left(r) > 0 ? 'r' : 'g'}>{fmtNum(Math.max(0, left(r)))}</td><td>{take > 0 ? <button type="button" title="Take all" aria-label={`${r.no || displayJobNo(r.jobNo)} pack all ${fmtNum(take)}`} onClick={() => set(r.id, 'pack')(String(take))}>{fmtNum(take)}</button> : 0}</td>
            <td>{box(r, 'pack', 'pieces packed', { max: room })}</td><td>{box(r, 'reject', 'reject')}</td>
            <td>{box(r, 'from', 'from carton', { shown: l.qty && r.real ? l.from : 0 })}</td><td>{box(r, 'to', 'to carton', { shown: l.to })}</td><td>{box(r, 'per', 'pieces per carton', { shown: l.per })}</td>
            <td><select aria-label={`${r.no || displayJobNo(r.jobNo)} block`} disabled={!r.real} value={l.block} onChange={(e) => set(r.id, 'block')(e.target.value)}><option value="" />{blocks.map((b) => <option key={b}>{b}</option>)}</select></td>
          </tr>; })}</tbody>
        <tfoot><tr><td>Total</td><td /><td>{fmtNum(list.length)} POs</td><td /><td>{fmtNum(sum(list, (r) => r.qty))}</td><td>{fmtNum(sum(list, (r) => r.packed))}</td><td>{fmtNum(sum(list, (r) => Math.max(0, left(r))))}</td><td /><td>{fmtNum(sum(lines, (l) => l.qty))}</td><td>{fmtNum(sum(lines, (l) => l.reject))}</td><td /><td>{fmtNum(sum(lines, (l) => (l.put && l.to >= l.from ? l.to - l.from + 1 : 0)))} cartons</td><td /><td /></tr></tfoot>
      </table></PageSheet>
      {list.length > count && <Button type="button" variant="quiet" onClick={() => setCount(count + PAGE)}>{fmtNum(list.length - count)} more</Button>}
      {message && <Alert tone="danger">{message}</Alert>}
      <div className="pk-save"><span>{entries.length ? `${fmtNum(entries.length)} ${entries.length === 1 ? 'row' : 'rows'} to save` : ''}</span>{Object.keys(typed).length > 0 && <Button type="button" variant="quiet" onClick={() => { setSheet({ ...sheet, typed: {} }); setError(''); }}>Clear</Button>}<Button type="submit" variant="primary" disabled={busy || !entries.length || wrong.length > 0}>{busy ? 'Saving…' : 'Save'}</Button></div>
    </form>
  );
}
