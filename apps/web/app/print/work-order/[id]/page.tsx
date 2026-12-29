'use client';
import React, { useEffect, useState } from 'react';
import PrintHead from '../../../../components/print/PrintHead';
import '../../../../components/print/paper.css';
import '../../../../components/work-orders/work-orders.css';
import { api } from '../../../../lib/api';
import { displayJobNo, jobWithBuyer } from '../../../../lib/display';
import { fmtDate, fmtNum } from '../../../../lib/format';
import useAddress from '../../../../lib/useAddress';
import { ADDRESS, amountOf, inWords, Kind, KIND, Line, orderQty, PAYMENTS, Sheet, totals, unitOf } from '../../../../lib/work-sheet';

type Row = { no: string; kind: Kind; status: string; revision: number; updatedAt: string; createdByName: string | null; issuedByName: string | null; sheet: Sheet };
const MONEY = { USD: '$', BDT: 'Tk' }, money = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 }), num = (v: number) => (v ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '');
/** Equal cells below each other are one cell, as on the factory's own sheet. 0 = belongs to the cell above. */
const spans = (keys: string[]) => keys.map((k, i) => { if (i && keys[i - 1] === k) return 0; let n = 1; while (keys[i + n] === k) n++; return n; });

/** The sheet that goes to the supplier, in the layout of the factory's own work order sheets. */
export default function WorkOrderPrint() {
  const [id] = useAddress(1), [r, setR] = useState<Row | null>(null), [error, setError] = useState(''), [prices, setPrices] = useState(true);
  useEffect(() => { if (id) api(`/work-orders/${id}`).then(setR).catch((e) => setError(e.message)); }, [id]);
  if (!r) return <div className="print-loading">{error || 'Loading document…'}</div>;
  const { kind, sheet: s } = r, k = KIND[kind], uniq = (l: string[]) => [...new Set(l.filter(Boolean))].join(', '), many = s.jobs.length > 1, pos = s.jobs.flatMap((j) => j.pos.filter((p) => p.po)), ship = s.jobs.flatMap((j) => j.pos.map((p) => p.ship)).filter(Boolean).sort()[0];
  const jobName = (l: Line) => { const j = s.jobs.find((x) => x.styleId === l.styleId); return uniq(s.jobs.map((x) => x.buyer)).includes(', ') ? jobWithBuyer(l.job, j?.buyer) : displayJobNo(l.job); }, perJob = kind === 'DYEING' || kind === 'KNITTING', cols = k.columns.filter(([c]) => (c === 'item' || c === 'colour' || c === 'qty' || c === 'order' || c === 'finish' ? true : c === 'extra' || c === 'rolls' ? s.lines.some((l) => l[c]) : s.lines.some((l) => l[c])));
  const groups = perJob ? s.jobs.map((j) => s.lines.filter((l) => l.styleId === j.styleId)).filter((l) => l.length) : [s.lines], all = totals(kind, s), per = kind === 'PRINTING' || kind === 'EMBROIDERY' ? (s.per === 'dz' ? '/dz' : '/pc') : kind === 'TRIMS' ? '' : '/kg';
  const cell = (c: string, l: Line) => c === 'order' ? num(orderQty(kind, l)) : c === 'unit' ? unitOf(kind, l) : c === 'qty' || c === 'extra' || c === 'rolls' || c === 'finish' ? num(l[c]) : (l as any)[c];
  const sum = (c: string, t: typeof all) => (c === 'qty' ? (t.qty === null ? '' : num(t.qty)) : c === 'order' ? (t.order === null ? '' : num(t.order)) : c === 'finish' ? num(t.finish) : c === 'rolls' ? num(t.rolls) : '');
  const labels = cols.findIndex(([c]) => ['qty', 'unit', 'extra', 'order', 'rolls'].includes(c)), totalRow = (name: string, t: typeof all) => <tr className="wo-total"><td colSpan={1 + (many && !perJob ? 1 : 0) + labels}>{name}</td>{cols.slice(labels).map(([c]) => <td key={c} className="n">{sum(c, t)}</td>)}{prices && <><td /><td className="n">{money(t.amount)}</td></>}<td /></tr>;
  const head: [string, React.ReactNode][] = [['Date of issue', fmtDate(s.issueDate)], ['Delivery closing date', fmtDate(s.closeDate)], ['Buyer', uniq(s.jobs.map((j) => j.buyer))], ['Job no.', uniq(s.jobs.map((j) => displayJobNo(j.job)))], ['Style / ref.', uniq(s.jobs.map((j) => j.style))], ['Garment description', s.item || uniq(s.jobs.map((j) => j.name))], ['Collection', uniq(s.jobs.map((j) => j.collection))], ['Order qty', `${fmtNum(s.jobs.reduce((a, j) => a + j.qty, 0))} pcs`], ['Ship date', fmtDate(ship)]];
  let sl = 0;
  return (
    <main className={`print-page wo-paper${k.wide ? ' is-wide' : ''}`}>
      <style>{`@page{size:A4 ${k.wide ? 'landscape' : 'portrait'};margin:${k.wide ? '7mm 9mm 11mm' : '9mm 9mm 12mm'}}`}</style>
      <div className="print-toolbar no-print"><button aria-pressed={!prices} onClick={() => setPrices(!prices)}>{prices ? 'Hide prices' : 'Show prices'}</button><button onClick={() => window.print()}>Print</button><button onClick={() => window.close()}>Close</button></div>
      <PrintHead title={k.title} no={`${r.no}${r.revision ? ` Rev ${r.revision}` : ''}`} updated={r.updatedAt} address={`Factory: ${ADDRESS}`} />
      {r.status !== 'ISSUED' && <p className="wo-draft">{r.status === 'DRAFT' ? 'DRAFT, not issued' : 'CANCELLED'}</p>}
      <dl className="wo-head">{head.filter(([, v]) => v).map(([n, v]) => <div key={n}><dt>{n}</dt><dd>{v}</dd></div>)}<div><dt>Mode of payment</dt><dd className="wo-pay">{[...PAYMENTS, ...(s.payment && !PAYMENTS.includes(s.payment) ? [s.payment] : [])].map((p) => <span key={p}><i>{p === s.payment ? '✓' : ''}</i>{p}</span>)}</dd></div></dl>
      <div className="wo-two"><div><b>{k.signs[0][1]}</b><strong>{s.supplier}</strong><span>{s.address}</span>{s.contact && <span>Attn: {s.contact}</span>}</div><div><b>Delivery address</b><span>{s.delivery}</span></div></div>
      {!perJob && pos.length > 0 && pos.length <= 60 && <div className="wo-pos">{pos.map((p, i) => <span key={i}><b>{p.po}</b><em>{fmtNum(p.qty)} pcs</em><em>{fmtDate(p.ship)}</em></span>)}</div>}
      {groups.map((lines, g) => { const jobSpan = spans(lines.map(jobName)), first = spans(lines.map((l) => `${l.styleId}|${cell(cols[0][0], l)}`)), j = s.jobs.find((x) => x.styleId === lines[0].styleId); return (
        <table className="print-table" key={g}>
          <thead>{perJob && j && <tr><th colSpan={cols.length + (prices ? 4 : 2)} className="wo-job">Job {displayJobNo(j.job)} · Style {j.style}{j.name ? ` · ${j.name}` : ''}</th></tr>}<tr><th>SL</th>{many && !perJob && <th>Job</th>}{cols.map(([c, n]) => <th key={c} className={['qty', 'extra', 'order', 'rolls', 'finish'].includes(c) ? 'n' : undefined}>{n}</th>)}{prices && <><th className="n">Unit price {MONEY[s.currency]}{per}</th><th className="n">Amount {MONEY[s.currency]}</th></>}<th>Remarks</th></tr></thead>
          <tbody>{lines.map((l, i) => <tr key={i}><td>{++sl}</td>{many && !perJob && jobSpan[i] > 0 && <td rowSpan={jobSpan[i]}>{jobName(l)}</td>}{cols.map(([c], x) => x === 0 ? first[i] > 0 && <td key={c} rowSpan={first[i]}>{cell(c, l)}</td> : <td key={c} className={['qty', 'extra', 'order', 'rolls', 'finish'].includes(c) ? 'n' : undefined}>{cell(c, l)}</td>)}{prices && <><td className="n">{l.price ? money(l.price) : ''}</td><td className="n">{l.price ? money(amountOf(kind, l, s.per)) : ''}</td></>}<td>{l.remarks}</td></tr>)}</tbody>
          <tfoot>{totalRow(groups.length > 1 ? 'Sub total' : 'Total', totals(kind, { lines, per: s.per }))}{groups.length > 1 && g === groups.length - 1 && totalRow('Grand total', all)}</tfoot>
        </table>); })}
      {prices && all.amount > 0 && <p className="wo-words">In words: {inWords(all.amount, s.currency)}</p>}
      {s.notes && <section className="wo-text"><h2>Special instructions</h2><p>{s.notes}</p></section>}
      {s.terms.length > 0 && <section className="wo-text"><h2>Terms & conditions</h2><ol>{s.terms.map((t, i) => <li key={i}>{t}</li>)}</ol></section>}
      <footer className="wo-signs">{k.signs.map(([what, who], i) => <div key={what}><b>{i === 1 ? r.createdByName : ''}</b><span>{what}</span><em>{i === 0 ? s.supplier : who}</em></div>)}</footer>
    </main>
  );
}
