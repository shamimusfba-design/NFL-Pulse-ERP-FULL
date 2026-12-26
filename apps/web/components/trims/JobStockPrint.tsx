'use client';
import React from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { inStockQty, inHouseState, itemPlace, personName, type StoreData, type TrimsItem, type TrimsJob } from '../../lib/trims-store';
import { lastUpdate, movesOf } from '../../lib/trims-lots';
import { partsOf } from '../../lib/trims-name';
import { PAPERS, PrintFacts, PrintSheet, PrintSigns, PrintView } from '../print/PrintView';
import { showQty } from './BinCard';
import { Balance, STATE } from './shared';

const stateOf = (it: TrimsItem) => (it.totalOrderQty <= 0 && it.receivedQty <= 0 ? 'Quantity missing' : it.receivedQty <= 0 ? 'Not received' : it.receivedQty < it.totalOrderQty ? 'Partial' : 'Received');

/** Present stock of one job: what came, what did not and what is in the store. */
export default function JobStockPrint({ job, data, onClose }: { job: TrimsJob; data: StoreData; onClose: () => void }) {
  const moves = job.items.map((it) => movesOf(data.movements, job, it));
  // Only a receipt entered here has a real date; the workbook gives the date of its form.
  const last = moves.map((list) => list.filter((m) => m.type === 'RECEIVE').map((m) => m.day).sort().at(-1) ?? '');
  const dated = last.some(Boolean);
  const count = (state: string) => fmtNum(job.items.filter((it) => stateOf(it) === state).length);
  return (
    <PrintView title={`Present stock · Job ${job.jobNo}`} papers={[PAPERS.A4, PAPERS.A4L, PAPERS.A5]} remember="job-stock" onClose={onClose}>
      {() => (
        <PrintSheet title="Trims & accessories present stock" updated={lastUpdate(job.items, moves.flat())}>
          <PrintFacts items={[
            ['Buyer', job.buyer], ['Job', job.jobNo], ['Style', job.styleNo], ['Order pcs', fmtNum(job.orderQty)],
            ['Merchandiser', personName(job.merchandiser)], ['Ship date', job.shipmentDate && fmtDate(job.shipmentDate)], ['Line', job.sewingLine], ['Trims', STATE[inHouseState(job)].label],
            ['Items', fmtNum(job.items.length)], ['Received', count('Received')], ['Partial', count('Partial')], ['Not received', count('Not received')],
          ]} />
          <table data-no-export="true">
            <thead><tr><th className="n">SL</th><th style={{ minWidth: '24mm' }}>Item</th><th>Colour</th><th>Measure</th><th>Unit</th><th className="n">Required</th><th className="n">Received</th>{dated && <th>Last received</th>}<th className="n">Delivered</th><th className="n">Stock</th><th className="n">Balance</th><th>Status</th><th>Rack / shelf</th></tr></thead>
            <tbody>
              {job.items.map((it, i) => (
                <tr key={it.id}>
                  <td className="n">{i + 1}</td><td className="wrap">{partsOf(it).name}</td><td className="wrap">{partsOf(it).colour}</td><td className="wrap">{partsOf(it).measure}</td><td>{it.unit}</td><td className="n">{it.totalOrderQty > 0 && showQty(it.totalOrderQty)}</td><td className="n">{showQty(it.receivedQty)}</td>
                  {dated && <td className="nw">{last[i] && fmtDate(last[i])}</td>}
                  <td className="n">{showQty(it.deliveredQty)}</td><td className="n"><b>{showQty(inStockQty(it))}</b></td><td className="n">{it.totalOrderQty > 0 && <Balance item={it} />}</td>
                  <td>{stateOf(it)}{it.qualityStatus === 'FAIL' && `, inspection fail${it.failRemarks ? `: ${it.failRemarks}` : ''}`}</td><td>{it.locationConfirmed && itemPlace(it)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <PrintSigns names={['Store keeper', 'Store manager', 'Merchandiser']} />
        </PrintSheet>
      )}
    </PrintView>
  );
}
