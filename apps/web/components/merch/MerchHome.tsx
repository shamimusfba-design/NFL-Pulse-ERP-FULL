'use client';
import { useScreenState } from '../../lib/screens';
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
import { Button, DataGrid, GridColumn } from '../ui';
import { jobText } from './parts';
import './merch.css';

export type TrackData = { today: string; section: string | null; all: boolean; stages: string[]; tasks: TrackTask[]; rows: TrackRow[] };
const money = (v: number) => (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e4 ? `$${fmtNum(Math.round(v / 1000))}k` : `$${fmtNum(Math.round(v))}`);

/** What a merchandiser follows, on one page: orders in hand, the papers that are due, where the jobs wait, and the jobs behind every figure. A click on a card, a bar or a name filters the whole page. */
type By = 'section' | 'team' | 'merchandiser';

export default function MerchHome({ t, jobs }: { t: TrackData; jobs: MerchRow[] }) {
  const today = t.today, [f, setF] = useState<WorkFilter>(NO_WORK_FILTER), [by, setBy] = useScreenState<By>('MerchHome.by', 'section'), pick = (dim: keyof WorkFilter, value: string) => setF((now) => toggle(now, dim, value)), on = Object.values(f).some(Boolean);
  const all = useMemo(() => t.rows.filter((r) => r.styleId), [t]), of = (skip?: keyof WorkFilter) => all.filter((r) => fitsWork(r, t.tasks, t.stages, f, skip));
  // Each chart is added up without its own choice, so its other parts stay on the page, pale.
  const rows = useMemo(() => of(), [all, f]), stages = useMemo(() => byStage(of('stage'), t.tasks, t.stages), [all, f]), stuck = useMemo(() => stuckBy(of('section'), t.tasks), [all, f]); // eslint-disable-line react-hooks/exhaustive-deps
  const due = useMemo(() => [...dueLines(of('due'), t.tasks, 'Merchandising', ['trims']), ...woLines(of('due'), t.tasks)], [all, f]), people = useMemo(() => byPerson(of('merchandiser')), [all, f]), teams = useMemo(() => byPerson(of('team'), (r) => r.team || NO_TEAM), [all, f]); // eslint-disable-line react-hooks/exhaustive-deps
  const ids = useMemo(() => new Set(rows.map((r) => r.styleId)), [rows]), mine = useMemo(() => (on ? jobs.filter((r) => ids.has(r.styleId)) : jobs), [jobs, ids, on]), open = useMemo(() => mine.filter((r) => isComing(r, today)), [mine, today]), months = useMemo(() => monthLines(mine, today), [mine, today]);
  const hand = useMemo(() => jobs.filter((r) => ids.has(r.styleId)), [jobs, ids]), buyer = rows.filter((r) => withBuyer(r, t.tasks)).length;
  const priced = open.filter((r) => r.orderValue !== null), value = sum(priced, (r) => r.orderValue || 0), soon = open.filter((r) => (daysTo(r.shipDate, today) ?? 999) <= LIMIT.nearDays), fx = useFxScope();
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
  const total = Math.max(1, sum(stages, (s) => s.jobs));
  // Section, team and merchandiser share one small table: one kind of list on the page, not three.
  const views = ([['section', 'Delayed by section', see('work.stuck')], ['team', 'Team', see('work.people') && teams.length > 1], ['merchandiser', 'Merchandiser', see('work.people') && people.length > 1]] as [By, string, boolean][]).filter((v) => v[2]);
  const view: By = views.some((v) => v[0] === by) ? by : views[0]?.[0] || 'section';
  const lines = view === 'section' ? stuck.map((s) => ({ name: s.owner, jobs: s.jobs, qty: s.qty, mark: s.worst })) : (view === 'team' ? teams : people).map((s) => ({ name: s.name, jobs: s.jobs, qty: s.qty, mark: s.late }));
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
      {see('work.due') && due.length > 0 && <section className="mh-pending" aria-label="Pending with Merchandising"><h3>Pending with Merchandising</h3>
        <div className="mh-due">{due.map((l) => <button type="button" key={l.key} aria-pressed={f.due === l.key} className={cls('due', l.key)} onClick={() => pick('due', l.key)}><span>{l.name}</span><strong>{fmtNum(l.jobs)}</strong><small>{fmtNum(l.qty)} pcs</small>{l.late > 0 && <em>{fmtNum(l.late)} delayed</em>}</button>)}</div>
      </section>}
      {see('work.stages') && <div className="mh-pipe" role="group" aria-label="Jobs by stage" {...fx}>{stages.map((s) => <button type="button" key={s.stage} aria-pressed={f.stage === s.stage} className={cls('stage', s.stage)} style={{ flexGrow: Math.max(1, Math.round((s.jobs / total) * 20)) }} onClick={() => pick('stage', s.stage)}><span>{s.stage}</span><strong>{fmtNum(s.jobs)}</strong><small>{fmtNum(s.qty)} pcs</small>{s.late > 0 && <em>{fmtNum(s.late)} delayed</em>}</button>)}</div>}
      <div className={views.length ? 'mh-split' : undefined}>
        {views.length > 0 && <aside className="mh-by">
          <div className="mh-seg" role="tablist">{views.map(([k, name]) => <button type="button" role="tab" key={k} aria-selected={k === view} onClick={() => setBy(k)}>{name}</button>)}</div>
          <div className="mh-by-scroll" data-no-export=""><table className="mg-table"><thead><tr><th>{view === 'section' ? 'Section' : view === 'team' ? 'Team' : 'Merchandiser'}</th><th>Jobs</th><th>Pcs</th><th>{view === 'section' ? 'Max days' : 'Delayed'}</th></tr></thead>
            <tbody>{lines.map((l) => <tr key={l.name} className={cls(view, l.name)} aria-selected={f[view] === l.name} onClick={() => pick(view, l.name)}><td><button type="button" aria-pressed={f[view] === l.name}>{l.name}</button></td><td>{fmtNum(l.jobs)}</td><td>{fmtNum(l.qty)}</td><td className={l.mark ? 'mj-bad' : undefined}>{l.mark ? fmtNum(l.mark) : ''}</td></tr>)}
              {!lines.length && <tr><td colSpan={4}>No job is delayed</td></tr>}</tbody></table></div>
        </aside>}
        {see('work.jobs') && <div className="mh-jobs"><DataGrid storageKey="merch-home-jobs" exportName="jobs-of-the-dashboard" rows={rows} columns={jobCols} rowKey={(r) => r.id} frozenColumns={2} emptyText={on ? 'No job fits the selection' : 'No job here'} toolbarLeft={<strong className="ot-who">Jobs</strong>} /></div>}
      </div>
      {see('work.months') && <DataGrid storageKey="merch-home-months" exportName="orders-and-shipments-by-month" rows={months} rowKey={(r) => r.id} emptyText="No order this year" columns={[
        { key: 'name', header: 'Month', width: 110, value: (r) => r.name, order: (r) => r.id },
        n('inJobs', 'Jobs', 'jobs', 'Orders received', 80), n('inQty', 'Pieces', 'pcs', 'Orders received'), ...(priced.length ? [n('inValue', 'Value $', '$', 'Orders received', 120)] : []),
        n('dueJobs', 'Jobs', 'jobs', 'Shipment due', 80), n('dueQty', 'Pieces', 'pcs', 'Shipment due'), ...(priced.length ? [n('dueValue', 'Value $', '$', 'Shipment due', 120)] : []), n('shipped', 'Shipped', 'pcs', 'Shipment due'), n('left', 'Left to ship', 'pcs', 'Shipment due', 120),
      ]} />}
    </>
  );
}
