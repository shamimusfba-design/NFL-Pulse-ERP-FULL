'use client';
import React from 'react';
import { fmtNum } from '../../lib/format';
import { sameItem } from '../../lib/trims-loans';
import { partsOf } from '../../lib/trims-name';
import { inStockQty, type TrimsItem, type TrimsJob } from '../../lib/trims-store';
import { JobPicker } from './shared';

/** Where goods go: a job, and there one of its items in the same unit or a new one. The same goods are found by themselves. */
export interface Target { job: TrimsJob; itemId: string }

export default function ItemTarget({ jobs, item, target, onChange, many = false }: { /** several items: each goes to the same goods of that job */ many?: boolean; jobs: TrimsJob[]; item: TrimsItem; target: Target | null; onChange: (t: Target | null) => void }) {
  const text = (it: TrimsItem) => { const p = partsOf(it); return `${[p.name, p.colour, p.measure].filter(Boolean).join(' · ')}: required ${fmtNum(it.totalOrderQty)}, stock ${fmtNum(inStockQty(it))}`; };
  return (
    <>
      <div className="ts-field"><span>To job</span>{target ? <button type="button" className="ts-chip-x" onClick={() => onChange(null)}>{target.job.jobNo} · {target.job.buyer} ✕</button> : <JobPicker jobs={jobs} onPick={(job) => onChange({ job, itemId: sameItem(job, item)?.id ?? '' })} />}</div>
      {target && !many && <label className="ts-field"><span>Item in job {target.job.jobNo}</span>
        <select value={target.itemId} onChange={(e) => onChange({ ...target, itemId: e.target.value })}>
          <option value="">New item</option>
          {target.job.items.filter((it) => it.unit === item.unit).map((it) => <option key={it.id} value={it.id}>{text(it)}</option>)}
        </select>
      </label>}
    </>
  );
}
