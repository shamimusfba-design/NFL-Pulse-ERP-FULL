'use client';
import React, { useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { cellTotal, poPrice, poTotal, rowTotal, StyleForm, styleUsed } from '../../lib/order-entry';
import { notInFile, sheetStyles, summary } from '../../lib/po-review';
import type { Pictures as Value } from '../../lib/pictures';
import { N, Tabs } from '../fabric/kit';
import { PageSheet } from '../ui/PageSheet';
import { Badge, Button } from '../ui';
import Pictures from './Pictures';
import { Sheet, SheetTable, SheetView, sheetViews } from './PoSheet';

type View = 'pos' | 'sizes' | SheetView;
const range = (a: string, b: string) => (a === b ? fmtDate(a) : `${fmtDate(a)} to ${fmtDate(b)}`);

/** The order as the buyer's file gives it, to be looked over before it is saved: the figures in one line, then one table for one subject. */
export default function OrderReview({ styles, files, wrong, onEdit, onPictures }: { styles: StyleForm[]; files: string[]; /** what is still missing or does not add up */ wrong: string[]; onEdit: () => void; onPictures: (styleKey: string, v: Value) => void }) {
  const [view, setView] = useState<View>('pos'), used = styles.filter(styleUsed), sheets = sheetStyles(used), s = summary(used), none = notInFile(used);
  const tabs: [View, string, number?][] = [['pos', 'POs', s.pos], ['sizes', 'Colour and size', s.colours], ...sheetViews(sheets)], now = tabs.some(([v]) => v === view) ? view : 'pos';
  const figures: [string, React.ReactNode][] = [s.styles === 1 ? ['Style', used[0].styleNo] : ['Styles', fmtNum(s.styles)], ['Item', s.styles === 1 ? used[0].item : ''], ['POs', fmtNum(s.pos)], ['Pcs', fmtNum(s.qty)], ['Value', s.value ? `$${fmtNum(Math.round(s.value))}` : ''], ['CCD', s.first ? range(s.first, s.last) : '']];
  return (
    <section className="oe-review" aria-label="Order from the file">
      <div className="oe-sum">{figures.filter(([, v]) => v).map(([k, v]) => <span key={k}><small>{k}</small><b>{v}</b></span>)}<Badge tone={wrong.length ? 'balance' : 'done'}>{wrong.length ? `${wrong.length} to correct` : 'Quantities agree'}</Badge></div>
      <p className="oe-none">{none.length > 0 && <><b>Not in the file</b> {none.join(' · ')}</>}<span className="oe-files" title={files.join(', ')}>{files.join(' · ')}</span></p>
      <div className="oe-pics">{used.map((x) => <Pictures key={x.key} title={used.length > 1 ? x.styleNo : undefined} value={x.pictures || {}} onChange={(v) => onPictures(x.key, v)} />)}</div>
      <div className="oe-tabs"><Tabs value={now} onChange={setView} items={tabs} /><Button type="button" size="sm" onClick={onEdit}>Edit</Button></div>
      {now === 'pos' ? <Pos styles={used} /> : now === 'sizes' ? <Sizes styles={used} /> : <SheetTable view={now} styles={sheets} />}
    </section>
  );
}

function Pos({ styles }: { styles: StyleForm[] }) {
  const l = styles.flatMap((s) => s.pos.map((p) => ({ s, p, m: p.more || {}, sheet: p.more?.metadata?.sheet || {} })));
  const places = (d: { destination: string }[]) => { const n = [...new Set(d.map((x) => x.destination))]; return n.length > 1 ? `${n.length} places` : n.join(', '); };
  return <Sheet rows={l.length} cols={[styles.length > 1 && ['Style', (i) => l[i].s.styleNo], styles.length > 1 && ['Item', (i) => l[i].s.item], ['PO / market', (i) => <b>{l[i].p.poNumber}</b>], ['Pcs', (i) => fmtNum(N(l[i].p.qty)), fmtNum(styles.reduce((n, s) => n + poTotal(s.pos), 0))], ['CCD', (i) => fmtDate(l[i].p.ccd)], ['Cancel date', (i) => fmtDate(l[i].m.cancelDate)],
    ['Destination', (i) => l[i].p.destination], ['Goes to', (i) => (l[i].m.deliveries?.length ? places(l[i].m.deliveries) : '')], ['FOB, $', (i) => { const v = poPrice(l[i].s, l[i].p); return v ? v.toFixed(2) : ''; }],
    ['Warehouse', (i) => fmtDate(l[i].sheet.warehouseDate)], ['In store', (i) => fmtDate(l[i].sheet.inStoreDate)], ['Transport', (i) => l[i].sheet.transport], ['Order type', (i) => l[i].sheet.orderType]]} />;
}

/** One table per style, because each has its own sizes. A PO is named once, at its first colour. */
function Sizes({ styles }: { styles: StyleForm[] }) {
  const [by, setBy] = useState<'all' | 'po'>('all'), split = styles.some((s) => s.perPo && s.pos.length > 1);
  return <>
    {split && <div className="oe-tabs"><Tabs value={by} onChange={setBy} items={[['all', 'Whole style'], ['po', 'By PO']]} /></div>}
    {styles.map((s) => {
      const pos = by === 'po' && s.perPo && s.pos.length > 1, groups = pos ? s.pos.map((p) => ({ po: p.poNumber, cells: p.cells })) : [{ po: '', cells: s.cells }];
      const sizes = [...new Set(groups.flatMap((g) => g.cells.sizes.filter((z, i) => g.cells.rows.some((r) => N(r.qty[i])))))], rows = groups.flatMap((g) => g.cells.rows.filter((r) => rowTotal(r)).map((r, i) => ({ ...r, po: i ? '' : g.po, first: !i, of: (z: string) => N(r.qty[g.cells.sizes.indexOf(z)]) })));
      return <section key={s.key} className="oe-part">
        <h3 className="fb-h">{s.styleNo} <small>{[s.item, `${fmtNum(poTotal(s.pos))} pcs`].filter(Boolean).join(' · ')}</small></h3>
        {!rows.length ? <p>No colour and size</p> : <PageSheet className="oe-sheet"><table>
          <thead><tr>{pos && <th>PO</th>}<th>Colour</th><th>Code</th>{sizes.map((z) => <th key={z}>{z}</th>)}<th>Total</th></tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} className={pos && r.first && i ? 'next' : undefined}>{pos && <td><b>{r.po}</b></td>}<td>{r.color}</td><td>{r.code}</td>{sizes.map((z) => <td key={z}>{r.of(z) ? fmtNum(r.of(z)) : ''}</td>)}<td><b>{fmtNum(rowTotal(r))}</b></td></tr>)}</tbody>
          <tfoot><tr><td>Total</td>{pos && <td />}<td />{sizes.map((z) => <td key={z}>{fmtNum(rows.reduce((n, r) => n + r.of(z), 0))}</td>)}<td>{fmtNum(groups.reduce((n, g) => n + cellTotal(g.cells), 0))}</td></tr></tfoot>
        </table></PageSheet>}
      </section>;
    })}
  </>;
}
