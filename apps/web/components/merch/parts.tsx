'use client';
import { useScreenState } from '../../lib/screens';
import { useRouter } from 'next/navigation';
import React, { useEffect, useMemo, useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { cutJobs, merchPool, MerchRow, Need, NEED, needs, NEEDS } from '../../lib/merch';
import { isFiltered, NO_FILTER, QualityFilter, startFilter } from '../../lib/quality';
import { StatusMap } from '../fabric/kit';
import { Button, FilterSelect } from '../ui';
import { NowFilter } from '../planning/NowStatus';
import { FilterBar, Selects } from '../yarnknit/shared';

/** Two views of one page, each with its own address: [key, label, address]. */
export function ViewSwitch({ value, items }: { value: string; items: [string, string, string][] }) {
  const router = useRouter();
  return <div className="fl-seg" role="group" aria-label="View">{items.map(([k, label, href]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => value !== k && router.push(href)}>{label}</button>)}</div>;
}
export const JOB_VIEWS: [string, string, string][] = [['tracking', 'Tracking', '/modules/order-tracking'], ['list', 'Job list', '/modules/order-tracking?view=list']];
const TEAM_KEY = 'nfl_merch_team';
/** The views of Order Tracking. Team is there for a team leader, the head, the management and the admin: the server says so with the tracking list, and the answer is kept for the other views. */
export function JobViews({ value, team }: { value: string; team?: boolean }) {
  const [has, setHas] = useState(false);
  useEffect(() => { if (team !== undefined) sessionStorage.setItem(TEAM_KEY, team ? '1' : ''); setHas(team ?? sessionStorage.getItem(TEAM_KEY) === '1'); }, [team]);
  return <ViewSwitch value={value} items={has ? [...JOB_VIEWS, ['team', 'Team', '/modules/order-tracking?view=team']] : JOB_VIEWS} />;
}
export const SAMPLE_VIEWS: [string, string, string][] = [['dashboard', 'Dashboard', '/merchandising-sample'], ['styles', 'Styles', '/merchandising-sample?view=styles'], ['tracking', 'Tracking', '/merchandising-sample?view=tracking']];

export const jobText = (r: { jobNo: string; buyer: string }) => displayJobNo(r.jobNo);
export const TRIMS: StatusMap = { NONE: ['No list', null], SENT_BACK: ['Returned', 'red'], WITH_PLANNING: ['With Planning', 'blue'], NOT_RECEIVED: ['Not in-house', 'red'], DRAFT: ['Draft', null], TO_ORDER: ['To order', 'amber'], ORDERING: ['Part ordered', 'amber'], ORDERED: ['Ordered', 'blue'], PARTLY_RECEIVED: ['Partial in-house', 'amber'], ALL_RECEIVED: ['In-house', 'green'] };

/** The filters of the merchandising screens: search, shipment week, merchandiser, buyer, stage and what a job still needs. */
export function useMerchFilter(all: MerchRow[], today: string, /** the list filters by the present status, the board by the stage of the papers */ byNow = false) {
  const [now, setNow] = useScreenState('parts.useMerchFilter.now', ''), rows = useMemo(() => (now ? all.filter((r) => r.now.includes(now)) : all), [all, now]), [filter, set] = useState<QualityFilter>(startFilter), [need, setNeed] = useState<Need | ''>('');
  const setFilter = (f: QualityFilter) => { set(f); if (f === NO_FILTER) { setNeed(''); setNow(''); } };
  const part = useMemo(() => (need ? rows.filter((r) => needs(r, need, today)) : rows), [rows, need, today]), shown = useMemo(() => cutJobs(part, filter), [part, filter]), pool = useMemo(() => merchPool(part), [part]);
  const has = useMemo(() => { const l = cutJobs(rows, filter); return NEEDS.filter((n) => n === need || l.some((r) => needs(r, n, today))); }, [rows, filter, need, today]);
  const selects = <><Selects ta={{ step: '' }} pool={pool} filter={filter} setFilter={setFilter} extra={byNow ? [] : [['line', 'Stage', 'All stages']]} />{byNow && <NowFilter rows={all} value={now} onPick={setNow} />}<FilterSelect aria-label="What is missing" value={need} onChange={(e) => setNeed(e.target.value as Need | '')}><option value="">Everything</option>{has.map((n) => <option key={n} value={n}>{NEED[n]}</option>)}</FilterSelect></>;
  const on = isFiltered(filter) || !!need || !!now;
  return { filter, setFilter, need, setNeed, shown, selects, on, bar: <FilterBar filter={filter} setFilter={setFilter} hint="Job, style, PO or buyer" after={(need || now) && !isFiltered(filter) ? <Button size="sm" variant="quiet" onClick={() => { setNeed(''); setNow(''); }}>Clear</Button> : null}>{selects}</FilterBar> };
}
