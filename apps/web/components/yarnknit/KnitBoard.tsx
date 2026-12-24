'use client';
import React, { useMemo } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { byQueue, KnitCut, KnitData, KnitRow, machineTiles, pct, used, yarnState } from '../../lib/knit';
import { isFiltered, QualityFilter, showPct, Tone } from '../../lib/quality';
import { sum } from '../../lib/yarn';
import { group } from '../../lib/ie';
import { Board, CardT, Found, short, SideLine, SideList, tone } from './shared';
import { LIMIT } from '../../lib/limits';

const kg = (n: number) => fmtNum(Math.round(n));
const STATUS: Record<KnitRow['status'], [string, Tone]> = { NOT_STARTED: ['Not started', ''], RUNNING: ['Running', 'done'], LATE: ['Late', 'due'], ON_HOLD: ['On hold', 'mid'], DONE: ['Done', 'done'] };
/** Every knitting machine with its running program, and the outside factories. On the right what stops the plan, or what the filter has found. */
export default function KnitBoard({ data, cut, period, filter, setFilter, filters, onLine, onJobs }: { data: KnitData; cut: KnitCut; period: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; onLine: (l: KnitRow) => void; onJobs: () => void }) {
  const { today } = data, found = isFiltered(filter), tiles = useMemo(() => machineTiles(cut.machines, data.lines, data.dayPlan, data.flow, today), [cut, data, today]);
  const open = cut.lines.filter((l) => l.balanceKg > 0), late = open.filter((l) => l.late && !l.hold).sort((a, b) => (a.taClose || a.finish || '').localeCompare(b.taClose || b.finish || '')), held = open.filter((l) => l.hold), deliver = cut.lines.filter((l) => l.toDeliverKg > 0).sort((a, b) => b.toDeliverKg - a.toDeliverKg);
  const soon = new Date(Date.parse(today) + 3 * 864e5).toISOString().slice(0, 10), noYarn = open.filter((l) => l.stage === 'ACTIVE' && !l.hold && ['NONE', 'PART'].includes(yarnState(l)) && l.start && l.start <= soon).sort((a, b) => a.start!.localeCompare(b.start!)), plan = cut.jobs.filter((j) => ['PLAN', 'REPORT', 'QTY'].includes(j.step));
  const knitted = sum(cut.flow, (x) => x.knittedKg), use = used(cut.flow, cut.machines, data.from, data.to), running = tiles.filter((t) => t.run).length, cap = sum(tiles.filter((t) => t.active), (t) => t.capKgDay), own = sum(open.filter((l) => l.mode === 'IN_HOUSE' && !l.hold), (l) => l.balanceKg), qcKg = sum(cut.inspections, (x) => x.inspectedKg), reject = pct(sum(cut.inspections, (x) => x.rejectedKg), qcKg), today1 = sum(tiles, (t) => t.planned), one = data.from === data.to && data.to === today;
  const cards: CardT[] = [
    ['Knitted', kg(knitted), one && today1 ? `kg · plan ${kg(today1)}` : 'kg', ''], ['Capacity used', found ? '—' : showPct(use), 'in-house', found || use === null ? '' : use >= 85 ? 'done' : use >= 60 ? 'mid' : 'due'], ['Machines loaded', `${running} / ${tiles.length}`, cap ? `${kg(cap)} kg a day` : '', running < tiles.length ? 'mid' : 'done'],
    ['To knit', kg(sum(open, (l) => l.balanceKg)), `kg${cap && !found ? ` · ${(own / cap).toFixed(1)} days` : ''}`, ''], ['Late', fmtNum(late.length), 'programs', late.length ? 'due' : 'done'], ['On hold', fmtNum(held.length), `programs · ${kg(sum(held, (l) => l.balanceKg))} kg`, held.length ? 'mid' : 'done'], ['To greige store', kg(sum(deliver, (l) => l.toDeliverKg)), 'kg knitted', deliver.length ? 'mid' : 'done'], ['QC reject', showPct(reject), `${kg(qcKg)} kg checked`, reject === null ? '' : reject > 2 ? 'due' : 'done'],
  ];
  const outside = [...group(open.filter((l) => l.mode === 'OUTSOURCE'), (l) => l.factory)].map(([name, l]) => ({ name, l, kg: sum(l, (x) => x.balanceKg), late: l.filter((x) => x.late).length, end: l.map((x) => x.finish).filter(Boolean).sort().pop() || null })).sort((a, b) => b.kg - a.kg);
  const item = (l: KnitRow, mid: string, right: string, c: Tone) => <SideLine key={l.id} name={l.jobNo} sub={`${l.colour} · ${l.machineId || l.factory}`} mid={mid} right={right} color={c} onClick={() => onLine(l)} />;
  return (
    <Board name="Knitting" period={period} hint="Job, colour, fabric or lot" filter={filter} setFilter={setFilter} filters={filters} cards={cards} legend={[['done', 'Running in time'], ['mid', `Free within ${LIMIT.knitFree} days`], ['due', 'Late, or all on hold'], ['', 'No program']]}
      side={found ? <FoundLines lines={cut.lines} onLine={onLine} /> : <>
        <SideList title="Late against T&A" items={late.map((l) => item(l, `${kg(l.balanceKg)} kg`, l.taClose ? short(l.taClose) : short(l.finish), 'due'))} />
        <SideList title="Needs yarn in 3 days" items={noYarn.map((l) => item(l, `${kg(l.yarnNeedKg)} kg`, l.start! <= today ? 'Now' : short(l.start), l.start! <= today ? 'due' : 'mid'))} />
        {held.length > 0 && <SideList title="On hold" items={held.map((l) => item(l, `${kg(l.balanceKg)} kg`, String(l.position || 'Hold'), 'mid'))} />}
        <SideList title="Knitted, not delivered" items={deliver.map((l) => item(l, '', `${kg(l.toDeliverKg)} kg`, 'mid'))} />
      </>}>
      {plan.length > 0 && <button type="button" className="tv-more" onClick={onJobs}>{plan.length} new {plan.length === 1 ? 'job waits' : 'jobs wait'} for the next step · {kg(sum(plan, (j) => j.finishKg))} kg</button>}
      <div><h3>Machines</h3>{!tiles.length && <p className="tv-none">{found ? 'No machine has this program' : 'No machines yet'}</p>}<div className="qc-lines">
        {tiles.map((t) => <button type="button" key={t.id} className={`qc-line ${tone(t.tone)}`} disabled={!t.run} onClick={() => t.run && onLine(t.run)}>
          <span><strong>{t.id}</strong><em>{t.run ? <>{t.loadDays.toFixed(1)}<small> days</small></> : <span className="yk-none">{t.note}</span>}</em></span>
          {t.run ? <><small><b>{t.run.jobNo}</b> · {t.run.colour}</small><i className="ct-meter" title={`${kg(t.run.knittedKg)} of ${kg(t.run.reqKg)} kg`}><i style={{ width: `${Math.min(100, t.run.reqKg ? (t.run.knittedKg / t.run.reqKg) * 100 : 0)}%` }} /></i><dl><span>Today <b>{kg(t.knitted)}</b>{t.planned ? ` / ${kg(t.planned)}` : ''}</span><span className={t.run.late ? 'is-bad' : ''}><b>{t.note || `${kg(t.run.balanceKg)} kg left`}</b></span></dl><small>{t.next ? `Next ${t.next.jobNo} · ${t.next.colour}` : `${t.dia} · nothing next`}</small></> : <small>{t.dia} · {kg(t.capKgDay)} kg a day{t.held ? ` · ${t.held} on hold` : ''}</small>}
        </button>)}
      </div></div>
      {outside.length > 0 && <div><h3>Outside factories</h3><div className="qc-lines">{outside.map((o) => <button type="button" key={o.name} className={`qc-line ${tone(o.late ? 'due' : o.name === 'Not assigned' ? 'mid' : 'done')}`} aria-pressed={filter.line === o.name} onClick={() => setFilter({ ...filter, line: filter.line === o.name ? '' : o.name })}><span><strong className="ct-name">{o.name}</strong><em>{kg(o.kg)}</em></span><dl><span>Programs <b>{o.l.length}</b></span><span className={o.late ? 'is-bad' : ''}><b>{o.late ? `${o.late} late` : o.end ? `Until ${short(o.end)}` : ''}</b></span></dl></button>)}</div></div>}
    </Board>
  );
}

function FoundLines({ lines, onLine }: { lines: KnitRow[]; onLine: (l: KnitRow) => void }) {
  const list = useMemo(() => [...lines].sort((a, b) => Number(a.status === 'DONE') - Number(b.status === 'DONE') || a.jobNo.localeCompare(b.jobNo, undefined, { numeric: true }) || byQueue(a, b)), [lines]);
  return <Found list={list} one="program" many="programs">{(l) => <article key={l.id} className="tv-result">
    <button type="button" onClick={() => onLine(l)}><strong>{l.jobNo}</strong><span>{l.colour}</span><b className={tone(STATUS[l.status][1])}>{STATUS[l.status][0]}</b></button>
    <p>{[l.fabric, l.machineId ? `${l.machineId}${l.position === 'RUN' ? ' running' : l.position ? `, no. ${l.position}` : ''}` : l.factory, l.finish && l.balanceKg > 0 && `Ends ${short(l.finish)}`, l.ccd && `Ship ${fmtDate(l.ccd)}`, l.merchandiser].filter(Boolean).join(' · ')}</p>
    <div className="tv-item"><dl><div><dt>Order</dt><dd>{kg(l.reqKg)}</dd></div><div><dt>Knitted</dt><dd>{kg(l.knittedKg)}</dd></div><div><dt>Left</dt><dd>{kg(l.balanceKg)}</dd></div><div><dt>Delivered</dt><dd>{kg(l.deliveredKg)}</dd></div></dl></div>
  </article>}</Found>;
}
