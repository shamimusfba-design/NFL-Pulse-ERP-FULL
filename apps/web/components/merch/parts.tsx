'use client';
import React, { useMemo, useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { cutJobs, merchPool, MerchRow, Need, NEED, needs, NEEDS } from '../../lib/merch';
import { isFiltered, NO_FILTER, QualityFilter, startFilter } from '../../lib/quality';
import { StatusMap } from '../fabric/kit';
import { Button } from '../ui';
import { FilterBar, Selects } from '../yarnknit/shared';

export const jobText = (r: { jobNo: string; buyer: string }) => displayJobNo(r.jobNo, r.buyer);
export const TRIMS: StatusMap = { NONE: ['No list', null], SENT_BACK: ['Sent back', 'red'], NOT_RECEIVED: ['Not in-house', 'red'], DRAFT: ['Draft', null], TO_ORDER: ['To order', 'amber'], ORDERING: ['Part ordered', 'amber'], ORDERED: ['Ordered', 'blue'], PARTLY_RECEIVED: ['Partial in-house', 'amber'], ALL_RECEIVED: ['In-house', 'green'] };

/** The filters of the merchandising screens: search, shipment week, merchandiser, buyer, stage and what a job still needs. */
export function useMerchFilter(rows: MerchRow[], today: string) {
  const [filter, set] = useState<QualityFilter>(startFilter), [need, setNeed] = useState<Need | ''>('');
  const setFilter = (f: QualityFilter) => { set(f); if (f === NO_FILTER) setNeed(''); };
  const part = useMemo(() => (need ? rows.filter((r) => needs(r, need, today)) : rows), [rows, need, today]), shown = useMemo(() => cutJobs(part, filter), [part, filter]), pool = useMemo(() => merchPool(part), [part]);
  const has = useMemo(() => { const l = cutJobs(rows, filter); return NEEDS.filter((n) => n === need || l.some((r) => needs(r, n, today))); }, [rows, filter, need, today]);
  const selects = <><Selects pool={pool} filter={filter} setFilter={setFilter} extra={[['line', 'Stage', 'All stages']]} /><select aria-label="What is missing" className={`fl-input ${need ? 'is-on' : ''}`} value={need} onChange={(e) => setNeed(e.target.value as Need | '')}><option value="">Everything</option>{has.map((n) => <option key={n} value={n}>{NEED[n]}</option>)}</select></>;
  const on = isFiltered(filter) || !!need;
  return { filter, setFilter, need, setNeed, shown, selects, on, bar: <FilterBar filter={filter} setFilter={setFilter} hint="Job, style, PO or buyer" after={need && !isFiltered(filter) ? <Button size="sm" variant="quiet" onClick={() => setNeed('')}>Clear</Button> : null}>{selects}</FilterBar> };
}
