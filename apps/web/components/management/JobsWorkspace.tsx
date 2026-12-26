'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { displayJobNo } from '../../lib/display';
import { byShip, cutJobs, isOpen, isWhen, jobPool, JobRow, toShip, When, WHEN, WHENS } from '../../lib/jobs';
import { isFiltered, NO_FILTER, QualityFilter } from '../../lib/quality';
import { sum } from '../../lib/yarn';
import { Kpis, LoadError, Tabs, Tools, useLists } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Button, DataGrid, FactorySelect, FilterSelect, SkeletonTable } from '../ui';
import { FilterBar, Selects } from '../yarnknit/shared';
import { useTaOver } from '../planning/TaSelect';
import { JOB_COLUMNS, jobQuick } from './jobs';
import JobsBoard, { HINT } from './JobsBoard';
import './management.css';

const NONE: JobRow[] = [];
/** All jobs from order to shipment. ?q= comes from the header search box after GO: a single hit, or the exact job no., opens at once. */
export default function JobsWorkspace({ title = 'Job 360' }: { title?: string }) {
  const router = useRouter(), q = (useSearchParams().get('q') || '').trim(), today = todayDhaka();
  const { data, ready, error, load } = useLists({ jobs: '/management/jobs' }), all: JobRow[] = data.jobs || NONE;
  const [tab, setTab] = useState<'board' | 'list'>(q ? 'list' : 'board'), [filter, setF] = useState<QualityFilter>({ ...NO_FILTER, q }), [when, setWhen] = useState<When | ''>('');
  useEffect(() => { const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);
  useEffect(() => { if (q) { setF({ ...NO_FILTER, q }); setWhen(''); setTab('list'); } }, [q]);
  const part = useMemo(() => (when ? all.filter((r) => isWhen(r, when)) : all), [all, when]), pool = useMemo(() => jobPool(part), [part]), rows = useMemo(() => cutJobs(part, filter).sort(byShip), [part, filter]);
  const setFilter = (f: QualityFilter) => { setF(f); if (f === NO_FILTER) setWhen(''); }, open = (r: JobRow) => router.push(`/jobs/${encodeURIComponent(r.jobNo)}`);
  // The lists link with the buyer's short code in front ("ONL 48299"), people type the bare number.
  useEffect(() => {
    if (!q || !all.length) return;
    const t = q.toLowerCase(), hits = cutJobs(all, { ...NO_FILTER, q }), exact = hits.filter((r) => [r.jobNo, displayJobNo(r.jobNo, r.buyer)].some((n) => n.toLowerCase() === t));
    if (exact.length === 1 || hits.length === 1) router.replace(`/jobs/${encodeURIComponent((exact[0] || hits[0]).jobNo)}`);
  }, [q, all, router]);
  const selects = <><FactorySelect keep={false} value={filter.factory} onPick={(factory) => setFilter({ ...filter, factory })} /><FilterSelect aria-label="Ship date" value={when} onChange={(e) => setWhen(e.target.value as When | '')}><option value="">All ship dates</option>{WHENS.map((w) => <option key={w} value={w}>{WHEN[w]}</option>)}</FilterSelect><Selects ta={{ step: '' }} pool={pool} filter={filter} setFilter={setFilter} extra={[['line', 'Stage', 'All stages']]} /></>;
  const over = useTaOver<JobRow>(''), live = rows.filter(isOpen), late = live.filter((r) => isWhen(r, 'late')), soon = live.filter((r) => isWhen(r, '30')), n = (l: JobRow[]) => sum(l, toShip);
  return (
    <Shell title={title}>
      <div className="fl-page">
        <LoadError error={error} retry={load} />
        {!ready && !error && <SkeletonTable rows={10} />}
        {ready && <>
          <Tools><Tabs value={tab} onChange={setTab} items={[['board', 'Board'], ['list', 'Jobs', rows.length]]} /></Tools>
          <FilterBar filter={filter} setFilter={setFilter} hint={HINT} after={when && !isFiltered(filter) ? <Button size="sm" variant="quiet" onClick={() => setWhen('')}>Clear</Button> : null}>{selects}</FilterBar>
          {tab === 'board' ? <JobsBoard rows={rows} today={today} filter={filter} setFilter={setFilter} filters={selects} found={isFiltered(filter) || !!when} onJob={open} /> : <>
            <Kpis items={[{ label: `Open, ${live.length.toLocaleString('en-US')} jobs`, value: n(live), unit: 'pcs to ship', tone: 'blue' }, { label: `Ships in 30 days, ${soon.length.toLocaleString('en-US')} jobs`, value: n(soon), unit: 'pcs', tone: 'amber' }, { label: `Ship date passed, ${late.length.toLocaleString('en-US')} jobs`, value: n(late), unit: 'pcs', tone: 'red' }, { label: 'Sewn', value: sum(rows, (r) => r.SEW), unit: 'pcs', tone: 'green' }, { label: 'Shipped', value: sum(rows, (r) => r.SHIP), unit: 'pcs', tone: 'green' }]} />
            <DataGrid storageKey="job-360" exportName="jobs" rows={rows} columns={JOB_COLUMNS} rowKey={(r) => r.id} frozenColumns={2} emptyText="No job here" onRowClick={open} quick={jobQuick(over)} />
          </>}
        </>}
      </div>
    </Shell>
  );
}
