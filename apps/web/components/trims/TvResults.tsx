'use client';

import { useMemo, useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { partsOf } from '../../lib/trims-name';
import { inHouseState, inStockQty, isSuggested, itemPlace, type InHouseState, type TrimsItem, type TrimsJob } from '../../lib/trims-store';

export const STATES: Record<InHouseState, { label: string; tone: string }> = {
  IN_HOUSE: { label: 'In-house', tone: 'is-done' },
  PARTIAL: { label: 'Partial in-house', tone: 'is-mid' },
  NOT_RECEIVED: { label: 'Not in-house', tone: 'is-due' },
};

/** One item with its quantities, all in the item's own unit. */
export function ItemLine({ item, showPlace = false }: { item: TrimsItem; showPlace?: boolean }) {
  const stock = inStockQty(item), part = partsOf(item);
  return (
    <div className="tv-item">
      <div>
        <span>{part.name}{(part.colour || part.measure) && <small>{part.colour && <i>{part.colour}</i>}{part.measure && <i>{part.measure}</i>}</small>}</span>
        {item.qualityStatus === 'FAIL' && <b className="is-due">Fail</b>}
        {showPlace && (isSuggested(item) ? <b className="is-suggested">Suggested {itemPlace(item)}</b> : <b className={stock > 0 && item.rackNo ? 'is-place' : ''}>{itemPlace(item) || 'No place'}</b>)}
      </div>
      <dl>
        <div><dt>Required</dt><dd>{item.totalOrderQty > 0 ? fmtNum(item.totalOrderQty) : '-'}</dd></div>
        <div><dt>Received</dt><dd>{fmtNum(item.receivedQty)}</dd></div>
        <div><dt>Stock</dt><dd className={stock > 0 ? 'is-done' : ''}>{fmtNum(stock)}</dd></div>
        <div><dt>Delivered</dt><dd>{fmtNum(item.deliveredQty)}</dd></div>
        <div><dt>Balance</dt><dd className={item.balanceQty > 0 ? 'is-due' : ''}>{item.totalOrderQty > 0 ? fmtNum(item.balanceQty) : '-'}</dd></div>
        <div><dt>Unit</dt><dd>{item.unit}</dd></div>
      </dl>
    </div>
  );
}

/** A buyer can have thousands of items: drawing them all at once would slow the TV down. */
const PAGE = 40;

/** The jobs and items a filter or search has found: goods in stock first, then by shipment date. */
export default function TvResults({ jobs, onJob }: { jobs: TrimsJob[]; onJob: (jobNo: string) => void }) {
  const rows = useMemo(() => jobs
    .map((job) => ({ job, stocked: job.items.some((it) => inStockQty(it) > 0) }))
    .sort((a, b) => Number(b.stocked) - Number(a.stocked) || (a.job.shipmentDate || '9').localeCompare(b.job.shipmentDate || '9') || a.job.jobNo.localeCompare(b.job.jobNo)), [jobs]);
  // A new result starts from its first page again.
  const [more, setMore] = useState({ jobs, count: PAGE });
  const count = more.jobs === jobs ? more.count : PAGE;
  const items = jobs.reduce((n, j) => n + j.items.length, 0);
  return (
    <>
      <h3>{fmtNum(jobs.length)} {jobs.length === 1 ? 'job' : 'jobs'} · {fmtNum(items)} {items === 1 ? 'item' : 'items'}</h3>
      <div className="tv-list">
        {rows.length === 0 && <p className="tv-none">Nothing found</p>}
        {rows.slice(0, count).map(({ job }) => {
          const state = STATES[inHouseState(job)];
          return (
            <article key={job.id} className="tv-result">
              <button type="button" onClick={() => onJob(job.jobNo)}><span>{job.buyer}</span><strong>{job.jobNo}</strong><b className={state.tone}>{state.label}</b></button>
              <p>{[job.styleNo, job.orderQty > 0 && `${fmtNum(job.orderQty)} pcs`, job.shipmentDate && `Ship ${fmtDate(job.shipmentDate)}`, job.merchandiser].filter(Boolean).join(' · ')}</p>
              {job.items.map((it) => <ItemLine key={it.id} item={it} showPlace />)}
            </article>
          );
        })}
        {rows.length > count && <button type="button" className="tv-more" onClick={() => setMore({ jobs, count: count + PAGE })}>{fmtNum(rows.length - count)} more jobs</button>}
      </div>
    </>
  );
}
