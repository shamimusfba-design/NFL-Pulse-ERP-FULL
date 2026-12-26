'use client';
import React, { useEffect, useState } from 'react';
import PrintHead from '../../../../components/print/PrintHead';
import '../../../../components/print/paper.css';
import '../../../../components/merch/checklist.css';
import { headOf } from '../../../../components/merch/checklist-head';
import { api } from '../../../../lib/api';
import { CHECKS, garmentsFor, garmentsOf, requiredOf, toLine } from '../../../../lib/checklist';
import { fmtDate, fmtNum } from '../../../../lib/format';
import useAddress from '../../../../lib/useAddress';

/** The checklist of one job on paper, in the order of the factory's own "Accessories & Others Check List". */
export default function ChecklistPrint() {
  const [styleId] = useAddress(1), [d, setD] = useState<any>(null), [error, setError] = useState('');
  useEffect(() => { if (styleId) api(`/merch/bulk/jobs/${styleId}`).then((x) => { if (!x?.style) throw new Error('The ERP server is not connected'); setD(x); }).catch((e) => setError(e.message)); }, [styleId]);
  if (!d) return <div className="print-loading">{error || 'Loading document…'}</div>;
  const h = headOf(d), g = garmentsOf(d.style), lines = (d.style.trimsChecklist?.lines ?? []).map(toLine), num = (v: number) => (v ? fmtNum(v) : '');
  return (
    <main className="print-page bom-paper">
      <style>{'@page{size:A4 landscape;margin:8mm 9mm 10mm}'}</style>
      <div className="print-toolbar no-print"><button onClick={() => window.print()}>Print</button><button onClick={() => window.close()}>Close</button></div>
      <PrintHead title="Accessories & Others Check List" no={h.job} updated={d.style.trimsChecklist?.updatedAt} />
      {d.style.trimsChecklist?.status !== 'READY' && <p className="bom-draft">DRAFT</p>}
      <dl className="bom-facts">{([['Buyer', h.buyer], ['Job no.', h.job], ['Style no.', h.style], ['Style name', h.styleName], ['Garment', h.garment], ['PO no.', h.po], ['Fabric', h.fabric], ['Print / emb', h.print], ['Order qty', `${fmtNum(g.qty)} pcs`], ['Ship date', h.ship]] as [string, string][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {lines.length ? <table className="print-table">
        <thead><tr>{['SL', 'Item', 'Colour', 'Measurement', 'Order qty, pcs', 'Per pc', 'Extra %', 'Required', 'Unit', 'Supplier', 'Booking date', 'Received', 'Balance', 'Remarks'].map((x) => <th key={x}>{x}</th>)}</tr></thead>
        <tbody>{lines.map((l: ReturnType<typeof toLine>, i: number) => { const each = Number(l.perPc) || 0; return <tr key={l.id || i}><td>{i + 1}</td><td className="t">{l.name}{l.imported && <b className="bom-import">IMPORT</b>}</td><td className="t">{l.colour}</td><td>{l.size}</td><td>{each ? num(garmentsFor(l, g)) : ''}</td><td>{each || ''}</td><td>{each ? Number(l.wastePct) : ''}</td><td><b>{num(requiredOf(l, g))}</b></td><td>{l.unit}</td><td className="t">{l.supplier}</td><td>{fmtDate(l.orderedAt)}</td><td>{num(l.receivedQty || 0)}</td><td /><td className="t">{l.spec}</td></tr>; })}</tbody>
      </table> : <div className="print-warning">This job has no checklist yet.</div>}
      <div className="bom-checks">{CHECKS.map((c) => <div key={c}><span>{c}</span><i /></div>)}</div>
      <footer className="print-footer"><div>Prepared by: {h.merchandiser || '____________________'}</div><div>Checked by (DGM / Manager S&M): ____________________</div><div>Production Manager: ____________________</div></footer>
    </main>
  );
}
