'use client';
import React from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { absentTone, Dept, HrData, isHoliday, Paper, paperState, PointRow, paperTone, sewingCheck, Sums } from '../../lib/hr';
import { QualityFilter, showPct } from '../../lib/quality';
import { Board, CardT, Found, short, SideLine, SideList, tone } from '../yarnknit/shared';
import { LIMIT } from '../../lib/limits';

export const HINT = 'Department, licence or point';
export const hours = (v: number | null) => (v === null ? '—' : `${v.toFixed(1)} h`);
export const left = (p: Paper) => (p.daysLeft === null ? 'No expiry' : p.daysLeft < 0 ? `${fmtNum(-p.daysLeft)} days over` : p.daysLeft === 0 ? 'Ends today' : `${fmtNum(p.daysLeft)} days left`);

export default function HrBoard({ data, depts, papers, points, all, period, filter, setFilter, filters, found, onDept, onPaper }: { data: HrData; depts: Dept[]; papers: Paper[]; points: PointRow[]; all: Sums; period: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; found: boolean; onDept: (d: Dept) => void; onPaper: (p: Paper) => void }) {
  const open = points.filter((x) => !x.doneOn), late = open.filter((x) => x.late), due = papers.filter((p) => paperTone(p) !== 'done'), over = due.filter((p) => p.state === 'EXPIRED'), missing = isHoliday(data.to) ? [] : depts.filter((x) => !x.entered), bad = depts.filter((x) => (x.absentPct ?? 0) >= LIMIT.absentAmber), sewing = sewingCheck(data, filter.buyer);
  const cards: CardT[] = [
    ['On roll', all.days ? fmtNum(all.onRoll) : '—', all.days > 1 ? `average of ${all.days} days` : 'people', ''], ['Present', all.days ? fmtNum(all.present) : '—', showPct(all.pct), all.days ? 'done' : ''], ['Absent', all.days ? fmtNum(all.absent) : '—', showPct(all.absentPct), absentTone(all.absentPct)], ['Leave', all.days ? fmtNum(all.leave) : '—', 'people', ''],
    ['Late', fmtNum(all.late), 'came late', all.late ? 'mid' : ''], ['Overtime', `${fmtNum(all.ot)} h`, `${hours(all.otEach)} each`, (all.otEach ?? 0) > LIMIT.otHours ? 'due' : ''], ['Licences', fmtNum(due.length), over.length ? `${fmtNum(over.length)} expired` : 'to renew', over.length ? 'due' : due.length ? 'mid' : 'done'], ['Audit points', fmtNum(open.length), late.length ? `${fmtNum(late.length)} late` : 'open', late.length ? 'due' : open.length ? 'mid' : 'done'],
  ];
  const pointLine = (x: PointRow) => <SideLine key={x.id} name={x.department} sub={x.point} mid={x.paper.name} right={x.late ? `Late ${short(x.dueOn)}` : short(x.dueOn)} color={x.late ? 'due' : 'mid'} onClick={() => onPaper(x.paper)} />, paperLine = (p: Paper) => <SideLine key={p.id} name={p.name} sub={p.factoryCode} mid={paperState(p) === 'APPLIED' ? 'Applied' : ''} right={left(p)} color={paperTone(p)} onClick={() => onPaper(p)} />;
  const many = new Set(depts.map((x) => x.factory)).size > 1;
  return (
    <Board name="People and licences" section="HR, Admin & Compliance" period={period} hint={HINT} filter={filter} setFilter={setFilter} filters={filters} cards={cards} legend={[['done', `Absent under ${LIMIT.absentAmber}%`], ['mid', `From ${LIMIT.absentAmber}%`], ['due', `From ${LIMIT.absentRed}%`], ['', 'Not entered']]}
      side={found ? <Found list={[...depts, ...papers]} one="result" many="results">{(x) => ('roll' in x ? <article key={x.id} className="tv-result"><button type="button" onClick={() => onDept(x)}><strong>{x.name}</strong><span>{x.factory}</span><b className={tone(absentTone(x.absentPct))}>{x.pct === null ? 'Not entered' : `${showPct(x.pct)} present`}</b></button>{x.remarks && <p>{x.remarks}</p>}<div className="tv-item"><dl><div><dt>On roll</dt><dd>{fmtNum(x.roll)}</dd></div><div><dt>Present</dt><dd>{x.days ? fmtNum(x.present) : '—'}</dd></div><div><dt>Absent</dt><dd>{x.days ? fmtNum(x.absent) : '—'}</dd></div><div><dt>Leave</dt><dd>{x.days ? fmtNum(x.leave) : '—'}</dd></div><div><dt>Overtime</dt><dd>{hours(x.otEach)}</dd></div></dl></div></article>
        : <article key={x.id} className="tv-result"><button type="button" onClick={() => onPaper(x)}><strong>{x.name}</strong><span>{x.factoryCode}</span><b className={tone(paperTone(x))}>{left(x)}</b></button><p>{[x.authority, x.referenceNo, x.expiresOn && `Ends ${fmtDate(x.expiresOn)}`, x.findings.some((f) => !f.doneOn) && `${x.findings.filter((f) => !f.doneOn).length} open points`].filter(Boolean).join(' · ')}</p></article>)}</Found> : <>
        {missing.length > 0 && <SideList title={`Not entered ${short(data.to)}`} items={missing.map((x) => <SideLine key={x.id} name={x.name} sub={x.factory} mid={`${fmtNum(x.roll)} people`} right={`Last ${short(x.last)}`} color="mid" onClick={() => onDept(x)} />)} />}
        <SideList title={`Absent ${LIMIT.absentAmber}% or more`} items={bad.map((x) => <SideLine key={x.id} name={x.name} sub={x.factory} mid={`${fmtNum(x.absent)} of ${fmtNum(x.onRoll)}`} right={showPct(x.absentPct)} color={absentTone(x.absentPct)} onClick={() => onDept(x)} />)} />
        {sewing && <SideList title="Sewing people" items={[<SideLine key="s" name="HR" sub={fmtNum(sewing.hr)} mid={`IE on the lines ${fmtNum(sewing.ie)}`} right={sewing.hr === sewing.ie ? 'Same' : `${sewing.ie > sewing.hr ? '+' : '−'}${fmtNum(Math.abs(sewing.ie - sewing.hr))}`} color={sewing.ie > sewing.hr ? 'due' : ''} />]} />}
        <SideList title="Licences to renew" items={due.map(paperLine)} />
        <SideList title="Audit points" items={open.map(pointLine)} />
      </>}>
      <div><h3>Departments, present</h3>{!depts.length && <p className="tv-none">No attendance yet</p>}<div className="qc-lines hr-tiles">{depts.slice(0, 36).map((x) => <button type="button" key={x.id} className={`qc-line ${tone(absentTone(x.absentPct))}`} aria-pressed={filter.floor === x.name} onClick={() => setFilter({ ...filter, floor: filter.floor === x.name ? '' : x.name })}><span><strong className="ct-name">{x.name}</strong><em>{x.pct === null ? <span className="yk-none">Not entered</span> : showPct(x.pct)}</em></span><i className="ct-meter" title={x.pct === null ? 'Not entered' : `${fmtNum(x.present)} of ${fmtNum(x.onRoll)} present`}><i style={{ width: `${x.pct ?? 0}%` }} /></i><dl><span>{many && `${x.factory} · `}{x.days ? <><b>{fmtNum(x.present)}</b>/{fmtNum(x.onRoll)}</> : <>Roll <b>{fmtNum(x.roll)}</b></>}</span><span className={absentTone(x.absentPct) === 'due' ? 'is-bad' : ''}>{x.days > 0 && <>Absent <b>{fmtNum(x.absent)}</b></>}</span></dl></button>)}</div></div>
      {papers.length > 0 && <div><h3>Licences and audits</h3><div className="qc-lines">{papers.slice(0, 18).map((p) => { const n = p.findings.filter((x) => !x.doneOn).length; return <button type="button" key={p.id} className={`qc-line ${tone(paperTone(p))}`} onClick={() => onPaper(p)}><span><strong className="ct-name">{p.name}</strong></span><dl><span><b>{left(p)}</b></span><span className={n ? 'is-bad' : ''}>{n > 0 && <b>{n} open</b>}</span></dl></button>; })}</div></div>}
    </Board>
  );
}
