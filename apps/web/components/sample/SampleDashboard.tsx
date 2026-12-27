'use client';
import { weekName } from '../../lib/week';
import React, { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtDate, fmtNum } from '../../lib/format';
import { toggle } from '../../lib/cross-filter';
import { LIMIT } from '../../lib/limits';
import { buyerTiles, By, byDue, cutLines, cutStyles, daysToMake, isLive, isOpen, leftOf, needs, onTime, readyOf, Report, sampleReport, stageTiles, stylesOf, Tile, waiting } from '../../lib/sample-room';
import type { QualityFilter } from '../../lib/quality';
import { isPast, Quick } from '../../lib/quick';
import { sum } from '../../lib/yarn';
import { Kpis, LoadError, PickList, Tabs, Tools, useLists } from '../fabric/kit';
import { FX_BAR, FxResponsiveContainer as ResponsiveContainer, useFxScope } from '../fx';
import '../management/management.css';
import '../merch/merch.css';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { BarItem, BarKey, BarList, Card, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { useLineFilter, useSchedule } from './parts';
import { lineColumns, lineQuick } from './lines';
import { KIND, SampleRow } from './sample';
import { CATEGORY, ScheduleRow } from './schedule';
import { slotText } from '../../lib/execution';
import { LinePanel } from './SchedulePanels';
import { StylePanel } from './StylePanel';

const NAME: Record<By, string> = { slot: 'Due slot', category: 'Sheet', coll: 'Collection', finish: 'Print / emb', week: 'Due week', buyer: 'Buyer', merch: 'Merchandiser', type: 'Sample type', stage: 'Status', reason: 'Delay reason' }, BYS = Object.keys(NAME) as By[], NONE: ScheduleRow[] = [], NO_STYLES: SampleRow[] = [];
const axis = { fontSize: 11, fill: 'var(--nos-ink-3)' };
type Tab = 'samples' | 'styles' | 'report';

export default function SampleDashboard() { return <Shell title="Sample Room"><ToastProvider><Page /></ToastProvider></Shell>; }
function Page() {
  const { show } = useToast(), today = todayDhaka(), s = useSchedule(), st = useLists({ rows: '/merch/samples' }), [tab, setTab] = useState<Tab>('samples'), [line, setLine] = useState<ScheduleRow | null>(null), [style, setStyle] = useState('');
  const f = useLineFilter(s.data?.rows || NONE, today), all: SampleRow[] = st.data.rows || NO_STYLES, styles = useMemo(() => cutStyles(all, f.filter), [all, f.filter]), asks = useMemo(() => styles.map((r) => ({ ...r, why: waiting(r) })).filter((r) => r.why), [styles]);
  const { load: loadStyles } = st; useEffect(() => { const t = setInterval(loadStyles, 120_000); return () => clearInterval(t); }, [loadStyles]);
  const done = (t: string) => { show(t); s.load(); loadStyles(); }, openLine = (r: ScheduleRow) => (r.sampleStyleId ? setStyle(r.sampleStyleId) : setLine(r));
  if (!s.data) return s.error ? <LoadError error={s.error} retry={s.load} /> : <SkeletonTable rows={8} />;
  return (
    <div className="fl-page">
      <LoadError error={s.error || st.error} retry={() => { s.load(); loadStyles(); }} />
      <Tools><Tabs value={tab} onChange={setTab} items={[['samples', 'Samples'], ['styles', 'Styles waiting', asks.length], ['report', 'Report']]} /><span className="spacer" />{s.pick}</Tools>
      {f.bar}
      {tab === 'samples' && <Samples rows={f.shown} part={f.part} today={today} filter={f.filter} setFilter={f.setFilter} onOpen={openLine} />}
      {tab === 'styles' && <DataGrid storageKey="sample-styles-waiting" exportName="styles-waiting" rows={asks} rowKey={(r) => r.id} frozenColumns={2} emptyText="No pending styles" onRowClick={(r) => setStyle(r.id)} quick={ASK_QUICK(today)} columns={ASK_COLS} />}
      {tab === 'report' && <ReportTab rows={f.shown} />}
      {line && <LinePanel key={line.id} row={line} rows={s.data.rows} can={s.data.can} onClose={() => setLine(null)} onSaved={(t) => { setLine(null); done(t); }} />}
      {style && <StylePanel key={style} id={style} onClose={() => setStyle('')} onChanged={done} />}
    </div>
  );
}

type Ask = SampleRow & { why: string | null };
const ASK_COLS: GridColumn<Ask>[] = [
  { key: 'buyer', header: 'Buyer', width: 125, value: (r) => r.buyer }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo }, { key: 'styleName', header: 'Name', width: 180, value: (r) => r.styleName || '' }, { key: 'kind', header: 'Sample', width: 100, value: (r) => (r.kind ? KIND[r.kind] || r.kind : '') },
  { key: 'why', header: 'Waiting for', width: 140, value: (r) => r.why }, { key: 'dueDate', header: 'Due', width: 95, value: (r) => fmtDate(r.dueDate), order: (r) => r.dueDate || '9' }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' }, { key: 'season', header: 'Season', width: 100, value: (r) => r.season || '' },
];
const ASK_QUICK = (today: string): Quick<Ask>[] => [{ key: 'late', label: 'Date passed', tone: 'red', test: (r) => isPast(r.dueDate, today) && r.why !== 'With buyer' }, ...['Design to make', 'Dates to confirm', 'With buyer'].map((w) => ({ key: w, label: w, tone: 'amber' as const, test: (r: Ask) => r.why === w }))];

/** What the sample room follows: pieces still to deliver, what is late, waits or is only to be sent; how many styles stand at every step and for every buyer; then the samples. */
function Samples({ rows, part, today, filter, setFilter, onOpen }: { rows: ScheduleRow[]; part: ScheduleRow[]; today: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; onOpen: (r: ScheduleRow) => void }) {
  const fx = useFxScope(), open = useMemo(() => rows.filter(isOpen), [rows]), late = open.filter((r) => r.delivery === 'LATE'), wait = open.filter((r) => needs(r, 'wait', today)), ready = open.filter((r) => needs(r, 'ready', today)), list = useMemo(() => [...rows].sort((a, b) => Number(!isOpen(a)) - Number(!isOpen(b)) || byDue(a, b)), [rows]);
  const stages = useMemo(() => stageTiles(cutLines(part, { ...filter, line: '' })), [part, filter]), buyers = useMemo(() => buyerTiles(cutLines(part, { ...filter, buyer: '' })), [part, filter]);
  const unit = (l: ScheduleRow[]) => `pcs · ${fmtNum(stylesOf(l))} ${stylesOf(l) === 1 ? 'style' : 'styles'}`, bars = (l: Tile[]) => l.map((x) => ({ id: x.name, name: x.name, parts: [[x.styles - x.lateStyles, 'blue'], [x.lateStyles, 'red']] as BarItem['parts'], value: `${fmtNum(x.styles)} ${x.styles === 1 ? 'style' : 'styles'}`, sub: `${fmtNum(x.left)} pcs`, note: x.lateStyles ? `${fmtNum(x.lateStyles)} late` : undefined }));
  const key = <BarKey items={[['blue', 'In time'], ['red', 'Late']]} />;
  return <>
    <Kpis items={[
      { label: 'To deliver', value: sum(open, leftOf), unit: unit(open), tone: 'blue' }, { label: 'Late', value: sum(late, leftOf), unit: unit(late), tone: 'red' },
      { label: 'Waiting for fabric, trims, comments', value: sum(wait, leftOf), unit: unit(wait), tone: 'amber' }, { label: 'Sewn, not delivered', value: sum(ready, readyOf), unit: unit(ready), tone: 'green' },
    ]} />
    <div className="mh-two" {...fx}>
      <Card title="Styles at every step" action={key}><BarList items={bars(stages)} picked={filter.line} onPick={(v) => setFilter(toggle(filter, 'line', v))} empty="No open sample" /></Card>
      <Card title="Styles by buyer" action={key}><BarList items={bars(buyers.slice(0, 10))} picked={filter.buyer} onPick={(v) => setFilter(toggle(filter, 'buyer', v))} empty="No open sample" /></Card>
    </div>
    <DataGrid storageKey="sample-room-lines" exportName="samples" rows={list} rowKey={(r) => r.id} columns={lineColumns(today, true)} quick={lineQuick(today)} frozenColumns={2} emptyText="No samples here" onRowClick={onOpen} />
  </>;
}

type Measure = 'qty' | 'styles' | 'late';
const UNIT: Record<Measure, string> = { qty: 'pcs', styles: 'styles', late: 'late lines' };
const pct = (v: number | null) => (v === null ? '—' : `${v}%`), nameOf = (r: Report, by: By) => (by === 'slot' ? slotText(r.id).replace('No T&A date', 'No date') : by === 'category' ? CATEGORY[r.name] || r.name : by !== 'week' ? r.name : weekName(r.id) || 'No date');
function ReportTab({ rows }: { rows: ScheduleRow[] }) {
  const [by, setBy] = useState<By>('slot'), [measure, setMeasure] = useState<Measure>('qty'), list = useMemo(() => sampleReport(rows, by), [rows, by]), second: By = by === 'reason' ? 'buyer' : 'reason', other = useMemo(() => sampleReport(rows, second), [rows, second]), live = rows.filter(isLive), days = daysToMake(live);
  const bars = (l: Report[], b: By) => (b === 'week' || b === 'slot' ? l.filter((x) => x.id !== 'none').slice(-14) : [...l].sort((x, y) => y[measure] - x[measure]).slice(0, 10)).map((x) => ({ ...x, name: nameOf(x, b).replace(' slot', '') }));
  const chart = (b: By, l: ReturnType<typeof bars>) => <Card key={b} title={`${NAME[b]}, ${UNIT[measure]}`}><ResponsiveContainer width="100%" height={230}><BarChart data={l} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="name" tick={axis} tickLine={false} axisLine={false} interval={0} angle={l.length > 6 ? -30 : 0} textAnchor={l.length > 6 ? 'end' : 'middle'} height={l.length > 6 ? 52 : 30} tickFormatter={(v) => (String(v).length > 13 ? `${String(v).slice(0, 12)}…` : v)} /><YAxis tick={axis} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={(v) => fmtNum(Number(v))} width={48} /><Tooltip formatter={(v) => `${fmtNum(Number(v))} ${UNIT[measure]}`} /><Bar {...FX_BAR} dataKey={measure} name={NAME[b]} fill={measure === 'late' ? '#dc2626' : '#2563eb'} maxBarSize={44} /></BarChart></ResponsiveContainer></Card>;
  const n = (key: keyof Report, header: string, unit: string, width = 100, total = true) => ({ key: String(key), header, width, numeric: true, total, unit, value: (r: Report) => Number(r[key]) || null, render: (r: Report) => (Number(r[key]) ? fmtNum(Number(r[key])) : '') });
  return (
    <>
      <Kpis items={[{ label: 'Samples', value: sum(live, (r) => r.qty), unit: `pcs · ${fmtNum(stylesOf(live))} styles`, tone: 'blue' }, { label: 'Delivered', value: sum(live, (r) => r.deliveredQty), unit: 'pcs', tone: 'green' }, { label: 'Due this month', value: stylesOf(live.filter((r) => r.dueOn?.startsWith(todayDhaka().slice(0, 7)))), unit: `styles of ${fmtNum(LIMIT.sampleMonth)} possible`, tone: 'amber' }, { label: 'Delivered on time', value: pct(onTime(live)), tone: 'green' }, { label: 'Order sheet to delivery', value: days === null ? '—' : days, unit: days === null ? undefined : 'days on average', tone: 'amber' }]} />
      <Tools><PickList aria-label="Report by" value={by} onText={(v) => setBy(v as By)} options={BYS.map((b) => [b, `By ${NAME[b].toLowerCase()}`])} /><span className="spacer" /><Tabs value={measure} onChange={setMeasure} items={[['qty', 'Pieces'], ['styles', 'Styles'], ['late', 'Late']]} /></Tools>
      <div className="mg-two">{chart(by, bars(list, by))}{chart(second, bars(other, second))}</div>
      <DataGrid storageKey={`sample-report-${by}`} exportName={`samples-by-${by}`} rows={list} rowKey={(r) => r.id} emptyText={by === 'reason' ? 'No delay reason is written' : 'No samples here'} columns={[
        { key: 'name', header: NAME[by], width: 180, value: (r) => nameOf(r, by) }, n('styles', 'Styles', 'styles', 80, false), n('colors', 'Colours', 'colours', 90, false), n('lines', 'Lines', 'lines', 80), n('complete', 'Complete', 'lines', 95), n('qty', 'Order qty', 'pcs'), n('sewn', 'Sewn', 'pcs'), n('delivered', 'Delivered', 'pcs'), n('left', 'Left', 'pcs'), n('late', 'Late lines', 'lines'),
        { key: 'onTime', header: 'On time', width: 95, numeric: true, value: (r) => r.onTime, render: (r) => (r.onTime === null ? '' : pct(r.onTime)) }, { key: 'days', header: 'Days to deliver', width: 130, numeric: true, value: (r) => r.days, render: (r) => (r.days === null ? '' : r.days.toFixed(1)) },
      ]} />
    </>
  );
}
