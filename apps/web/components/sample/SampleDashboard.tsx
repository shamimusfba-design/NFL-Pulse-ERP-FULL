'use client';
import { useRouter } from 'next/navigation';
import React, { useMemo, useState } from 'react';
import { fmtDay, fmtNum } from '../../lib/format';
import { cutRoom, isLive, lineRates, monthOf, NO_ROOM, RoomFilter, RoomRow, samplesIn, sewDays, stageBand, Sum, sumOf, sumsBy, targetRows } from '../../lib/room';
import { monthText } from '../../lib/week';
import { Tabs } from '../fabric/kit';
import { useFxScope } from '../fx';
import { BarList, Button, Card, DataGrid, FilterSelect, GridColumn, Ring } from '../ui';
import { ColumnChart } from '../ui/ColumnChart';
import { RoomFilters, RoomPage, RoomProps } from './room';
import { PlanPanel } from './TargetSetting';

/** What the factory's monthly KPI shows, from the entries of every day. No list here: a click opens the follow-up with exactly those samples. */
export default function SampleDashboard() { return <RoomPage title="Sample Room">{(p) => <Page {...p} />}</RoomPage>; }
const sum = <T,>(l: T[], g: (x: T) => number) => l.reduce((n, x) => n + g(x), 0), pct = (v: number | null) => (v === null ? '–' : `${fmtNum(v)}%`), of = (a: number, b: number | undefined) => (b ? Math.round((a / b) * 100) : null);
const before = (m: string) => { const [y, n] = m.split('-').map(Number); return n === 1 ? `${y - 1}-12` : `${y}-${String(n - 1).padStart(2, '0')}`; };
type By = 'buyer' | 'kind' | 'month';
type Line = Sum & { prev: number | null; target: { pcs?: number; styles?: number } | null };
function Page({ d, saved }: RoomProps) {
  const router = useRouter(), fx = useFxScope(), { today } = d, now = today.slice(0, 7), [f, setF] = useState<RoomFilter>({ ...NO_ROOM, show: 'all' }), [month, setMonth] = useState(now), [by, setBy] = useState<By>('buyer'), [remakes, setRemakes] = useState(false), [plan, setPlan] = useState(false);
  const rows = useMemo(() => cutRoom(d.rows, f), [d.rows, f]), months = useMemo(() => [...new Set([now, ...d.rows.map(monthOf)])].filter((m) => m && m <= now).sort().reverse().slice(0, 12), [d.rows, now]), live = rows.filter(isLive), late = live.filter((r) => r.late), due = live.filter((r) => r.expected === today), mine = rows.filter((r) => monthOf(r) === month), s = sumOf(mine, today), wide = !['q', 'buyer', 'brand', 'kind', 'merchandiser'].some((k) => f[k as keyof RoomFilter]);
  const keys = useMemo(() => new Set(rows.map((r) => r.key)), [rows]), target = targetRows(d, 'SEW', today), days = sewDays(d, month, wide ? undefined : keys), made = sum(days, (x) => x.made), aim = d.months[month] || {}, over = sum(d.power.filter((p) => p.day.startsWith(month)), (p) => p.overtime), rates = lineRates(d, month), sewn = sum(days.filter((x) => x.day === today), (x) => x.made), goal = sum(target, (t) => t.target);
  const open = (more: Partial<RoomFilter>) => router.push(`/modules/sample-room/follow-up?${new URLSearchParams(Object.entries({ ...f, show: 'open', ...more }).filter(([, v]) => v) as [string, string][])}`);
  const why = (l: RoomRow[], g: (r: RoomRow) => string | null) => { const m = new Map<string, number>(); for (const r of l) if (g(r)) m.set(g(r)!, (m.get(g(r)!) || 0) + 1); const all = [...m].sort((a, b) => b[1] - a[1]), n = sum(all, (x) => x[1]); return [...all.slice(0, 4), ...(all.length > 4 ? [['Others', sum(all.slice(4), (x) => x[1])] as [string, number]] : [])].map(([name, v], i) => ({ id: i < 4 ? name : '', name, parts: [[v, 'amber' as const]] as [number, 'amber'][], value: fmtNum(v), sub: pct(of(v, n)) })); };
  const told = remakes ? why(mine.filter((r) => r.round > 1), (r) => r.remakeReason) : why(rows.filter((r) => r.late || monthOf(r) === month), (r) => r.delayReason);
  const cell = (name: string, value: string, note: string, tone = '', go?: () => void) => <button type="button" className={`sd-cell${tone}`} disabled={!go} onClick={go}><span><span>{name}</span><strong>{value}</strong><small>{note}</small></span></button>;
  const list = useMemo((): Line[] => { if (by === 'month') return months.map((m) => ({ ...sumOf(rows.filter((r) => monthOf(r) === m), today, m, monthText(m)), prev: null, target: wide ? d.months[m] || {} : null })); const g = (r: RoomRow) => (by === 'buyer' ? r.buyer : r.kind), was = new Map(sumsBy(rows.filter((r) => monthOf(r) === before(month)), g, today).map((x) => [x.id, x.onTimePct])); return sumsBy(mine, g, today).map((x) => ({ ...x, prev: was.get(x.id) ?? null, target: null })); }, [by, rows, months, month, today, d.months, wide]); // eslint-disable-line react-hooks/exhaustive-deps
  return <>
    <RoomFilters d={d} f={f} set={setF} />
    <div className="sd-band is-eight" role="group" aria-label="Sample room" {...fx}>
      {cell('Running', fmtNum(samplesIn(live)), `${fmtNum(sum(live, (r) => r.qty - r.sent))} pcs to deliver`, '', () => open({}))}{cell('Delayed', fmtNum(samplesIn(late)), `${fmtNum(sum(late, (r) => r.qty - r.sent))} pcs`, late.length ? ' is-red' : '', () => open({ word: 'Delayed' }))}{cell('Delivery today', fmtNum(samplesIn(due)), `${fmtNum(sum(due, (r) => r.qty - r.sent))} pcs`, due.length ? ' is-amber' : '', () => open({ day: today }))}
      {cell('Sewing today', fmtNum(sewn), goal && wide ? `of ${fmtNum(goal)} pcs, ${pct(of(sewn, goal))}` : 'pcs', '', () => router.push('/modules/sample-room?tab=target'))}
      {cell('On time', pct(s.onTimePct), `${fmtNum(s.onTime)} of ${fmtNum(s.outStyles)} delivered`, '', () => open({ month, show: 'all' }))}{cell('RFT', pct(s.rft), 'right first time')}{cell('Remake', pct(s.remakePct), `${fmtNum(s.remakePcs)} pcs`)}{cell('Overtime', fmtNum(over), aim.overtime ? `of ${fmtNum(aim.overtime)} man-hours` : 'man-hours', aim.overtime && over > aim.overtime ? ' is-red' : '')}
    </div>
    <div className="sh-band sr-charts" {...fx}>
      <Card title="Present status, colours"><BarList items={stageBand(live).map((b) => ({ id: b.id, name: b.id, parts: [[b.late, 'red'], [b.n - b.late, 'blue']], value: fmtNum(b.n), sub: b.late ? `${fmtNum(b.late)} late` : '' }))} onPick={(word) => open({ word })} empty="No running sample" /></Card>
      <ColumnChart height={118} line title={`Sewing ${monthText(month)}: ${fmtNum(made)}${aim.pcs && wide ? ` of ${fmtNum(aim.pcs)} pcs, ${pct(of(made, aim.pcs))}` : ' pcs'}${days.length ? `, ${fmtNum(made / Math.max(1, days.filter((x) => x.made).length))} a day` : ''}`} rows={days} x="day" name={(v) => (v ? fmtDay(v) : '')} bars={[...(wide ? [['target', 'Target', '#94a3b8'] as [string, string, string]] : []), ['made', 'Sewn', '#2563eb']]} />
      <Card title={`Pcs per person per hour, ${monthText(month)}`}><table className="sr-rates" data-no-export><thead><tr><th>Line</th><th>Target</th><th>Achieved</th></tr></thead><tbody>{rates.map((r) => <tr key={r.name}><th scope="row">{r.name.replace('Salesman, Sample ', '')}</th><td>{fmtNum(r.rate, 1)}</td><td className={r.real !== null && r.real < r.rate ? 'mj-bad' : undefined}>{r.real === null ? '–' : fmtNum(r.real, 2)}</td></tr>)}</tbody></table></Card>
      <Card title={remakes ? 'Remake reasons, colours' : 'Delay reasons, colours'} action={<Button size="sm" variant="quiet" onClick={() => setRemakes(!remakes)}>{remakes ? 'Delay reasons' : 'Remake reasons'}</Button>}><Ring items={told} onPick={remakes ? undefined : (reason) => reason && open({ reason, show: 'all' })} empty={remakes ? 'No remake this month' : 'No delay reason is written'} /></Card>
    </div>
    <DataGrid key={by} storageKey={`sample-kpi-${by}`} exportName={`sample-room-by-${by}`} rows={list} columns={columnsOf(by, month)} rowKey={(r) => r.id} frozenColumns={1} emptyText="No sample in this month" onRowClick={(r) => open({ show: 'all', month: by === 'month' ? r.id : month, ...(by === 'month' ? {} : { [by]: r.id }) })}
      toolbarLeft={<><Tabs value={by} onChange={(v: By) => setBy(v)} items={[['buyer', 'Buyer'], ['kind', 'Sample type'], ['month', 'Month']]} />{by !== 'month' && <FilterSelect aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>{months.map((m) => <option key={m} value={m}>{monthText(m)}</option>)}</FilterSelect>}{d.can.plan && <Button size="sm" onClick={() => setPlan(true)}>Month target</Button>}</>} />
    {plan && <PlanPanel d={d} saved={saved} onClose={() => setPlan(false)} />}
  </>;
}

function columnsOf(by: By, month: string): GridColumn<Line>[] {
  const n = (key: keyof Sum, header: string, band: string, unit?: string, bad = false): GridColumn<Line> => ({ key, header, band, width: 88, numeric: true, total: true, unit, value: (r) => Number(r[key]) || null, render: (r) => (r[key] ? <span className={bad ? 'mj-bad' : undefined}>{fmtNum(Number(r[key]))}</span> : '') }), p = (key: string, header: string, band: string, g: (r: Line) => number | null, all?: (l: Line[]) => number | null): GridColumn<Line> => ({ key, header, band, width: 88, numeric: true, value: g, render: (r) => (g(r) === null ? '' : `${fmtNum(g(r)!)}%`), totalOf: all && ((l) => pct(all(l))) });
  const aim = by === 'month', goal = (k: 'styles' | 'pcs'): GridColumn<Line> => ({ key: `aim${k}`, header: 'Target', band: k === 'styles' ? 'Styles' : 'Pcs', width: 88, numeric: true, value: (r) => r.target?.[k] || null });
  return [
    { key: 'name', header: aim ? 'Month' : by === 'buyer' ? 'Buyer' : 'Sample type', width: 130, value: (r) => r.name, order: (r) => (aim ? r.id : r.name) },
    ...(aim ? [goal('styles')] : []), n('styles', 'Ordered', 'Styles'), n('outStyles', 'Delivered', 'Styles'), p('styleP', 'Achieved', 'Styles', (r) => of(r.outStyles, r.target?.styles || r.styles), aim ? undefined : (l) => of(sum(l, (r) => r.outStyles), sum(l, (r) => r.styles))),
    ...(aim ? [goal('pcs')] : []), n('pcs', 'Ordered', 'Pcs', 'pcs'), n('outPcs', 'Delivered', 'Pcs', 'pcs'), p('pcsP', 'Achieved', 'Pcs', (r) => of(r.outPcs, r.target?.pcs || r.pcs), aim ? undefined : (l) => of(sum(l, (r) => r.outPcs), sum(l, (r) => r.pcs))),
    n('onTime', 'On time', 'Delivery, styles'), n('week', '1 to 7 days late', 'Delivery, styles', undefined, true), n('more', 'Over 7 days late', 'Delivery, styles', undefined, true), n('open', 'Delayed, open', 'Delivery, styles', undefined, true), p('onTimeP', 'On time', 'Quality of delivery', (r) => r.onTimePct, (l) => of(sum(l, (r) => r.onTime), sum(l, (r) => r.outStyles))),
    ...(aim ? [] : [p('prev', monthText(before(month)), 'Quality of delivery', (r: Line) => r.prev)]), p('rft', 'RFT', 'Quality of delivery', (r) => r.rft), n('remakePcs', 'Pcs', 'Remake', 'pcs'), p('remakeP', 'Share', 'Remake', (r) => r.remakePct, (l) => of(sum(l, (r) => r.remakePcs), sum(l, (r) => r.pcs))),
  ];
}
