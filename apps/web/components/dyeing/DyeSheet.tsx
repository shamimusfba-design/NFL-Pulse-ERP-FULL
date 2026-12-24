'use client';
import { displayJobNo } from '../../lib/display';
import React, { useState } from 'react';
import { isOpen, Line, limitsOf, num, released, sheetRows, Typed } from '../../lib/dyeing';
import { fmtDate, fmtNum } from '../../lib/format';
import { sum } from '../../lib/yarn';
import { Field, newId, post, Tabs, Text } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import { Alert, Button } from '../ui';

type Key = keyof Typed[string];
export type Sheet = { typed: Typed; date: string; ref: string };
export const EMPTY_SHEET = (): Sheet => ({ typed: {}, date: todayDhaka(), ref: newId() });
const PAGE = 100, kg = (n: number) => fmtNum(Math.round(n)), NOW = ['Batched', 'At subcontract', 'In process', 'QC pending', 'Partly delivered'];
/** The dyeing day on one sheet: dyed, given to QC and delivered to the finished fabric store. */
export default function DyeSheet({ rows, all, today, batched, sheet, setSheet, onSaved }: { /** what the filter shows */ rows: Line[]; all: Line[]; today: string; /** lines on a batch card of today or before */ batched: Set<string>; sheet: Sheet; setSheet: (s: Sheet) => void; onSaved: (t: string) => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [show, setShow] = useState<'now' | 'all'>('now'), [count, setCount] = useState(PAGE), { typed } = sheet;
  const has = (id: string) => Object.entries(typed[id] || {}).some(([k, v]) => (k === 'ch' ? v?.trim() : num(v))), seen = new Set(rows.map((r) => r.id)), work = (l: Line) => isOpen(l) && (show === 'all' || NOW.includes(l.status) || batched.has(l.id));
  // Rows with typed figures stay on the sheet when the filter changes, so nothing is saved out of sight.
  const list = [...all.filter((l) => has(l.id) && !seen.has(l.id)), ...rows.filter((l) => work(l) || has(l.id)).sort((a, b) => Number(batched.has(b.id)) - Number(batched.has(a.id)) || (a.tpe || '9').localeCompare(b.tpe || '9'))], { rows: entries, wrong } = sheetRows(all, typed), total = (k: Key) => sum(Object.values(typed), (t) => num(t[k]));
  const set = (id: string, v: Typed[string]) => setSheet({ ...sheet, typed: { ...typed, [id]: { ...typed[id], ...v } } });
  const cell = (l: Line, k: Key, bad: boolean, off = false) => <input type="number" min={0} step="any" inputMode="decimal" disabled={off} aria-label={`${displayJobNo(l.job, l.buyer)} ${l.colour} ${k}`} value={typed[l.id]?.[k] || ''} aria-invalid={bad} onWheel={(e) => e.currentTarget.blur()} onChange={(e) => set(l.id, { [k]: e.target.value })} />;
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try { const r = await post('/dyeing/entries', { date: sheet.date, ref: sheet.ref, rows: entries }); setSheet({ ...EMPTY_SHEET(), date: sheet.date }); if (r.lost?.length) setError(`Saved. Not on the list of the finished fabric store, enter the challan there: ${r.lost.join(', ')}`); onSaved(`${fmtNum(entries.length)} ${entries.length === 1 ? 'entry' : 'entries'} saved`); } catch (err: any) { setError(err.message || 'Could not save'); } finally { setBusy(false); }
  }
  const message = error || wrong.slice(0, 3).join('. ');
  return (
    <form className="fl-page" onSubmit={save}>
      <div className="pk-head"><Field label="Date"><Text type="date" required value={sheet.date} max={today} onText={(date) => setSheet({ ...sheet, date })} /></Field><Tabs value={show} onChange={setShow} items={[['now', 'In work'], ['all', 'All open']]} /></div>
      <div className="pk-sheet yk-sheet dy-sheet" data-no-export="true"><table>
        <thead><tr><th>Buyer</th><th>Job</th><th>Colour</th><th>Fabric</th><th>Dyeing at</th><th>T&A end</th><th>To dye</th><th>Dyed</th><th>To QC</th><th>To deliver</th><th>Body</th><th>Lycra rib</th><th>Single jersey</th><th>Challan</th></tr></thead>
        <tbody>{!list.length && <tr><td colSpan={14}>No fabric here</td></tr>}{list.slice(0, count).map((l) => { const t = typed[l.id] || {}, max = limitsOf(l, t), out = num(t.body) + num(t.lrib) + num(t.sj), ok = released(l), far = out > max.delivered; return <tr key={l.id}>
          <td>{l.buyer}</td><td>{displayJobNo(l.job, l.buyer)}<small>{[l.colour, l.f, l.factory].filter(Boolean).join(' · ')}</small></td><td>{l.colour}</td><td>{l.f}</td><td>{l.factory || '—'}</td><td className={l.late ? 'r' : ''}>{l.tpe ? fmtDate(l.tpe) : '—'}</td><td>{kg(l.toDye)}</td>
          <td>{cell(l, 'dyed', num(t.dyed) > max.dyed)}</td><td>{cell(l, 'offered', num(t.offered) > max.offered)}</td><td>{ok ? kg(l.toDeliver) : <span className="dy-wait">{l.dyed > 0.5 ? (l.test === 'Pass' ? 'Inspection' : 'Lab test') : '—'}</span>}</td>
          <td>{cell(l, 'body', far, !ok)}</td><td>{cell(l, 'lrib', far, !ok)}</td><td>{cell(l, 'sj', far, !ok)}</td><td><input type="text" maxLength={60} disabled={!ok} aria-label={`${displayJobNo(l.job, l.buyer)} ${l.colour} challan`} value={t.ch || ''} aria-invalid={out > 0 && !t.ch?.trim()} onChange={(e) => set(l.id, { ch: e.target.value })} /></td>
        </tr>; })}</tbody>
        <tfoot><tr><td>Total</td><td /><td /><td /><td /><td /><td>{kg(sum(list, (l) => l.toDye))}</td><td>{kg(total('dyed'))}</td><td>{kg(total('offered'))}</td><td>{kg(sum(list.filter(released), (l) => l.toDeliver))}</td><td>{kg(total('body'))}</td><td>{kg(total('lrib'))}</td><td>{kg(total('sj'))}</td><td /></tr></tfoot>
      </table></div>
      {list.length > count && <Button type="button" variant="quiet" onClick={() => setCount(count + PAGE)}>{fmtNum(list.length - count)} more</Button>}
      {message && <Alert tone="danger">{message}</Alert>}
      <div className="pk-save"><span>{entries.length ? `${fmtNum(entries.length)} ${entries.length === 1 ? 'entry' : 'entries'} to save` : ''}</span>{Object.keys(typed).some(has) && <Button type="button" variant="quiet" onClick={() => { setSheet({ ...sheet, typed: {} }); setError(''); }}>Clear</Button>}<Button type="submit" variant="primary" disabled={busy || !entries.length || wrong.length > 0}>{busy ? 'Saving…' : 'Save'}</Button></div>
    </form>
  );
}
