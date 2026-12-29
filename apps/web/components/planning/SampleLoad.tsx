'use client';
import { X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { demoTrims, partOf } from '../../lib/demo-fill';
import { fmtDate, fmtNum } from '../../lib/format';
import { byExpected, cutRoom, fabricOf, isLive, isWhole, kindsOf, kpiOf, Load, LoadBy, LoadLine, loadOf, loadsBy, NO_ROOM, resultMonths, resultsOf, RoomFilter, sumOf } from '../../lib/room';
import { slotName } from '../../lib/ta';
import { monthText, weekName, weekText } from '../../lib/week';
import { Kpis, Tabs } from '../fabric/kit';
import { useFxScope } from '../fx';
import { Production } from '../sample/Production';
import { Bands, Loaded, RoomFilters, RoomProps, TRIMS_MAP } from '../sample/room';
import { RoomPanel } from '../sample/RoomPanel';
import { JOBS } from '../sample/SampleDashboard';
import { BarKey, BarList, Button, Card, Columns, DataGrid, FilterSelect, GridColumn } from '../ui';
import { DateInput } from '../ui/DateInput';
import { QuotaBlock } from '../quota/QuotaWorkspace';
import './approval.css';

/** The load of the sample room as Central Planning needs it: samples, styles and pcs, their fabric and trims, on time and RFT. The figures are those of the sample room itself. */
export function SampleLoad() { return <Loaded>{(p) => <Page {...p} />}</Loaded>; }
const pct = (v: number | null) => (v === null ? '–' : `${fmtNum(v, v % 1 ? 1 : 0)}%`);
const BY: [LoadBy, string][] = [['kind', 'Sample type'], ['day', 'Delivery date'], ['week', 'Week'], ['slot', 'Slot'], ['month', 'Month'], ['merchandiser', 'Merchandiser'], ['team', 'Team'], ['buyer', 'Buyer']];
const nameOf = (by: LoadBy, id: string) => (id === 'none' || !id ? (id ? 'No date' : by === 'team' ? 'No team' : 'Not given') : by === 'day' ? fmtDate(id) : by === 'week' ? weekText(id) : by === 'slot' ? slotName(id) : by === 'month' ? monthText(id) : id);
/** Choices made in the bands, the cards and the table. They cut the load and the job list; the results of a month stay whole. */
const PICKS = ['word', 'day', 'week', 'slot', 'month', 'trims', 'fabric'] as const, NONE = Object.fromEntries(PICKS.map((k) => [k, ''])) as Pick<RoomFilter, (typeof PICKS)[number]>;
const FABRIC: Record<string, string> = { due: 'Fabric to come', in: 'Fabric delivered', none: 'Fabric not updated' }, trimsName = (k: string) => (k === 'NONE' ? 'Trims not updated' : k === 'OUT' ? 'Trims not in-house' : TRIMS_MAP[k]?.[0] || k);

const PERIODS: ['week' | 'month' | 'slot', string][] = [['week', 'Week'], ['month', 'Month'], ['slot', 'Slot']];
function Page({ d: room, saved }: RoomProps) {
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [period, setPeriod] = useState<'week' | 'month' | 'slot'>('week');
  const d = useMemo(() => (from || to ? { ...room, rows: room.rows.filter((r) => !!r.expected && (!from || r.expected >= from) && (!to || r.expected <= to)) } : room), [room, from, to]);
  const fx = useFxScope(), { today } = d, [f, setF] = useState<RoomFilter>({ ...NO_ROOM, show: 'all' }), [by, setBy] = useState<LoadBy>('kind'), [picked, setPicked] = useState(''), [job, setJob] = useState('');
  const month = picked || resultMonths(d).first, whole = isWhole(f), base = useMemo(() => cutRoom(d.rows, f, [...PICKS]), [d.rows, f]), q = resultsOf(d, base, whole, month), aim = kpiOf(d, month);
  const rows = useMemo(() => cutRoom(d.rows, f), [d.rows, f]), live = useMemo(() => rows.filter(isLive).sort(byExpected), [rows]), all = loadOf(rows), due = loadOf(cutRoom(d.rows, f, ['day']).filter((r) => r.expected === today)), late = loadOf(cutRoom(d.rows, f, ['word']).filter((r) => r.late)), cloth = loadOf(cutRoom(d.rows, f, ['fabric'])), stuff = cutRoom(d.rows, f, ['trims']).filter(isLive);
  const list = useMemo(() => loadsBy(cutRoom(d.rows, f, [by]), by, today), [d.rows, f, by, today]), columns = useMemo(() => columnsOf(by, today), [by, today]), row = d.rows.find((r) => r.id === job);
  const pick = (k: keyof RoomFilter, v: string) => setF((x) => ({ ...x, [k]: x[k] === v ? '' : v })), chosen = PICKS.filter((k) => f[k]).map((k) => (k === 'word' ? f[k] : k === 'fabric' ? FABRIC[f[k]] : k === 'trims' ? trimsName(f[k]) : nameOf(k, f[k])));
  const trims = ['IN_HOUSE', 'PARTLY_IN_HOUSE', 'ORDERED', 'NOT_STARTED', 'NOT_NEEDED', 'NONE'].map((id) => ({ id, n: loadOf(stuff.filter((r) => (r.trims || 'NONE') === id)).samples })).filter((x) => x.n && x.id !== 'NONE').map((x) => ({ ...x, name: trimsName(x.id) }));
  // what is not entered yet, made up and beside the real figures
  const bare = stuff.filter((r) => !r.trims), trimsDemo = ([['IN', 'In-house', 'green'], ['ORDERED', 'Ordered', 'amber'], ['DUE', 'Due', 'red']] as const).map(([k, name, tone]) => ({ name: `${name}, Demo`, tone, n: loadOf(bare.filter((r) => demoTrims(r.styleKey, r.expected, today) === k)).samples })).filter((x) => x.n);
  const clothDemo = cutRoom(d.rows, f, ['fabric']).filter((r) => isLive(r) && fabricOf(r) === 'none').reduce((a, r) => { const p = partOf(`${r.id}kg`), need = Math.max(1, r.qty * 0.3), knit = p < 0.2 ? 0 : need; return [a[0] + need, a[1] + knit, a[2] + (p > 0.45 ? knit : 0)]; }, [0, 0, 0]).map(Math.round);
  const fact = (name: string, kg: number, go?: string, bad = false) => <div><dt>{name}</dt><dd className={bad && kg ? 'mj-bad' : undefined}>{go ? <button type="button" className="sd-num" style={{ padding: 0 }} aria-pressed={f.fabric === go} onClick={() => pick('fabric', go)}>{fmtNum(kg, kg % 1 ? 1 : 0)}</button> : fmtNum(kg, kg % 1 ? 1 : 0)}</dd></div>;
  const ofPeriod = (p: typeof period) => loadsBy(cutRoom(d.rows, f, [p]), p, today), kinds = loadsBy(cutRoom(d.rows, f, ['kind']), 'kind', today);
  const choose = (p: typeof period, any: string, name: (v: string) => string) => <FilterSelect aria-label={any} value={f[p]} onChange={(e) => setF({ ...f, [p]: e.target.value })}><option value="">{any}</option>{ofPeriod(p).filter((x) => x.id !== 'none' || f[p] === 'none').map((x) => <option key={x.id} value={x.id}>{name(x.id)}</option>)}</FilterSelect>;
  return <div className="fl-page pd">
    <RoomFilters d={d} f={f} set={setF} team above>{choose('month', 'All delivery months', (v) => monthText(v))}{choose('week', 'All delivery weeks', (v) => weekText(v))}{choose('slot', 'All slots', slotName)}
      <DateInput aria-label="Delivery from" className={`fl-input${from ? ' is-on' : ''}`} said="Delivery from" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /><DateInput aria-label="Delivery to" className={`fl-input${to ? ' is-on' : ''}`} said="Delivery to" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />{(from || to) && <Button size="sm" variant="quiet" onClick={() => { setFrom(''); setTo(''); }}>All dates</Button>}</RoomFilters>
    <div className="nos-quick" role="group" aria-label="Sample type"><button type="button" aria-pressed={!f.kind} onClick={() => setF({ ...f, kind: '' })}>All types</button>{kinds.map((k) => <button key={k.id} type="button" aria-pressed={f.kind === k.id} onClick={() => pick('kind', k.id)}>{k.id} {fmtNum(k.samples)}</button>)}</div>
    <Kpis picked={f.word === 'Delayed' ? 'late' : f.day === today ? 'today' : ''} onPick={(k) => (k === 'late' ? pick('word', 'Delayed') : pick('day', today))} items={[
      { label: 'Running samples', value: all.samples, unit: `${fmtNum(all.styles)} styles · ${fmtNum(all.left)} pcs to deliver`, tone: 'blue' }, { label: 'Delayed', value: late.samples, unit: `${fmtNum(late.styles)} styles · ${fmtNum(late.left)} pcs`, tone: late.samples ? 'red' : 'green', pick: 'late' }, { label: 'Delivery today', value: due.samples, unit: `${fmtNum(due.styles)} styles · ${fmtNum(due.left)} pcs`, tone: due.samples ? 'amber' : 'green', pick: 'today' },
      { label: 'On time', value: pct(q.onTimePct), unit: q.delivered ? `${fmtNum(q.onTime || 0)} of ${fmtNum(q.delivered)} in ${monthText(month)}` : monthText(month), tone: 'blue' }, { label: 'RFT', value: pct(q.rft), unit: monthText(month), tone: 'blue' }, { label: 'Target achieved', value: pct(aim.madePct), unit: `${fmtNum(aim.made || 0)} pcs in ${monthText(month)}`, tone: 'blue' }]} />
    <Card title="Samples to deliver" action={<Tabs value={period} onChange={setPeriod} items={PERIODS} />}><Columns items={ofPeriod(period).filter((x) => x.samples).slice(-14).map((x) => ({ id: x.id, name: x.id === 'none' ? 'No date' : period === 'week' ? weekName(x.id) : nameOf(period, x.id), parts: [[x.samples - x.late, 'blue'], [x.late, 'red']], value: `${fmtNum(x.samples)} samples`, sub: `${fmtNum(x.left)} pcs` }))} picked={f[period]} onPick={(v) => pick(period, v)} empty="No sample here" /><BarKey items={[['blue', 'To deliver'], ['red', 'Delayed']]} /></Card>
    <Bands rows={d.rows.filter((r) => isLive(r))} f={f} set={setF} samples />
    <DataGrid key={by} storageKey={`sample-load-${by}`} exportName={`sample-load-by-${by}`} rows={list} columns={columns} rowKey={(r) => r.id} frozenColumns={1} emptyText="No sample here" selectedRowKey={f[by] || null} onRowClick={(r) => r.id && pick(by, r.id)} toolbarLeft={<Tabs value={by} onChange={setBy} items={BY} />} />
    <div className="sh-band sr-charts" {...fx}>
      <Card title="Fabric of the running samples, kg"><dl className="sr-aim">{fact('Required', cloth.needKg)}{fact('Knitted', cloth.knitKg)}{fact('Dyeing delivery', cloth.inKg, 'in')}{fact('Still to come', cloth.leftKg, 'due', true)}</dl>{cloth.noFabric > 0 && <Button size="sm" aria-pressed={f.fabric === 'none'} onClick={() => pick('fabric', 'none')}>Not updated: {fmtNum(cloth.noFabric)} of {fmtNum(cloth.samples)} samples</Button>}{clothDemo[0] > 0 && <dl className="sr-aim">{fact('Required, Demo', clothDemo[0])}{fact('Knitted, Demo', clothDemo[1])}{fact('Dyeing delivery, Demo', clothDemo[2])}{fact('Still to come, Demo', clothDemo[0] - clothDemo[2])}</dl>}</Card>
      <Card title="Trims and accessories, running samples"><BarList items={[...trims.map((x) => ({ ...x, tone: x.id === 'IN_HOUSE' || x.id === 'NOT_NEEDED' ? 'green' as const : x.id === 'NOT_STARTED' ? 'red' as const : 'amber' as const })), ...trimsDemo.map((x) => ({ ...x, id: 'NONE' }))].map((x) => ({ id: x.id, name: x.name, parts: [[x.n, x.tone]], value: fmtNum(x.n) }))} picked={f.trims} onPick={(v) => pick('trims', v)} empty="No running sample" /></Card>
    </div>
    <QuotaBlock samples buyer={f.buyer} />
    <Production d={d} month={month} onMonth={setPicked} whole={whole} saved={saved} />
    <DataGrid storageKey="sample-load-jobs" exportName="sample-load-jobs" rows={live} columns={JOBS} rowKey={(r) => r.id} frozenColumns={2} emptyText="No sample here" onRowClick={(r) => setJob(r.id)}
      toolbarLeft={<><b className="sr-title">Job list</b>{chosen.length > 0 && <Button size="sm" onClick={() => setF({ ...f, ...NONE })}>{chosen.join(', ')}<X size={14} /></Button>}</>} />
    {row && <RoomPanel key={row.id} row={row} d={d} onPick={setJob} onClose={() => setJob('')} onSaved={saved} />}
  </div>;
}

function columnsOf(by: LoadBy, today: string): GridColumn<LoadLine>[] {
  // a style can have two types or two dates: the total counts again over the samples and never adds the lines
  const n = (key: keyof Load, header: string, band: string, bad = false, kg = false): GridColumn<LoadLine> => ({ key, header, band, width: 86, numeric: true, decimals: kg ? 1 : undefined, unit: kg ? 'kg' : undefined, value: (r) => r[key] || null, render: (r) => (r[key] ? <span className={bad ? 'mj-bad' : undefined}>{fmtNum(r[key], kg && r[key] % 1 ? 1 : 0)}</span> : ''), totalOf: (l) => { const v = loadOf([...new Set(l.flatMap((r) => r.rows))])[key]; return fmtNum(v, v % 1 ? 1 : 0); } });
  const p = (key: 'onTimePct' | 'rft', header: string): GridColumn<LoadLine> => ({ key, header, band: 'Quality', width: 78, numeric: true, value: (r) => r[key], render: (r) => pct(r[key]), totalOf: (l) => pct(sumOf([...new Set(l.flatMap((r) => r.rows))], today)[key]) });
  return [{ key: 'name', header: BY.find(([k]) => k === by)![1], width: by === 'week' ? 190 : 150, value: (r) => nameOf(by, r.id), order: (r) => (['day', 'week', 'slot', 'month'].includes(by) ? (r.id === 'none' ? '9' : r.id) : nameOf(by, r.id)) },
    n('samples', 'Samples', 'Load'), n('styles', 'Styles', 'Load'), n('pcs', 'Ordered pcs', 'Load'), n('left', 'To deliver pcs', 'Load'), n('late', 'Delayed', 'Load', true), { key: 'out', header: 'Delivered', band: 'Quality', width: 86, numeric: true, value: (r) => r.out || null, totalOf: (l) => fmtNum(sumOf([...new Set(l.flatMap((r) => r.rows))], today).outStyles) }, p('onTimePct', 'On time'), p('rft', 'RFT'),
    n('needKg', 'Required', 'Fabric, kg', false, true), n('knitKg', 'Knitted', 'Fabric, kg', false, true), n('inKg', 'Dyeing delivery', 'Fabric, kg', false, true), n('leftKg', 'Still to come', 'Fabric, kg', true, true), n('noFabric', 'Not updated', 'Fabric, kg'),
    n('trimsIn', 'In-house', 'Trims, samples'), n('trimsOut', 'Not in-house', 'Trims, samples', true), n('noTrims', 'Not updated', 'Trims, samples')];
}
