'use client';
import React from 'react';
import { fmtNum } from '../../lib/format';
import { useList } from '../../lib/list-store';
import { sizeSet } from '../../lib/lists';
import { Cells, cellTotal, PoField, PoForm, pastePos, pasteCells, rowTotal, withSizes } from '../../lib/order-entry';
import { N, Num, Pick, Text } from '../fabric/kit';
import { Button, Choice } from '../ui';
import './merch.css';

/** Colour rows × size columns. A block copied from Excel can be pasted in any cell; pasted on the colour it may bring its sizes. */
export function SizeTable({ cells: c, onChange, can = true, of }: { cells: Cells; onChange: (c: Cells) => void; can?: boolean; /** the pcs that the table must add up to */ of: number }) {
  const total = cellTotal(c), left = of - total, sets = useList('SIZE_SET').map(sizeSet).filter((s) => !!s), now = c.sizes.map((z) => z.trim().toUpperCase()).join();
  const row = (i: number, x: Partial<Cells['rows'][number]>) => onChange({ ...c, rows: c.rows.map((r, j) => (j === i ? { ...r, ...x } : r)) });
  const paste = (e: React.ClipboardEvent, i: number, k: number) => { const next = pasteCells(c, i, k, e.clipboardData.getData('text')); if (next) { e.preventDefault(); onChange(next); } };
  return (
    <div className="fl-scroll" data-no-export="true">
      {can && sets.length > 0 && <label className="mj-set">Size set<Pick aria-label="Size set" value={sets.find((s) => s.sizes.join() === now)?.name || ''} empty="Own sizes" options={sets.map((s) => [s.name, s.name])} onText={(name) => { const s = sets.find((x) => x.name === name); if (s) onChange(withSizes(c, s.sizes)); }} /></label>}
      <table className="mj-table mj-sizes">
        <thead><tr><th>Colour</th><th>Code</th>{c.sizes.map((z, i) => <th key={i}><Text aria-label={`Size ${i + 1}`} maxLength={20} value={z} disabled={!can} onText={(v) => onChange({ ...c, sizes: c.sizes.map((x, j) => (j === i ? v.toUpperCase() : x)) })} /></th>)}<th className="n">Total</th>{can && <th />}</tr></thead>
        <tbody>{c.rows.map((r, i) => <tr key={i}>
          <td><Choice list="COLOUR" cell aria-label="Colour" maxLength={80} value={r.color} disabled={!can} onPaste={(e) => paste(e, i, -1)} onText={(color) => row(i, { color })} /></td><td><Text aria-label="Colour code" maxLength={40} value={r.code} disabled={!can} onText={(code) => row(i, { code })} /></td>
          {c.sizes.map((_, k) => <td key={k}><Num aria-label={`${r.color} ${c.sizes[k]}`} step={1} value={r.qty[k] ?? ''} disabled={!can} onPaste={(e) => paste(e, i, k)} onText={(v) => { const qty = [...r.qty]; qty[k] = v; row(i, { qty }); }} /></td>)}
          <td className="n">{fmtNum(rowTotal(r))}</td>{can && <td><Button type="button" size="sm" variant="quiet" aria-label={`Remove colour ${r.color || i + 1}`} disabled={c.rows.length < 2} onClick={() => onChange({ ...c, rows: c.rows.filter((_, j) => j !== i) })}>✕</Button></td>}
        </tr>)}</tbody>
        <tfoot><tr><td colSpan={2}>Total</td>{c.sizes.map((_, k) => <td key={k} className="n">{fmtNum(c.rows.reduce((a, r) => a + N(r.qty[k]), 0))}</td>)}<td className="n">{fmtNum(total)}</td>{can && <td />}</tr></tfoot>
      </table>
      <div className="mj-under">
        {can && <><Button type="button" size="sm" onClick={() => onChange({ ...c, rows: [...c.rows, { color: '', code: '', qty: c.sizes.map(() => '') }] })}>+ Colour</Button><Button type="button" size="sm" onClick={() => onChange({ sizes: [...c.sizes, ''], rows: c.rows.map((r) => ({ ...r, qty: [...r.qty, ''] })) })}>+ Size</Button>{c.sizes.length > 1 && <Button type="button" size="sm" variant="quiet" onClick={() => onChange({ sizes: c.sizes.slice(0, -1), rows: c.rows.map((r) => ({ ...r, qty: r.qty.slice(0, c.sizes.length - 1) })) })}>− Size</Button>}</>}
        {total > 0 && of > 0 && <span className={left ? 'mj-bad' : 'mj-good'}>{left > 0 ? `${fmtNum(left)} pcs left of ${fmtNum(of)}` : left < 0 ? `${fmtNum(-left)} pcs over ${fmtNum(of)}` : `All ${fmtNum(of)} pcs`}</span>}
      </div>
    </div>
  );
}

type Row = Pick<PoForm, PoField> & { key: string };
/** The POs of one style. A list copied from Excel (PO no., pcs, CCD, destination) can be pasted. */
export function PoTable<T extends Row>({ pos, onChange, blank, can = true }: { pos: T[]; onChange: (p: T[]) => void; blank: () => T; can?: boolean }) {
  const set = (i: number, x: Partial<Row>) => onChange(pos.map((p, j) => (j === i ? { ...p, ...x } : p)));
  const paste = (e: React.ClipboardEvent, i: number, f: PoField) => { const next = pastePos(pos, i, f, e.clipboardData.getData('text'), blank); if (next) { e.preventDefault(); onChange(next); } };
  return (
    <div className="fl-scroll" data-no-export="true">
      <table className="mj-table mj-pos">
        <thead><tr><th>PO / market</th><th>Pcs</th><th>CCD</th><th>Destination</th>{can && <th />}</tr></thead>
        <tbody>{pos.map((p, i) => <tr key={p.key}>
          <td><Text aria-label={`PO ${i + 1} number`} maxLength={80} value={p.poNumber} disabled={!can} onPaste={(e) => paste(e, i, 'poNumber')} onText={(poNumber) => set(i, { poNumber })} /></td>
          <td><Num aria-label={`PO ${i + 1} pcs`} step={1} value={p.qty} disabled={!can} onPaste={(e) => paste(e, i, 'qty')} onText={(qty) => set(i, { qty })} /></td>
          <td><Text type="date" aria-label={`PO ${i + 1} CCD`} value={p.ccd} disabled={!can} onText={(ccd) => set(i, { ccd })} /></td>
          <td><Text aria-label={`PO ${i + 1} destination`} maxLength={120} value={p.destination} disabled={!can} onPaste={(e) => paste(e, i, 'destination')} onText={(destination) => set(i, { destination })} /></td>
          {can && <td><Button type="button" size="sm" variant="quiet" aria-label={`Remove PO ${p.poNumber || i + 1}`} disabled={pos.length < 2} onClick={() => onChange(pos.filter((_, j) => j !== i))}>✕</Button></td>}
        </tr>)}</tbody>
        <tfoot><tr><td>Total</td><td className="n">{fmtNum(pos.reduce((a, p) => a + N(p.qty), 0))}</td><td /><td />{can && <td />}</tr></tfoot>
      </table>
      {can && <div className="mj-under"><Button type="button" size="sm" onClick={() => onChange([...pos, blank()])}>+ PO</Button></div>}
    </div>
  );
}
