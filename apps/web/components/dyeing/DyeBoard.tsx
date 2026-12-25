'use client';
import { displayJobNo } from '../../lib/display';
import React, { useMemo } from 'react';
import { Card, Entry, Flow, isOpen, kgOf, Line, loadPct, MachineTile, machineTiles, onTimePct, outside, Rules, stageOf, stages } from '../../lib/dyeing';
import { fmtDate, fmtNum } from '../../lib/format';
import { isFiltered, QualityFilter, showPct, Tone } from '../../lib/quality';
import { sum } from '../../lib/yarn';
import { colourKnown, greigeToDye, Machine } from '../fabric/desk';
import { Board, CardT, Found, short, SideLine, SideList, tone } from '../yarnknit/shared';
import { byPart } from './DyeSheet';
import './dyeing.css';

const kg = (n: number) => fmtNum(Math.round(n)), byDue = (a: Line, b: Line) => (a.tpe || '9').localeCompare(b.tpe || '9') || b.balance - a.balance;
/** What can be put on a machine now: planned in-house, lab dip approved, greige in the store. */
export const readyKg = (l: Line, allow?: number) => (l.status === 'Loading pending' && l.labdip === 'Approved' && l.greige > 0 && colourKnown(l) ? Math.max(0, greigeToDye(l, allow) - l.allocated) : 0);
export const noDip = (l: Line) => l.labdip !== 'Approved' && ['Plan pending', 'Loading pending', 'WO pending', 'WO approval', 'Not sent'].includes(l.status);

const busy = (t: MachineTile) => t.today.length > 0 || t.late.length > 0 || Boolean(t.next);
type Props = { lines: Line[]; /** the filtered lines, before the stage is chosen */ pool: Line[]; flow: Flow[]; machines: Machine[]; batches: Card[]; ent: Record<string, Entry[]>; rules: Rules; today: string; reportDate: string; period: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; onLine: (l: Line) => void; onBatch: (o: { batch?: Card; m?: string; d?: string }) => void; canPlan: boolean };
/** Where the fabric of every job is, what each dyeing machine does today, and what is out of the house. */
export default function DyeBoard({ lines, pool, flow, machines, batches, ent, rules, today, reportDate, period, filter, setFilter, filters, onLine, onBatch, canPlan }: Props) {
  const found = isFiltered(filter), open = useMemo(() => lines.filter(isOpen), [lines]), stage = useMemo(() => stages(pool).filter((s) => s.lines), [pool]), places = useMemo(() => outside(lines), [lines]);
  const tiles = useMemo(() => { const ids = new Set(lines.map((l) => l.id)), all = machineTiles(machines, batches, ent, today, rules); return found ? all.filter((t) => [...t.today, ...t.late, ...(t.next ? [t.next] : [])].some((b) => b.parts.some((p) => ids.has(p.i)))) : all; }, [machines, batches, ent, today, rules, lines, found]);
  const late = open.filter((l) => l.late).sort(byDue), ready = open.filter((l) => readyKg(l) > 0.5).sort(byDue), dip = open.filter(noDip).sort(byDue), qc = lines.filter((l) => l.offered > 0.5 || l.status === 'QC pending').sort(byDue);
  const dyed = kgOf(flow, 'dyed'), gone = kgOf(flow, 'delivered'), onTime = onTimePct(flow), load = loadPct(tiles, rules), short1 = tiles.filter((t) => t.late.length).length;
  const cards: CardT[] = [
    ['Dyed', kg(dyed), 'kg', ''], ['Machine load', found ? '—' : showPct(load), short1 ? `${short1} ${short1 === 1 ? 'machine' : 'machines'} behind` : 'of the safe load today', found || load === null ? '' : short1 ? 'due' : load >= 80 ? 'done' : 'mid'],
    ['To deliver', kg(sum(open, (l) => l.balance)), `kg · ${fmtNum(open.length)} colours`, ''], ['Late', kg(sum(late, (l) => l.balance)), `kg · ${fmtNum(late.length)} colours`, late.length ? 'due' : 'done'],
    ['Ready to load', kg(sum(ready, (l) => readyKg(l))), 'kg', ready.length ? 'mid' : 'done'], ['Lab dip missing', kg(sum(dip, (l) => l.required)), `kg · ${fmtNum(dip.length)} colours`, dip.length ? 'mid' : 'done'],
    ['At QC', kg(sum(qc, (l) => l.offered)), 'kg', qc.length ? 'mid' : 'done'], ['Delivered', kg(gone), onTime === null ? 'kg' : `kg · ${showPct(onTime)} in time`, onTime === null ? '' : onTime >= 90 ? 'done' : onTime >= 70 ? 'mid' : 'due'],
  ];
  const item = (l: Line, mid: string, right: string, c: Tone) => <SideLine key={l.id} name={displayJobNo(l.job, l.buyer)} sub={l.colour} mid={mid} right={right} color={c} onClick={() => onLine(l)} />;
  return (
    <Board name="Dyeing" section="Dyeing & Finishing" period={`${period} · report ${fmtDate(reportDate)}`} hint="Job, colour, fabric or batch" filter={filter} setFilter={setFilter} filters={filters} cards={cards} legend={[['done', 'In time'], ['mid', 'Needs attention'], ['due', 'Late'], ['', 'Nothing planned']]}
      side={found ? <FoundLines lines={lines} onLine={onLine} /> : <>
        <SideList title="Late against T&A" items={late.map((l) => item(l, `${kg(l.balance)} kg`, `${fmtNum(l.late)} d`, 'due'))} />
        <SideList title="Ready to load" items={ready.map((l) => item(l, `${kg(readyKg(l))} kg`, l.tpe ? short(l.tpe) : '', l.late ? 'due' : 'mid'))} />
        <SideList title="Lab dip missing" items={dip.map((l) => item(l, `${kg(l.required)} kg`, l.labdip === 'Not recorded' ? 'None' : l.labdip, l.labdip === 'Rejected' ? 'due' : 'mid'))} />
        <SideList title="At QC" items={qc.map((l) => item(l, `${kg(l.offered)} kg`, l.test === 'Fail' || l.inspection === 'Fail' ? 'Fail' : l.test !== 'Pass' ? 'Lab test' : l.inspection !== 'Pass' ? 'Inspection' : 'Deliver', l.test === 'Fail' || l.inspection === 'Fail' ? 'due' : 'mid'))} />
      </>}>
      <div><h3>Where the fabric is</h3>{!stage.length && <p className="tv-none">Nothing open here</p>}<div className="qc-lines dy-stages">
        {stage.map((s) => <button type="button" key={s.status} className={`qc-line ${tone(s.late ? 'due' : 'mid')}`} aria-pressed={filter.line === stageOf(s.status)} onClick={() => setFilter({ ...filter, line: filter.line === stageOf(s.status) ? '' : stageOf(s.status) })}><span><strong className="ct-name">{stageOf(s.status)}</strong><em>{kg(s.kg)}</em></span><i className="ct-meter" title={`${kg(s.lateKg)} kg late`}><i style={{ width: `${s.kg ? (s.lateKg / s.kg) * 100 : 0}%` }} /></i><dl><span>Colours <b>{fmtNum(s.lines)}</b></span><span className={s.late ? 'is-bad' : ''}><b>{s.late ? `${fmtNum(s.late)} late` : 'In time'}</b></span></dl></button>)}
      </div></div>
      <div><h3>Machines today</h3>{!tiles.length && <p className="tv-none">{found ? 'No machine has this fabric' : 'No machines yet'}</p>}<div className="qc-lines">
        {tiles.filter(busy).map((t) => { const b = t.late[0] || t.today[0] || t.next; return <button type="button" key={t.id} className={`qc-line ${tone(t.tone)}`} onClick={() => b && onBatch({ batch: b })}>
          <span><strong>{t.id}</strong><em>{t.kg ? <>{kg(t.kg)}<small> kg</small></> : <span className="yk-none">{t.late.length ? 'Behind' : 'No batch'}</span>}</em></span>
          <small>{t.today.length ? <><b>{t.today[0].c}</b>{t.today.length > 1 ? ` · ${t.today.slice(1).map((x) => x.c).join(' · ')}` : ''}</> : t.late.length ? <b>{t.late[0].c}</b> : `${kg(t.cap)} kg a batch`}</small>
          {t.today.length > 0 && <i className="ct-meter" title={`${kg(t.dyed)} of ${kg(t.kg)} kg dyed`}><i style={{ width: `${t.kg ? Math.min(100, (t.dyed / t.kg) * 100) : 0}%` }} /></i>}
          <dl><span>{t.today.length ? <>Filled <b>{showPct(t.fill)}</b></> : ''}</span><span className={t.late.length ? 'is-bad' : ''}><b>{t.today.length || t.late.length ? t.note : ''}</b></span></dl>
          <small>{t.next ? `Next ${short(t.next.d)} · ${t.next.c}` : 'Nothing next'}</small>
        </button>; })}
      </div>{tiles.some((t) => !busy(t)) && <div className="dy-idle"><span>No batch</span>{tiles.filter((t) => !busy(t)).map((t) => <button type="button" key={t.id} disabled={!canPlan} title={`Batch on ${t.id}`} onClick={() => onBatch({ m: t.id, d: today })}><b>{t.id}</b> {kg(t.cap)} kg</button>)}</div>}</div>
      {places.length > 0 && <div><h3>Out of the house</h3><div className="qc-lines">{places.slice(0, 24).map((o) => <button type="button" key={o.key} className={`qc-line ${tone(o.late ? 'due' : 'done')}`} aria-pressed={o.what === 'Dyeing' ? filter.floor === o.name : filter.q === o.name} disabled={o.what !== 'Dyeing'} onClick={() => setFilter({ ...filter, floor: filter.floor === o.name ? '' : o.name })}><span><strong className="ct-name">{o.name}</strong><em>{kg(o.kg)}</em></span><small>{o.what}{o.since ? ` · since ${short(o.since)}` : ''}</small><dl><span>Colours <b>{fmtNum(o.lines.length)}</b></span><span className={o.late ? 'is-bad' : ''}><b>{o.late ? `${fmtNum(o.late)} late` : 'In time'}</b></span></dl></button>)}</div></div>}
    </Board>
  );
}

function FoundLines({ lines, onLine }: { lines: Line[]; onLine: (l: Line) => void }) {
  const list = useMemo(() => [...lines].filter((l) => l.status !== 'No quantity').sort((a, b) => Number(!isOpen(a)) - Number(!isOpen(b)) || byDue(a, b)), [lines]);
  return <Found list={list} one="colour" many="colours">{(l) => { const c: Tone = l.late ? 'due' : l.status === 'Delivered' ? 'done' : l.status === 'Item' ? '' : 'mid'; return <article key={l.id} className="tv-result">
    <button type="button" onClick={() => onLine(l)}><strong>{displayJobNo(l.job, l.buyer)}</strong><span>{l.colour}</span><b className={tone(c)}>{stageOf(l.status)}</b></button>
    <p>{[l.f, l.factory, l.tpe && `T&A ${short(l.tpe)}${l.late ? `, ${fmtNum(l.late)} days late` : ''}`, l.ship && `Ship ${fmtDate(l.ship)}`, l.merch, byPart(l, l.short) && `Still to deliver: ${byPart(l, l.short)} kg`, ...l.out.map((o) => `${kg(o.kg)} kg at ${o.at}`)].filter(Boolean).join(' · ')}</p>
    <div className="tv-item"><dl><div><dt>Order</dt><dd>{kg(l.required)}</dd></div><div><dt>Greige</dt><dd>{kg(l.greige)}</dd></div><div><dt>Dyed</dt><dd>{kg(l.dyed)}</dd></div><div><dt>Delivered</dt><dd>{kg(l.delivered)}</dd></div></dl></div>
  </article>; }}</Found>;
}
