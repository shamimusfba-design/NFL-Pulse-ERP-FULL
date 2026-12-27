'use client';
import Link from 'next/link';
import React, { useMemo, useState } from 'react';
import { fmtNum } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { daysTo, isComing, MerchRow } from '../../lib/merch';
import { isPale, toggle } from '../../lib/cross-filter';
import { fmtDate } from '../../lib/format';
import { byPerson, byStage, dueLines, dueName, fitsWork, monthLines, MonthLine, NO_TEAM, NO_WORK_FILTER, stageNow, stuckBy, withBuyer, woLines, WorkFilter } from '../../lib/merch-home';
import { dueFor, standing, stuckElsewhere, TrackRow, TrackTask } from '../../lib/tracking';
import { sum } from '../../lib/yarn';
import { shown } from '../../lib/dashboard-parts';
import { Kpis } from '../fabric/kit';
import { useFxScope } from '../fx';
import { Button, Card, DataGrid, GridColumn } from '../ui';
import { jobText } from './parts';
import './merch.css';

export type TrackData = { today: string; section: string | null; all: boolean; stages: string[]; tasks: TrackTask[]; rows: TrackRow[] };
const money = (v: number) => (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e4 ? `$${fmtNum(Math.round(v / 1000))}k` : `$${fmtNum(Math.round(v))}`);

/** What a merchandiser follows, on one page: orders in hand, the papers that are due, where the jobs wait, and the jobs behind every figure. A click on a card, a bar or a name filters the whole page. */
export default function MerchHome({ t, jobs }: { t: TrackData; jobs: MerchRow[] }) {
  const today = t.today, [f, setF] = useState<WorkFilter>(NO_WORK_FILTER), pick = (dim: keyof WorkFilter, value: string) => setF((now) => toggle(now, dim, value)), on = Object.values(f).some(Boolean);
  const all = useMemo(() => t.rows.filter((r) => r.styleId), [t]), of = (skip?: keyof WorkFilter) => all.filter((r) => fitsWork(r, t.tasks, t.stages, f, skip));
  // Each chart is added up without its own choice, so its other parts stay on the page, pale.
  const rows = useMemo(() => of(), [all, f]), stages = useMemo(() => byStage(of('stage'), t.tasks, t.stages), [all, f]), stuck = useMemo(() => stuckBy(of('section'), t.tasks), [all, f]); // eslint-disable-line react-hooks/exhaustive-deps
  const due = useMemo(() => [...dueLines(of('due'), t.tasks, 'Merchandising', ['trims']), ...woLines(of('due'), t.tasks)], [all, f]), people = useMemo(() => byPerson(of('merchandiser')), [all, f]), teams = useMemo(() => byPerson(of('team'), (r) => r.team || NO_TEAM), [all, f]); // eslint-disable-line react-hooks/exhaustive-deps
  const ids = useMemo(() => new Set(rows.map((r) => r.styleId)), [rows]), mine = useMemo(() => (on ? jobs.filter((r) => ids.has(r.styleId)) : jobs), [jobs, ids, on]), open = useMemo(() => mine.filter((r) => isComing(r, today)), [mine, today]), months = useMemo(() => monthLines(mine, today), [mine, today]);
  const hand = useMemo(() => jobs.filter((r) => ids.has(r.styleId)), [jobs, ids]), buyer = rows.filter((r) => withBuyer(r, t.tasks)).length;
  const priced = open.filter((r) => r.orderValue !== null), value = sum(priced, (r) => r.orderValue || 0), soon = open.filter((r) => (daysTo(r.shipDate, today) ?? 999) <= LIMIT.nearDays), most = Math.max(1, ...stages.map((s) => s.jobs)), fx = useFxScope();
  const n = (key: keyof MonthLine, header: string, unit: string, band: string, width = 110): GridColumn<MonthLine> => ({ key: String(key), header, band, width, numeric: true, total: true, unit, value: (r) => Math.round(Number(r[key])) || null, render: (r) => (Number(r[key]) ? fmtNum(Math.round(Number(r[key]))) : '') });
  const see = (id: string) => shown(t.all ? 'ALL' : 'OWN', id), cls = (dim: keyof WorkFilter, v: string) => (f[dim] === v ? 'is-on' : isPale(f, dim, v) ? 'is-pale' : undefined);
  const chips: [keyof WorkFilter, string][] = [['stage', 'Stage'], ['due', 'Pending'], ['section', 'Delayed at'], ['team', 'Team'], ['merchandiser', 'Merchandiser']];
  const jobCols: GridColumn<TrackRow>[] = [
    { key: 'buyer', header: 'Buyer', width: 110, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 120, value: (r) => jobText(r) }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo },
    { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' }, { key: 'team', header: 'Team', width: 100, hiddenByDefault: true, value: (r) => r.team || '' }, { key: 'qty', header: 'Order qty', width: 100, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty, render: (r) => fmtNum(r.qty) },
    { key: 'shipDate', header: 'CCD', width: 96, value: (r) => fmtDate(r.shipDate), order: (r) => r.shipDate || '9', render: (r) => <span className={r.shipDate && r.shipDate < today ? 'mj-bad' : undefined}>{fmtDate(r.shipDate)}</span> },
    { key: 'stage', header: 'Stage', width: 120, value: (r) => t.stages[stageNow(r, t.tasks, t.stages)] || 'Finished' },
    { key: 'now', header: 'Present work', width: 180, value: (r) => standing(r, t.tasks).what }, { key: 'who', header: 'With', width: 120, value: (r) => standing(r, t.tasks).who },
    { key: 'late', header: 'Delay', width: 90, numeric: true, value: (r) => standing(r, t.tasks).late || null, render: (r) => { const d = standing(r, t.tasks).late; return d ? <span className="mj-bad">{fmtNum(d)} d</span> : ''; } },
    ...due.filter((l) => !l.key.startsWith('wo:')).map((l): GridColumn<TrackRow> => { const i = t.tasks.findIndex((x) => x.key === l.key); return { key: l.key, header: l.name, width: 120, hiddenByDefault: true, value: (r) => ({ done: 'Done', late: 'Delayed', run: 'Pending', plan: 'Not due yet', na: 'Not needed' })[r.cells[i][0]] }; }),
  ];
  return (
    <>
      {on && <div className="mh-chips">{chips.filter(([k]) => f[k]).map(([k, name]) => <button type="button" key={k} title="Remove" onClick={() => setF({ ...f, [k]: '' })}>{name}: <b>{k === 'due' ? dueName(f.due, t.tasks) : f[k]}</b> ✕</button>)}<Button size="sm" variant="quiet" onClick={() => setF(NO_WORK_FILTER)}>Reset</Button></div>}
      {see('work.kpis') && <Kpis items={[
        // Pieces still to ship, as on the other pages: what has left is taken off.
        { label: 'Orders in hand', value: sum(hand, (r) => Math.max(0, r.qty - r.shipped)), unit: `pcs · ${fmtNum(rows.length)} jobs`, tone: 'blue' },
        ...(priced.length ? [{ label: 'Order value', value: money(value), unit: `${fmtNum(open.length - priced.length)} jobs without FOB`, tone: 'green' as const }] : []),
        ...(t.section ? [{ label: 'My work due', value: rows.filter((r) => dueFor(r, t.tasks, t.section).length).length, unit: 'jobs', tone: 'amber' as const }] : []),
        { label: t.section ? 'Delayed at other sections' : 'Delayed', value: rows.filter((r) => stuckElsewhere(r, t.tasks, t.section)).length, unit: 'jobs', tone: 'red' },
        // No job with an open approval mostly means that the approvals are not recorded: a zero would mislead.
        ...(buyer ? [{ label: 'Waiting for the buyer', value: buyer, unit: 'jobs', tone: 'amber' as const }] : []),
        { label: `Ship in ${LIMIT.nearDays} days`, value: sum(soon, (r) => Math.max(0, r.qty - r.shipped)), unit: `pcs · ${fmtNum(soon.length)} jobs`, tone: 'blue' },
      ]} />}
      {see('work.due') && due.length > 0 && <Card title="Pending with Merchandising">
        <div className="mh-due">{due.map((l) => <button type="button" key={l.key} aria-pressed={f.due === l.key} className={cls('due', l.key)} onClick={() => pick('due', l.key)}><span>{l.name}</span><strong>{fmtNum(l.jobs)}</strong><small>{fmtNum(l.qty)} pcs</small>{l.late > 0 && <em>{fmtNum(l.late)} delayed</em>}</button>)}</div>
      </Card>}
      <div className="mh-two" {...fx}>
        {see('work.stages') && <Card title="Jobs by stage" action={<Link className="nos-btn nos-btn-sm" href="/modules/order-tracking">Order Tracking</Link>}>
          <ul className="mh-bars mh-click">{stages.map((s) => <li key={s.stage} className={cls('stage', s.stage)}><button type="button" aria-pressed={f.stage === s.stage} onClick={() => pick('stage', s.stage)}>{s.stage}</button><i><b className="fx-hbar" style={{ width: `${(s.jobs / most) * 100}%` }} /></i><strong>{fmtNum(s.jobs)}</strong><small>{fmtNum(s.qty)} pcs</small><em className={s.late ? 'mj-bad' : undefined}>{s.late ? `${fmtNum(s.late)} delayed` : ''}</em></li>)}</ul>
        </Card>}
        {see('work.stuck') && <Card title="Delayed jobs by section">
          {stuck.length ? <ul className="mh-bars mh-stuck mh-click">{stuck.map((s) => <li key={s.owner} className={cls('section', s.owner)}><button type="button" aria-pressed={f.section === s.owner} onClick={() => pick('section', s.owner)}>{s.owner}</button><i><b className="fx-hbar" style={{ width: `${(s.jobs / stuck[0].jobs) * 100}%` }} /></i><strong>{fmtNum(s.jobs)}</strong><small>{fmtNum(s.qty)} pcs</small><em>up to {fmtNum(s.worst)} days late</em></li>)}</ul> : <p className="mh-none">No job is delayed</p>}
        </Card>}
        {see('work.people') && teams.length > 1 && <Card title="Jobs by team">
          <ul className="mh-bars mh-click">{teams.map((s) => <li key={s.name} className={cls('team', s.name)}><button type="button" aria-pressed={f.team === s.name} onClick={() => pick('team', s.name)}>{s.name}</button><i><b className="fx-hbar" style={{ width: `${(s.jobs / Math.max(...teams.map((x) => x.jobs))) * 100}%` }} /></i><strong>{fmtNum(s.jobs)}</strong><small>{fmtNum(s.qty)} pcs</small><em className={s.late ? 'mj-bad' : undefined}>{s.late ? `${fmtNum(s.late)} delayed` : ''}</em></li>)}</ul>
        </Card>}
        {see('work.people') && people.length > 1 && <Card title="Jobs by merchandiser">
          <ul className="mh-bars mh-click mh-people">{people.slice(0, 12).map((s) => <li key={s.name} className={cls('merchandiser', s.name)}><button type="button" aria-pressed={f.merchandiser === s.name} onClick={() => pick('merchandiser', s.name)}>{s.name}</button><i><b className="fx-hbar" style={{ width: `${(s.jobs / Math.max(...people.map((x) => x.jobs))) * 100}%` }} /></i><strong>{fmtNum(s.jobs)}</strong><small>{fmtNum(s.qty)} pcs</small><em className={s.late ? 'mj-bad' : undefined}>{s.late ? `${fmtNum(s.late)} delayed` : ''}</em></li>)}</ul>
        </Card>}
      </div>
      {see('work.jobs') && <DataGrid storageKey="merch-home-jobs" exportName="jobs-of-the-dashboard" rows={rows} columns={jobCols} rowKey={(r) => r.id} frozenColumns={2} emptyText={on ? 'No job fits the selection' : 'No job here'} toolbarLeft={<strong className="ot-who">Jobs</strong>} />}
      {see('work.months') && <DataGrid storageKey="merch-home-months" exportName="orders-and-shipments-by-month" rows={months} rowKey={(r) => r.id} emptyText="No order this year" columns={[
        { key: 'name', header: 'Month', width: 110, value: (r) => r.name, order: (r) => r.id },
        n('inJobs', 'Jobs', 'jobs', 'Orders received', 80), n('inQty', 'Pieces', 'pcs', 'Orders received'), ...(priced.length ? [n('inValue', 'Value $', '$', 'Orders received', 120)] : []),
        n('dueJobs', 'Jobs', 'jobs', 'Shipment due', 80), n('dueQty', 'Pieces', 'pcs', 'Shipment due'), ...(priced.length ? [n('dueValue', 'Value $', '$', 'Shipment due', 120)] : []), n('shipped', 'Shipped', 'pcs', 'Shipment due'), n('left', 'Left to ship', 'pcs', 'Shipment due', 120),
      ]} />}
    </>
  );
}
