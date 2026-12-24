'use client';
import React from 'react';
import { fmtNum } from '../../lib/format';
import { Kpis, LoadError, Status, StatusMap, statusText, useLists } from '../fabric/kit';
import Shell from '../Shell';
import { DataGrid, SkeletonTable } from '../ui';

type Desk = { name: string; today: number; week: number; last: string | null; by: string | null; idleDays: number | null };
const STATE: StatusMap = { TODAY: ['Entered today', 'green'], WEEK: ['This week', 'blue'], IDLE: ['No entry in 7 days', 'red'], NEVER: ['No entry yet', null] };
const state = (d: Desk) => (d.idleDays === null ? 'NEVER' : d.today ? 'TODAY' : d.idleDays < 7 ? 'WEEK' : 'IDLE');
const time = (v: string | null) => (v ? new Date(v).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' }).replace(',', '').replace(/\//g, '.') : '');

/** Which department enters its data and which does not. */
export default function MisWorkspace() {
  const { data, ready, error, load } = useLists({ s: '/management/reports/entry-status' }), desks: Desk[] = data.s?.desks || [], count = (k: string) => desks.filter((d) => state(d) === k).length;
  return (
    <Shell title="MIS & IT">
      <div className="fl-page">
        <LoadError error={error} retry={load} />
        {!ready && !error && <SkeletonTable rows={8} />}
        {ready && <>
          <Kpis items={[{ label: 'Entered today', value: count('TODAY'), unit: 'departments', tone: 'green' }, { label: 'No entry in 7 days', value: count('IDLE') + count('NEVER'), unit: 'departments', tone: 'red' }, { label: 'Entries today', value: desks.reduce((a, d) => a + d.today, 0), tone: 'blue' }, { label: 'Entries in 7 days', value: desks.reduce((a, d) => a + d.week, 0), tone: 'blue' }, { label: 'Active users', value: data.s.users, tone: 'amber' }]} />
          <DataGrid storageKey="mis-status" exportName="entry-status" rows={desks} rowKey={(d) => d.name} emptyText="No departments" columns={[
            { key: 'name', header: 'Department', width: 210, value: (d) => d.name }, { key: 'state', header: 'Status', width: 170, value: (d) => statusText(STATE, state(d)), render: (d) => <Status map={STATE} value={state(d)} /> },
            { key: 'today', header: 'Entries today', width: 130, numeric: true, total: true, value: (d) => d.today }, { key: 'week', header: 'Last 7 days', width: 130, numeric: true, total: true, value: (d) => d.week, render: (d) => fmtNum(d.week) }, { key: 'last', header: 'Last entry', width: 160, value: (d) => time(d.last) }, { key: 'by', header: 'By', width: 200, value: (d) => d.by || '' }, { key: 'idle', header: 'Days since', width: 115, numeric: true, value: (d) => d.idleDays },
          ]} />
        </>}
      </div>
    </Shell>
  );
}
