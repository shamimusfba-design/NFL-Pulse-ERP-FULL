'use client';
import { Printer } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { AGREED, extraPct, plus } from '../../lib/extra-cut';
import { fmtDate, fmtNum } from '../../lib/format';
import { byDate, colourPcs, Cut, cutOf, CutStyle, ShipPart, shipParts } from '../../lib/ship-cut';
import { PAPERS, PrintFacts, PrintSheet, PrintView } from '../print/PrintView';
import { Button } from '../ui';
import './merch.css';

/**
 * Colour and size for one shipment, to be cut first. The POs of the nearest date are ticked; any other date or PO can be taken.
 * Used in the review of a PO file and in the job panel of a saved job.
 */
export default function ShipCut({ styles }: { styles: CutStyle[] }) {
  const list = useMemo(() => styles.map((s) => ({ s, parts: shipParts(s) })), [styles]), dates = useMemo(() => byDate(list.flatMap((x) => x.parts.map((p) => ({ ...p, key: `${x.s.key}/${p.key}` })))), [list]);
  const [chosen, setChosen] = useState<Set<string> | null>(null), [print, setPrint] = useState(false), [work, setWork] = useState<Record<string, { aop?: boolean; fabricWash?: boolean; garmentWash?: boolean }>>({}), on = chosen || new Set(dates[0]?.parts.map((p) => p.key)), of = (key: string) => list.find((x) => key.startsWith(`${x.s.key}/`))!.s;
  const tick = (keys: string[], add: boolean) => { const next = new Set(on); keys.forEach((k) => (add ? next.add(k) : next.delete(k))); setChosen(next); };
  const cuts = list.map(({ s, parts }) => ({ s, parts: parts.filter((p) => on.has(`${s.key}/${p.key}`)) })).filter((x) => x.parts.length).map((x) => ({ ...x, cut: cutOf(x.parts) })), many = styles.length > 1;
  const workOf = (s: CutStyle) => ({ aop: s.aop, ...work[s.key] }), extraOf = (s: CutStyle) => { const pcs = colourPcs(s), w = workOf(s); return (color: string) => extraPct({ qty: pcs.get(color.trim().toLowerCase()) || 0, print: s.print || '', ...w }); };
  if (!dates.length) return <p className="oe-none">No PO yet</p>;
  return (
    <div className="sc">
      <div data-no-export="true" className="oe-plain oe-sheet"><table>
        <thead><tr><th aria-label="Take" /><th>Shipment date</th>{many && <><th>Job no.</th><th>Style no.</th></>}<th>PO no.</th><th>Pcs</th></tr></thead>
        <tbody>{dates.map((d) => { const keys = d.parts.map((p) => p.key), all = keys.every((k) => on.has(k)); return <React.Fragment key={d.ccd}>
          <tr className="sc-day"><td><input type="checkbox" aria-label={`All of ${fmtDate(d.ccd) || 'no date'}`} checked={all} ref={(el) => { if (el) el.indeterminate = !all && keys.some((k) => on.has(k)); }} onChange={() => tick(keys, !all)} /></td><td><b>{fmtDate(d.ccd) || 'No date'}</b></td>{many && <><td /><td /></>}<td>{keys.length} {keys.length === 1 ? 'PO' : 'POs'}</td><td><b>{fmtNum(d.qty)}</b></td></tr>
          {d.parts.map((p) => <tr key={p.key}><td><input type="checkbox" aria-label={`PO ${p.poNumber}`} checked={on.has(p.key)} onChange={(e) => tick([p.key], e.target.checked)} /></td><td />{many && <><td>{of(p.key).jobNo}</td><td>{of(p.key).styleNo}</td></>}<td>{p.poNumber}</td><td>{fmtNum(p.qty)}</td></tr>)}
        </React.Fragment>; })}</tbody>
      </table></div>
      <div className="sc-cut">
        <div className="oe-tabs"><h3 className="fb-h">Colour and size <small>{fmtNum(cuts.reduce((n, c) => n + c.parts.reduce((a, p) => a + p.qty, 0), 0))} pcs</small></h3><Button type="button" size="sm" variant="primary" disabled={!cuts.some((c) => c.cut.total)} onClick={() => setPrint(true)}><Printer size={15} aria-hidden />Print</Button></div>
        {cuts.map(({ s, parts, cut }) => <section key={s.key} className="oe-part">{many && <h3 className="fb-h">{s.jobNo} · {s.styleNo} <small>{s.item}</small></h3>}<div className="sc-work">{s.set && <b>Top {fmtNum(cut.total)} pcs, bottom {fmtNum(cut.total)} pcs</b>}<span>{s.print ? (s.print === 'None' ? 'No print' : s.print) : AGREED ? 'Print not given, counted as no print' : ''}</span>{AGREED && ([['aop', 'AOP'], ['fabricWash', 'Fabric wash'], ['garmentWash', 'Garment wash']] as const).map(([k, name]) => <label key={k}><input type="checkbox" checked={!!workOf(s)[k]} onChange={(e) => setWork({ ...work, [s.key]: { ...work[s.key], [k]: e.target.checked } })} /> {name}</label>)}</div><CutTable cut={cut} extra={extraOf(s)} />{cut.missing.length > 0 && <p className="mj-warn">No colour and size: PO {cut.missing.join(', ')}, {fmtNum(parts.filter((p) => cut.missing.includes(p.poNumber)).reduce((n, p) => n + p.qty, 0))} pcs are not in this table</p>}</section>)}
        {!cuts.length && <p className="oe-none">Tick a date or a PO</p>}
      </div>
      {print && <PrintView title="Shipment breakdown for cutting" papers={[PAPERS.A4, PAPERS.A4L]} remember="ship-cut" onClose={() => setPrint(false)}>{() => cuts.filter((c) => c.cut.total).map(({ s, parts, cut }) => <Paper key={s.key} s={s} parts={parts} cut={cut} extra={extraOf(s)} />)}</PrintView>}
    </div>
  );
}
type Lines = { extra: (color: string) => { cut: number; input: number } };
/** Three lines for a colour: what is ordered, what is cut, what goes to sewing. */
function CutTable({ cut: c, extra }: { cut: Cut } & Lines) {
  if (!c.total) return null;
  const of = (qty: number[], pct: number) => { const l = qty.map((q) => plus(q, pct)); return { l, total: l.reduce((a, b) => a + b, 0) }; };
  const rows = c.rows.map((r) => { const e = extra(r.color); return { r, e, cut: of(r.qty, e.cut), input: of(r.qty, e.input) }; }), add = (pick: (x: (typeof rows)[number]) => number[]) => c.sizes.map((_, i) => rows.reduce((n, x) => n + pick(x)[i], 0)), sums: [string, number[]][] = [['Order', c.totals], ['To cut', add((x) => x.cut.l)], ['To input', add((x) => x.input.l)]], shown = AGREED ? 3 : 1;
  return <div data-no-export="true" className="oe-plain oe-sheet sc-table"><table>
    <thead><tr><th>Colour</th>{AGREED && <th aria-label="Line" />}{c.sizes.map((z) => <th key={z}>{z}</th>)}<th>Total</th></tr></thead>
    {rows.map(({ r, e, cut, input }) => <tbody key={r.color}>{([['Order', r.qty, r.total, 0], ['To cut', cut.l, cut.total, e.cut], ['To input', input.l, input.total, e.input]] as [string, number[], number, number][]).slice(0, shown).map(([name, l, total, pct], k) => <tr key={name} className={k === 1 ? 'is-cut' : k ? undefined : 'next'}>{!k && <td rowSpan={shown}><b>{r.color}</b>{r.code && <small>{r.code}</small>}</td>}{AGREED && <td>{name}{pct ? <small> +{pct}%</small> : ''}</td>}{l.map((q, i) => <td key={i}>{q ? fmtNum(q) : ''}</td>)}<td><b>{fmtNum(total)}</b></td></tr>)}</tbody>)}
    <tfoot>{sums.slice(0, shown).map(([name, l], k) => <tr key={name}>{!k && <td rowSpan={shown}>Total</td>}{AGREED && <td>{name}</td>}{l.map((q, i) => <td key={i}>{fmtNum(q)}</td>)}<td>{fmtNum(l.reduce((a, b) => a + b, 0))}</td></tr>)}</tfoot>
  </table></div>;
}
function Paper({ s, parts, cut, extra }: { s: CutStyle; parts: ShipPart[]; cut: Cut } & Lines) {
  const days = byDate(parts), all = cut.rows.reduce((n, r) => n + r.qty.reduce((a, q) => a + plus(q, extra(r.color).cut), 0), 0);
  return <PrintSheet title="Shipment breakdown for cutting" no={s.jobNo}>
    <div className="sc-paper">{s.picture && <img src={s.picture} alt="" />}{s.bottom && <img src={s.bottom} alt="" />}<PrintFacts items={[['Job no.', <b key="j">{s.jobNo}</b>], ['Buyer', s.buyer], ['Style no.', s.styleNo], ['Item', s.item], ['Shipment date', <b key="d">{days.map((d) => fmtDate(d.ccd) || 'No date').join(', ')}</b>], ['Order pcs', fmtNum(cut.total)], ...(AGREED ? [['To cut, pcs', <b key="c">{fmtNum(all)}</b>] as [string, React.ReactNode]] : []), ['Print', s.print], ...(s.set ? [['Set', `Top ${fmtNum(cut.total)} pcs, bottom ${fmtNum(cut.total)} pcs`] as [string, string]] : []), ['PO no.', parts.map((p) => `${p.poNumber} (${fmtNum(p.qty)})`).join(', ')]]} /></div>
    <CutTable cut={cut} extra={extra} />
    {cut.missing.length > 0 && <p>Not in this table, no colour and size: PO {cut.missing.join(', ')}</p>}
  </PrintSheet>;
}
