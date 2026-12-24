'use client';
import { Maximize2, Search, X } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import { choices, Filterable, isFiltered, isWeek, NO_FILTER, QualityFilter, Tone, weekEnd } from '../../lib/quality';
import { Facts, Field, Pick, post, SidePanel, Text } from '../fabric/kit';
import { FX_BAR, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import { PagePath } from '../PagePath';
import { todayDhaka } from '../production/floor';
import { Button, Card } from '../ui';
import '../trims/tv-board.css';
import '../quality/quality.css';
import '../ie/ie.css';
import '../cutting/cutting.css';
import '../packing/packing.css';
import './yarnknit.css';

/** Parts that the yarn store, yarn purchasing, knitting and dyeing pages share. */
type Period = 'today' | 'yesterday' | '7' | '30' | 'month' | 'dates';
const PERIODS: [Period, string][] = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['month', 'This month'], ['dates', 'Dates']];
export const tone = (t: string) => (t ? `is-${t}` : ''), short = (d: string | null) => fmtDate(d).slice(0, 5);

/** The period of a page: the two dates, their label and the controls to choose them. */
export function usePeriod() {
  const [period, setPeriod] = useState<Period>('today'), [dates, setDates] = useState({ from: todayDhaka(-6), to: todayDhaka() });
  const [from, to] = period === 'dates' ? [dates.from, dates.to] : period === 'month' ? [`${todayDhaka().slice(0, 8)}01`, todayDhaka()] : period === 'yesterday' ? [todayDhaka(-1), todayDhaka(-1)] : [period === 'today' ? todayDhaka() : todayDhaka(1 - Number(period)), todayDhaka()];
  return {
    from, to, label: from === to ? fmtDate(from) : `${fmtDate(from)} to ${fmtDate(to)}`, pick: <Pick aria-label="Period" value={period} onText={(v) => setPeriod(v as Period)} options={PERIODS} />,
    dates: period === 'dates' && <><Text type="date" aria-label="From" value={dates.from} max={dates.to} onText={(v) => v && setDates({ ...dates, from: v })} /><Text type="date" aria-label="To" value={dates.to} min={dates.from} max={todayDhaka()} onText={(v) => v && setDates({ ...dates, to: v })} /></>,
  };
}
/** The data of one page for the chosen period. It is asked again every two minutes; a slow answer for an older period is dropped. */
export function useDeskPeriod<T>(path: string, isReal: (d: any) => boolean) {
  const [data, setData] = useState<T | null>(null), [error, setError] = useState(''), period = usePeriod(), { from, to } = period, asked = useRef(0), real = useRef(isReal);
  const load = useCallback(async () => {
    const n = ++asked.current;
    try { const d = await api(`${path}?from=${from}&to=${to}`); if (!real.current(d)) throw new Error('The ERP server is not connected'); if (n === asked.current) { setData(d); setError(''); } } catch (e: any) { if (n === asked.current) setError(e.message || 'The ERP server is not connected'); }
  }, [path, from, to]);
  useEffect(() => { load(); const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);
  return { data, error, load, label: period.label, pick: period.pick, dates: period.dates };
}
type Key = 'week' | 'mr' | 'buyer' | 'floor' | 'line';
const ANY: Record<Key, [string, string]> = { week: ['Shipment week', 'All shipment weeks'], mr: ['Merchandiser', 'All merchandisers'], buyer: ['Buyer', 'All buyers'], floor: ['', ''], line: ['', ''] };
export function Selects({ pool, filter, setFilter, extra, week = ANY.week }: { /** name of the week list when it is not the shipment week */ week?: [string, string]; pool: Filterable[]; filter: QualityFilter; setFilter: (f: QualityFilter) => void; /** the lists that this page has besides week, merchandiser and buyer */ extra: ['floor' | 'line', string, string][] }) {
  return <>{(['week', 'mr', 'buyer', ...extra.map((e) => e[0])] as Key[]).map((key) => { const own = extra.find((e) => e[0] === key), [label, any] = own ? [own[1], own[2]] : key === 'week' ? week : ANY[key]; return <select key={key} aria-label={label} className={`fl-input ${filter[key] ? 'is-on' : ''}`} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}><option value="">{any}</option>{choices(pool, filter, key).map((v) => <option key={v} value={v}>{key !== 'week' ? v : isWeek(v) ? `${fmtDate(v)} to ${fmtDate(weekEnd(v))}` : week === ANY.week ? 'No shipment date' : 'No date'}</option>)}</select>; })}</>;
}
export function FilterBar({ filter, setFilter, hint, children, after }: { filter: QualityFilter; setFilter: (f: QualityFilter) => void; hint: string; children: React.ReactNode; after?: React.ReactNode }) {
  return <div className="qc-filter"><Text aria-label={`Search ${hint}`} placeholder={hint} className={filter.q ? 'is-on' : ''} value={filter.q} onText={(q) => setFilter({ ...filter, q })} />{children}{after}{isFiltered(filter) && <Button size="sm" variant="quiet" onClick={() => setFilter(NO_FILTER)}>Clear</Button>}</div>;
}

export type CardT = [label: string, value: string, unit: string, tone: Tone];
/** Frame of the boards, for a TV and for the PC. */
export function Board({ name, section = 'Yarn Store & Knitting', period, hint, filter, setFilter, filters, cards, legend, side, children }: { name: string; section?: string; period: string; hint: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; cards: CardT[]; legend: [Tone, string][]; side: React.ReactNode; children: React.ReactNode }) {
  const board = useRef<HTMLDivElement>(null), [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  return (
    <div className="tv-board qc-tv ie-tv ct-tv pk-tv yk-tv" ref={board} data-fx-ignore>
      <header className="tv-head">
        <div><PagePath section={{ name: section }} /><h2>{name}</h2></div>
        <label className="tv-search"><Search size={20} aria-hidden /><input type="text" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} placeholder={hint} aria-label={`Search ${hint} on the board`} /></label>
        <div className="tv-filter">{filters}{isFiltered(filter) && <button type="button" onClick={() => setFilter(NO_FILTER)} aria-label="Clear board filters"><X size={18} /></button>}</div>
        <time>{period} · {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' })}</time>
        <button type="button" className="tv-full" onClick={() => { void board.current?.requestFullscreen?.(); }} aria-label="Full screen"><Maximize2 size={18} /></button>
      </header>
      <section className="tv-cards">{cards.map(([label, value, unit, c]) => <div key={label} className={`tv-card ${tone(c)}`}><span>{label}</span><strong>{value}</strong><small>{unit}</small></div>)}</section>
      <div className="tv-body">
        <section className="qc-map" aria-label={name}>{children}<div className="tv-legend">{legend.map(([t, text]) => <span key={text}><i style={{ background: t ? `var(--tv-${t})` : '#64748b' }} />{text}</span>)}</div></section>
        <aside className="tv-panel">{side}</aside>
      </div>
    </div>
  );
}
const PAGE = 40;
export const SideList = ({ title, items }: { title: string; items: React.ReactNode[] }) => <><h3>{title}{items.length ? ` · ${fmtNum(items.length)}` : ''}</h3><div className="tv-list">{items.length ? items.slice(0, PAGE) : <p>None</p>}</div></>;
export const SideLine = ({ name, sub, mid, right, color, onClick }: { name: string; sub: React.ReactNode; mid: string; right: string; color: Tone; onClick?: () => void }) => <button type="button" className="tv-wait" onClick={onClick}><span><strong>{name}</strong> {sub}</span><span>{mid}</span><b className={tone(color)}>{right}</b></button>;
/** Found rows, 40 at a time. A new search starts from the top. */
export function Found<T>({ list, one, many, children }: { list: T[]; one: string; many: string; children: (x: T) => React.ReactNode }) {
  const [more, setMore] = useState({ list, count: PAGE }), count = more.list === list ? more.count : PAGE;
  return <><h3>{fmtNum(list.length)} {list.length === 1 ? one : many} found</h3><div className="tv-list">{!list.length && <p className="tv-none">Nothing found</p>}{list.slice(0, count).map(children)}{list.length > count && <button type="button" className="tv-more" onClick={() => setMore({ list, count: count + PAGE })}>{fmtNum(list.length - count)} more</button>}</div></>;
}

const axis = { fontSize: 11, fill: 'var(--nos-ink-3)' };
export function KgChart({ title, rows, x, name = (v) => v, bars }: { title: string; rows: object[]; x: string; name?: (v: string) => string; bars: [key: string, name: string, fill: string][] }) {
  return <Card title={title}><ResponsiveContainer width="100%" height={210}><BarChart data={rows} margin={{ top: 8, right: 8, left: -4, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey={x} tickFormatter={name} tick={axis} tickLine={false} axisLine={false} /><YAxis tick={axis} tickFormatter={(v) => fmtNum(Number(v))} tickLine={false} axisLine={false} /><Tooltip labelFormatter={(v) => name(String(v))} formatter={(v) => `${fmtNum(Number(v))} kg`} />{bars.length > 1 && <Legend iconSize={9} wrapperStyle={{ fontSize: 12 }} />}{bars.map(([k, n, fill]) => <Bar {...FX_BAR} key={k} dataKey={k} name={n} fill={fill} maxBarSize={28} />)}</BarChart></ResponsiveContainer></Card>;
}
/** A saved entry is never changed or deleted: an opposite entry with the reason takes it away. */
export function CorrectPanel({ title, rows, path, onClose, onDone, note, fixed }: { title: string; rows: [string, React.ReactNode][]; path: string; onClose: () => void; onDone: (t: string) => Promise<void>; note?: string | null; /** already corrected, or not allowed */ fixed?: boolean }) {
  const [reason, setReason] = useState('');
  return <SidePanel title={title} tone="danger" saveLabel="Reverse entry" disabled={!reason.trim()} onClose={onClose} onSave={fixed ? undefined : async () => { await post(path, { reason }); return onDone(`${title}: reversed`); }}><Facts rows={[...rows, ['Reason', note]]} />{!fixed && <Field label="Reason for reversing" wide><Text required maxLength={200} value={reason} onText={setReason} /></Field>}</SidePanel>;
}
