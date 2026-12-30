'use client';
import React from 'react';
import { buyerName } from '../../lib/buyer';
import { demoMode } from '../../lib/demo-mode';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { BlockLine, GOODS, GoodsJob, GoodsPo, numbersText, poName, sum } from '../../lib/goods';
import { statusText } from '../fabric/kit';
import { PAPERS, PrintFacts, PrintSheet, PrintSigns, PrintView, type Paper } from '../print/PrintView';

export type GoodsPrint = { kind: 'location'; jobs: GoodsJob[] } | { kind: 'bin'; lines: { block: string; line: BlockLine }[] };
/** Made-up figures say so on paper too. */
const mark = () => (demoMode() === 'on' ? 'Demo' : undefined);
const last = (l: GoodsPo[]) => l.map((p) => p.updated).filter(Boolean).sort().pop() || undefined, one = (l: (string | null)[]) => [...new Set(l.filter(Boolean))].join(', ');
const LOCATION_PAPERS = [PAPERS.A4, PAPERS.A4L, PAPERS.A5], BIN_PAPERS = [PAPERS.S50, PAPERS.S75, PAPERS.S150, PAPERS.A6, PAPERS.A5, PAPERS.A4];

/** Where the cartons of a job stand, block by block: the paper that goes along to load the cargo. */
function Location({ job }: { job: GoodsJob }) {
  const { head, hits } = job, rows = hits.flatMap((po) => po.places.map((x) => ({ po, x }))).sort((a, b) => a.x.block.localeCompare(b.x.block, undefined, { numeric: true }) || a.po.no.localeCompare(b.po.no) || a.x.from - b.x.from), blocks = [...new Set(rows.map((r) => r.x.block))], waits = sum(hits, (p) => p.toPut);
  const total = (l: typeof rows) => <><td className="n">{fmtNum(sum(l, (r) => r.x.cartons))}</td><td className="n">{fmtNum(sum(l, (r) => r.x.pcs))}</td></>;
  return (
    <PrintSheet title="Location sheet" no={mark()} updated={last(hits)}>
      <PrintFacts items={[['Buyer', buyerName(head.buyer)], ['Job', displayJobNo(head.jobNo)], ['Style', head.styleNo], ['Item', head.item], ['Ship date', one(hits.map((p) => fmtDate(p.ccd)))], ['Purchase orders', fmtNum(hits.length)], ['Cartons', fmtNum(sum(rows, (r) => r.x.cartons))], ['Pcs', fmtNum(sum(rows, (r) => r.x.pcs))]]} />
      <table data-no-export="true" className="gd-loc">
        <thead><tr><th>Block</th><th>PO</th><th>Destination</th><th>Carton no.</th><th className="n">Cartons</th><th className="n">Pcs</th><th>Status</th><th>Loaded</th></tr></thead>
        {blocks.map((b) => { const l = rows.filter((r) => r.x.block === b); return <tbody key={b}>
          {l.map((r) => <tr key={`${r.po.id}|${r.x.from}`}><td><b>{b}</b></td><td className="nw">{poName(r.po)}</td><td>{r.po.destination}</td><td className="nw">{numbersText([r.x])}</td><td className="n">{fmtNum(r.x.cartons)}</td><td className="n">{fmtNum(r.x.pcs)}</td><td>{statusText(GOODS, r.po.state)}</td><td><i className="gd-tick" /></td></tr>)}
          {blocks.length > 1 && <tr className="gd-sub"><td colSpan={4}>Block {b}</td>{total(l)}<td colSpan={2} /></tr>}
        </tbody>; })}
        <tfoot><tr><th colSpan={4}>{rows.length ? 'Total' : 'No cartons in the warehouse'}</th>{total(rows)}<th colSpan={2}>{waits > 0 && `${fmtNum(waits)} pcs not put away`}</th></tr></tfoot>
      </table>
      <PrintSigns names={['Warehouse', 'Loaded by', 'Checked by']} />
    </PrintSheet>
  );
}
/** One card for the cartons of one order in one block. */
function Bin({ block, line: { po, places, cartons, pcs }, paper }: { block: string; line: BlockLine; paper: Paper }) {
  return (
    <PrintSheet title="Bin card" no={mark()} updated={po.updated || undefined}>
      <div className="gd-bin"><b>{block}</b><div><strong>{poName(po)}</strong><span>{fmtNum(pcs)} pcs · {fmtNum(cartons)} {cartons === 1 ? 'carton' : 'cartons'}</span></div></div>
      <PrintFacts items={[['Buyer', buyerName(po.buyer)], ['Job', displayJobNo(po.jobNo)], ['Style', po.styleNo], ['Carton no.', numbersText(places)], ...(paper.key === 'S50' ? [] : [['Item', po.item], ['Ship date', fmtDate(po.ccd)], ['Destination', po.destination], ['PO pcs', fmtNum(po.qty)]] as [string, React.ReactNode][])]} />
      {!paper.sticker && <PrintSigns names={['Warehouse', 'Checked by']} />}
    </PrintSheet>
  );
}
export default function GoodsPrints({ print, onClose }: { print: GoodsPrint; onClose: () => void }) {
  if (print.kind === 'location') return <PrintView title={print.jobs.length === 1 ? 'Location sheet' : `${print.jobs.length} location sheets`} papers={LOCATION_PAPERS} remember="goods-location" onClose={onClose}>{() => print.jobs.map((j) => <Location key={j.styleId} job={j} />)}</PrintView>;
  return <PrintView title={print.lines.length === 1 ? 'Bin card' : `${print.lines.length} bin cards`} papers={BIN_PAPERS} remember="goods-bin" onClose={onClose}>{(paper) => print.lines.map(({ block, line }) => <Bin key={`${line.po.id}|${block}`} block={block} line={line} paper={paper} />)}</PrintView>;
}
