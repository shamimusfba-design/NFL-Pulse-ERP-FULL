'use client';
import React, { useMemo } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { group } from '../../lib/ie';
import { addDays, Breakdown, Change, isOpen, moveText, placeOf, since, spent, totals, TypeRow, typeTone, waited } from '../../lib/machines';
import { QualityFilter } from '../../lib/quality';
import { sum } from '../../lib/yarn';
import { Board, CardT, Found, short, SideLine, SideList, tone } from '../yarnknit/shared';
import { LIMIT } from '../../lib/limits';

export const HINT = 'Machine, line, job or mechanic';
const state = (b: Breakdown, now: number) => (b.startedAt ? 'mid' : waited(b, now) > LIMIT.machineWait ? 'due' : 'mid') as 'mid' | 'due';

export default function MachineBoard({ types, breakdowns, moves, untyped, today, now, filter, setFilter, filters, found, onType, onBreak }: { types: TypeRow[]; breakdowns: Breakdown[]; moves: Change[]; /** machines of running jobs whose type is not written */ untyped: number; today: string; now: number; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; found: boolean; onType: (t: TypeRow) => void; onBreak: (b: Breakdown) => void }) {
  const open = useMemo(() => breakdowns.filter(isOpen).sort((a, b) => Number(!!a.startedAt) - Number(!!b.startedAt) || a.reportedAt.localeCompare(b.reportedAt)), [breakdowns]), waiting = open.filter((b) => !b.startedAt), month = useMemo(() => since(breakdowns, addDays(today, -29)), [breakdowns, today]), t = totals(month);
  const all = sum(types, (x) => x.total + x.rent), down = sum(types, (x) => x.down), ready = sum(types, (x) => x.ready), need = sum(types, (x) => x.need), lack = sum(types, (x) => x.short), soon = types.filter((x) => x.most > 0).sort((a, b) => (a.shortOn || '').localeCompare(b.shortOn || '')), longest = Math.max(0, ...waiting.map((b) => waited(b, now)));
  const floors = useMemo(() => [...group(month.filter((b) => b.floor), (b) => b.floor)].map(([name, l]) => ({ name, count: l.length, open: l.filter(isOpen), stop: sum(l, (b) => b.stopMinutes || 0) })).sort((a, b) => b.open.length - a.open.length || b.count - a.count), [month]);
  const many = new Set(types.map((x) => x.factory)).size > 1;
  const cards: CardT[] = [
    ['Machines', fmtNum(all), `${fmtNum(sum(types, (x) => x.rent))} rented`, ''], ['Ready', fmtNum(ready), all ? `${Math.round((ready / all) * 100)}%` : 'no machine list', 'done'], ['Broken', fmtNum(down), `${fmtNum(open.length)} reported`, down ? 'due' : 'done'], ['Waiting for a mechanic', fmtNum(waiting.length), waiting.length ? `longest ${spent(longest)}` : 'machines', waiting.length ? (longest > LIMIT.machineWait ? 'due' : 'mid') : 'done'],
    ['Needed today', fmtNum(need), untyped ? `+ ${fmtNum(untyped)} without type` : 'by the line plan', ''], ['Short today', fmtNum(lack), 'machines', lack ? 'due' : 'done'], ['Breakdowns', fmtNum(t.count), 'in 30 days', ''], ['Repair time', t.repair === null ? '—' : spent(t.repair), t.wait === null ? 'no repair yet' : `after ${spent(t.wait)} waiting`, ''],
  ];
  const broken = (b: Breakdown) => <SideLine key={b.id} name={placeOf(b)} sub={`${b.type}${b.machineNo ? ` ${b.machineNo}` : ''}`} mid={b.startedAt ? `${b.problem} · ${b.mechanic}` : b.problem} right={b.startedAt ? 'In repair' : spent(waited(b, now))} color={state(b, now)} onClick={() => onBreak(b)} />;
  return (
    <Board name="Machine board" section="MIS & IT" period={fmtDate(today)} hint={HINT} filter={filter} setFilter={setFilter} filters={filters} cards={cards} legend={[['done', 'Enough'], ['mid', `Short within ${LIMIT.machineLook} days`], ['due', 'Short today']]}
      side={found ? <Found list={[...open, ...types]} one="result" many="results">{(x) => ('row' in x ? <TypeCard key={x.row} t={x} onOpen={onType} /> : <article key={x.id} className="tv-result"><button type="button" onClick={() => onBreak(x)}><strong>{placeOf(x)}</strong><span>{x.type}{x.machineNo ? ` ${x.machineNo}` : ''}</span><b className={tone(state(x, now))}>{x.startedAt ? 'In repair' : `Waiting ${spent(waited(x, now))}`}</b></button><p>{[x.problem, x.floor, x.mechanic].filter(Boolean).join(' · ')}</p></article>)}</Found> : <>
        <SideList title="Broken now" items={open.map(broken)} />
        <SideList title={`Short within ${LIMIT.machineLook} days`} items={soon.map((x) => <SideLine key={x.row} name={x.name} sub={x.factory} mid={`${fmtNum(x.peak)} needed, ${fmtNum(x.ready)} ready`} right={`${fmtNum(x.most)} short · ${x.shortOn === today ? 'Today' : short(x.shortOn)}`} color={x.short ? 'due' : 'mid'} onClick={() => onType(x)} />)} />
        <SideList title="Machines to move" items={moves.map((m) => <SideLine key={m.id} name={`Line\u00a0${m.line}`} sub="" mid={moveText(m.moves)} right={m.date === today ? 'Today' : short(m.date)} color={m.date <= addDays(today, 1) ? 'mid' : ''} />)} />
      </>}>
      <div><h3>Machine types</h3>{!types.length && <p className="tv-none">No machine list yet</p>}<div className="qc-lines dy-stages">{types.slice(0, 30).map((x) => <button type="button" key={x.row} className={`qc-line ${tone(typeTone(x))}`} aria-pressed={filter.line === x.name} onClick={() => setFilter({ ...filter, line: filter.line === x.name ? '' : x.name })}><span><strong className="ct-name">{x.name}{many && <small> {x.factory}</small>}</strong><em>{fmtNum(x.ready)}</em></span><i className="ct-meter" title={`${fmtNum(x.need)} needed, ${fmtNum(x.ready)} ready`}><i style={{ width: `${x.ready ? Math.min(100, (x.need / x.ready) * 100) : x.need ? 100 : 0}%` }} /></i><dl><span>Needed <b>{fmtNum(x.need)}</b></span><span className={x.short || x.down ? 'is-bad' : ''}><b>{!x.listed ? 'Not in list' : x.short ? `${fmtNum(x.short)} short` : x.down ? `${fmtNum(x.down)} broken` : ''}</b></span></dl></button>)}</div></div>
      {floors.length > 0 && <div><h3>Breakdowns by floor, 30 days</h3><div className="qc-lines">{floors.slice(0, 18).map((f) => <button type="button" key={f.name} className={`qc-line ${tone(f.open.some((b) => state(b, now) === 'due') ? 'due' : f.open.length ? 'mid' : 'done')}`} aria-pressed={filter.floor === f.name} onClick={() => setFilter({ ...filter, floor: filter.floor === f.name ? '' : f.name })}><span><strong className="ct-name">{f.name}</strong><em>{fmtNum(f.count)}</em></span><dl><span>Stopped <b>{f.stop ? spent(f.stop) : '—'}</b></span><span className={f.open.length ? 'is-bad' : ''}><b>{f.open.length ? `${fmtNum(f.open.length)} open` : ''}</b></span></dl></button>)}</div></div>}
    </Board>
  );
}
function TypeCard({ t, onOpen }: { t: TypeRow; onOpen: (t: TypeRow) => void }) {
  return <article className="tv-result"><button type="button" onClick={() => onOpen(t)}><strong>{t.name}</strong><span>{t.factory}</span><b className={tone(typeTone(t))}>{t.short ? `${fmtNum(t.short)} short` : t.most ? `${fmtNum(t.most)} short ${short(t.shortOn)}` : 'Enough'}</b></button>{t.lines.length > 0 && <p>Lines {t.lines.join(', ')}</p>}<div className="tv-item"><dl><div><dt>Total</dt><dd>{fmtNum(t.total + t.rent)}</dd></div><div><dt>Broken</dt><dd>{fmtNum(t.down)}</dd></div><div><dt>Needed</dt><dd>{fmtNum(t.need)}</dd></div><div><dt>Free</dt><dd>{fmtNum(t.idle)}</dd></div></dl></div></article>;
}
