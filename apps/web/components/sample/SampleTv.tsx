'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import { newsOf, nextTurn, partOf, topOf, Turn, Tv, tvOf, TvRow } from '../../lib/sample-tv';
import { monthText } from '../../lib/week';
import { Tabs } from '../fabric/kit';
import TvTicker from '../trims/TvTicker';
import TvBoard from '../tv/TvBoard';
import { RoomPage, RoomProps } from './room';
import '../trims/tv-board.css';
import './sample-tv.css';

/** The TV of the sample room, two pages that change by themselves: the plans of today, then where the samples stand. */
export default function SampleTv() { return <RoomPage title="Sample TV">{(p) => <Board {...p} />}</RoomPage>; }

type Tone = '' | 'info' | 'done' | 'mid' | 'due';
type Tile = [label: string, value: string, unit: string, tone: Tone, loud?: boolean];
/** Rows of a list on the TV, and seconds until the next part. */
const PLAN = 8, SMALL = 5, SECONDS = 9;
const HUES = ['#4c8dff', '#2fb574', '#e39a1d', '#a583f5', '#d55181', 'var(--tv-idle)'];
const parts = (n: number, size: number) => Math.ceil(n / size), pcs = (n: number) => `${fmtNum(n)} pcs`, of = (a: number, top: number) => ({ width: `${Math.min(100, (a / Math.max(1, top)) * 100)}%` });

function Board({ d }: RoomProps) {
  const v = useMemo(() => tvOf(d), [d]), news = useMemo(() => newsOf(v), [v]), [full, setFull] = useState(false), [turn, setTurn] = useState<Turn>({ page: 0, n: 0, seen: [0, 0] }), { tables: t } = v;
  const p1 = Math.max(parts(t.cut.length, PLAN), parts(t.sew.length, PLAN), parts(t.due.length, SMALL)), go = (page: Turn['page']) => setTurn((x) => ({ ...x, page, n: 0 }));
  // Only the TV turns the pages: somebody who reads on a PC or a phone chooses the page.
  useEffect(() => { if (!full) return; const timer = setTimeout(() => setTurn((x) => nextTurn(x, p1)), SECONDS * 1000), key = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(0); }; document.addEventListener('keydown', key); return () => { clearTimeout(timer); document.removeEventListener('keydown', key); }; }, [full, turn, p1]);
  const show = (l: TvRow[], size: number) => (full ? partOf(l, size, turn.seen[turn.page]) : l);
  return <TvBoard className="st-tv" title="Sample Section" period={full ? `Page ${turn.page + 1}/2 · ${fmtDate(d.today)}` : undefined} tools={<Tabs value={String(turn.page)} onChange={(k: string) => go(k === '1' ? 1 : 0)} items={[['0', 'Today'], ['1', 'Status']]} />} onFull={setFull} dayKey="sample-tv-day">
    {turn.page ? <Status v={v} show={show} /> : <Today v={v} show={show} />}
    {news.length > 0 && <TvTicker lines={news} label="Main points" />}
  </TvBoard>;
}

type Page = { v: Tv; show: (l: TvRow[], size: number) => TvRow[] };
function Today({ v, show }: Page) {
  const { day, month: m, tables: t } = v, worked = v.lines.some((l) => l.today || l.target || l.made);
  const tiles: Tile[] = [
    ['Running styles', fmtNum(v.running.styles), pcs(v.running.pcs), 'info'], ['Deadline today', fmtNum(v.due.styles), pcs(v.due.pcs), 'mid'], ['Deadline passed', fmtNum(v.late.styles), pcs(v.late.pcs), v.late.styles ? 'due' : 'done', v.late.styles > 0],
    ...(v.today ? [['Sewing target today', fmtNum(v.today), 'pcs', 'info'] as Tile] : []),
    ...(day?.target ? [[`Achieved ${fmtDay(day.day)}`, `${fmtNum((day.made / day.target) * 100)}%`, pcs(day.made), day.made >= day.target ? 'done' : 'mid'] as Tile] : []),
    ...(m.pct !== null ? [[`Achieved ${monthText(m.id)}`, `${m.pct}%`, pcs(m.made), m.pct >= 100 ? 'done' : 'mid'] as Tile] : []),
  ];
  return <>
    <Tiles list={tiles} />
    <div className="st-row is-plans"><Plan name="Today Cut Plan" tone="cut" all={t.cut} show={show} /><Plan name="Today Sewing Plan" tone="sew" all={t.sew} show={show} /></div>
    <div className={`st-row is-low${worked ? '' : ' is-two'}`}>
      {worked && <Lines v={v} />}
      <Box title="Deadline today" note={t.due.length > SMALL && `${fmtNum(t.due.length)} styles`}><List rows={show(t.due, SMALL)} last={['Status', (r) => r.status]} /></Box>
      <Load v={v} />
    </div>
  </>;
}
function Status({ v, show }: Page) {
  const { month: m, quality: q, tables: t } = v, worked = m.days.filter((x) => x.made).length, mine = q && monthText(q.month), half = Math.ceil(v.stages.length / 2);
  const rates: Tile[] = [
    ...(m.pct !== null ? [[`Achieved, ${monthText(m.id)}`, `${m.pct}%`, pcs(m.made), m.pct >= 100 ? 'done' : 'mid'] as Tile] : []), ...(m.avg ? [[`Average a day, ${monthText(m.id)}`, fmtNum(m.avg), 'pcs', 'info'] as Tile] : []),
    ...(q ? ([['On time', q.onTimePct, `${fmtNum(q.onTime || 0)} of ${fmtNum(q.delivered || 0)}`], ['RFT', q.rft, ''], ['Remake', q.remakePct, pcs(q.remake || 0)]] as const).filter(([, n]) => n !== null).map(([name, n, unit]): Tile => [`${name}, ${mine}`, `${n}%`, unit, 'info']) : []),
  ], months = v.months.length > 0 && <div className="st-months"><span>Previous months, achieved</span>{v.months.map((x) => <span key={x.month}>{monthText(x.month)} <b className={x.pct >= 100 ? 'is-done' : undefined}>{x.pct}%</b></span>)}</div>;
  return <>
    {(rates.length > 0 || (!q && months)) && <div className="st-kpis">{rates.length > 0 && <Tiles list={rates} />}{!q && months}</div>}
    {[v.stages.slice(0, half), v.stages.slice(half)].map((l, i) => <Tiles key={i} list={l.map((x): Tile => { const due = / Due$/.test(x.id); return [x.id, fmtNum(x.n), 'styles', due ? 'due' : /Need|Send| ok$/.test(x.id) ? 'mid' : /Complete|Partial/.test(x.id) ? 'done' : 'info', due && x.n > 0]; })} />)}
    <div className="st-row is-a">
      <Box title="Trims and accessories, styles">{bars(v.trims.filter((x) => x.id || x.n).map((x) => ({ id: x.name, n: x.n, parts: [[x.n, x.id === 'NOT_STARTED' ? 'is-due' : x.id === 'ORDERED' ? 'is-mid' : x.id === 'IN_HOUSE' ? 'is-done' : x.id ? '' : 'is-idle']] })))}</Box>
      <Dates v={v} />
      <Kinds v={v} />
    </div>
    <div className="st-row is-b">
      <Box title="Buyer wise, styles" note={<><i className="st-dot is-due" />Delayed</>}>{bars(topOf(v.buyers, 6).map((x) => ({ id: x.id, n: x.n, parts: [[x.n - x.late, ''], [x.late, 'is-due']] })))}</Box>
      <Box title="Deadline passed" note={`${fmtNum(v.late.styles)} styles`}><List rows={show(t.late, q && months ? SMALL - 1 : SMALL)} late last={t.late.some((r) => r.reason) ? ['Reason', (r) => r.reason || r.status] : ['Status', (r) => r.status]} /></Box>
      <Daily v={v} />
    </div>
    {q && months}
  </>;
}

const Tiles = ({ list }: { list: Tile[] }) => <section className="st-tiles" style={{ '--st-n': list.length } as React.CSSProperties}>{list.map(([label, value, unit, tone, loud]) => <div key={label} className={`tv-card is-edge-${tone}${loud ? ' is-due' : ''}`}><span>{label}</span><p><strong>{value}</strong><small>{unit}</small></p></div>)}</section>;
const Box = ({ title, note, children }: { title: string; note?: React.ReactNode; children: React.ReactNode }) => <section className="st-box"><h3>{title}{note && <small>{note}</small>}</h3>{children}</section>;
const STATE: Record<string, string> = { 'Cut ok': 'is-done', Complete: 'is-done', 'Need Cut': 'is-mid', Ready: 'is-mid', Running: 'is-run' };
/** A long name in smaller type instead of a cut one: `room` letters fit in full size. */
const Fit = ({ text, room }: { text: string; room: number }) => (text.length > room ? <span style={{ fontSize: `${Math.max(0.62, room / text.length)}em` }}>{text}</span> : text);
/** A plan of today, large enough to read from the floor. On the TV a long one goes on by itself. */
function Plan({ name, tone, all, show }: { name: string; tone: string; all: TvRow[]; show: Page['show'] }) {
  const rows = show(all, PLAN), from = all.indexOf(rows[0]);
  return <section className={`st-plan is-${tone}`}><h3>{name}<span>{rows.length < all.length && <small>{fmtNum(from + 1)} to {fmtNum(from + rows.length)} of</small>} {fmtNum(all.length)} {all.length === 1 ? 'style' : 'styles'}, {pcs(all.reduce((n, r) => n + r.pcs, 0))}</span></h3>
    {all.length ? <div className="st-scroll"><table data-no-export><thead><tr><th>Buyer</th><th>Style</th><th>Type</th><th className="n">Pcs</th><th>Status</th></tr></thead><tbody>{rows.map((r) => <tr key={r.id}><td><Fit text={r.buyer} room={10} /></td><td><Fit text={r.style} room={12} /></td><td><Fit text={r.kind.replace('Development', 'Dev.')} room={6.8} /></td><td className="n">{fmtNum(r.pcs)}</td><td><b className={STATE[r.status]}>{r.status}</b></td></tr>)}</tbody></table></div> : <p className="st-none">Nothing is planned for today</p>}</section>;
}
function List({ rows, last: [head, text], late }: { rows: TvRow[]; last: [string, (r: TvRow) => string]; late?: boolean }) {
  if (!rows.length) return <p className="st-none">None</p>;
  return <div className="st-scroll"><table className="st-table" data-no-export><thead><tr><th>Buyer</th><th>Style</th><th className="n">{late ? 'Late' : 'Pcs'}</th><th>{head}</th></tr></thead><tbody>{rows.map((r) => <tr key={r.id}><td><Fit text={r.buyer} room={10} /></td><td><b><Fit text={r.style} room={12} /></b></td><td className="n">{late ? <span className="is-due">{fmtNum(r.days)} {r.days === 1 ? 'day' : 'days'}</span> : fmtNum(r.pcs)}</td><td><Fit text={text(r)} room={13} /></td></tr>)}</tbody></table></div>;
}
type Bar = { id: string; n: number; parts: [number, string][]; text?: string };
const bars = (l: Bar[], top = Math.max(1, ...l.map((x) => x.n))) => (l.length ? <div className="st-bars">{l.map((x) => <div key={x.id}><span><Fit text={x.id} room={11} /></span><i>{x.parts.map(([n, tone], i) => n > 0 && <u key={i} className={tone} style={of(n, top)} />)}</i><b>{x.text || fmtNum(x.n)}</b></div>)}</div> : <p className="st-none">None</p>);
/** Made against the target of the last working day; without one, the targets of today. */
function Lines({ v: { day, lines } }: { v: Tv }) {
  return day ? <Box title={`Sewing lines ${fmtDay(day.day)}, made / target`}><div className="st-bars is-lines">{lines.map((l) => <div key={l.name}><span>{l.name}</span><i><u className={l.made >= l.target ? 'is-done' : 'is-mid'} style={of(l.made, l.target || l.made)} /></i><b>{fmtNum(l.made)} / {l.target ? fmtNum(l.target) : '–'}</b></div>)}</div></Box>
    : <Box title="Sewing lines, target today">{bars(lines.map((l) => ({ id: l.name, n: l.today, parts: [[l.today, '']] })))}</Box>;
}
function Load({ v: { load } }: { v: Tv }) {
  const top = Math.max(100, ...load.flatMap((x) => [x.sew || 0, x.cut || 0])), sew = load.some((x) => x.sew !== null), one = (n: number | null, tone: string) => <span><em>{n === null ? '–' : fmtNum(n)}</em><u className={(n || 0) > 100 ? 'is-due' : tone} style={{ height: `${((n || 0) / top) * 78}%` }} /></span>;
  return <Box title="Load, next 7 days, %" note={<><i className="st-dot is-mid" />Cutting{sew && <> <i className="st-dot" />Sewing</>}</>}><div className="st-cols is-pair">{load.map((x) => <div key={x.day}><i>{one(x.cut, 'is-mid')}{sew && one(x.sew, '')}</i><small>{fmtDay(x.day)}</small></div>)}</div></Box>;
}
function Dates({ v: { dates, after } }: { v: Tv }) {
  const top = Math.max(1, ...dates.map((x) => x.styles));
  return <Box title="Delivery by date" note={after.styles > 0 && `Later: ${fmtNum(after.styles)} styles, ${pcs(after.pcs)}`}><div className="st-cols">{dates.map((x) => <div key={x.id}><i><span><em><b>{fmtNum(x.styles)}</b> {x.styles === 1 ? 'style' : 'styles'}<br />{pcs(x.pcs)}</em><u style={{ height: `${(x.styles / top) * 66}%` }} /></span></i><small>{fmtDay(x.id)}</small></div>)}</div></Box>;
}
function Kinds({ v }: { v: Tv }) {
  const l = topOf(v.kinds, 6), all = l.reduce((n, x) => n + x.n, 0), C = 2 * Math.PI * 38, hue = (id: string, i: number) => (id === 'Others' ? HUES[5] : HUES[i]); let at = 0;
  return <Box title="Sample type" note="styles, pcs">{all ? <div className="st-ring"><svg viewBox="0 0 100 100" aria-hidden>{l.map((x, i) => { const part = (x.n / all) * C, from = at; at += part; return <circle key={x.id} cx={50} cy={50} r={38} fill="none" stroke={hue(x.id, i)} strokeWidth={19} strokeDasharray={`${Math.max(0.5, part - (l.length > 1 ? 1.2 : 0))} ${C}`} strokeDashoffset={-from} transform="rotate(-90 50 50)" />; })}<text x={50} y={57} textAnchor="middle">{fmtNum(all)}</text></svg>
    <div>{l.map((x, i) => <p key={x.id}><i className="st-dot" style={{ background: hue(x.id, i) }} /><span>{x.id}</span><b>{fmtNum(x.n)}</b><small>{fmtNum(x.pcs)}</small></p>)}</div></div> : <p className="st-none">No running sample</p>}</Box>;
}
/** Pieces of each day as a line, the target dashed. */
function Daily({ v: { month } }: { v: Tv }) {
  const l = month.days.filter((x) => x.made || x.target), top = Math.max(1, ...l.flatMap((x) => [x.made, x.target])) * 1.05, at = (n: number, i: number) => `${l.length > 1 ? (i / (l.length - 1)) * 100 : 50},${(1 - n / top) * 100}`, worked = l.filter((x) => x.made);
  return <Box title={`Daily production, ${monthText(month.id)}`} note={<><i className="st-dash" />Target</>}>{worked.length ? <div className="st-daily"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Pieces of each day against the target"><polyline className="is-target" points={l.map((x, i) => at(x.target, i)).join(' ')} /><polyline points={l.map((x, i) => at(x.made, i)).join(' ')} /></svg><p><span>{fmtDay(l[0].day)}</span><span>Average {fmtNum(month.made / worked.length)}, best {fmtNum(Math.max(...l.map((x) => x.made)))} pcs</span><span>{fmtDay(l.at(-1)!.day)}</span></p></div> : <p className="st-none">No production entered</p>}</Box>;
}
