'use client';
import { useRouter } from 'next/navigation';
import { FileSpreadsheet, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { fmtDay, fmtNum } from '../../lib/format';
import { byExpected, cutRoom, isLive, kpiOf, lineRates, monthBefore, monthOf, NO_ROOM, RoomFilter, RoomRow, runningBy, samplesIn, sewDays, sewMonths, stageBand, Sum, sumOf, sumsBy, targetRows, toGo } from '../../lib/room';
import { monthText } from '../../lib/week';
import { Tabs } from '../fabric/kit';
import { useFxScope } from '../fx';
import { BarList, Button, Card, DataGrid, FilterSelect, GridColumn, Ring } from '../ui';
import { ColumnChart } from '../ui/ColumnChart';
import { ProductionImport } from './ProductionImport';
import { pickColumns, RoomFilters, RoomPage, RoomProps } from './room';
import { RoomPanel } from './RoomPanel';
import { PlanPanel } from './TargetSetting';

/** What the factory's monthly KPI shows. A click on a chart or a figure filters the page; the job list at the bottom follows every filter. */
export default function SampleDashboard() { return <RoomPage title="Sample Room">{(p) => <Page {...p} />}</RoomPage>; }
const sum = <T,>(l: T[], g: (x: T) => number) => l.reduce((n, x) => n + g(x), 0), pct = (v: number | null) => (v === null ? '–' : `${fmtNum(v, v % 1 ? 1 : 0)}%`), of = (a: number, b: number | undefined) => (b ? Math.round((a / b) * 100) : null);
type By = 'buyer' | 'merchandiser' | 'kind' | 'month';
type Line = Sum & { prev: number | null; target: { pcs?: number; styles?: number } | null };
const NAME: Record<Exclude<By, 'month'>, (r: RoomRow) => string> = { buyer: (r) => r.buyer, merchandiser: (r) => r.merchandiser || 'Not given', kind: (r) => r.kind }, BLUE = '#2563eb', GREY = '#94a3b8', BARS: [string, string, string][] = [['target', 'Target', GREY], ['made', 'Achieved', BLUE]];
const JOBS = pickColumns([['Order', ['buyer', 'styleNo', 'picture', 'kind', 'color', 'merchandiser']], ['Status', ['now', 'trims', 'approval']], ['Sewing, pcs', ['qty', 'sewn', 'sewLeft']], ['Delivery, pcs', ['sent', 'sentLeft']], ['T&A', ['sewStart', 'expected']], ['Remarks', ['delayReason']]], ['coll', 'finish', 'dyeEnd', 'sewEnd', 'sewnOn', 'brand', 'workOrderNo', 'item', 'note']);
/** Choices of the charts and figures. They cut the charts and the job list; the results of a month stay whole. */
const PICKS: (keyof RoomFilter)[] = ['word', 'day', 'reason', 'month'];
function Page({ d, saved }: RoomProps) {
  const router = useRouter(), fx = useFxScope(), { today } = d, now = today.slice(0, 7), [f, setF] = useState<RoomFilter>({ ...NO_ROOM, show: 'all' }), [picked, setPicked] = useState(''), [span, setSpan] = useState(''), [by, setBy] = useState<By>('buyer'), [remakes, setRemakes] = useState(false), [form, setForm] = useState<'' | 'plan' | 'import'>(''), [job, setJob] = useState('');
  // The report of a month comes late: until the current month stands in it, the last month of the report is shown.
  const told = useMemo(() => [...new Set(d.produced.map((p) => p.day.slice(0, 7)))].sort(), [d.produced]), month = picked || told.at(-1) || now, choice = useMemo(() => [...new Set([now, ...told, ...Object.keys(d.kpi.typed), ...Object.keys(d.kpi.file), ...d.made.filter((m) => m.what === 'SEW').map((m) => m.day.slice(0, 7))])].filter((m) => m <= now).sort().reverse(), [told, d.made, d.kpi, now]);
  const base = useMemo(() => cutRoom(d.rows, f, PICKS), [d.rows, f]), rows = useMemo(() => cutRoom(d.rows, f).sort(byExpected), [d.rows, f]), wide = !(['q', 'buyer', 'brand', 'kind', 'merchandiser'] as const).some((k) => f[k]), whole = wide ? '' : ', all buyers';
  const live = base.filter(isLive), late = live.filter((r) => r.late), due = live.filter((r) => r.expected === today), mine = base.filter((r) => monthOf(r) === month), s = sumOf(mine, today), k = kpiOf(d, month), q = wide ? k : { onTimePct: s.onTimePct, onTime: s.onTime, delivered: s.outStyles, rft: s.rft, remakePct: s.remakePct, remake: s.remakePcs }, goal = sum(targetRows(d, today), (t) => t.target), sewn = sum(sewDays(d, now).filter((x) => x.day === today), (x) => x.made);
  const days = useMemo(() => sewDays(d, month), [d, month]), trend = useMemo(() => sewMonths(d, now), [d, now]), aim = d.months[month] || {}, over = k.overtime || 0, rates = lineRates(d, month), left = toGo(days, aim.pcs || 0, month, today), made = k.made || 0;
  const pick = (more: Partial<RoomFilter>) => setF((x) => { const k = Object.keys(more) as (keyof RoomFilter)[], on = k.every((y) => x[y] === more[y]); return { ...x, ...(on ? Object.fromEntries(k.map((y) => [y, ''])) : more) }; });
  const group = (k: 'buyer' | 'merchandiser') => runningBy(cutRoom(d.rows, f, [k]).filter(isLive), NAME[k]).map((x) => ({ id: x.id === 'Not given' ? '' : x.id, name: x.id, parts: [[x.late, 'red'], [x.n - x.late, 'blue']] as [number, 'red' | 'blue'][], value: fmtNum(x.n), sub: `${fmtNum(x.pcs)} pcs` }));
  const why = (l: RoomRow[], g: (r: RoomRow) => string | null) => { const m = new Map<string, number>(); for (const r of l) if (g(r)) m.set(g(r)!, (m.get(g(r)!) || 0) + 1); const all = [...m].sort((a, b) => b[1] - a[1]), n = sum(all, (x) => x[1]); return [...all.slice(0, 4), ...(all.length > 4 ? [['Others', sum(all.slice(4), (x) => x[1])] as [string, number]] : [])].map(([name, v], i) => ({ id: i < 4 ? name : '', name, parts: [[v, 'amber' as const]] as [number, 'amber'][], value: fmtNum(v), sub: pct(of(v, n)) })); };
  const reasons = remakes ? why(mine.filter((r) => r.round > 1), (r) => r.remakeReason) : why(base.filter((r) => r.late || monthOf(r) === month), (r) => r.delayReason);
  const cell = (name: string, value: string, note: string, tone = '', go?: () => void, on?: boolean) => <button type="button" className={`sd-cell${tone}`} disabled={!go} aria-pressed={on} onClick={go}><span><span>{name}</span><strong>{value}</strong><small>{note}</small></span></button>;
  const spans = useMemo(() => [...new Set(d.rows.map(monthOf))].filter(Boolean).sort().reverse(), [d.rows]);
  const list = useMemo((): Line[] => { if (by === 'month') return spans.map((m) => ({ ...sumOf(base.filter((r) => monthOf(r) === m), today, m, monthText(m)), prev: null, target: wide ? d.months[m] || {} : null })); const was = new Map(span ? sumsBy(base.filter((r) => monthOf(r) === monthBefore(span)), NAME[by], today).map((x) => [x.id, x.onTimePct]) : []); return sumsBy(span ? base.filter((r) => monthOf(r) === span) : base, NAME[by], today).map((x) => ({ ...x, prev: was.get(x.id) ?? null, target: null })); }, [by, base, spans, span, today, d.months, wide]);
  const row = d.rows.find((r) => r.id === job), chosen = PICKS.filter((k) => f[k]).map((k) => (k === 'month' ? monthText(f[k]) : k === 'day' ? fmtDay(f[k]) : f[k])), can = d.can.room || d.can.plan;
  return <>
    <RoomFilters d={d} f={f} set={setF} />
    <div className="sd-band is-eight" role="group" aria-label="Sample room" {...fx}>
      {cell('Running', fmtNum(samplesIn(live)), `${fmtNum(sum(live, (r) => r.qty - r.sent))} pcs to deliver`, '', () => setF({ ...f, word: '', day: '', reason: '', month: '' }))}{cell('Delayed', fmtNum(samplesIn(late)), `${fmtNum(sum(late, (r) => r.qty - r.sent))} pcs`, late.length ? ' is-red' : '', () => pick({ word: 'Delayed' }), f.word === 'Delayed')}{cell('Delivery today', fmtNum(samplesIn(due)), `${fmtNum(sum(due, (r) => r.qty - r.sent))} pcs`, due.length ? ' is-amber' : '', () => pick({ day: today }), f.day === today)}
      {cell('Sewing today', fmtNum(sewn), goal ? `of ${fmtNum(goal)} pcs, ${pct(of(sewn, goal))}` : 'pcs', '', () => router.push('/modules/sample-room?tab=target'))}
      {cell('On time', pct(q.onTimePct), `${fmtNum(q.onTime || 0)} of ${fmtNum(q.delivered || 0)} in ${monthText(month)}`)}{cell('RFT', pct(q.rft), 'right first time')}{cell('Remake', pct(q.remakePct), `${fmtNum(q.remake || 0)} pcs`)}{cell('Overtime', fmtNum(over), aim.overtime ? `of ${fmtNum(aim.overtime)} man-hours` : 'man-hours', aim.overtime && over > aim.overtime ? ' is-red' : '')}
    </div>
    <div className="sh-band sr-charts" {...fx}>
      <Card title={`Monthly target${whole}`} action={<FilterSelect aria-label="Month of the production" value={month} onChange={(e) => setPicked(e.target.value)}>{choice.map((m) => <option key={m} value={m}>{monthText(m)}</option>)}</FilterSelect>}>
        <dl className="sr-aim"><div><dt>Target</dt><dd>{aim.pcs ? fmtNum(aim.pcs) : '–'}</dd></div><div><dt>Achieved</dt><dd>{fmtNum(made)}</dd></div><div><dt>Achievement</dt><dd>{pct(of(made, aim.pcs))}</dd></div><div><dt>Average a day</dt><dd>{k.avg ? fmtNum(k.avg) : '–'}</dd></div>{left && <><div><dt>Balance</dt><dd>{fmtNum(left.pcs)}</dd></div>{left.days > 0 && left.pcs > 0 && <div><dt>Needed a day</dt><dd>{fmtNum(left.pcs / left.days)}</dd></div>}</>}</dl>
        {!!aim.pcs && <i className="sr-meter"><b style={{ width: `${Math.min(100, of(made, aim.pcs)!)}%` }} /></i>}
        {can && <span className="sr-make">{d.can.plan && <Button size="sm" onClick={() => setForm('plan')}>Set target</Button>}<Button size="sm" onClick={() => setForm('import')}><FileSpreadsheet size={15} />Import</Button></span>}
      </Card>
      <div className="is-wide"><ColumnChart height={190} title={`Per day production, ${monthText(month)}${whole}`} rows={days} x="day" name={(v) => (v ? fmtDay(v) : '')} bars={BARS} /></div>
      <ColumnChart height={190} title={`Production by month${whole}`} rows={trend} x="month" name={(v) => (v ? monthText(v) : '')} bars={BARS} picked={month} onPick={setPicked} />
    </div>
    <div className="sh-band sr-charts is-tall" {...fx}>
      <Card title="Buyer wise, running samples"><BarList items={group('buyer')} picked={f.buyer} onPick={(buyer) => pick({ buyer })} empty="No running sample" /></Card>
      <Card title="Merchandiser wise, running samples"><BarList items={group('merchandiser')} picked={f.merchandiser} onPick={(merchandiser) => pick({ merchandiser })} empty="No running sample" /></Card>
      <Card title="Present status, colours"><BarList items={stageBand(cutRoom(d.rows, f, ['word']).filter(isLive)).map((b) => ({ id: b.id, name: b.id, parts: [[b.late, 'red'], [b.n - b.late, 'blue']], value: fmtNum(b.n), sub: b.late ? `${fmtNum(b.late)} late` : '' }))} picked={f.word === 'Delayed' ? '' : f.word} onPick={(word) => pick({ word })} empty="No running sample" /></Card>
    </div>
    <div className="sh-band sr-charts" {...fx}>
      <Card title={`Pcs per person per hour, ${monthText(month)}`}><table className="sr-rates" data-no-export><thead><tr><th>Line</th><th>Target</th><th>Achieved</th></tr></thead><tbody>{rates.map((r) => <tr key={r.name}><th scope="row">{r.name.replace('Salesman, Sample ', '')}</th><td>{fmtNum(r.rate, 1)}</td><td className={r.real !== null && r.real < r.rate ? 'mj-bad' : undefined}>{r.real === null ? '–' : fmtNum(r.real, 2)}</td></tr>)}</tbody></table></Card>
      <Card title={remakes ? 'Remake reasons, colours' : 'Delay reasons, colours'} action={<Button size="sm" variant="quiet" onClick={() => setRemakes(!remakes)}>{remakes ? 'Delay reasons' : 'Remake reasons'}</Button>}><Ring items={reasons} onPick={remakes ? undefined : (reason) => reason && pick({ reason })} empty={remakes ? 'No remake this month' : 'No delay reason is written'} /></Card>
    </div>
    <DataGrid key={by} storageKey={`sample-kpi-${by}`} exportName={`sample-room-by-${by}`} rows={list} columns={columnsOf(by, span)} rowKey={(r) => r.id} frozenColumns={1} emptyText="No sample in this month" onRowClick={(r) => r.id !== 'Not given' && pick({ [by]: r.id })}
      toolbarLeft={<><Tabs value={by} onChange={(v: By) => setBy(v)} items={[['buyer', 'Buyer'], ['merchandiser', 'Merchandiser'], ['kind', 'Sample type'], ['month', 'Month']]} />{by !== 'month' && <FilterSelect aria-label="Month of the delivery" value={span} onChange={(e) => setSpan(e.target.value)}><option value="">All months</option>{spans.map((m) => <option key={m} value={m}>{monthText(m)}</option>)}</FilterSelect>}</>} />
    <DataGrid storageKey="sample-dash-jobs" exportName="sample-jobs" rows={rows} columns={JOBS} rowKey={(r) => r.id} frozenColumns={2} emptyText="No sample here" onRowClick={(r) => setJob(r.id)}
      toolbarLeft={<><b className="sr-title">Job list</b>{chosen.length > 0 && <Button size="sm" onClick={() => setF({ ...f, word: '', day: '', reason: '', month: '' })}>{chosen.join(', ')}<X size={14} /></Button>}</>} />
    {row && <RoomPanel key={row.id} row={row} d={d} onPick={setJob} onClose={() => setJob('')} onSaved={saved} />}
    {form === 'plan' && <PlanPanel d={d} saved={saved} onClose={() => setForm('')} />}{form === 'import' && <ProductionImport today={today} onClose={() => setForm('')} onSaved={(t) => { setForm(''); setPicked(''); saved(t); }} />}
  </>;
}

function columnsOf(by: By, month: string): GridColumn<Line>[] {
  const n = (key: keyof Sum, header: string, band: string, unit?: string, bad = false): GridColumn<Line> => ({ key, header, band, width: 88, numeric: true, total: true, unit, value: (r) => Number(r[key]) || null, render: (r) => (r[key] ? <span className={bad ? 'mj-bad' : undefined}>{fmtNum(Number(r[key]))}</span> : '') }), p = (key: string, header: string, band: string, g: (r: Line) => number | null, all?: (l: Line[]) => number | null): GridColumn<Line> => ({ key, header, band, width: 88, numeric: true, value: g, render: (r) => (g(r) === null ? '' : `${fmtNum(g(r)!)}%`), totalOf: all && ((l) => pct(all(l))) });
  const aim = by === 'month', goal = (k: 'styles' | 'pcs'): GridColumn<Line> => ({ key: `aim${k}`, header: 'Target', band: k === 'styles' ? 'Styles' : 'Pcs', width: 88, numeric: true, value: (r) => r.target?.[k] || null });
  return [
    { key: 'name', header: by === 'month' ? 'Month' : { buyer: 'Buyer', merchandiser: 'Merchandiser', kind: 'Sample type' }[by], width: 130, value: (r) => r.name, order: (r) => (aim ? r.id : r.name) },
    ...(aim ? [goal('styles')] : []), n('styles', 'Ordered', 'Styles'), n('outStyles', 'Delivered', 'Styles'), p('styleP', 'Achieved', 'Styles', (r) => of(r.outStyles, r.target?.styles || r.styles), aim ? undefined : (l) => of(sum(l, (r) => r.outStyles), sum(l, (r) => r.styles))),
    ...(aim ? [goal('pcs')] : []), n('pcs', 'Ordered', 'Pcs', 'pcs'), n('outPcs', 'Delivered', 'Pcs', 'pcs'), p('pcsP', 'Achieved', 'Pcs', (r) => of(r.outPcs, r.target?.pcs || r.pcs), aim ? undefined : (l) => of(sum(l, (r) => r.outPcs), sum(l, (r) => r.pcs))),
    n('onTime', 'On time', 'Delivery, styles'), n('week', '1 to 7 days late', 'Delivery, styles', undefined, true), n('more', 'Over 7 days late', 'Delivery, styles', undefined, true), n('open', 'Delayed, open', 'Delivery, styles', undefined, true), p('onTimeP', 'On time', 'Quality of delivery', (r) => r.onTimePct, (l) => of(sum(l, (r) => r.onTime), sum(l, (r) => r.outStyles))),
    ...(aim || !month ? [] : [p('prev', monthText(monthBefore(month)), 'Quality of delivery', (r: Line) => r.prev)]), p('rft', 'RFT', 'Quality of delivery', (r) => r.rft), n('remakePcs', 'Pcs', 'Remake', 'pcs'), p('remakeP', 'Share', 'Remake', (r) => r.remakePct, (l) => of(sum(l, (r) => r.remakePcs), sum(l, (r) => r.pcs))),
  ];
}
