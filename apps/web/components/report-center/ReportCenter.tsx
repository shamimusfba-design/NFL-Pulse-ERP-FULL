'use client';
import { useScreenState } from '../../lib/screens';
import { ChevronLeft, ChevronRight, FileSpreadsheet, Printer } from 'lucide-react';
import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { fmtNum } from '../../lib/format';
import { IE_REPORTS, IeId, ieReport, IeSet } from '../../lib/ie-reports';
import { IeData, join } from '../../lib/ie';
import { PRODUCTION_REPORTS, ProductionRow, productionReport } from '../../lib/production-reports';
import { choices, Filterable, monthText, filterQuality, isFiltered, NO_FILTER, QualityFilter, inFactory } from '../../lib/quality';
import { QUALITY_REPORTS, QualityCenter, QualityId, qualityReport } from '../../lib/quality-reports';
import { before, change, isNumber, isOver, Kpi, Period, PERIOD_NAME, Report, Row, show, Span, spanOf, spanText, step, totalOf, valueOf } from '../../lib/report-center';
import { LoadError, Tabs, Text } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import { AMBER, BLUE, Chart, GREEN, RED } from '../reports/charts';
import Shell from '../Shell';
import SubMenu from '../shell/SubMenu';
import { Alert, Button, DataGrid, FactorySelect, FilterSelect, GridColumn, KpiCard, SkeletonTable, useFresh } from '../ui';
import '../quality/quality.css';
import './report-center.css';
import ReportSheet from './ReportSheet';

export type Area = 'production' | 'quality' | 'ie';
type Item = { key: string; area: Area; id: string; name: string };
const LIST: Record<Area, { group: string; items: [string, string][] }[]> = { production: PRODUCTION_REPORTS, quality: QUALITY_REPORTS, ie: IE_REPORTS };
const SIGNS: Record<Area, string[]> = { production: ['Prepared by', 'Production Manager', 'Management'], quality: ['Prepared by', 'Quality Officer', 'Quality Manager'], ie: ['Prepared by', 'IE Manager', 'Management'] };
const PATH: Record<Area, (from: string, to: string) => string> = { production: (a, b) => `/management/reports/production?from=${a}&to=${b}`, quality: (a, b) => `/quality-center?from=${a}&to=${b}`, ie: (a, b) => `/ie-floor?from=${a}&to=${b}` };
/** Both periods of a report. The checks of two years are read added up per month, each year for itself, because the running year is compared with the same part of the year before. */
async function read(area: Area, period: Period, was: Span, now: Span) {
  if (area !== 'quality' || period !== 'year') return api(PATH[area](was.from, now.to));
  const [a, b] = await Promise.all([was, now].map((s) => api(`${PATH.quality(s.from, s.to)}&by=month`)));
  return Array.isArray(a?.rows) && Array.isArray(b?.rows) ? { ...b, from: a.from, rows: [...a.rows, ...b.rows], needles: [...a.needles, ...b.needles] } : b;
}
const COLOR = { BLUE, GREEN, AMBER, RED };
const inSpan = (s: { from: string; to: string }) => (r: { date: string }) => r.date >= s.from && r.date <= s.to;

/** Every report of the factory in one frame: choose the report, the day, week, month or year, and the filters. Screen, Excel and paper read the same definition. */
export default function ReportCenter({ areas, title }: { areas: Area[]; title: string }) {
  const router = useRouter(), groups = useMemo(() => areas.flatMap((area) => LIST[area].map((g) => ({ name: g.group, items: g.items.map(([id, name]): Item => ({ key: `${area}-${id}`.toLowerCase(), area, id, name })) }))), [areas]), items = useMemo(() => groups.flatMap((g) => g.items), [groups]), today = todayDhaka();
  const [key, setKey] = useState(items[0].key), [period, setPeriod] = useScreenState<Period>('ReportCenter.period', 'day'), [on, setOn] = useScreenState('ReportCenter.on', today), [filter, setFilter] = useScreenState<QualityFilter>('ReportCenter.filter', NO_FILTER), [paper, setPaper] = useState(false), [ready, setReady] = useState(false);
  // The address keeps the report, so it can be pinned or sent to a colleague.
  useEffect(() => { const q = new URLSearchParams(window.location.search), k = q.get('report'), p = q.get('period'), d = q.get('date'); if (k && items.some((i) => i.key === k)) setKey(k); if (p && p in PERIOD_NAME) setPeriod(p as Period); if (d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= todayDhaka()) setOn(d); setReady(true); }, [items]);
  useEffect(() => { if (ready) window.history.replaceState(window.history.state, '', `${window.location.pathname}?report=${key}&period=${period}&date=${on}`); }, [ready, key, period, on]);
  const item = items.find((i) => i.key === key) || items[0], span = useMemo(() => spanOf(period, on), [period, on]), was = useMemo(() => before(period, on, today), [period, on, today]);

  const [got, setGot] = useState<{ area: Area; period: Period; from: string; to: string; data: any } | null>(null), [error, setError] = useState(''), asked = useRef(0), to = span.to > today ? today : span.to;
  const load = useCallback(async () => {
    const n = ++asked.current;
    try { const d = await read(item.area, period, was, { from: span.from, to }); if (!Array.isArray(item.area === 'ie' ? d?.days : d?.rows)) throw new Error('The ERP server is not connected'); if (n === asked.current) { setGot({ area: item.area, period, from: was.from, to, data: d }); setError(''); } } catch (e: any) { if (n === asked.current) setError(e.message); }
  }, [item.area, period, was, span.from, to]);
  useEffect(() => { if (ready) load(); }, [ready, load]); useFresh(load);
  const fresh = got && got.area === item.area && got.from === was.from && got.to === to && got.period === period ? got.data : null;

  // Entries of NFL Live whose job or line the ERP does not know are missing in every figure here.
  const [held, setHeld] = useState(0);
  useEffect(() => { let on = true; api('/nfl-live').then((r) => { if (on && r?.states) setHeld((r.states.NO_JOB || 0) + (r.states.NO_LINE || 0)); }).catch(() => {}); return () => { on = false; }; }, []);

  /** Rows that the filters read, joined once per answer of the server. */
  const pool = useMemo(() => {
    if (!fresh) return null;
    if (item.area === 'quality') { const d = fresh as QualityCenter, needles = d.needles.map((x) => ({ ...x, lineName: x.line })); return { d, rows: d.rows, needles, all: [...d.rows, ...needles] as Filterable[] }; }
    if (item.area === 'production') return { rows: fresh.rows as ProductionRow[], all: fresh.rows as Filterable[] };
    const d = fresh as IeData, place = new Map(d.lines.map((l) => [l.key, l])), days = join(d.days, d.jobs), jobsOf = new Map<string, (typeof days)[number]>(); for (const r of days) if (!jobsOf.has(`${r.date}#${r.key}`)) jobsOf.set(`${r.date}#${r.key}`, r);
    // People belong to a line and a day; they follow the buyer filter through the job that the line sewed.
    const people = d.people.map((p) => { const j = jobsOf.get(`${p.date}#${p.key}`), l = place.get(p.key); return { ...p, line: l?.line || p.key, floor: l?.floor || '', lineId: p.key, lineName: l?.line || p.key, buyer: j?.buyer || '', merchandiser: j?.merchandiser || null, jobNo: j?.jobNo || '', styleNo: j?.styleNo || '' }; });
    return { d, days, stops: join(d.stops, d.jobs), changes: join(d.changes, d.jobs), people, all: days as Filterable[] };
  }, [fresh, item.area]);
  const make = useCallback((full: boolean, by: QualityFilter = filter): Report | null => {
    if (!pool) return null;
    const cut = <T extends Filterable>(l: T[]) => filterQuality(l, by), now = inSpan(span), old = inSpan(was), p = pool as any;
    if (item.area === 'quality') { const rows = cut(p.rows as QualityCenter['rows']), n = cut(p.needles as QualityCenter['needles']); return qualityReport(item.id as QualityId, { data: p.d, now: rows.filter(now), was: rows.filter(old), needles: n.filter(now), needlesWas: n.filter(old), span, full }); }
    if (item.area === 'production') { const rows = cut(p.rows as ProductionRow[]); return productionReport(rows.filter(now), rows.filter(old), span); }
    const set = (f: (r: { date: string }) => boolean): IeSet => ({ days: cut(p.days as IeSet['days']).filter(f), stops: cut(p.stops as IeSet['stops']).filter(f), changes: cut(p.changes as IeSet['changes']).filter(f), people: cut(p.people as (IeSet['people'][number] & Filterable)[]).filter(f) });
    return ieReport(item.id as IeId, { data: p.d, now: set(now), was: set(old), span });
  }, [pool, filter, span, was, item]);
  const report = useMemo(() => make(false), [make]);

  const names = useMemo(() => new Map((pool?.all || []).flatMap((r) => (r.lineId ? [[r.lineId, r.lineName || ''] as const] : []))), [pool]);
  // A click on a buyer, merchandiser, floor or line in a chart sets that filter; the clicked chart keeps its other columns.
  const [bar, setBar] = useState<{ title: string; k: 'buyer' | 'mr' | 'floor' | 'line' } | null>(null), wide = useMemo(() => (bar && filter[bar.k] ? make(false, { ...filter, [bar.k]: '' }) : null), [bar, filter, make]);
  const barOf = (title: string, name: string) => { for (const k of ['buyer', 'mr', 'floor'] as const) if (new RegExp({ buyer: 'buyer', mr: 'merchandiser', floor: 'floor' }[k], 'i').test(title) && choices(pool?.all || [], { ...filter, [k]: '' }, k).includes(name)) return { k, id: name }; const line = /line/i.test(title) ? [...names].filter(([, v]) => v === name) : []; return line.length === 1 ? { k: 'line' as const, id: line[0][0] } : null; };
  const pickBar = (title: string, name: string) => { const hit = barOf(title, name); if (!hit) return; setBar({ title, k: hit.k }); setFilter({ ...filter, [hit.k]: filter[hit.k] === hit.id ? '' : hit.id }); };
  const select = (k: 'month' | 'buyer' | 'mr' | 'floor' | 'line', label: string, any: string) => { const l = choices(pool?.all || [], filter, k); return l.length > 0 && <FilterSelect aria-label={label} value={filter[k]} onChange={(e) => setFilter({ ...filter, [k]: e.target.value })}><option value="">{any}</option>{l.map((v) => <option key={v} value={v}>{k === 'line' ? names.get(v) || v : k === 'month' ? monthText(v) : v}</option>)}</FilterSelect>; };
  const heading = `${item.name}, ${PERIOD_NAME[period].toLowerCase()}`, when = spanText(span), shown = [filter.factory, filter.month && `Shipment ${monthText(filter.month)}`, filter.buyer, filter.mr, filter.floor, names.get(filter.line) || '', filter.q].filter(Boolean).join(' · ');
  const columns = useMemo((): GridColumn<Row>[] => (report?.columns || []).map((c) => ({
    key: c.key, header: c.header, width: c.width, numeric: isNumber(c), decimals: c.loose ? undefined : c.dec, filterable: !c.narrow, value: (r) => { const v = valueOf(c, r); return c.type === 'date' ? show(c, v) : typeof v === 'number' ? Number(v.toFixed(c.dec ?? 0)) : v; },
    render: (r) => { const v = valueOf(c, r); return c.narrow && !v ? '' : isOver(c, v, r) ? <span className="rc-over">{show(c, v)}</span> : show(c, v); }, ...(report!.total && (c.type === 'sum' || c.type === 'ratio') ? { totalOf: (l: Row[]) => show(c, totalOf(c, l)) } : {}),
  })), [report]);
  const excel = async () => { const full = make(true); if (!full) return; const { saveReport } = await import('../../lib/report-xlsx'); saveReport({ title: heading, period: when, filters: shown, report: full, signs: SIGNS[item.area], file: `${heading} ${when}`.toLowerCase().replace(/[^a-z0-9.]+/g, '-') }); };
  const open = report?.rows.some((r) => r.jobNo) && report.columns.some((c) => c.job) ? (r: Row) => { if (r.jobNo && !String(r.jobNo).includes(',')) router.push(`${item.area === 'quality' ? '/modules/quality-360?job=' : '/jobs/'}${encodeURIComponent(String(r.jobNo))}`); } : undefined;
  const frozen = report ? Math.min(2, report.columns.findIndex((c) => isNumber(c) || c.type === 'date') < 0 ? 1 : Math.max(1, report.columns.findIndex((c) => isNumber(c)))) : 1;

  return (
    <Shell title={title}>
      <SubMenu label="Reports" menu={groups.map((g) => <React.Fragment key={g.name}><h2>{g.name}</h2>{g.items.map((i) => <button type="button" key={i.key} aria-current={i.key === item.key} onClick={() => setKey(i.key)}>{i.name}</button>)}</React.Fragment>)}
        compact={<select className="fl-input rc-pick" aria-label="Report" value={item.key} onChange={(e) => setKey(e.target.value)}>{groups.map((g) => <optgroup key={g.name} label={g.name}>{g.items.map((i) => <option key={i.key} value={i.key}>{i.name}</option>)}</optgroup>)}</select>}>
        <div className="rc-body">
          <div className="rc-head">
            <h2>{heading}<small>{when}</small></h2>
            <Tabs<Period> value={period} onChange={setPeriod} items={[['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly'], ['year', 'Yearly']]} />
            <span className="rc-span"><Button aria-label="Before" onClick={() => setOn(step(period, on, -1))}><ChevronLeft size={16} /></Button><Text type="date" aria-label="Date" value={on} max={today} onText={(v) => v && v <= today && setOn(v)} /><Button aria-label="Next" disabled={span.to >= today} onClick={() => { const d = step(period, on, 1); setOn(d > today ? today : d); }}><ChevronRight size={16} /></Button></span>
            <Button disabled={!report?.rows.length} onClick={excel}><FileSpreadsheet size={15} />Excel</Button><Button disabled={!report?.rows.length} onClick={() => setPaper(true)}><Printer size={15} />Print</Button>
          </div>
          <div className="qc-filter"><Text aria-label="Search job, style or line" placeholder="Job, style or line" className={filter.q ? 'is-on' : ''} value={filter.q} onText={(q) => setFilter({ ...filter, q })} /><FactorySelect value={filter.factory} onPick={(factory) => setFilter(inFactory(filter, factory))} />{select('month', 'Shipment month', 'All shipment months')}{select('buyer', 'Buyer', 'All buyers')}{select('mr', 'Merchandiser', 'All merchandisers')}{select('floor', 'Floor', 'All floors')}{select('line', 'Line', 'All lines')}{isFiltered(filter) && <Button size="sm" variant="quiet" onClick={() => setFilter(NO_FILTER)}>Clear</Button>}</div>
          <LoadError error={error} retry={load} />
          {held > 0 && <Alert tone="warn" action={<Button size="sm" onClick={() => router.push('/modules/nfl-live-data')}>Open</Button>}>{fmtNum(held)} entries of NFL Live wait for a job or line</Alert>}
          {!report && !error && <SkeletonTable rows={8} />}
          {report && <>
            <div className="rc-kpis">{report.kpis.map((k) => <Figure key={k.label} k={k} />)}</div>
            {report.rows.length > 0 && <div className="rc-charts">{report.charts.map((c) => (bar?.title === c.title && wide?.charts.find((w) => w.title === c.title)) || c).filter((c) => c.data.length > 0).map((c) => <Chart key={c.title} title={c.title} picked={bar?.title === c.title && filter[bar.k] ? (bar.k === 'line' ? names.get(filter.line) || '' : filter[bar.k]) : ''} onPick={c.data.some((r) => barOf(c.title, String(r.name))) ? (id) => pickBar(c.title, id) : undefined} line={c.line} stack={c.stack} data={c.data} series={c.series.map(([a, b, t]) => [a, b, COLOR[t]])} />)}</div>}
            <DataGrid<Row> key={item.key} storageKey={`report-${item.key}`} exportName={null} columns={columns} rows={report.rows} rowKey={(r) => r.id} frozenColumns={frozen} onRowClick={open} emptyText={`Nothing entered ${span.from === span.to ? 'on this day' : 'in this period'}`} />
          </>}
        </div>
      </SubMenu>
      {paper && <Paper make={make} title={heading} period={when} filters={shown} signs={SIGNS[item.area]} onClose={() => setPaper(false)} />}
    </Shell>
  );
}
function Figure({ k }: { k: Kpi }) {
  const c = change(k);
  return <KpiCard label={k.label} value={k.value === null ? '—' : fmtNum(k.value, k.dec ?? 0)} unit={k.value === null ? undefined : k.unit} tone={k.tone} delta={c?.text} deltaDirection={c && c.good !== null ? (c.good ? 'up' : 'down') : 'flat'} />;
}
function Paper({ make, ...rest }: { make: (full: boolean) => Report | null; title: string; period: string; filters: string; signs: string[]; onClose: () => void }) {
  const report = useMemo(() => make(true), [make]);
  return report && <ReportSheet {...rest} report={report} />;
}
