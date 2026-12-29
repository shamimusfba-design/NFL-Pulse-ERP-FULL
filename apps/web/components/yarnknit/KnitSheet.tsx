'use client';
import { PageSheet } from '../ui/PageSheet';
import React, { useState } from 'react';
import { jobWithBuyer } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { byQueue, canDeliver, KnitData, KnitRow, num, placeOf, sheetRows, Typed } from '../../lib/knit';
import { sum } from '../../lib/yarn';
import { Field, newId, post, Tabs, Text } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import { Alert, Button } from '../ui';

type Key = keyof Typed[string];
export type Sheet = { typed: Typed; date: string; ref: string };
export const EMPTY_SHEET = (): Sheet => ({ typed: {}, date: todayDhaka(), ref: newId() });
const PAGE = 200, kg = (n: number) => fmtNum(Math.round(n));
/** The day of all machines and outside factories on one sheet, saved together. */
export default function KnitSheet({ rows, data, sheet, setSheet, onSaved }: { /** what the filter shows */ rows: KnitRow[]; data: KnitData; sheet: Sheet; setSheet: (s: Sheet) => void; onSaved: (t: string) => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [show, setShow] = useState<'now' | 'all'>('now'), [count, setCount] = useState(PAGE), { typed } = sheet;
  const plan = new Map(data.dayPlan.map((p) => [p.lineId, p.plannedKg])), has = (id: string) => Object.values(typed[id] || {}).some((v) => num(v)), seen = new Set(rows.map((r) => r.id));
  // Rows with typed figures stay on the sheet when the filter changes, so nothing is saved out of sight.
  const work = (l: KnitRow) => l.stage === 'ACTIVE' && ((l.balanceKg > 0 && !l.hold && (show === 'all' || l.mode === 'OUTSOURCE' || l.position === 'RUN' || plan.has(l.id))) || l.toDeliverKg > 0);
  const list = [...data.lines.filter((l) => has(l.id) && !seen.has(l.id)), ...rows.filter((l) => work(l) || has(l.id))].sort(byQueue), { rows: entries, wrong } = sheetRows(data.lines, typed), total = (k: Key) => sum(Object.values(typed), (t) => num(t[k]));
  const set = (id: string, k: Key) => (v: string) => setSheet({ ...sheet, typed: { ...typed, [id]: { ...typed[id], [k]: v } } });
  const cell = (l: KnitRow, k: Key, max: number) => <input type="number" min={0} step="any" inputMode="decimal" aria-label={`${l.jobNo} ${l.colour} ${k}`} value={typed[l.id]?.[k] || ''} aria-invalid={num(typed[l.id]?.[k]) > max} onWheel={(e) => e.currentTarget.blur()} onChange={(e) => set(l.id, k)(e.target.value)} />;
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try { const r = await post('/knitting/production/sheet', { date: sheet.date, clientRef: sheet.ref, rows: entries }), left = r.error ? Object.fromEntries(Object.entries(typed).filter(([id]) => !r.saved.includes(id))) : {}; setSheet({ ...EMPTY_SHEET(), date: sheet.date, typed: left }); if (r.error) setError(`${fmtNum(r.rows)} rows are saved. ${r.error}`); onSaved(`${fmtNum(r.rows)} ${r.rows === 1 ? 'row' : 'rows'} saved`); } catch (err: any) { setError(err.message || 'Could not save'); } finally { setBusy(false); }
  }
  const message = error || wrong.slice(0, 3).join('. ');
  return (
    <form className="fl-page" onSubmit={save}>
      <div className="pk-head"><Field label="Date"><Text type="date" required value={sheet.date} max={data.today} onText={(date) => setSheet({ ...sheet, date })} /></Field><Tabs value={show} onChange={setShow} items={[['now', 'Running'], ['all', 'All programs']]} /></div>
      <PageSheet className="pk-sheet yk-sheet"><table>
        <thead><tr><th>Machine</th><th>Job</th><th>Colour</th><th>Fabric</th><th>T&A close</th><th>Plan today</th><th>To knit</th><th>Knitted</th><th>Rejected</th><th>To deliver</th><th>Delivered</th></tr></thead>
        <tbody>{!list.length && <tr><td colSpan={11}>No program here</td></tr>}{list.slice(0, count).map((l) => { const t = typed[l.id] || {}, ready = canDeliver(l, t); return <tr key={l.id}>
          <td>{placeOf(l)}</td><td>{jobWithBuyer(l.jobNo, l.buyer)}<small>{placeOf(l)} · {l.colour} · {l.fabric}</small></td><td>{l.colour}</td><td>{l.fabric}</td><td className={l.late ? 'r' : ''}>{fmtDate(l.taClose) || '—'}</td><td>{plan.has(l.id) ? kg(plan.get(l.id)!) : '—'}</td><td>{kg(l.balanceKg)}</td>
          <td>{cell(l, 'knitted', l.balanceKg * 1.1 + 1)}</td><td>{cell(l, 'rejected', num(t.knitted))}</td><td>{ready > 0 ? <button type="button" title="Deliver all" onClick={() => set(l.id, 'delivered')(String(ready))}>{kg(ready)}</button> : 0}</td><td>{cell(l, 'delivered', ready)}</td>
        </tr>; })}</tbody>
        <tfoot><tr><td>Total</td><td /><td /><td /><td /><td>{kg(sum(list, (l) => plan.get(l.id) || 0))}</td><td>{kg(sum(list, (l) => l.balanceKg))}</td><td>{kg(total('knitted'))}</td><td>{kg(total('rejected'))}</td><td>{kg(sum(list, (l) => l.toDeliverKg))}</td><td>{kg(total('delivered'))}</td></tr></tfoot>
      </table></PageSheet>
      {list.length > count && <Button type="button" variant="quiet" onClick={() => setCount(count + PAGE)}>{fmtNum(list.length - count)} more</Button>}
      {message && <Alert tone="danger">{message}</Alert>}
      <div className="pk-save"><span>{entries.length ? `${fmtNum(entries.length)} ${entries.length === 1 ? 'row' : 'rows'} to save` : ''}</span>{entries.length > 0 && <Button type="button" variant="quiet" onClick={() => { setSheet({ ...sheet, typed: {} }); setError(''); }}>Clear</Button>}<Button type="submit" variant="primary" disabled={busy || !entries.length || wrong.length > 0}>{busy ? 'Saving…' : 'Save'}</Button></div>
    </form>
  );
}
