'use client';
import { PageSheet } from '../ui/PageSheet';
import { displayJobNo, jobWithBuyer } from '../../lib/display';
import React, { useState } from 'react';
import { PARTS, partsNeeded } from '../../lib/dye-lots';
import { isOpen, Line, limitsOf, newKey, num, rowTotal, sheetLines, SheetLine, sheetRows, Typed, TypedKey } from '../../lib/dyeing';
import { fmtDate, fmtNum } from '../../lib/format';
import { sum } from '../../lib/yarn';
import { Field, newId, post, Tabs, Text } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import { Alert, Button } from '../ui';

export type Sheet = { typed: Typed; date: string; ref: string };
export const EMPTY_SHEET = (): Sheet => ({ typed: {}, date: todayDhaka(), ref: newId() });
const PAGE = 100, kg = (n: number) => fmtNum(Math.round(n)), NOW = ['Batched', 'At subcontract', 'In process', 'QC pending', 'Partly delivered'];
const SHORT = { body: 'body', lrib: 'rib', sj: 'S/J' } as const, cap = (t: string) => t[0].toUpperCase() + t.slice(1);
/** What is missing of a line, part by part when it has more than one. */
export const byPart = (l: Line, kgs: Line['short']) => { const p = partsNeeded(l.need); return p.length > 1 ? p.filter((x) => kgs[x.id] > 0.5).map((x) => `${cap(SHORT[x.id])} ${kg(kgs[x.id])}`).join(', ') : ''; };
/** The dyeing day on one sheet, batch by batch: dyed, given to QC and delivered to the finished fabric store. */
export default function DyeSheet({ rows, all, today, batched, sheet, setSheet, onSaved }: { /** what the filter shows */ rows: Line[]; all: Line[]; today: string; /** lines on a batch card of today or before */ batched: Set<string>; sheet: Sheet; setSheet: (s: Sheet) => void; onSaved: (t: string) => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [show, setShow] = useState<'now' | 'all'>('now'), [count, setCount] = useState(PAGE), [extra, setExtra] = useState<Set<string>>(new Set()), { typed } = sheet;
  const filled = (t: Typed[string] = {}) => Object.entries(t).some(([k, v]) => (k === 'ch' || k === 'b' ? v?.trim() : num(v))), busyLines = new Set(Object.keys(typed).filter((k) => filled(typed[k])).map((k) => k.slice(0, k.indexOf('|')))), has = (id: string) => busyLines.has(id);
  const seen = new Set(rows.map((r) => r.id)), work = (l: Line) => isOpen(l) && (show === 'all' || NOW.includes(l.status) || batched.has(l.id));
  // Rows with typed figures stay on the sheet when the filter changes, so nothing is saved out of sight.
  const list = [...all.filter((l) => has(l.id) && !seen.has(l.id)), ...rows.filter((l) => work(l) || has(l.id)).sort((a, b) => Number(batched.has(b.id)) - Number(batched.has(a.id)) || (a.tpe || '9').localeCompare(b.tpe || '9'))], { rows: entries, wrong } = sheetRows(all, typed), total = (k: TypedKey) => sum(Object.values(typed), (t) => num(t[k]));
  const shown = sheetLines(list.slice(0, count), typed, extra), sj = list.some((l) => l.need.sj > 0) || total('sj') + total('dsj') > 0, parts = PARTS.filter((p) => p.id !== 'sj' || sj), cols = 11 + parts.length * 2;
  const set = (key: string, v: Typed[string]) => setSheet({ ...sheet, typed: { ...typed, [key]: { ...typed[key], ...v } } });
  const label = ({ line: l, lot }: SheetLine, k: string) => `${jobWithBuyer(l.job, l.buyer)} ${l.colour} ${lot?.b || ''} ${k}`.replace(/\s+/g, ' ');
  const cell = (r: SheetLine, k: TypedKey, name: string, bad: boolean, off = false) => <input type="number" min={0} step="any" inputMode="decimal" disabled={off} aria-label={label(r, name)} value={typed[r.key]?.[k] || ''} aria-invalid={bad} onWheel={(e) => e.currentTarget.blur()} onChange={(e) => set(r.key, { [k]: e.target.value })} />;
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try { const r = await post('/dyeing/entries', { date: sheet.date, ref: sheet.ref, rows: entries }); setSheet({ ...EMPTY_SHEET(), date: sheet.date }); setExtra(new Set()); if (r.lost?.length) setError(`Saved. Not on the list of the finished fabric store, enter the challan there: ${r.lost.join(', ')}`); onSaved(`${fmtNum(entries.length)} ${entries.length === 1 ? 'entry' : 'entries'} saved`); } catch (err: any) { setError(err.message || 'Could not save'); } finally { setBusy(false); }
  }
  const message = error || wrong.slice(0, 3).join('. ');
  return (
    <form className="fl-page" onSubmit={save}>
      <div className="pk-head"><Field label="Date"><Text type="date" required value={sheet.date} max={today} onText={(date) => setSheet({ ...sheet, date })} /></Field><Tabs value={show} onChange={setShow} items={[['now', 'In work'], ['all', 'All open']]} /></div>
      <PageSheet className="pk-sheet yk-sheet dy-sheet"><table>
        <thead><tr><th>Buyer</th><th>Job</th><th>Colour</th><th>Fabric</th><th>Dyeing at</th><th>T&A end</th><th>To dye</th><th>Batch</th>{parts.map((p) => <th key={p.id}>Dyed {SHORT[p.id]}</th>)}<th>To QC</th><th>To deliver</th>{parts.map((p) => <th key={p.id}>{cap(SHORT[p.id])} out</th>)}<th>Challan</th></tr></thead>
        <tbody>{!list.length && <tr><td colSpan={cols}>No fabric here</td></tr>}{shown.map((r) => { const { line: l, lot, first } = r, t = typed[r.key] || {}, max = limitsOf(r, t), out = rowTotal.out(t), ok = Boolean(lot?.ok), many = partsNeeded(l.need).length > 1; return <tr key={r.key} className={first ? '' : 'dy-more'}>
          <td>{l.buyer}</td><td>{displayJobNo(l.job)}<small>{[l.colour, l.f, l.factory].filter(Boolean).join(' · ')}</small></td><td>{l.colour}</td><td>{l.f}</td><td>{l.factory || '—'}</td><td className={l.late ? 'r' : ''}>{l.tpe ? fmtDate(l.tpe) : '—'}</td>
          <td>{first ? <>{kg(l.toDye)}<i className="dy-part">{byPart(l, l.undyed)}</i></> : ''}</td>
          <td className="dy-batch">{lot ? <span>{lot.b || 'No batch no.'}{first && !extra.has(l.id) && !typed[newKey(l.id)] && l.toDye > 0.5 && <button type="button" aria-label={label(r, 'new batch')} onClick={() => setExtra(new Set([...extra, l.id]))}>+</button>}</span> : <input type="text" maxLength={60} aria-label={label(r, 'batch')} value={t.b || ''} onChange={(e) => set(r.key, { b: e.target.value })} />}</td>
          {parts.map((p) => <td key={p.id}>{cell(r, `d${p.id}` as TypedKey, `dyed ${p.name.toLowerCase()}`, rowTotal.dyed(t) > max.dyed, many && !l.need[p.id])}</td>)}
          <td>{cell(r, 'offered', 'to QC', num(t.offered) > max.offered)}</td><td>{ok ? kg(lot!.left) : <span className="dy-wait">{!lot ? '—' : lot.test === 'Pass' ? (lot.inspection === 'Not recorded' ? 'Inspection' : lot.inspection) : lot.test === 'Not recorded' ? 'Lab test' : `Lab ${lot.test.toLowerCase()}`}</span>}</td>
          {parts.map((p) => <td key={p.id}>{cell(r, p.id, `${p.name.toLowerCase()} out`, out > max.delivered || num(t[p.id]) > l.inHand[p.id], !ok)}</td>)}<td><input type="text" maxLength={60} disabled={!ok} aria-label={label(r, 'challan')} value={t.ch || ''} aria-invalid={out > 0 && !t.ch?.trim()} onChange={(e) => set(r.key, { ch: e.target.value })} /></td>
        </tr>; })}</tbody>
        <tfoot><tr><td>Total</td><td /><td /><td /><td /><td /><td>{kg(sum(list, (l) => l.toDye))}</td><td />{parts.map((p) => <td key={p.id}>{kg(total(`d${p.id}` as TypedKey))}</td>)}<td>{kg(total('offered'))}</td><td>{kg(sum(list, (l) => l.toDeliver))}</td>{parts.map((p) => <td key={p.id}>{kg(total(p.id))}</td>)}<td /></tr></tfoot>
      </table></PageSheet>
      {list.length > count && <Button type="button" variant="quiet" onClick={() => setCount(count + PAGE)}>{fmtNum(list.length - count)} more</Button>}
      {message && <Alert tone="danger">{message}</Alert>}
      <div className="pk-save"><span>{entries.length ? `${fmtNum(entries.length)} ${entries.length === 1 ? 'entry' : 'entries'} to save` : ''}</span>{busyLines.size > 0 && <Button type="button" variant="quiet" onClick={() => { setSheet({ ...sheet, typed: {} }); setError(''); }}>Clear</Button>}<Button type="submit" variant="primary" disabled={busy || !entries.length || wrong.length > 0}>{busy ? 'Saving…' : 'Save'}</Button></div>
    </form>
  );
}
