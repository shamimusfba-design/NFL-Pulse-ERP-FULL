'use client';
import React, { useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { Known, Plan } from '../../lib/job-plan';
import { cellTotal, hasPrint, poPrice, poTotal, rowTotal, setPerPo, StyleForm, toRows, withPrint } from '../../lib/order-entry';
import { jobHead, colourTotals, notInFile, placeRows, sheetStyles } from '../../lib/po-review';
import { N, Pick, Tabs } from '../fabric/kit';
import { PageSheet } from '../ui/PageSheet';
import { Badge, Button } from '../ui';
import { CutStyle, isAop } from '../../lib/ship-cut';
import { jobPictures, unitOf } from '../../lib/pictures';
import Pictures from './Pictures';
import { Sheet, SheetTable, sheetViews } from './PoSheet';
import ShipCut from './ShipCut';

type View = 'order' | 'sizes' | 'ship' | 'measures' | 'notes';
type Job = { jobNo: string; styles: StyleForm[] };
const TABS: [View, string][] = [['order', 'Order'], ['sizes', 'Colour and size'], ['ship', 'Shipment'], ['measures', 'Measurements'], ['notes', 'Buyer notes']];
const range = (a: string, b: string) => (a === b ? fmtDate(a) : `${fmtDate(a)} to ${fmtDate(b)}`);
/** A PO of OVS is a market, not a number. */
const poHead = (styles: StyleForm[]) => (styles.every((s) => s.pos.every((p) => p.more?.referenceType === 'MARKET')) ? 'Market' : 'PO no.');

/** What the factory already knows of this style, and what is wrong with its job number. */
export function JobNote({ plan, known: k }: { plan: Plan; known?: Known | null }) {
  if (plan.problem) return <p className="oe-note mj-bad">{plan.problem}</p>;
  if (!k) return null;
  if (k.alike.length) return <p className="oe-note mj-warn">{k.alike.length === 1 ? k.alike[0] : `${k.alike[0]} to ${k.alike[k.alike.length - 1]}`} {k.alike.length === 1 ? 'has' : 'together have'} exactly these pcs. Is it the same order?</p>;
  return <p className="oe-note">Made before. Last: {k.last.jobNo}, {fmtNum(k.last.qty)} pcs{k.last.ccd ? `, ${fmtDate(k.last.ccd)}` : ''}</p>;
}

/** The order as the buyer's file gives it, to be looked over before it is saved. First every job with its POs and colours, then from left to right the details. */
export default function OrderReview({ jobs, plan, known, jobBox, brandBox, buyers, files, wrong, onEdit, onStyle }: { jobs: Job[]; plan: Map<string, Plan>; known: Record<string, Known | null>; jobBox: (s: StyleForm) => React.ReactNode; /** the sub-brand whose quota the job takes */ brandBox: (l: StyleForm[]) => React.ReactNode; buyers: [string, string][]; files: string[]; /** what is still missing or does not add up */ wrong: string[]; onEdit: () => void; onStyle: (key: string, x: Partial<StyleForm>) => void }) {
  const [view, setView] = useState<View>('order'), used = jobs.flatMap((j) => j.styles), sheets = sheetStyles(used), none = notInFile(used);
  return (
    <section className="oe-review" aria-label="Order from the file">
      <div className="oe-tabs"><Tabs value={view} onChange={setView} items={TABS.filter(([v]) => v !== 'measures' || sheetViews(sheets).some(([x]) => x === 'measures'))} /><Badge tone={wrong.length ? 'balance' : 'done'}>{wrong.length ? `${wrong.length} to correct` : 'Quantities agree'}</Badge><Button type="button" size="sm" onClick={onEdit}>Edit</Button></div>
      {view === 'order' ? jobs.map((j) => <JobCard key={j.styles[0].key} job={j} plan={plan} known={known} jobBox={jobBox} brandBox={brandBox} buyers={buyers} onStyle={onStyle} />)
        : view === 'sizes' ? <Sizes styles={used} />
        : view === 'ship' ? <><ShipCut styles={cutStyles(jobs, buyers)} /><Part title="POs"><Ship styles={used} /></Part>{placeRows(sheets).length > 0 && <Part title="Destinations and boxes"><SheetTable view="places" styles={sheets} /></Part>}</>
        : view === 'measures' ? <SheetTable view="measures" styles={sheets} />
        : <><Lots styles={used} known={known} />{sheetViews(sheets).some(([v]) => v === 'facts') && <Part title="Buyer sheet"><SheetTable view="facts" styles={sheets} /></Part>}<p className="oe-none"><b>PO file</b> {files.join(' · ')}</p>{none.length > 0 && <p className="oe-none"><b>Not in the file</b> {none.join(' · ')}</p>}</>}
    </section>
  );
}
const Part = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="oe-part"><h3 className="fb-h">{title}</h3>{children}</section>;

const cutStyles = (jobs: Job[], buyers: [string, string][]): CutStyle[] => jobs.flatMap((j) => { const pic = jobPictures(j.styles); return j.styles.map((s) => ({ key: s.key, jobNo: j.jobNo, buyer: buyers.find(([id]) => id === s.buyerId)?.[1] || '', styleNo: s.styleNo, item: s.item, picture: pic.front, ...(pic.set ? { set: unitOf(j.styles) === 'sets', bottom: pic.bottom } : {}), print: s.print, aop: isAop(s.more?.metadata?.sheet, s.item), rows: toRows(s.cells), pos: s.pos.map((p) => ({ key: p.key, poNumber: p.poNumber, qty: N(p.qty), ccd: p.ccd, rows: s.perPo ? toRows(p.cells) : [], deliveries: p.more?.fileQty === N(p.qty) ? p.more?.deliveries : undefined })) })); });

/** Only if there is a print, an embroidery or lace. The type of print is Planning's, the time depends on it (owner, 26 December 2026). */
export function PrintTicks({ style: s, onStyle }: { style: StyleForm; onStyle: (key: string, x: Partial<StyleForm>) => void }) {
  return <span className="oe-has">{(['Print', 'Embroidery'] as const).map((k) => <label key={k}><input type="checkbox" aria-label={`${k} on ${s.styleNo || 'the style'}`} checked={hasPrint(s.print, k)} onChange={(e) => onStyle(s.key, { print: withPrint(s.print, k, e.target.checked) })} /> {k}</label>)}<label><input type="checkbox" aria-label={`Lace on ${s.styleNo || 'the style'}`} checked={!!s.lace} onChange={(e) => onStyle(s.key, { lace: e.target.checked })} /> Lace</label></span>;
}
/** One job: the item with its picture, fabric and trims on the left; the pcs of each colour, then of each PO, on the right. */
function JobCard({ job, plan, known, jobBox, brandBox, buyers, onStyle }: { job: Job; plan: Map<string, Plan>; known: Record<string, Known | null>; jobBox: (s: StyleForm) => React.ReactNode; /** the sub-brand whose quota the job takes */ brandBox: (l: StyleForm[]) => React.ReactNode; buyers: [string, string][]; onStyle: (key: string, x: Partial<StyleForm>) => void }) {
  const { styles } = job, h = jobHead(styles), pics = jobPictures(styles), /** a PO of a set counts sets, as a pyjama set of OVS does */ unit = unitOf(styles) === 'sets' ? 'Sets' : 'Pcs', many = styles.length > 1, buyer = buyers.find(([id]) => id === styles[0].buyerId)?.[1], colours = colourTotals(styles), code = colours.some((c) => c.code), sheets = sheetStyles(styles), has = sheetViews(sheets).filter(([v]) => v === 'fabric' || v === 'trims'), pos = styles.flatMap((s) => s.pos.map((p, k) => ({ s, p, first: !k })));
  return (
    <section className="oe-card" aria-label={`Job ${job.jobNo}`}>
      <header className="oe-sum">
        <span><small>Job no.</small><b className="oe-no">{job.jobNo || '—'}</b></span>
        <span><small>Buyer</small>{buyer ? <b>{buyer}</b> : <Pick aria-label="Buyer" value="" empty="Select" options={buyers} onText={(buyerId) => styles.forEach((s) => onStyle(s.key, { buyerId }))} />}</span>
        <span><small>Total</small><b>{fmtNum(h.qty)} {unit.toLowerCase()}</b></span>{h.first && <span><small>Shipment</small><b>{range(h.first, h.last)}</b></span>}{h.value > 0 && <span><small>Value</small><b>${fmtNum(Math.round(h.value))}</b></span>}
      </header>
      {brandBox(styles)}
      <div className="oe-cols">
        <div className="oe-part">
          <div className="oe-item1"><Pictures value={pics} styles={styles} onChange={(pictures) => onStyle(styles[0].key, { pictures })} /><div className="oe-ones">
          {styles.map((s) => { const more = s.more?.metadata?.sheet || {}, price = [...new Set(s.pos.map((p) => poPrice(s, p)).filter(Boolean))];
            const facts: [string, React.ReactNode][] = [['Job no.', jobBox(s)], ['Style no.', <b key="s">{s.styleNo}</b>], ['Item', s.item], ['Type', [more.category, more.gender].filter(Boolean).join(', ')], ['Season', s.more?.season], [unit, many ? fmtNum(poTotal(s.pos)) : ''], ['Has', <PrintTicks key="p" style={s} onStyle={onStyle} />], ['FOB', price.length ? price.map((v) => `$${v.toFixed(2)}`).join(', ') : '']];
            return <div key={s.key} className="oe-one"><dl className="oe-facts">{facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><JobNote plan={plan.get(s.key)!} known={known[s.key]} /></div>; })}</div></div>
          {has.map(([v, title]) => <Part key={v} title={title}><SheetTable view={v} styles={sheets} /></Part>)}
        </div>
        <div className="oe-part">
          {colours.length > 0 && <Part title="Pcs by colour"><div data-no-export="true" className="oe-plain oe-sheet"><table>
            <thead><tr>{many && <th>Style no.</th>}<th>Colour</th>{code && <th>Colour code</th>}{unit === 'Sets' ? <><th>Top, pcs</th><th>Bottom, pcs</th></> : <th>{unit}</th>}</tr></thead>
            <tbody>{colours.map((c, i) => <tr key={i} className={many && i && c.styleNo !== colours[i - 1].styleNo ? 'next' : undefined}>{many && <td>{c.styleNo !== colours[i - 1]?.styleNo && <b>{c.styleNo}</b>}</td>}<td className="oe-item">{c.color}</td>{code && <td>{c.code}</td>}<td>{fmtNum(c.qty)}</td>{unit === 'Sets' && <td>{fmtNum(c.qty)}</td>}</tr>)}</tbody>
            <tfoot><tr><td>Total</td>{many && <td />}{code && <td />}{unit === 'Sets' && <td>{fmtNum(colours.reduce((n, c) => n + c.qty, 0))}</td>}<td>{fmtNum(colours.reduce((n, c) => n + c.qty, 0))}</td></tr></tfoot>
          </table></div></Part>}
          <Part title={`${unit} by ${poHead(styles) === 'Market' ? 'market' : 'PO'}`}><div data-no-export="true" className="oe-plain oe-sheet"><table>
            <thead><tr>{many && <th>Style no.</th>}<th>{poHead(styles)}</th><th>{unit}</th><th>Shipment date</th></tr></thead>
            <tbody>{pos.map(({ s, p, first }, i) => <tr key={p.key} className={many && first && i ? 'next' : undefined}>{many && <td>{first && <b>{s.styleNo}</b>}</td>}<td>{p.poNumber}</td><td>{fmtNum(N(p.qty))}</td><td>{fmtDate(p.ccd)}</td></tr>)}</tbody>
            <tfoot><tr><td>Total</td>{many && <td />}<td>{fmtNum(h.qty)}</td><td /></tr></tfoot>
          </table></div></Part>
        </div>
      </div>
    </section>
  );
}

function Ship({ styles }: { styles: StyleForm[] }) {
  const l = styles.flatMap((s) => s.pos.map((p) => ({ s, p, m: p.more || {}, sheet: p.more?.metadata?.sheet || {} })));
  return <Sheet rows={l.length} cols={[['Style no.', (i) => l[i].s.styleNo], [poHead(styles), (i) => <b>{l[i].p.poNumber}</b>], ['Pcs', (i) => fmtNum(N(l[i].p.qty)), fmtNum(styles.reduce((n, s) => n + poTotal(s.pos), 0))], ['Shipment date', (i) => fmtDate(l[i].p.ccd)], ['Cancel date', (i) => fmtDate(l[i].m.cancelDate)], ['Destination', (i) => l[i].p.destination],
    ['Warehouse', (i) => fmtDate(l[i].sheet.warehouseDate)], ['In store', (i) => fmtDate(l[i].sheet.inStoreDate)], ['Transport', (i) => l[i].sheet.transport], ['Order type', (i) => l[i].sheet.orderType]]} />;
}
/** The earlier lots of the same style. */
function Lots({ styles, known }: { styles: StyleForm[]; known: Record<string, Known | null> }) {
  const l = styles.flatMap((s) => (known[s.key]?.lots || []).map((x) => ({ ...x, styleNo: s.styleNo }))); if (!l.length) return null;
  return <Part title="Made before"><Sheet rows={l.length} cols={[['Style no.', (i) => l[i].styleNo], ['Job no.', (i) => <b>{l[i].jobNo}</b>], ['Pcs', (i) => fmtNum(l[i].qty)], ['Shipment date', (i) => fmtDate(l[i].ccd)]]} /></Part>;
}

/** One table per style, because each has its own sizes. A PO is named once, at its first colour. */
function Sizes({ styles }: { styles: StyleForm[] }) {
  const [by, setBy] = useState<'all' | 'po'>('all'), split = styles.some((s) => s.perPo && s.pos.length > 1);
  return <>
    {split && <div className="oe-tabs"><Tabs value={by} onChange={setBy} items={[['all', 'Whole style'], ['po', 'By PO']]} /></div>}
    {styles.map((s) => {
      const pos = by === 'po' && s.perPo && s.pos.length > 1, groups = pos ? s.pos.map((p) => ({ po: p.poNumber, cells: p.cells })) : [{ po: '', cells: s.perPo ? setPerPo(s, false).cells : s.cells }];
      const sizes = [...new Set(groups.flatMap((g) => g.cells.sizes.filter((z, i) => g.cells.rows.some((r) => N(r.qty[i])))))], rows = groups.flatMap((g) => g.cells.rows.filter((r) => rowTotal(r)).map((r, i) => ({ ...r, po: i ? '' : g.po, first: !i, of: (z: string) => N(r.qty[g.cells.sizes.indexOf(z)]) })));
      return <section key={s.key} className="oe-part">
        <h3 className="fb-h">Style no. {s.styleNo} <small>{[s.item, `${fmtNum(poTotal(s.pos))} pcs`].filter(Boolean).join(' · ')}</small></h3>
        {!rows.length ? <p>No colour and size</p> : <PageSheet className="oe-sheet"><table>
          <thead><tr>{pos && <th>PO no.</th>}<th>Colour</th><th>Colour code</th>{sizes.map((z) => <th key={z}>{z}</th>)}<th>Total</th></tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} className={pos && r.first && i ? 'next' : undefined}>{pos && <td><b>{r.po}</b></td>}<td>{r.color}</td><td>{r.code}</td>{sizes.map((z) => <td key={z}>{r.of(z) ? fmtNum(r.of(z)) : ''}</td>)}<td><b>{fmtNum(rowTotal(r))}</b></td></tr>)}</tbody>
          <tfoot><tr><td>Total</td>{pos && <td />}<td />{sizes.map((z) => <td key={z}>{fmtNum(rows.reduce((n, r) => n + r.of(z), 0))}</td>)}<td>{fmtNum(groups.reduce((n, g) => n + cellTotal(g.cells), 0))}</td></tr></tfoot>
        </table></PageSheet>}
      </section>;
    })}
  </>;
}
