'use client';
import { DateInput } from '../ui/DateInput';
import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '../ui';
import { fmtDate } from '../../lib/format';
import { OPENING, isLocked, lotName, typeLot, type Lot, type Typed } from '../../lib/trims-lots';
import { roundQty, type OpeningLot } from '../../lib/trims-workbook-parser';
import { showQty } from './BinCard';
import { moveLabel } from './HistoryView';

/** Where a lot came from, when it is no ordinary receipt. */
const sourceOf = (l: Lot) => (l.type === OPENING ? 'From Excel' : l.type === 'RECEIVE' ? '' : moveLabel({ type: l.type, qty: l.received }).label);

/** The lots of one item, a row for each day goods came. With `onType`, goods are issued from the row, the oldest lot first. `children` are rows for goods that come in now. */
export default function LotTable({ name, lots, typed = {}, disabled, onType, children }: { children?: React.ReactNode; name: string; lots: Lot[]; typed?: Typed; disabled?: boolean; onType?: (typed: Typed) => void }) {
  return (
    <table className="ts-lot-table" data-no-export="true">
      <thead><tr><th>Lot</th><th>Date</th><th>Challan No</th><th className="n">Received</th><th className="n">Delivered</th><th className="n">Stock</th>{onType && <th>Issue now</th>}</tr></thead>
      <tbody>
        {lots.map((l) => {
          const locked = isLocked(lots, typed, l), over = !(Number(typed[l.id] || 0) >= 0 && Number(typed[l.id] || 0) <= l.left);
          return (
            <tr key={l.id} className={l.left > 0 ? '' : 'is-finished'}>
              <td><b>{lotName(l.no)}</b></td>
              <td>{l.day ? fmtDate(l.day) : 'No date'}</td>
              <td>{l.ref || (l.type === 'RECEIVE' && <span className="is-quiet">No challan</span>)}{sourceOf(l) && <small>{sourceOf(l)}</small>}</td>
              <td className="n">{showQty(l.received)}</td><td className="n">{showQty(roundQty(l.received - l.left))}</td><td className="n is-done">{showQty(l.left)}</td>
              {onType && <td>{l.left > 0 && <input type="number" min={0} max={l.left} step="any" inputMode="decimal" className={`is-qty ${over ? 'is-missing' : ''}`} aria-label={`Issue ${name}, ${lotName(l.no)}`} title={locked ? 'Finish the older lot first' : undefined} disabled={disabled || locked} value={typed[l.id] ?? ''} onChange={(e) => onType(typeLot(lots, typed, l, e.target.value))} />}</td>}
            </tr>
          );
        })}
        {children}
      </tbody>
    </table>
  );
}

interface Row { day: string; qty: string; ref: string }

/** The store writes on which days the stock of the workbook came. The lots must add up to that stock. */
export function OpeningLotsForm({ lots, today, onSave, onCancel }: { lots: Lot[]; today: string; onSave: (lots: OpeningLot[]) => void; onCancel: () => void }) {
  const total = roundQty(lots.reduce((n, l) => n + l.received, 0));
  const [rows, setRows] = useState<Row[]>(lots.map((l) => ({ day: l.day, qty: String(l.received), ref: l.ref })));
  const set = (i: number, part: Partial<Row>) => setRows((was) => was.map((r, n) => (n === i ? { ...r, ...part } : r)));
  const rest = roundQty(total - rows.reduce((n, r) => n + (Number(r.qty) || 0), 0));
  const bad = rest !== 0 || rows.some((r) => !(Number(r.qty) > 0) || r.day > today);
  return (
    <div className="ts-lot-form" data-enter-area>
      {rows.map((r, i) => (
        <div key={i} className="ts-inline">
          <DateInput max={today} value={r.day} aria-label={`Received on, lot ${i + 1}`} onChange={(e) => set(i, { day: e.target.value })} />
          <input type="number" min={0} step="any" inputMode="decimal" value={r.qty} aria-label={`Quantity, lot ${i + 1}`} onChange={(e) => set(i, { qty: e.target.value })} />
          <input type="text" maxLength={120} placeholder="Challan" value={r.ref} aria-label={`Challan, lot ${i + 1}`} onChange={(e) => set(i, { ref: e.target.value })} />
          <button type="button" className="ts-icon" aria-label={`Remove lot ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows((was) => was.filter((_, n) => n !== i))}><X size={15} /></button>
        </div>
      ))}
      <div className="ts-inline">
        <Button size="sm" onClick={() => setRows((was) => [...was, { day: '', qty: rest > 0 ? String(rest) : '', ref: '' }])}><Plus size={14} />Lot</Button>
        <span className={rest ? 'is-balance' : ''}>{rest > 0 ? `${showQty(rest)} left of ${showQty(total)}` : rest < 0 ? `${showQty(-rest)} more than ${showQty(total)}` : `Total ${showQty(total)}`}</span>
        <span className="spacer" />
        <Button size="sm" onClick={onCancel}>Cancel</Button>
        <Button data-enter="save" size="sm" variant="primary" disabled={bad} onClick={() => onSave(rows.map((r) => ({ ...(r.day ? { day: r.day } : {}), qty: roundQty(Number(r.qty)), ...(r.ref.trim() ? { ref: r.ref.trim() } : {}) })))}>Save</Button>
      </div>
    </div>
  );
}
