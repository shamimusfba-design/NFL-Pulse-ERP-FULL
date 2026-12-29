'use client';
import React from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { inStockQty, itemPlace, personName, type StoreData, type TrimsItem, type TrimsJob } from '../../lib/trims-store';
import { OPENING, lastUpdate, ledgerOf, lotName, lotsOf, movesOf, type LedgerLine } from '../../lib/trims-lots';
import { partsOf } from '../../lib/trims-name';
import { PAPERS, PrintFacts, PrintSheet, PrintSigns, PrintView, savedPaper, type Paper } from '../print/PrintView';
import { moveLabel } from './HistoryView';

export interface GoodsRef { jobId: string; itemId: string }

export const showQty = (v: number) => fmtNum(v, Number.isInteger(v) ? 0 : 2);
const label = (l: LedgerLine) => (l.type === OPENING ? 'Opening stock' : moveLabel({ type: l.type, qty: l.inQty - l.outQty }).label);
/** Empty lines for the pen: rows that fill the first page. */
const ROWS: Record<string, number> = { A4: 24, A5: 12, A6: 5 };
/** A sticker holds the last entries only. */
const LAST: Record<string, number> = { S150: 18, S75: 6, S50: 1 };
/** A place the system only suggested is left open, to be written by hand. */
const placeOf = (it: TrimsItem) => (it.locationConfirmed ? itemPlace(it) : '');

function Card({ job, item, data, paper }: { job: TrimsJob; item: TrimsItem; data: StoreData; paper: Paper }) {
  const moves = movesOf(data.movements, job, item);
  const all = ledgerOf(item, moves);
  const lots = lotsOf(item, moves), lotOf = new Map(lots.length > 1 ? lots.map((l) => [l.id, ` · ${lotName(l.no)}`]) : []);
  const lines = paper.sticker ? all.slice(all.length - Math.min(all.length, LAST[paper.key])) : all;
  const stock = `${showQty(inStockQty(item))} ${item.unit}`;
  const small = paper.key === 'S75' || paper.key === 'S50';
  const { name, colour, measure } = partsOf(item);
  return (
    <PrintSheet title="Bin card" updated={lastUpdate([item], moves)}>
      {small
        ? <PrintFacts items={[
            ['Buyer', job.buyer], ['Job', job.jobNo], ['Rack / shelf', placeOf(item)], ['Stock', stock],
            ['Item', <b key="i">{name}</b>], ['Colour', colour], ['Measurement', measure], ['Required', `${showQty(item.totalOrderQty)} ${item.unit}`],
          ]} />
        : <PrintFacts items={[
            ['Buyer', job.buyer], ['Job', job.jobNo], ['Style', job.styleNo], ['Rack / shelf', placeOf(item)],
            ['Item', name], ['Colour', colour], ['Measurement', measure], ['Unit', item.unit],
            ['Required', showQty(item.totalOrderQty)], ['Received', showQty(item.receivedQty)], ['Delivered', showQty(item.deliveredQty)], ['Stock', showQty(inStockQty(item))],
            ['Supplier', item.supplierName], ['Merchandiser', personName(job.merchandiser)], ['Order pcs', fmtNum(job.orderQty)], ['Ship date', job.shipmentDate && fmtDate(job.shipmentDate)],
          ]} />}
      <table data-no-export="true">
        <thead><tr><th>Date</th><th>Entry</th>{!small && <th>Challan / gate pass</th>}<th className="n">Received</th><th className="n">Issued</th><th className="n">Balance</th>{!paper.sticker && <th>Remarks</th>}</tr></thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id}>
              <td className="nw">{l.day && fmtDate(l.day)}</td><td>{label(l)}{lotOf.get(l.id)}{l.party && ` · ${l.party}`}</td>{!small && <td className="wrap">{l.ref}</td>}
              <td className="n">{l.inQty > 0 && showQty(l.inQty)}</td><td className="n">{l.outQty > 0 && showQty(l.outQty)}</td><td className="n">{showQty(l.balance)}</td>{!paper.sticker && <td className="wrap">{l.note}</td>}
            </tr>
          ))}
          {Array.from({ length: Math.max(0, (ROWS[paper.key] ?? 0) - lines.length) }, (_, i) => <tr key={`blank-${i}`} className="is-blank">{Array.from({ length: 7 }, (__, c) => <td key={c} />)}</tr>)}
        </tbody>
      </table>
      {!paper.sticker && <PrintSigns names={['Store keeper', 'Store manager']} />}
    </PrintSheet>
  );
}

export const BIN_PAPERS = [PAPERS.A4, PAPERS.A5, PAPERS.A6, PAPERS.S150, PAPERS.S75, PAPERS.S50];
export const savedBinPaper = (key?: string) => savedPaper(BIN_PAPERS, 'bin-card', key);

/** Bin cards of the chosen goods, one card per item. With `now` the print window opens at once on the saved paper. */
export default function BinCards({ goods, data, now, onClose }: { goods: GoodsRef[]; data: StoreData; now?: boolean; onClose: () => void }) {
  const cards = goods.flatMap(({ jobId, itemId }) => {
    const job = data.jobs.find((j) => j.id === jobId), item = job?.items.find((it) => it.id === itemId);
    return job && item ? [{ job, item }] : [];
  });
  return (
    <PrintView title={cards.length === 1 ? 'Bin card' : `${cards.length} bin cards`} papers={BIN_PAPERS} remember="bin-card" now={now} onClose={onClose}>
      {(paper) => cards.map(({ job, item }) => <Card key={`${job.id}|${item.id}`} job={job} item={item} data={data} paper={paper} />)}
    </PrintView>
  );
}
