'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { barsBy, jobsText, weekBars } from '../../lib/bars';
import { toggle } from '../../lib/cross-filter';
import { displayJobNo } from '../../lib/display';
import { byShip, cutJobs, isOpen, isWhen, jobPool, JobRow, STAGES, stageName, toShip } from '../../lib/jobs';
import { NO_FILTER, QualityFilter } from '../../lib/quality';
import { sum } from '../../lib/yarn';
import { Kpis, LoadError, useLists } from '../fabric/kit';
import { useFxScope } from '../fx';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { BarKey, BarList, Card, DataGrid, FactorySelect, SkeletonTable } from '../ui';
import { FilterBar, Selects } from '../yarnknit/shared';
import { useTaOver } from '../planning/TaSelect';
import { JOB_COLUMNS, jobQuick, notCut } from './jobs';
import '../merch/merch.css';
import './management.css';

const NONE: JobRow[] = [], HINT = 'Job, style, item or buyer';
/** All jobs from order to shipment. ?q= comes from the header search box after GO: a single hit, or the exact job no., opens at once. */
export default function JobsWorkspace({ title = 'Job 360' }: { title?: string }) {
  const router = useRouter(), q = (useSearchParams().get('q') || '').trim(), today = todayDhaka();
  const { data, ready, error, load } = useLists({ jobs: '/management/jobs' }), all: JobRow[] = data.jobs || NONE;
  const [filter, setFilter] = useState<QualityFilter>({ ...NO_FILTER, q }), fx = useFxScope();
  useEffect(() => { const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);
  useEffect(() => { if (q) setFilter({ ...NO_FILTER, q }); }, [q]);
  const pool = useMemo(() => jobPool(all), [all]), rows = useMemo(() => cutJobs(all, filter).sort(byShip), [all, filter]);
  const open = (r: JobRow) => router.push(`/jobs/${encodeURIComponent(r.jobNo)}`);
  // The lists link with the buyer's short code in front ("ONL 48299"), people type the bare number.
  useEffect(() => {
    if (!q || !all.length) return;
    const t = q.toLowerCase(), hits = cutJobs(all, { ...NO_FILTER, q }), exact = hits.filter((r) => [r.jobNo, displayJobNo(r.jobNo, r.buyer)].some((n) => n.toLowerCase() === t));
    if (exact.length === 1 || hits.length === 1) router.replace(`/jobs/${encodeURIComponent((exact[0] || hits[0]).jobNo)}`);
  }, [q, all, router]);
  const selects = <><FactorySelect keep={false} value={filter.factory} onPick={(factory) => setFilter({ ...filter, factory })} /><Selects ta={{ step: '' }} pool={pool} filter={filter} setFilter={setFilter} extra={[['line', 'Stage', 'All stages']]} /></>;
  const over = useTaOver<JobRow>(''), live = rows.filter(isOpen), late = live.filter((r) => isWhen(r, 'late')), soon = live.filter((r) => isWhen(r, '14')), idle = soon.filter(notCut), kpi = (label: string, l: JobRow[], tone: 'blue' | 'red' | 'amber') => ({ label, value: sum(l, toShip), unit: `pcs · ${jobsText(l.length)}`, tone });
  const stages = useMemo(() => barsBy(cutJobs(all, filter, 'line'), stageName, [['blue', (r) => (isWhen(r, 'late') ? 0 : toShip(r))], ['red', (r) => (isWhen(r, 'late') ? toShip(r) : 0)]], { sort: STAGES, top: STAGES.length }), [all, filter]);
  const weeks = useMemo(() => weekBars(cutJobs(all, filter, 'week'), (r) => r.ccd, toShip, today, { keep: filter.week }), [all, filter, today]);
  return (
    <Shell title={title}>
      <div className="fl-page">
        <LoadError error={error} retry={load} />
        {!ready && !error && <SkeletonTable rows={10} />}
        {ready && <>
          <FilterBar filter={filter} setFilter={setFilter} hint={HINT}>{selects}</FilterBar>
          <Kpis items={[kpi('To ship', live, 'blue'), kpi('Ship date passed', late, 'red'), kpi('Ships in 14 days', soon, 'amber'), kpi('Ships in 14 days, not cut', idle, 'red')]} />
          <div className="mh-two" {...fx}>
            <Card title="To ship, by stage" action={<BarKey items={[['blue', 'In time'], ['red', 'Ship date passed']]} />}><BarList items={stages} picked={filter.line} onPick={(id) => setFilter(toggle(filter, 'line', id))} /></Card>
            <Card title="To ship, by week"><BarList items={weeks} picked={filter.week} onPick={(id) => setFilter(toggle(filter, 'week', id))} /></Card>
          </div>
          <DataGrid storageKey="job-360" exportName="jobs" rows={rows} columns={JOB_COLUMNS} rowKey={(r) => r.id} frozenColumns={2} emptyText="No job here" onRowClick={open} quick={jobQuick(over)} quickBase={isOpen} />
        </>}
      </div>
    </Shell>
  );
}
