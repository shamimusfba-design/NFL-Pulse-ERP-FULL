import React from 'react';
import { label } from '../../lib/labels';
import { nowDetail, nowTone, nowWords, type Now } from '../../lib/job-status';
import { FilterSelect } from '../ui';
import type { GridColumn } from '../ui';
import './now.css';

type Made = Partial<Record<string, number>>;
/** Every step that is running, side by side. The mouse shows how far each one is; `full` writes it out. */
export function NowStatus({ job, made = {}, full }: { job: Now; made?: Made; full?: boolean }) {
  return <span className="now">{job.now.map((w) => { const more = nowDetail(w, job.orderQty, made); return <i key={w} className={`now-${nowTone(w) || 'none'}`} title={more}>{full ? more.replace(w, label(w)) : label(w)}</i>; })}</span>;
}
export const nowText = (r: Now) => r.now.map(label).join(' + ');
export const nowColumn = <T extends Now>(made: (r: T) => Made): GridColumn<T> => ({ key: 'now', header: 'Present Status', width: 230, value: nowText, render: (r) => <NowStatus job={r} made={made(r)} /> });
export function NowFilter({ rows, value, onPick }: { rows: Now[]; value: string; onPick: (v: string) => void }) {
  return <FilterSelect aria-label="Present status" value={value} onChange={(e) => onPick(e.target.value)}><option value="">All present status</option>{[...new Set([...nowWords(rows), value])].filter(Boolean).map((w) => <option key={w} value={w}>{label(w)}</option>)}</FilterSelect>;
}
