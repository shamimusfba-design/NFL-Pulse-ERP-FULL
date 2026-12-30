'use client';
import React, { useState } from 'react';
import { buyerName } from '../../lib/buyer';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { EntryLine, goodsEntries, GoodsPo, keyOf, KIND, Kind, lastFor, Line, numbersText, poName, sum, Typed } from '../../lib/goods';
import { Field, post, Text } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import { Alert, Button } from '../ui';
import { PageSheet } from '../ui/PageSheet';

export type GoodsTyped = { kind: Kind; date: string; challanNo: string; typed: Typed; /** put away: how many lines an order has */ rows: Record<string, number> };
export const EMPTY_GOODS = (kind: Kind = 'IN'): GoodsTyped => ({ kind, date: todayDhaka(), challanNo: '', typed: {}, rows: {} });
const PAGE = 100;

/** Cartons into the blocks, from block to block, or out to the cargo: many orders on one sheet, saved together or not at all. */
export default function GoodsSheet({ rows, all, blocks, today, sheet, setSheet, onSaved }: { /** what the filter shows */ rows: GoodsPo[]; all: GoodsPo[]; blocks: string[]; today: string; sheet: GoodsTyped; setSheet: (s: GoodsTyped) => void; onSaved: (text: string) => void }) {
  const { kind, typed } = sheet, putting = kind === 'IN', [busy, setBusy] = useState(false), [error, setError] = useState(''), [count, setCount] = useState(PAGE);
  const has = (key: string) => Object.entries(typed[key] || {}).some(([k, v]) => k !== 'block' && v), touched = (p: GoodsPo) => Object.keys(typed).some((k) => k.startsWith(`${p.id}|`) && has(k)), seen = new Set(rows.map((p) => p.id));
  // Typed rows stay on the sheet when the filter changes, so nothing is saved out of sight.
  const pos = [...all.filter((p) => !seen.has(p.id) && touched(p)), ...rows].filter((p) => (putting ? p.toPut > 0 : p.places.length > 0)).sort((a, b) => (a.ccd || '9').localeCompare(b.ccd || '9') || a.jobNo.localeCompare(b.jobNo) || a.no.localeCompare(b.no));
  const lines: EntryLine[] = pos.flatMap((po) => (putting ? Array.from({ length: sheet.rows[po.id] || 1 }, (_, nth) => ({ key: keyOf(kind, po, nth), po, nth })) : po.places.map((place, nth) => ({ key: keyOf(kind, po, nth, place), po, place, nth }))));
  const { moves, wrong, filled, at } = goodsEntries(kind, lines, typed, sheet), edit = (key: string, t: Line) => setSheet({ ...sheet, typed: { ...typed, [key]: { ...typed[key], ...t } } });
  const box = (l: EntryLine, k: keyof Line, name: string, shown: string) => <input type="number" min={1} inputMode="numeric" aria-label={`${l.po.no || displayJobNo(l.po.jobNo)} ${name}`} value={typed[l.key]?.[k] ?? shown} data-own={typed[l.key]?.[k] !== undefined || undefined} onWheel={(e) => e.currentTarget.blur()} onFocus={(e) => e.currentTarget.select()} onChange={(e) => edit(l.key, { [k]: e.target.value })} />;
  async function save(e: React.FormEvent) {
    e.preventDefault(); if (busy || !moves.length || wrong.length) return; setBusy(true); setError('');
    try { const r = await post('/production/cartons', { moves }); setSheet({ ...EMPTY_GOODS(kind), date: sheet.date }); onSaved(`${fmtNum(r.cartons)} ${r.cartons === 1 ? 'carton' : 'cartons'}, ${fmtNum(r.pcs)} pcs saved`); } catch (err: any) { setError(err.message || 'Could not save'); } finally { setBusy(false); }
  }
  return (
    <form className="fl-page" onSubmit={save}>
      <div className="pk-head">
        <div className="fl-seg" role="group" aria-label="Entry">{(['IN', 'MOVE', 'OUT'] as const).map((k) => <button key={k} type="button" aria-pressed={k === kind} onClick={() => { setError(''); setSheet({ ...EMPTY_GOODS(k), date: sheet.date }); }}>{KIND[k]}</button>)}</div>
        <Field label="Date"><Text type="date" required value={sheet.date} max={today} onText={(date) => setSheet({ ...sheet, date })} /></Field>
        {kind === 'OUT' && <Field label="Challan no."><Text required maxLength={60} value={sheet.challanNo} onText={(challanNo) => setSheet({ ...sheet, challanNo })} /></Field>}
      </div>
      <PageSheet className="pk-sheet gd-sheet"><table>
        <thead><tr><th>Buyer</th><th>Job</th><th>PO</th><th>Style</th><th>Ship date</th>{putting ? <><th>To put away</th><th>From carton</th><th>To carton</th><th>Pcs per carton</th><th>Pcs</th><th>Block</th><th /></> : <><th>Block</th><th>Cartons</th><th>From carton</th><th>To carton</th><th />{kind === 'MOVE' && <th>New block</th>}</>}</tr></thead>
        <tbody>{!lines.length && <tr><td colSpan={12}>{putting ? 'Nothing to put away' : 'No cartons in the warehouse'}</td></tr>}{lines.slice(0, count).map((l) => {
          const { po, nth, place } = l, f = filled.get(l.key)!, first = !nth, last = nth === (sheet.rows[po.id] || 1) - 1, choose = <select aria-label={`${po.no || displayJobNo(po.jobNo)} block`} value={typed[l.key]?.block || ''} onChange={(e) => edit(l.key, { block: e.target.value })}><option value="" />{blocks.filter((b) => b !== place?.block).map((b) => <option key={b}>{b}</option>)}</select>;
          return <tr key={l.key}>
            <td>{first && buyerName(po.buyer)}</td><td>{first && displayJobNo(po.jobNo)}</td><td>{first && poName(po)}</td><td>{first && po.styleNo}</td><td className={first && po.ccd && po.ccd < today ? 'r' : ''}>{first && (fmtDate(po.ccd) || '—')}</td>
            {putting ? <><td>{first && fmtNum(po.toPut)}</td><td>{box(l, 'from', 'from carton', String(f.from || ''))}</td><td>{box(l, 'to', 'to carton', '')}{!typed[l.key]?.to && f.per > 0 && last && <button type="button" onClick={() => edit(l.key, { to: String(lastFor(f.from, at.get(po.id)?.left ?? po.toPut, f.per)) })}>All</button>}</td><td>{box(l, 'per', 'pcs per carton', f.per ? String(f.per) : '')}</td><td>{f.to ? box(l, 'qty', 'pcs', String(f.qty || '')) : ''}</td><td>{choose}</td><td>{last && !!f.to && <button type="button" aria-label={`Another block for ${poName(po)}`} title="Another block" onClick={() => setSheet({ ...sheet, rows: { ...sheet.rows, [po.id]: nth + 2 } })}>+ Block</button>}</td></>
              : <><td><b>{place!.block}</b></td><td>{numbersText([place!])} · {fmtNum(place!.cartons)}</td><td>{box(l, 'from', 'from carton', String(place!.from))}</td><td>{box(l, 'to', 'to carton', '')}</td><td>{!typed[l.key]?.to && po.state !== 'FAILED' && <button type="button" onClick={() => edit(l.key, { to: String(place!.to) })}>All</button>}{kind === 'OUT' && po.state === 'FAILED' && <span className="r">Inspection failed</span>}</td>{kind === 'MOVE' && <td>{choose}</td>}</>}
          </tr>; })}</tbody>
        <tfoot><tr><td>Total</td><td /><td /><td /><td />{putting ? <><td>{fmtNum(sum(pos, (p) => p.toPut))}</td><td /><td>{fmtNum(sum(moves, (m) => Number(m.toNo) - Number(m.fromNo) + 1))} cartons</td><td /><td>{fmtNum(sum(moves, (m) => Number(m.qty)))}</td><td /><td /></> : <><td /><td>{fmtNum(sum(pos, (p) => p.cartons))}</td><td /><td>{fmtNum(sum(moves, (m) => Number(m.toNo) - Number(m.fromNo) + 1))} cartons</td><td />{kind === 'MOVE' && <td />}</>}</tr></tfoot>
      </table></PageSheet>
      {lines.length > count && <Button type="button" variant="quiet" onClick={() => setCount(count + PAGE)}>{fmtNum(lines.length - count)} more</Button>}
      {(error || wrong.length > 0) && <Alert tone="danger">{error || wrong.slice(0, 3).join('. ')}</Alert>}
      <div className="pk-save"><span>{moves.length ? `${fmtNum(moves.length)} ${moves.length === 1 ? 'row' : 'rows'} to save` : ''}</span>{Object.keys(typed).length > 0 && <Button type="button" variant="quiet" onClick={() => { setError(''); setSheet({ ...EMPTY_GOODS(kind), date: sheet.date }); }}>Clear</Button>}<Button type="submit" variant="primary" disabled={busy || !moves.length || wrong.length > 0}>{busy ? 'Saving…' : 'Save'}</Button></div>
    </form>
  );
}
