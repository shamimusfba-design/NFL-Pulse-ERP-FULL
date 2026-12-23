'use client';
import React, { useEffect, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button, DataGrid } from '../ui';
import { LoadError, useLists } from '../fabric/kit';
import Shell from '../Shell';
import { JOB_COLUMNS, JobRow } from './jobs';

/** All jobs with their stage. ?q= comes from the header search box after GO: a single hit, or the exact job no., opens at once. */
export default function JobsWorkspace({ title = 'Job 360' }: { title?: string }) {
  const router = useRouter();
  const q = (useSearchParams().get('q') || '').trim();
  const { data, ready, error, load } = useLists({ jobs: '/management/jobs' });
  const jobs: JobRow[] = data.jobs || [];
  const rows = useMemo(() => { const t = q.toLowerCase(); return (t ? jobs.filter((j) => `${j.jobNo} ${j.styleNo} ${j.buyer}`.toLowerCase().includes(t)) : jobs).slice().sort((a, b) => (a.ccd || '9').localeCompare(b.ccd || '9')); }, [jobs, q]);
  useEffect(() => { if (q && rows.length && (rows.length === 1 || rows.filter((r) => r.jobNo.toLowerCase() === q.toLowerCase()).length === 1)) router.replace(`/jobs/${encodeURIComponent((rows.find((r) => r.jobNo.toLowerCase() === q.toLowerCase()) || rows[0]).jobNo)}`); }, [q, rows, router]);
  return (
    <Shell title={title}>
      <div className="fl-page">
        <LoadError error={error} retry={load} />
        <DataGrid storageKey="job-360" exportName="jobs" rows={rows} columns={JOB_COLUMNS} rowKey={(r) => r.id} loading={!ready && !error} emptyText={q ? `No job for "${q}"` : 'No jobs yet'} onRowClick={(r) => router.push(`/jobs/${encodeURIComponent(r.jobNo)}`)} toolbarLeft={q ? <Button size="sm" onClick={() => router.replace('/jobs')}>{q} ✕</Button> : undefined} />
      </div>
    </Shell>
  );
}
