'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { fmtDay, fmtNum } from '../../lib/format';
import { orderOf } from '../../lib/room';
import { nextPart, topOf, Tv, tvOf, TvRow } from '../../lib/sample-tv';
import { monthText } from '../../lib/week';
import TvBoard from '../tv/TvBoard';
import { RoomPage, RoomProps } from './room';
import '../trims/tv-board.css';
import './sample-tv.css';

/** The TV of the sample room: one page, only the table changes by itself. */
export default function SampleTv() { return <RoomPage title="Sample TV">{(p) => <Board {...p} />}</RoomPage>; }

type Tab = keyof Tv['tables'];
const TABS: [Tab, string][] = [['due', 'Deadline today'], ['late', 'Deadline passed'], ['sew', 'Sewing plan today'], ['cut', 'Cutting plan today']], PART = 6, SECONDS = 12;
const HUES = ['#3987e5', '#199e70', '#c98500', '#9085e9', '#d55181', 'var(--tv-idle)'];
const pcs = (n: number) => `${fmtNum(n)} pcs`, weekday = (day: string) => new Date(day).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }), shortMonth = (m: string) => new Date(`${m}-01`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
const Box = ({ title, note, className = '', children }: { title: string; note?: React.ReactNode; className?: string; children: React.ReactNode }) => <section className={`st-box ${className}`}><h3>{title}{note && <small>{note}</small>}</h3>{children}</section>;

function Board({ d }: RoomProps) {
  const v = useMemo(() => tvOf(d), [d]), [full, setFull] = useState(false), { quality: q, month: m, day } = v, first = (Object.keys(v.tables) as Tab[]).find((k) => v.tables[k].length) || 'due';
  const cards: [string, string, string, string][] = [
    ['Running', fmtNum(v.running.styles), `styles, ${pcs(v.running.pcs)}`, ''], ['Deadline today', fmtNum(v.due.styles), `styles, ${pcs(v.due.pcs)}`, v.due.styles ? 'mid' : ''], ['Deadline passed', fmtNum(v.late.styles), `styles, ${pcs(v.late.pcs)}`, v.late.styles ? 'due' : 'done'],
    ...(v.today ? [['Sewing target today', fmtNum(v.today), 'pcs', ''] as [string, string, string, string]] : []),
    ...(day?.target ? [[`Achieved ${fmtDay(day.day)}`, `${fmtNum((day.made / day.target) * 100)}%`, `${fmtNum(day.made)} of ${pcs(day.target)}`, day.made >= day.target ? 'done' : 'mid'] as [string, string, string, string]] : []),
    ...(m.pct !== null ? [[`Achieved ${monthText(m.id)}`, `${m.pct}%`, `${fmtNum(m.made)} of ${pcs(m.target)}`, m.pct >= 100 ? 'done' : 'mid'] as [string, string, string, string]] : []),
  ];
  const rates: [string, number | null][] = q ? [['On time', q.onTimePct], ['RFT', q.rft], ['Remake', q.remakePct]] : [], shown = rates.filter(([, n]) => n !== null), worked = v.lines.some((l) => l.today || l.target || l.made);
  return <TvBoard className="st-tv" title="Sample Room" tools={null} onFull={setFull}>
    <section className="st-cards">{cards.map(([label, value, unit, c]) => <div key={label} className={`tv-card is-${c}`}><span>{label}</span><strong>{value}</strong><small>{unit}</small></div>)}</section>
    <div className="st-row is-mid">
      <Box title="Delivery by date" note={v.after.styles > 0 && `Later: ${fmtNum(v.after.styles)} styles, ${pcs(v.after.pcs)}`}><Dates v={v} today={d.today} /></Box>
      <Box title="Sample type"><Kinds v={v} /></Box>
      <Box title="Buyer wise load"><Buyers v={v} /></Box>
    </div>
    <div className={`st-row is-low${worked ? '' : ' is-two'}`}>
      {worked && <Box title="Sewing lines, pcs"><Lines v={v} /></Box>}
      <Lists key={first} v={v} full={full} first={first} />
      <Box title="Load, next 7 days"><table className="st-table is-load"><thead><tr><th>Day</th><th className="n">Sewing</th><th className="n">Cutting</th></tr></thead><tbody>{v.load.map((x) => <tr key={x.day}><td>{x.day === d.today ? 'Today' : weekday(x.day)} {fmtDay(x.day)}</td><Load n={x.sew} /><Load n={x.cut} /></tr>)}</tbody></table></Box>
    </div>
    <div className={`st-row is-end${shown.length ? '' : ' is-three'}`}>
      <Box title="Present status, styles"><div className="st-stages">{[...v.stages].sort((a, b) => orderOf(a.id) - orderOf(b.id)).map((x) => <div key={x.id}><strong>{fmtNum(x.n)}</strong><span>{x.id}</span></div>)}{!v.stages.length && <p className="tv-none">No running sample</p>}</div></Box>
      {shown.length > 0 && <Box title="Delivery" note={monthText(q!.id)}><dl className="st-rates">{shown.map(([name, n]) => <div key={name}><dt>{name}</dt><dd>{n}%</dd></div>)}</dl></Box>}
      <Box title="Daily production" note={monthText(m.id)}><Daily v={v} /></Box>
      <Box title="Achievement by month"><div className="st-cols">{v.months.map((x) => <div key={x.month} title={`${monthText(x.month)}: ${fmtNum(x.made)} of ${pcs(x.target)}`}><b>{x.pct}%</b><i><u className={x.pct >= 100 ? 'is-done' : undefined} style={{ height: `${Math.min(100, (x.pct / Math.max(100, ...v.months.map((y) => y.pct))) * 100)}%` }} /></i><span>{shortMonth(x.month)}</span></div>)}{!v.months.length && <p className="tv-none">No month target</p>}</div></Box>
    </div>
  </TvBoard>;
}

const Load = ({ n }: { n: number | null }) => <td className="n">{n === null ? '–' : <b className={n > 100 ? 'is-due' : n ? 'is-done' : ''}>{fmtNum(n)}%</b>}</td>;
/** Styles are the columns, pcs stand below them: two scales in one chart would mislead. */
function Dates({ v, today }: { v: Tv; today: string }) {
  const top = Math.max(1, ...v.dates.map((x) => x.styles));
  return <div className="st-dates"><div className="st-key"><b>Styles</b><i /><span>Date</span><small>Pcs</small></div>{v.dates.map((x) => <div key={x.id} className={x.id === 'late' ? 'is-late' : x.id === today ? 'is-now' : ''}><b>{fmtNum(x.styles)}</b><i><u style={{ height: `${(x.styles / top) * 100}%` }} /></i><span>{x.id === 'late' ? 'Passed' : x.id === today ? 'Today' : fmtDay(x.id)}</span><small>{fmtNum(x.pcs)}</small></div>)}</div>;
}
function Kinds({ v }: { v: Tv }) {
  const l = topOf(v.kinds, 6), all = l.reduce((n, x) => n + x.n, 0), C = 2 * Math.PI * 38; let at = 0;
  if (!all) return <p className="tv-none">No running sample</p>;
  return <div className="st-ring"><svg viewBox="0 0 100 100" aria-hidden>{l.map((x, i) => { const part = (x.n / all) * C, from = at; at += part; return <circle key={x.id} cx={50} cy={50} r={38} fill="none" stroke={x.id === 'Others' ? HUES[5] : HUES[i]} strokeWidth={17} strokeDasharray={`${Math.max(0.5, part - (l.length > 1 ? 1 : 0))} ${C}`} strokeDashoffset={-from} transform="rotate(-90 50 50)" />; })}<text x={50} y={51} textAnchor="middle">{fmtNum(all)}</text><text x={50} y={61} textAnchor="middle" className="is-unit">styles</text></svg>
    <table className="st-table"><thead><tr><th>Type</th><th className="n">Styles</th><th className="n">Pcs</th></tr></thead><tbody>{l.map((x, i) => <tr key={x.id}><td><i style={{ background: x.id === 'Others' ? HUES[5] : HUES[i] }} />{x.id}</td><td className="n"><b>{fmtNum(x.n)}</b></td><td className="n">{fmtNum(x.pcs)}</td></tr>)}</tbody></table></div>;
}
function Buyers({ v }: { v: Tv }) {
  const l = topOf(v.buyers, 7), top = Math.max(1, ...l.map((x) => x.n));
  if (!l.length) return <p className="tv-none">No running sample</p>;
  return <table className="st-table is-buyers"><thead><tr><th>Buyer</th><th /><th className="n">Styles</th><th className="n">Pcs</th><th className="n">Delayed</th></tr></thead><tbody>{l.map((x) => <tr key={x.id}><td>{x.id}</td><td><span className="st-bar"><i style={{ width: `${((x.n - x.late) / top) * 100}%` }} /><i className="is-late" style={{ width: `${(x.late / top) * 100}%` }} /></span></td><td className="n"><b>{fmtNum(x.n)}</b></td><td className="n">{fmtNum(x.pcs)}</td><td className="n">{x.late ? <b className="is-due">{fmtNum(x.late)}</b> : '–'}</td></tr>)}</tbody></table>;
}
function Lines({ v }: { v: Tv }) {
  const day = v.day, was = (n: number) => (day && n ? fmtNum(n) : '–');
  return <table className="st-table"><thead><tr><th>Line</th>{day && <><th className="n">{fmtDay(day.day)} target</th><th className="n">Made</th><th className="n">%</th></>}<th className="n">Today target</th></tr></thead><tbody>{v.lines.map((l) => { const n = l.target ? Math.round((l.made / l.target) * 100) : null; return <tr key={l.name}><td>{l.name}</td>{day && <><td className="n">{was(l.target)}</td><td className="n">{was(l.made)}</td><td className="n">{n === null ? '–' : <b className={n >= 100 ? 'is-done' : n >= 80 ? 'is-mid' : 'is-due'}>{n}%</b>}</td></>}<td className="n"><b>{l.today ? fmtNum(l.today) : '–'}</b></td></tr>; })}</tbody></table>;
}
/** One table at a time. On the TV it goes on by itself, part by part; on a page all rows of the chosen one stand below each other. */
function Lists({ v, full, first }: { v: Tv; full: boolean; first: Tab }) {
  const [{ tab, at }, set] = useState({ tab: first, at: 0 }), all = v.tables[tab], from = at * PART < all.length ? at * PART : 0, rows = full ? all.slice(from, from + PART) : all, plan = tab === 'sew' || tab === 'cut';
  const sizes = useMemo(() => TABS.map(([k]): [Tab, number] => [k, v.tables[k].length]), [v]);
  useEffect(() => { if (!full) return; const t = setTimeout(() => set(nextPart(sizes, tab, at, PART)), SECONDS * 1000); return () => clearTimeout(t); }, [full, sizes, tab, at]);
  const last: [string, (r: TvRow) => React.ReactNode][] = tab === 'sew' ? [['Line', (r) => r.line || '–']] : tab === 'cut' ? [] : [['Status', (r) => r.status], ...(tab === 'late' ? [['Late', (r) => <b className="is-due">{fmtNum(r.days)} d</b>] as [string, (r: TvRow) => React.ReactNode], ...(all.some((r) => r.reason) ? [['Reason', (r) => r.reason || '–'] as [string, (r: TvRow) => React.ReactNode]] : [])] : [])];
  return <section className="st-box st-lists"><div className="st-tabs" role="group" aria-label="Table">{TABS.map(([k, name]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => set({ tab: k, at: 0 })}>{name} <b>{fmtNum(v.tables[k].length)}</b></button>)}</div>
    {all.length ? <div className="st-scroll"><table className="st-table"><thead><tr><th>Buyer</th><th>Style</th><th>Type</th>{plan && <th>Colour</th>}<th className="n">Pcs</th><th className="n">Delivery</th>{last.map(([h]) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r) => <tr key={r.id}><td>{r.buyer}</td><td className="is-style">{r.style}</td><td>{r.kind}</td>{plan && <td>{r.colours}</td>}<td className="n"><b>{fmtNum(r.pcs)}</b></td><td className="n">{r.date ? fmtDay(r.date) : '–'}</td>{last.map(([h, g]) => <td key={h}>{g(r)}</td>)}</tr>)}</tbody></table></div> : <p className="tv-none">None</p>}
    {full && all.length > PART && <p className="st-part">{fmtNum(from + 1)} to {fmtNum(from + rows.length)} of {fmtNum(all.length)}</p>}</section>;
}
/** Pieces of each day as a line, the target dashed. */
function Daily({ v }: { v: Tv }) {
  const l = v.month.days.filter((x) => x.made || x.target), top = Math.max(1, ...l.flatMap((x) => [x.made, x.target])), at = (n: number, i: number) => `${l.length > 1 ? (i / (l.length - 1)) * 100 : 50},${(1 - n / top) * 100}`, best = l.reduce((n, x) => Math.max(n, x.made), 0), worked = l.filter((x) => x.made);
  if (!worked.length) return <p className="tv-none">No production entered</p>;
  return <div className="st-daily"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Pieces of each day against the target"><polyline className="is-target" points={l.map((x, i) => at(x.target, i)).join(' ')} /><polyline points={l.map((x, i) => at(x.made, i)).join(' ')} /></svg><p><span>{fmtDay(l[0].day)}</span><span><i />Made, average {fmtNum(v.month.made / worked.length)}, best {fmtNum(best)}</span><span><i className="is-target" />Target</span><span>{fmtDay(l.at(-1)!.day)}</span></p></div>;
}
