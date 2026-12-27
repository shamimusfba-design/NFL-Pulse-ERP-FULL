import React from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { label } from '../../lib/labels';
import { factRows, noteTexts, placeRows, sharedRows, SheetStyle } from '../../lib/po-review';
import { PageSheet } from '../ui/PageSheet';
import './merch.css';

/**
 * What the buyer's sheet says, one table per subject, for all styles and POs of the order together.
 * Read only: it is changed by the buyer, not here. A column stands only where the buyer's sheet has something for it.
 */
export type SheetView = 'places' | 'fabric' | 'trims' | 'measures' | 'facts';
type Col = [head: string, cell: (i: number) => React.ReactNode, total?: React.ReactNode];
/** Columns with nothing in any row are left out. */
export function Sheet({ rows, cols, className = '' }: { rows: number; cols: (Col | false)[]; className?: string }) {
  const at = [...Array(rows).keys()], cells = (cols.filter(Boolean) as Col[]).map(([head, cell, total]) => ({ head, total, list: at.map(cell) })).filter((c) => c.list.some((v) => v !== '' && v !== null && v !== undefined)), sums = cells.some((c) => c.total !== undefined);
  return (
    <PageSheet className={`oe-sheet ${className}`}><table>
      <thead><tr>{cells.map((c) => <th key={c.head}>{label(c.head)}</th>)}</tr></thead>
      <tbody>{at.map((i) => <tr key={i}>{cells.map((c) => <td key={c.head}>{c.list[i]}</td>)}</tr>)}</tbody>
      {sums && <tfoot><tr>{cells.map((c, k) => <td key={c.head}>{c.total ?? (k ? '' : 'Total')}</td>)}</tr></tfoot>}
    </table></PageSheet>
  );
}

/** The subjects that this order has, with the number of rows. */
export function sheetViews(styles: SheetStyle[]): [SheetView, string, number][] {
  const list: [SheetView, string, number][] = [
    ['places', 'Destinations and boxes', placeRows(styles).length], ['fabric', 'Fabric', sharedRows(styles, (s) => s.sheet?.fabrics).length], ['trims', 'Labels and trims', sharedRows(styles, (s) => s.sheet?.trims).length],
    ['measures', 'Measurements', styles.reduce((n, s) => n + (s.sheet?.measures || []).reduce((a, m) => a + m.rows.length, 0), 0)], ['facts', 'Buyer notes', factRows(styles).length + noteTexts(styles).length],
  ];
  return list.filter(([, , n]) => n > 0);
}

export function SheetTable({ view, styles }: { view: SheetView; styles: SheetStyle[] }) {
  const many = styles.length > 1;
  if (view === 'places') {
    const l = placeRows(styles), sum = (f: (r: (typeof l)[number]) => number) => fmtNum(l.reduce((n, r) => n + f(r), 0)), bag = (i: number) => (typeof l[i].d.polybag === 'boolean' ? (l[i].d.polybag ? 'Yes' : 'No') : '');
    // What is the same for every destination is said once above the table, not in a column.
    const way: [string, (i: number) => string][] = [['Poly bag', (i) => bag(i)], ['Transport', (i) => l[i].d.transport || ''], ['Port', (i) => l[i].d.port || ''], ['Terms', (i) => l[i].d.terms || '']], same = way.filter(([, f]) => l.length > 1 && f(0) && l.every((_, i) => f(i) === f(0)));
    return <>{same.length > 0 && <p className="oe-none">{same.map(([k, f]) => `${label(k)}: ${f(0)}`).join(' · ')}</p>}<Sheet rows={l.length} cols={[many && ['Style no.', (i) => l[i].styleNo], ['PO no.', (i) => l[i].po], ['Destination', (i) => l[i].d.destination], ['Pcs', (i) => fmtNum(l[i].d.qty), sum((r) => r.d.qty)], ['Shipment date', (i) => fmtDate(l[i].d.ccd || '')], ['Cancel date', (i) => fmtDate(l[i].d.cancelDate || '')],
      ['Pack', (i) => l[i].d.pack], ['Pcs per box', (i) => l[i].d.perBox || ''], ['Boxes', (i) => (l[i].d.boxes ? fmtNum(l[i].d.boxes!) : ''), sum((r) => r.d.boxes || 0)], ...way.filter((w) => !same.includes(w))]} /></>;
  }
  if (view === 'fabric') { const l = sharedRows(styles, (s) => s.sheet?.fabrics); return <Sheet className="wrap" rows={l.length} cols={[many && ['Style no.', (i) => l[i].of], ['Part', (i) => l[i].row.part], ['Fabric', (i) => l[i].row.fabric], ['Composition', (i) => l[i].row.composition], ['GSM', (i) => l[i].row.gsm], ['Note', (i) => l[i].row.note]]} />; }
  if (view === 'trims') { const l = sharedRows(styles, (s) => s.sheet?.trims); return <Sheet className="wrap" rows={l.length} cols={[many && ['Style no.', (i) => l[i].of], ['Item', (i) => l[i].row.name], ['Details', (i) => l[i].row.ref], ['Supplier', (i) => l[i].row.supplier], ['Quantity', (i) => (l[i].row.qty ? `${fmtNum(l[i].row.qty!)} ${l[i].row.unit === 'METER' ? 'm' : 'pcs'}` : '')]]} />; }
  if (view === 'measures') return <>{styles.flatMap((s) => (s.sheet?.measures || []).map((m, k) => { const sizes = [...new Set(m.rows.flatMap((r) => Object.keys(r.spec)))]; return <section key={`${s.styleNo}${k}`} className="oe-part"><h3 className="fb-h">{[many && s.styleNo, m.garment].filter(Boolean).join(' · ')} <small>cm</small></h3><Sheet className="wrap" rows={m.rows.length} cols={[['Measurement', (i) => m.rows[i].point], ['± Tol.', (i) => m.rows[i].tol], ...sizes.map((z): Col => [z, (i) => m.rows[i].spec[z]])]} /></section>; }))}</>;
  const l = factRows(styles), notes = noteTexts(styles), one = !many && styles[0]?.pos.length === 1;
  return <>{l.length > 0 && <Sheet className="wrap" rows={l.length} cols={[['Subject', (i) => l[i].name], ['Buyer sheet', (i) => (l[i].day ? fmtDate(l[i].value) : l[i].value)], !one && ['For', (i) => l[i].of]]} />}{notes.map((t, i) => <details key={i} className="ps-notes"><summary>Comments and packing notes{notes.length > 1 ? ` ${i + 1}` : ''}</summary><p>{t}</p></details>)}</>;
}

/** All subjects under each other, for the job panel. */
export const PoSheetView = ({ styles }: { styles: SheetStyle[] }) => <div className="ps">{sheetViews(styles).map(([view, title]) => <section key={view} className="oe-part"><h3 className="fb-h">{title}</h3><SheetTable view={view} styles={styles} /></section>)}</div>;
