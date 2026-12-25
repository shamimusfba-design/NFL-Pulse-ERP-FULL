import React from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { Delivery, deliverySum, PoSheet, StyleSheet } from '../../lib/po-sheet';
import { Facts } from '../fabric/kit';
import './merch.css';

export type SheetPo = { key: string; poNumber: string; qty: number; sheet?: PoSheet; deliveries?: Delivery[]; /** the destinations no longer add up to the PO */ off?: boolean };
export const hasSheet = (sheet?: StyleSheet, pos: SheetPo[] = []) => Boolean(sheet?.fabrics?.length || sheet?.trims?.length || pos.some((p) => p.deliveries?.length || p.off || (p.sheet && Object.keys(p.sheet).length)));

/** What the buyer's sheet says about the garment and about every PO. Read only: it is changed by the buyer, not here. */
export function PoSheetView({ sheet = {}, pos }: { sheet?: StyleSheet; pos: SheetPo[] }) {
  const { fabrics = [], trims = [] } = sheet, qty = trims.some((t) => t.qty), note = fabrics.some((f) => f.note);
  return (
    <div className="ps">
      <Facts rows={[['Category', [sheet.gender, sheet.category].filter(Boolean).join(', ')], ['Description', sheet.description?.join(', ')], ['Knit', sheet.knit], ['Yarn count', sheet.yarnCount], ['Certificate', sheet.certificate], ['HS code', sheet.hsCode]]} />
      {fabrics.length > 0 && <div className="fl-scroll" data-no-export="true"><h3 className="fb-h">Fabric</h3><table className="mj-table"><thead><tr><th>Part</th><th>Fabric</th><th>Composition</th><th className="n">GSM</th>{note && <th>Note</th>}</tr></thead><tbody>{fabrics.map((f, i) => <tr key={i}><td>{f.part}</td><td>{f.fabric}</td><td>{f.composition}</td><td className="n">{f.gsm}</td>{note && <td>{f.note}</td>}</tr>)}</tbody></table></div>}
      {trims.length > 0 && <div className="fl-scroll" data-no-export="true"><h3 className="fb-h">Labels and trims</h3><table className="mj-table"><thead><tr><th>Item</th><th>Details</th><th>Supplier</th>{qty && <th className="n">Quantity</th>}</tr></thead><tbody>{trims.map((t, i) => <tr key={i}><td>{t.name}</td><td>{t.ref}</td><td>{t.supplier}</td>{qty && <td className="n">{t.qty ? `${fmtNum(t.qty)} ${t.unit === 'METER' ? 'm' : 'pcs'}` : ''}</td>}</tr>)}</tbody></table></div>}
      {hasSheet(undefined, pos) && <div><h3 className="fb-h">POs</h3>{pos.map((p) => { const s = p.sheet || {}, places = deliverySum(p.deliveries || []); return <details key={p.key} className="oe-po" open={pos.length === 1 || undefined}>
        <summary><b>{p.poNumber}</b> {fmtNum(p.qty)} pcs{places.length ? ` · ${[...new Set(places.map((d) => d.destination))].join(', ')}` : ''}{p.off && <span className="mj-warn"> · destinations left out, the pcs are changed</span>}</summary>
        <Facts rows={[['Order type', s.orderType], ['Issuer', s.issuer], ['Ordered', fmtDate(s.orderDate)], ['Changed', fmtDate(s.changedDate)], ['Payment', s.payment], ['Poly bag', s.polybag], ['Transport', [s.transport, s.port, s.terms].filter(Boolean).join(', ')], ['In store', fmtDate(s.inStoreDate)]]} />
        {places.length > 0 && <Places places={places} />}
        {s.notes && <details className="ps-notes"><summary>Packing notes</summary><p>{s.notes}</p></details>}
      </details>; })}</div>}
    </div>
  );
}

function Places({ places }: { places: ReturnType<typeof deliverySum> }) {
  const boxes = places.some((p) => p.boxes);
  return (
    <div className="fl-scroll" data-no-export="true"><table className="mj-table">
      <thead><tr><th>Destination</th><th className="n">Pcs</th><th className="n">CCD</th><th className="n">Cancel date</th><th>Transport</th>{boxes && <><th>Pack</th><th>Poly bag</th><th className="n">Boxes</th></>}</tr></thead>
      <tbody>{places.map((d, i) => <tr key={i}><td>{d.destination}</td><td className="n">{fmtNum(d.qty)}</td><td className="n">{fmtDate(d.ccd || '')}</td><td className="n">{fmtDate(d.cancelDate || '')}</td><td>{[d.transport, d.port].filter(Boolean).join(', ')}</td>{boxes && <>
        <td>{d.packs.map((p, k) => <div key={k}>{p.pack}{p.boxes ? ` · ${fmtNum(p.boxes)} × ${fmtNum(p.perBox || 0)}` : ''}</div>)}</td><td>{[...new Set(d.packs.flatMap((p) => (typeof p.polybag === 'boolean' ? [p.polybag ? 'Yes' : 'No'] : [])))].join(', ')}</td><td className="n">{fmtNum(d.boxes)}</td></>}</tr>)}</tbody>
      {places.length > 1 && <tfoot><tr><td>Total</td><td className="n">{fmtNum(places.reduce((n, d) => n + d.qty, 0))}</td><td colSpan={3} />{boxes && <><td colSpan={2} /><td className="n">{fmtNum(places.reduce((n, d) => n + d.boxes, 0))}</td></>}</tr></tfoot>}
    </table></div>
  );
}
