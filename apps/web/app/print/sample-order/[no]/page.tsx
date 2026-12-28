'use client';
import React, { useEffect, useState } from 'react';
import PrintHead from '../../../../components/print/PrintHead';
import '../../../../components/print/paper.css';
import '../../../../components/work-orders/work-orders.css';
import { api } from '../../../../lib/api';
import { fmtDate, fmtNum } from '../../../../lib/format';
import useAddress from '../../../../lib/useAddress';
import { ADDRESS } from '../../../../lib/work-sheet';
import type { Details } from '../../../../../api/src/samples/work-order.rules';
import './paper.css';

type Sheet = { id: string; sheetNo: string; buyer: string; brand: string; merchandiser: string | null; styleNo: string; styleName: string | null; kind: string; round: number; coll: string | null; received: string | null; due: string | null; status: string; details: Details | null; fabric: string[][] | null; instructions: string | null; tna: Record<string, { s?: string; e?: string } | undefined> | null; image: string | null; colours: { color: string; code: string | null; printName: string | null; size: string | null; qty: number }[] };
const SECTIONS = ['Knitting', 'Dyeing', 'AOP', 'Cutting', 'Print', 'Embroidery', 'Sewing'], uniq = (l: (string | null | undefined)[]) => [...new Set(l.filter(Boolean))].join(', '), num = (v?: string) => Number(String(v || '').replace(/[^\d.]/g, '')) || 0;

/** The factory's "Sample Fabric & Sample Garment Order Sheet": every style of a work order on one paper, signed by hand. */
export default function SampleOrderPrint() {
  const [no] = useAddress(1), [d, setD] = useState<{ no: string; sheets: Sheet[] } | null>(null), [error, setError] = useState('');
  useEffect(() => { if (no && no !== '_') api(`/merch/sample-tracking/work-order?no=${encodeURIComponent(no)}`).then(setD).catch((e) => setError(e.message)); }, [no]);
  if (!d) return <div className="print-loading">{error || 'Loading document…'}</div>;
  const l = d.sheets, pcs = l.reduce((n, s) => n + s.colours.reduce((t, c) => t + c.qty, 0), 0), kg = l.reduce((n, s) => n + (s.fabric || []).filter((f) => (f[7] || 'kg') === 'kg').reduce((t, f) => t + (num(f[3]) || num(f[2])), 0), 0), tnas = l.filter((s) => s.tna), many = l.length > 1 && l.some((s) => s.details?.buyerOrderNo), same = new Set(l.map((s) => JSON.stringify(s.tna))).size === 1, days = same ? tnas.slice(0, 1) : tnas;
  const head: [string, React.ReactNode][] = [['Date of issue', fmtDate(l[0].received)], ['Buyer', uniq(l.map((s) => s.buyer))], ['Sub-brand', uniq(l.map((s) => s.brand))], ['Sample type', uniq(l.map((s) => `${s.kind}${s.round > 1 ? ` ${s.round}` : ''}`))], ['Collection', uniq(l.map((s) => s.coll))], ['Season', uniq(l.map((s) => s.details?.season))], ...(many ? [] : [['S.O. received', uniq(l.map((s) => fmtDate(s.details?.orderReceived)))], ['Buyer sample order no.', uniq(l.map((s) => s.details?.buyerOrderNo))]] as [string, React.ReactNode][]), ['Merchandiser', uniq(l.map((s) => s.merchandiser))]];
  return (
    <main className="print-page wo-paper is-wide so-paper">
      <style>{'@page{size:A4 landscape;margin:7mm 9mm 11mm}'}</style>
      <div className="print-toolbar no-print"><button onClick={() => window.print()}>Print</button><button onClick={() => window.close()}>Close</button></div>
      <PrintHead title="Sample Fabric & Sample Garment Order Sheet" no={d.no} address={`Factory: ${ADDRESS}`} />
      <dl className="wo-head">{head.filter(([, v]) => v).map(([n, v]) => <div key={n}><dt>{n}</dt><dd>{v}</dd></div>)}</dl>
      {many && <table className="print-table so-orders"><thead><tr><th>S.O. received</th><th>Buyer sample order no.</th><th>Style</th><th className="n">Qty in pcs</th></tr></thead><tbody>{l.map((s) => <tr key={s.id}><td>{fmtDate(s.details?.orderReceived)}</td><td>{s.details?.buyerOrderNo}</td><td>{s.styleNo}</td><td className="n">{fmtNum(s.colours.reduce((t, c) => t + c.qty, 0))}</td></tr>)}</tbody></table>}
      <table className="print-table so-styles">
        <colgroup>{[2.5, 10, 6.5, 7, 13, 4, 4, 10, 4, 8, 6, 5, 6.5].map((w, i) => <col key={i} style={{ width: `${w}%` }} />)}<col /></colgroup>
        <thead><tr><th>SL</th><th>Style</th><th>Picture</th><th>Garment</th><th>Colour</th><th>Size</th><th className="n">Pcs</th><th>Fabric</th><th>GSM</th><th>Composition</th><th>Finish</th><th className="n">Qty</th><th>Expected delivery</th><th>Remarks</th></tr></thead>
        {l.map((s, i) => { const f = s.fabric || [], n = Math.max(1, s.colours.length, f.length), x = s.details || {}; return <tbody key={s.id}>{Array.from({ length: n }, (_, r) => { const c = s.colours[r], b = f[r], one = (v: React.ReactNode) => r === 0 && <td rowSpan={n}>{v}</td>; return <tr key={r}>
          {one(i + 1)}{one(<><b>{s.styleNo}</b>{s.styleName && <><br />{s.styleName}</>}{x.bodyType && <><br />Body type: {x.bodyType}</>}</>)}{one(s.image && <img src={s.image} alt="" />)}{one(uniq([x.item, x.finish, x.place]))}
          <td>{c && uniq([c.color, c.code, c.printName])}</td><td>{c?.size}</td><td className="n">{c && fmtNum(c.qty)}</td>
          <td>{b && uniq([b[0], b[1]])}</td><td>{b?.[4]}</td><td>{b?.[5]}</td><td>{b?.[6]}</td><td className="n">{b && (b[3] || b[2]) ? `${b[3] || b[2]} ${b[7] || 'kg'}` : ''}</td>{one(fmtDate(s.due))}{one(s.instructions)}</tr>; })}</tbody>; })}
        <tfoot><tr className="wo-total"><td colSpan={6}>Total</td><td className="n">{fmtNum(pcs)}</td><td colSpan={4} /><td className="n">{kg ? `${fmtNum(kg, 1)} kg` : ''}</td><td colSpan={2} /></tr></tfoot>
      </table>
      <p className="so-words"><b>Specific instructions:</b> Fabric quality should be as per buyer quality requirement.{l.filter((s) => s.details?.trims).map((s) => <React.Fragment key={s.id}><br /><b>Trims{l.length > 1 ? `, ${s.styleNo}` : ''}:</b> {s.details!.trims}</React.Fragment>)}</p>
      <table className="print-table so-tna"><thead><tr><th>Sample T&A</th>{SECTIONS.map((k) => <th key={k} colSpan={2}>{k}</th>)}</tr><tr><th>{same ? '' : 'Style'}</th>{SECTIONS.map((k) => <React.Fragment key={k}><th>Start</th><th>End</th></React.Fragment>)}</tr></thead>
        <tbody>{(days.length ? days : [null]).map((s, i) => <tr key={i}><td>{!s ? 'By Planning' : same ? 'All styles' : s.styleNo}</td>{SECTIONS.map((k) => <React.Fragment key={k}><td>{fmtDate(s?.tna?.[k]?.s)}</td><td>{fmtDate(s?.tna?.[k]?.e)}</td></React.Fragment>)}</tr>)}</tbody></table>
      <footer className="wo-signs">{([['Prepared by', 'Merchandiser'], ['Checked by', 'Team Leader'], ['Authorised by', 'DGM (IE&P)'], ['Received by', 'Knitting'], ['Received by', 'Dyeing'], ['Received by', 'Sample Room']]).map(([what, who]) => <div key={who}><b /><span>{what}</span><em>{who}</em></div>)}</footer>
    </main>
  );
}
