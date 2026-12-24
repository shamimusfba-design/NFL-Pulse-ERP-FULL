'use client';
import React, { useMemo } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { daysTo } from '../../lib/merch';
import { QualityFilter, Tone } from '../../lib/quality';
import { buyerTiles, byDue, due, isHeld, latePoints, Need, needs, openPoints, ownerTiles, pace, stageOf, stageTiles, TechRow, techTone, Tile } from '../../lib/technical';
import { sum } from '../../lib/yarn';
import { jobText } from '../merch/parts';
import { Board, CardT, Found, short, SideLine, SideList, tone } from '../yarnknit/shared';
import { LIMIT } from '../../lib/limits';

export const HINT = 'Job, style, PO, line or buyer';
/** Red is kept for a group in which half is late, so that the worst ones stand out. */
const load = (late: number, all: number) => tone(late * 2 >= all ? 'due' : late ? 'mid' : 'done');
/** Every job between the file handover and bulk cutting, and the points that the PP meetings left open. */
export default function TechBoard({ rows, today, filter, setFilter, filters, found, need, onJob }: { /** the filtered jobs */ rows: TechRow[]; today: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; found: boolean; need: Need | ''; onJob: (r: TechRow) => void }) {
  const live = useMemo(() => rows.filter((r) => !isHeld(r)).sort(byDue), [rows]), of = (n: Need) => live.filter((r) => needs(r, n, today)), at = (s: string) => live.filter((r) => r.stage === s), late = of('late'), sew = of('sew').sort((a, b) => a.sewingStart!.localeCompare(b.sewingStart!)), problems = of('problem'), size = at('Size set');
  const stages = useMemo(() => stageTiles(rows, today), [rows, today]), buyers = useMemo(() => buyerTiles(rows, today), [rows, today]), owners = useMemo(() => ownerTiles(rows, today), [rows, today]), pointed = rows.filter((r) => openPoints(r).length).sort((a, b) => latePoints(b, today).length - latePoints(a, today).length), p = pace(rows);
  const calls = live.filter((r) => r.call && r.call.date >= today).sort((a, b) => `${a.call!.date}${a.call!.time}`.localeCompare(`${b.call!.date}${b.call!.time}`)), now = calls.filter((r) => r.call!.date === today), pcs = (l: TechRow[]) => `jobs · ${fmtNum(sum(l, (r) => r.qty))} pcs`, pts = sum(pointed, (r) => openPoints(r).length), latePts = sum(pointed, (r) => latePoints(r, today).length);
  const cards: CardT[] = [
    ['File to come', fmtNum(live.filter((r) => r.steps.FILE_HANDOVER !== 'DONE').length), 'jobs', ''], ['Size set running', fmtNum(size.length), pcs(size), size.length ? 'mid' : 'done'], ['Size set problems', fmtNum(sum(problems, (r) => r.problems.length)), `in ${fmtNum(problems.length)} jobs`, problems.length ? 'due' : 'done'], ['Late', fmtNum(late.length), pcs(late), late.length ? 'due' : 'done'],
    ['Meetings today', fmtNum(now.length), now.length ? now.map((r) => r.call!.time).filter(Boolean).slice(0, 3).join(', ') || 'jobs' : 'jobs', now.length ? 'mid' : ''], [`Sewing in ${LIMIT.sewNear} days`, fmtNum(sew.length), 'jobs without PP meeting', sew.length ? 'due' : 'done'], ['Open points', fmtNum(pts), latePts ? `${fmtNum(latePts)} late` : 'of held meetings', latePts ? 'due' : pts ? 'mid' : 'done'], ['File to meeting', p.days === null ? '—' : fmtNum(p.days, 1), p.days === null ? 'no meeting held' : 'days on average', ''],
  ];
  const line = (r: TechRow, mid: string, right: string, c: Tone) => <SideLine key={r.styleId} name={jobText(r)} sub={r.styleNo} mid={mid} right={right} color={c} onClick={() => onJob(r)} />, days = (d: string | null) => { const x = daysTo(d, today); return x === null ? '' : x < 0 ? `${fmtNum(-x)} d late` : x === 0 ? 'Today' : `${fmtNum(x)} d`; };
  const tiles = (list: Tile[], key: 'line' | 'buyer') => <div className="qc-lines dy-stages">{list.slice(0, 24).map((x) => <button type="button" key={x.name} className={`qc-line ${load(x.late, x.jobs)}`} aria-pressed={filter[key] === x.name} onClick={() => setFilter({ ...filter, [key]: filter[key] === x.name ? '' : x.name })}><span><strong className="ct-name">{x.name}</strong><em>{fmtNum(x.jobs)}</em></span><i className="ct-meter" title={`${fmtNum(x.late)} of ${fmtNum(x.jobs)} late`}><i style={{ width: `${(x.late / x.jobs) * 100}%` }} /></i><dl><span>Pcs <b>{fmtNum(x.qty)}</b></span><span className={x.late ? 'is-bad' : ''}><b>{x.late ? `${fmtNum(x.late)} urgent` : ''}</b></span></dl></button>)}</div>;
  return (
    <Board name="Technical board" section="Technical" period={fmtDate(today)} hint={HINT} filter={filter} setFilter={setFilter} filters={filters} cards={cards} legend={[['done', 'Nothing urgent'], ['mid', 'Some urgent'], ['due', 'Half or more urgent']]}
      side={found ? <FoundJobs rows={rows} today={today} need={need} onJob={onJob} /> : <>
        <SideList title="PP meetings called" items={calls.map((r) => line(r, r.stage === 'PP meeting' ? 'Ready' : r.stage, r.call!.date === today ? `Today ${r.call!.time}` : `${short(r.call!.date)} ${r.call!.time}`, r.stage === 'PP meeting' ? 'done' : 'mid'))} />
        <SideList title={`Sewing in ${LIMIT.sewNear} days, no PP meeting`} items={sew.map((r) => line(r, `${r.stage}${r.line ? ` · ${r.line}` : ''}`, days(r.sewingStart).replace(' late', ' ago'), 'due'))} />
        <SideList title="Size set problems" items={problems.map((r) => line(r, r.problems.map((x) => x.note).join(', '), r.problems[0].check.replace(/^Test (.)/, (_, c) => c.toUpperCase()), 'due'))} />
        <SideList title="Late" items={late.map((r) => line(r, due(r)!.what, days(due(r)!.date), 'due'))} />
        <SideList title="Open points" items={pointed.flatMap((r) => openPoints(r).map((x) => <SideLine key={x.id} name={jobText(r)} sub={x.owner} mid={x.text} right={x.due ? short(x.due) : ''} color={x.due && x.due < today ? 'due' : 'mid'} onClick={() => onJob(r)} />))} />
      </>}>
      <div><h3>Where the jobs are</h3>{!stages.length && <p className="tv-none">No open job here</p>}{tiles(stages, 'line')}</div>
      {buyers.length > 0 && <div><h3>Buyers</h3>{tiles(buyers, 'buyer')}</div>}
      {owners.length > 0 && <div><h3>Open points, by department</h3><div className="qc-lines">{owners.map((o) => <div key={o.name} className={`qc-line ${load(o.late, o.open)}`}><span><strong className="ct-name">{o.name}</strong><em>{fmtNum(o.open)}</em></span><dl><span /><span className={o.late ? 'is-bad' : ''}><b>{o.late ? `${fmtNum(o.late)} late` : ''}</b></span></dl></div>)}</div></div>}
    </Board>
  );
}

function FoundJobs({ rows, today, need, onJob }: { rows: TechRow[]; today: string; need: Need | ''; onJob: (r: TechRow) => void }) {
  const list = useMemo(() => [...rows].sort((a, b) => Number(isHeld(a)) - Number(isHeld(b)) || (isHeld(a) ? latePoints(b, today).length - latePoints(a, today).length || b.heldOn!.localeCompare(a.heldOn!) : byDue(a, b))), [rows, today]);
  return <Found list={list} one="job" many="jobs">{(r) => { const d = due(r); return <article key={r.styleId} className="tv-result">
    <button type="button" onClick={() => onJob(r)}><strong>{jobText(r)}</strong><span>{r.styleNo}</span><b className={tone(techTone(r, today))}>{stageOf(r)}</b></button>
    <p>{[r.item, r.buyer, r.merchandiser || 'No merchandiser', d?.date && `${d.what} due ${fmtDate(d.date)}`, r.heldOn && `Meeting ${fmtDate(r.heldOn)}`, r.line && `Line ${r.line}`, r.sewingStart && `Sewing ${fmtDate(r.sewingStart)}`, need === 'dept' ? `Waits for ${r.preWait.join(', ')}` : ''].filter(Boolean).join(' · ')}</p>
    {r.problems.map((x) => <p key={x.check} className="is-due">{x.check}: {x.note}</p>)}
    <div className="tv-item"><dl><div><dt>Order</dt><dd>{fmtNum(r.qty)}</dd></div><div><dt>Size set</dt><dd>{r.checksDone}/{r.checks}</dd></div><div><dt>Points open</dt><dd>{r.points.length ? `${openPoints(r).length}/${r.points.length}` : '—'}</dd></div><div><dt>Ship</dt><dd>{r.shipDate ? short(r.shipDate) : '—'}</dd></div></dl></div>
  </article>; }}</Found>;
}
