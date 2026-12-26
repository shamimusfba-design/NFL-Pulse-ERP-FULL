'use client';
import TaSelect from '../planning/TaSelect';
import { monthText, weekText } from '../../lib/week';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtDay } from '../../lib/format';
import { Action, AuditLine, byHour, Check, CHECK_NAME, choices, filterQuality, FollowUp, followUps, isFiltered, isLine, kpis, NO_FILTER, oqlOf, dhuOf, dhuTone, oqlTone, QualityData, QualityFilter, showPct, topDefects, trend, startFilter, inFactory } from '../../lib/quality';
import { Kpis, LoadError, PickList, Status, StatusMap, statusText, Tabs, Text, Tone, Tools } from '../fabric/kit';
import { LIMIT } from '../../lib/limits';
import { isSoon, Quick, statusQuick } from '../../lib/quick';
import { FX_BAR, FX_SERIES, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import type { LineOption } from '../production/EntryPanel';
import { StyleHit, todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Button, Card, DataGrid, FactorySelect, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useToast, FilterRow } from '../ui';
import LineBoard from './LineBoard';
import { ActionPanel, CheckPanel, CheckView, SettingsPanel, SheetPanel } from './Panels';
import './quality.css';

type Tab = 'lines' | 'checks' | 'audits' | 'follow';
type Period = 'today' | 'yesterday' | '7' | '14' | '30' | 'dates';
const PERIODS: [Period, string][] = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7', 'Last 7 days'], ['14', 'Last 14 days'], ['30', 'Last 30 days'], ['dates', 'Dates']];
const AUDIT: StatusMap = { FAILED: ['Failed', 'red'], NONE: ['To audit', 'amber'], RELEASED: ['Released', 'blue'], PASSED: ['Passed', 'green'] };
const FOLLOW: StatusMap = { LATE: ['Late', 'red'], NEW: ['No action yet', 'red'], OPEN: ['In progress', 'amber'], DONE: ['Done', 'green'] };
const COLOR: Record<string, Tone> = { done: 'green', mid: 'amber', due: 'red', '': 'blue' };
type Panel = { kind: 'line' | 'audit'; style?: StyleHit; color?: string } | { kind: 'view'; row: Check } | { kind: 'action'; item: FollowUp } | { kind: 'settings' } | { kind: 'sheet' };

export default function QualityWorkspace() { return <Shell title="Garments Quality"><ToastProvider><Workspace /></ToastProvider></Shell>; }

function Workspace() {
  const { show: toast } = useToast();
  const [data, setData] = useState<QualityData | null>(null), [audits, setAudits] = useState<AuditLine[] | null>(null), [error, setError] = useState('');
  const [period, setPeriod] = useState<Period>('7'), [dates, setDates] = useState({ from: todayDhaka(-6), to: todayDhaka() }), [filter, setFilter] = useState<QualityFilter>(startFilter), [tab, setTab] = useState<Tab>('lines');
  const [panel, setPanel] = useState<Panel | null>(null), [lines, setLines] = useState<LineOption[]>([]), [roles, setRoles] = useState<string[]>([]);

  const asked = useRef(0);
  const load = useCallback(async () => {
    const n = ++asked.current; // a slow answer for an older period is dropped
    const from = period === 'dates' ? dates.from : period === 'today' ? todayDhaka() : period === 'yesterday' ? todayDhaka(-1) : todayDhaka(1 - Number(period)), to = period === 'dates' ? dates.to : period === 'yesterday' ? from : todayDhaka();
    try {
      const [d, a] = await Promise.all([api(`/production/quality?from=${from}&to=${to}`), api('/production/quality/audits')]);
      if (!Array.isArray(d?.rows) || !Array.isArray(a)) throw new Error('The ERP server is not connected');
      if (n === asked.current) { setData(d); setAudits(a); setError(''); }
    } catch (e: any) { if (n === asked.current) setError(e.message); }
  }, [period, dates]);
  useEffect(() => { load(); const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);
  useEffect(() => {
    api('/masters/lines').then((r) => Array.isArray(r) && setLines(r.filter((l: any) => l.floor?.section?.code !== 'SEW-TNA').map((l: any) => ({ id: l.id, label: `${l.floor.section.factory.code} · ${l.floor.name} · ${l.name}` })))).catch(() => {});
    api('/auth/me').then((u) => setRoles((u?.user?.roles || []).map(String))).catch(() => {});
  }, []);
  const can = (...r: string[]) => roles.includes('ADMIN') || r.some((x) => roles.includes(x)), write = can('QUALITY');

  const live = useMemo(() => (data?.rows || []).filter((r) => !r.voidedAt), [data]);
  const follow = useMemo(() => (data ? followUps(live, data.actions as Action[], data.limits, todayDhaka()) : []), [data, live]);
  const rows = useMemo(() => filterQuality(live, filter), [live, filter]), onBoard = useMemo(() => filterQuality(live, filter, 'line'), [live, filter]);
  const shownFollow = useMemo(() => filterQuality(follow, filter), [follow, filter]), shownAudits = useMemo(() => filterQuality(audits || [], { ...filter, floor: '', line: '' }), [audits, filter]);
  const done = useCallback((text: string, keepOpen?: boolean) => { toast(text); if (!keepOpen) setPanel(null); load(); }, [toast, load]);

  // The choices come from everything that is on the screen's lists, so a filter also works for a job that is packed but not checked yet.
  const pool = useMemo(() => [...live, ...(audits || [])], [live, audits]);
  const names = useMemo(() => new Map(live.flatMap((r) => (r.lineId ? [[r.lineId, r.lineName || ''] as const] : []))), [live]);
  const select = (key: 'month' | 'week' | 'mr' | 'buyer' | 'floor' | 'line', label: string, all: string, name: (v: string) => string = (v) => v) => <FilterSelect aria-label={label} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}><option value="">{all}</option>{choices(key === 'floor' || key === 'line' ? live : pool, filter, key).map((v) => <option key={v} value={v}>{name(v)}</option>)}</FilterSelect>;
  const filters = <><PickList aria-label="Period" value={period} onText={(v) => setPeriod(v as Period)} options={PERIODS} /><FactorySelect value={filter.factory} onPick={(factory) => setFilter(inFactory(filter, factory))} />{select('month', 'Shipment month', 'All shipment months', (m) => monthText(m))}{select('week', 'Shipment week', 'All shipment weeks', (w) => weekText(w))}<TaSelect step="final" pool={pool} filter={filter} setFilter={setFilter} />{select('mr', 'Merchandiser', 'All merchandisers')}{select('buyer', 'Buyer', 'All buyers')}{select('floor', 'Floor', 'All floors')}{select('line', 'Line', 'All lines', (v) => names.get(v) || v)}</>;
  const periodText = period === 'dates' ? `${fmtDate(dates.from)} to ${fmtDate(dates.to)}` : PERIODS.find(([v]) => v === period)![1];
  const openFollow = shownFollow.filter((f) => f.state !== 'DONE').length, toAudit = shownAudits.filter((a) => a.state === 'FAILED' || (a.state === 'NONE' && a.stock > 0)).length;

  async function auditOf(a: AuditLine) {
    if (!write) { const last = live.find((r) => r.id === a.lastId); if (last) setPanel({ kind: 'view', row: last }); return; }
    const hits: StyleHit[] = await api(`/production/styles?q=${encodeURIComponent(a.jobNo)}`).catch(() => []);
    setPanel({ kind: 'audit', style: hits.find((h) => h.styleId === a.styleId), color: a.color });
  }
  return (
    <div className="fl-page">
      <Tools>
        {write && <><Button variant="primary" onClick={() => setPanel({ kind: 'line' })}>+ Line check</Button><Button onClick={() => setPanel({ kind: 'audit' })}>+ Final audit</Button><Button onClick={() => setPanel({ kind: 'sheet' })}>Excel</Button></>}
        <span className="spacer" />
        <Tabs<Tab> value={tab} onChange={setTab} items={[['lines', 'Lines'], ['checks', 'Checks'], ['audits', 'Final audit', toAudit], ['follow', 'Follow-up', openFollow]]} />
        {data && can('QUALITY', 'MANAGEMENT') && <Button variant="quiet" onClick={() => setPanel({ kind: 'settings' })}>Settings</Button>}
      </Tools>
      <FilterRow>
        <Text aria-label="Search job, style or line" placeholder="Job, style or line" className={filter.q ? 'is-on' : ''} value={filter.q} onText={(q) => setFilter({ ...filter, q })} />{filters}
        {period === 'dates' && <><Text type="date" aria-label="From" value={dates.from} max={dates.to} onText={(v) => v && setDates({ ...dates, from: v })} /><Text type="date" aria-label="To" value={dates.to} min={dates.from} max={todayDhaka()} onText={(v) => v && setDates({ ...dates, to: v })} /></>}
        {isFiltered(filter) && <Button size="sm" variant="quiet" onClick={() => setFilter(NO_FILTER)}>Clear</Button>}
      </FilterRow>
      <LoadError error={error || (data?.more ? 'Only the newest 20,000 checks are shown. Choose a shorter period.' : '')} retry={load} />
      {!data ? !error && <SkeletonTable rows={8} /> : <>
        {tab === 'lines' && <LineBoard rows={onBoard} follow={shownFollow} limits={data.limits} period={periodText} filter={filter} setFilter={setFilter} filters={filters} onFollow={(item) => setPanel({ kind: 'action', item })} onJob={(id) => { const r = live.find((x) => x.styleId === id); if (r) { setFilter({ ...filter, q: `${r.jobNo} ${r.styleNo}` }); setTab('checks'); } }} />}
        {tab === 'checks' && <Checks rows={rows} all={filterQuality(data.rows, filter)} data={data} onOpen={(row) => setPanel({ kind: 'view', row })} />}
        {tab === 'audits' && <Audits rows={shownAudits} limit={data.limits.oql} onOpen={auditOf} />}
        {tab === 'follow' && <Follow rows={shownFollow} onOpen={(item) => setPanel({ kind: 'action', item })} />}
      </>}
      {data && panel && (panel.kind === 'line' || panel.kind === 'audit' ? <CheckPanel key={panel.kind} audit={panel.kind === 'audit'} start={panel} lines={lines} defects={data.defects} limits={data.limits} onClose={() => setPanel(null)} onDone={done} />
        : panel.kind === 'view' ? <CheckView row={panel.row} canWrite={write} onAction={() => { const item = follow.find((f) => f.refKey === `AUDIT|${panel.row.id}`); if (item) setPanel({ kind: 'action', item }); }} onClose={() => setPanel(null)} onDone={done} />
        : panel.kind === 'action' ? <ActionPanel key={panel.item.refKey} item={panel.item} canWrite={can('QUALITY', 'SEWING')} onClose={() => setPanel(null)} onDone={done} />
        : panel.kind === 'settings' ? <SettingsPanel limits={data.limits} defects={data.defects} canLimits={can('MANAGEMENT')} onClose={() => setPanel(null)} onDone={done} />
        : <SheetPanel defects={data.defects} onClose={() => setPanel(null)} onDone={done} />)}
    </div>
  );
}

function Checks({ rows, all, data, onOpen }: { rows: Check[]; all: Check[]; data: QualityData; onOpen: (r: Check) => void }) {
  const k = kpis(rows, data.limits), days = trend(rows), hours = byHour(rows), top = topDefects(rows).slice(0, 8);
  const axis = { fontSize: 11, fill: 'var(--nos-ink-3)' }, limit = <ReferenceLine y={data.limits.dhu} stroke="#dc2626" strokeDasharray="4 4" />, scale = <YAxis tick={axis} tickLine={false} axisLine={false} domain={[0, (max: number) => Math.ceil(Math.max(max, data.limits.dhu) * 1.1)]} />;
  const columns: GridColumn<Check>[] = [
    { key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: (r) => displayJobNo(r.jobNo, r.buyer) },
    { key: 'date', header: 'Date', width: 90, value: (r) => fmtDate(r.date) }, { key: 'hour', header: 'Hour', width: 70, align: 'right', value: (r) => r.hour ?? '' }, { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo }, { key: 'color', header: 'Colour', width: 110, value: (r) => r.color || '' },
    { key: 'checkType', header: 'Check', width: 105, value: (r) => CHECK_NAME[r.checkType] }, { key: 'floor', header: 'Floor', width: 120, value: (r) => r.floor || '', hiddenByDefault: true }, { key: 'lineName', header: 'Line', width: 75, value: (r) => r.lineName || '' },
    { key: 'checkedQty', header: 'Checked', width: 100, numeric: true, value: (r) => r.checkedQty }, { key: 'defectiveQty', header: 'Defective', width: 105, numeric: true, value: (r) => r.defectiveQty }, { key: 'totalDefects', header: 'Defects', width: 95, numeric: true, value: (r) => r.totalDefects },
    { key: 'dhu', header: 'DHU', width: 80, align: 'right', value: (r) => (isLine(r) ? showPct(dhuOf([r])) : ''), render: (r) => (isLine(r) ? <b style={{ color: `var(--nos-${{ done: 'done', mid: 'mid', due: 'balance', '': 'ink' }[dhuTone(dhuOf([r]), data.limits.dhu)]})` }}>{showPct(dhuOf([r]))}</b> : '') },
    { key: 'oql', header: 'OQL', width: 80, align: 'right', value: (r) => (isLine(r) ? '' : showPct(oqlOf([r]))) },
    { key: 'top', header: 'Main defect', width: 150, value: (r) => topDefects([r])[0]?.name || '' },
    { key: 'result', header: 'Result', width: 100, value: (r) => statusText(AUDIT, state(r)), render: (r) => <Status map={{ ...AUDIT, VOID: ['Cancelled', null] }} value={state(r)} /> },
    { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '', hiddenByDefault: true }, { key: 'ccd', header: 'Ship date', width: 95, value: (r) => (r.ccd ? fmtDate(r.ccd) : ''), hiddenByDefault: true }, { key: 'createdByName', header: 'Entered by', width: 130, value: (r) => r.createdByName || '' },
  ];
  const quick: Quick<Check>[] = [{ key: 'dhu', label: 'DHU over the limit', tone: 'red', test: (r) => !r.voidedAt && isLine(r) && dhuTone(dhuOf([r]), data.limits.dhu) === 'due' }, ...statusQuick<Check>(AUDIT, state, ['FAILED', 'RELEASED', 'PASSED']).map((q) => ({ ...q, label: `Audit ${q.label.toLowerCase()}` }))];
  return <>
    <Kpis items={[{ label: `DHU, limit ${data.limits.dhu}%`, value: showPct(k.dhu), tone: COLOR[dhuTone(k.dhu, data.limits.dhu)] }, { label: `OQL, limit ${data.limits.oql}%`, value: showPct(k.oql), tone: COLOR[oqlTone(k.oql, data.limits.oql)] }, { label: 'Checked', value: k.checked, unit: 'pcs', tone: 'blue' }, { label: 'Defective', value: k.defective, unit: 'pcs', tone: 'red' }, { label: 'Lines over the limit', value: k.linesOver, tone: k.linesOver ? 'red' : 'green' }, { label: 'Audits passed', value: k.passed, unit: `of ${k.audits}`, tone: 'green' }]} />
    {rows.length > 0 && <div className="qc-charts">
      <Card title="DHU by day (%)"><ResponsiveContainer width="100%" height={190}><LineChart data={days} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="date" tickFormatter={(d) => fmtDay(d)} tick={axis} tickLine={false} axisLine={false} />{scale}<Tooltip labelFormatter={(d) => fmtDate(String(d))} formatter={(v) => `${v}%`} />{limit}<Line {...FX_SERIES} dataKey="dhu" name="DHU" stroke="#d97706" strokeWidth={2} dot={{ r: 3 }} /></LineChart></ResponsiveContainer></Card>
      <Card title="DHU by hour (%)"><ResponsiveContainer width="100%" height={190}><BarChart data={hours} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--nos-line)" /><XAxis dataKey="hour" tick={axis} tickLine={false} axisLine={false} />{scale}<Tooltip labelFormatter={(h) => `Hour ${h}`} formatter={(v) => `${v}%`} />{limit}<Bar {...FX_BAR} dataKey="dhu" name="DHU" fill="#d97706" maxBarSize={26} /></BarChart></ResponsiveContainer></Card>
      <Card title="Top defects"><ResponsiveContainer width="100%" height={190}><BarChart data={top} layout="vertical" margin={{ top: 0, right: 40, left: 12, bottom: 0 }}><XAxis type="number" hide /><YAxis type="category" dataKey="name" width={112} tick={{ fontSize: 11, fill: 'var(--nos-ink-2)' }} tickLine={false} axisLine={false} /><Tooltip /><Bar {...FX_BAR} dataKey="qty" name="Defects" fill="#dc2626" maxBarSize={16} label={{ position: 'right', fontSize: 11, fill: 'var(--nos-ink-2)' }} /></BarChart></ResponsiveContainer></Card>
    </div>}
    <DataGrid storageKey="garment-quality" exportName="garment-quality" rows={all} columns={columns} rowKey={(r) => r.id} emptyText="No quality checks in this period" onRowClick={onOpen} quick={quick} />
  </>;
}
const state = (r: Check) => (r.voidedAt ? 'VOID' : !r.result ? null : r.result === 'PASS' ? 'PASSED' : r.releasedAt ? 'RELEASED' : 'FAILED');

/** Colours that are packed or were audited. A failed one does not ship. */
function Audits({ rows, limit, onOpen }: { rows: AuditLine[]; limit: number; onOpen: (a: AuditLine) => void }) {
  const [all, setAll] = useState(false), open = rows.filter((r) => r.stock > 0 || r.state === 'FAILED'), count = (s: AuditLine['state']) => open.filter((r) => r.state === s), pcs = (l: AuditLine[]) => l.reduce((a, r) => a + r.stock, 0);
  const columns: GridColumn<AuditLine>[] = [
    { key: 'buyer', header: 'Buyer', width: 130, value: (r) => r.buyer },
    { key: 'jobNo', header: 'Job', width: 110, value: (r) => displayJobNo(r.jobNo, r.buyer) }, { key: 'state', header: 'Audit', width: 100, value: (r) => statusText(AUDIT, r.state), render: (r) => <Status map={AUDIT} value={r.state} /> }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo }, { key: 'color', header: 'Colour', width: 130, value: (r) => r.color || 'All colours' }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
    { key: 'ccd', header: 'Ship date', width: 95, value: (r) => (r.ccd ? fmtDate(r.ccd) : '') }, { key: 'packed', header: 'Packed', width: 95, numeric: true, value: (r) => r.packed }, { key: 'shipped', header: 'Shipped', width: 95, numeric: true, value: (r) => r.shipped }, { key: 'stock', header: 'Packed stock', width: 115, numeric: true, value: (r) => r.stock },
    { key: 'oql', header: 'Last OQL', width: 95, align: 'right', value: (r) => (r.oql === null ? '' : showPct(r.oql)), render: (r) => (r.oql === null ? '' : <b style={{ color: `var(--nos-${r.oql > limit ? 'balance' : 'done'})` }}>{showPct(r.oql)}</b>) }, { key: 'last', header: 'Last audit', width: 95, value: (r) => (r.last ? fmtDate(r.last) : '') }, { key: 'audits', header: 'Audits', width: 80, numeric: true, value: (r) => r.audits }, { key: 'failed', header: 'Failed', width: 80, numeric: true, value: (r) => r.failed }, { key: 'releaseNote', header: 'Release', width: 180, value: (r) => r.releaseNote || '' },
  ];
  const today = todayDhaka(), quick: Quick<AuditLine>[] = [...statusQuick<AuditLine>(AUDIT, (r) => r.state, ['FAILED', 'NONE']), { key: 'soon', label: `To audit, ships in ${LIMIT.shipAmber} days`, tone: 'red', test: (r) => r.state === 'NONE' && isSoon(r.ccd, today, LIMIT.shipAmber) }, ...statusQuick<AuditLine>(AUDIT, (r) => r.state, ['RELEASED', 'PASSED'])];
  return <>
    <Kpis items={[{ label: 'To audit', value: pcs(count('NONE')), unit: 'pcs', tone: 'amber' }, { label: 'Failed, held', value: pcs(count('FAILED')), unit: 'pcs', tone: 'red' }, { label: 'Passed, ready to ship', value: pcs(count('PASSED')), unit: 'pcs', tone: 'green' }, { label: 'Released', value: pcs(count('RELEASED')), unit: 'pcs', tone: 'blue' }]} />
    <DataGrid storageKey="final-audit" exportName="final-audit" rows={all ? rows : open} columns={columns} rowKey={(r) => r.id} emptyText="No packed goods are waiting" onRowClick={onOpen} quick={quick} toolbarLeft={<Tabs value={all ? 'all' : 'open'} onChange={(v) => setAll(v === 'all')} items={[['open', 'In factory'], ['all', 'All']]} />} />
  </>;
}

function Follow({ rows, onOpen }: { rows: FollowUp[]; onOpen: (f: FollowUp) => void }) {
  const count = (s: FollowUp['state']) => rows.filter((r) => r.state === s).length;
  const columns: GridColumn<FollowUp>[] = [
    { key: 'state', header: 'Status', width: 120, value: (r) => statusText(FOLLOW, r.state), render: (r) => <Status map={FOLLOW} value={r.state} /> }, { key: 'date', header: 'Date', width: 90, value: (r) => fmtDate(r.date) }, { key: 'kind', header: 'Problem', width: 130, value: (r) => (r.kind === 'LINE' ? `Line ${r.lineName}` : 'Failed audit') }, { key: 'floor', header: 'Floor', width: 120, value: (r) => r.floor || '' },
    { key: 'jobs', header: 'Job', width: 130, value: (r) => r.jobs.map((j) => displayJobNo(j, r.buyer)).join(', ') }, { key: 'value', header: 'DHU / OQL', width: 100, align: 'right', value: (r) => (r.value === null ? '' : showPct(r.value)) }, { key: 'top', header: 'Main defect', width: 150, value: (r) => r.top },
    { key: 'cause', header: 'Cause', width: 190, value: (r) => r.action?.cause || '' }, { key: 'action', header: 'Action', width: 210, value: (r) => r.action?.action || '' }, { key: 'owner', header: 'Responsible', width: 130, value: (r) => r.action?.owner || '' }, { key: 'due', header: 'Due', width: 90, value: (r) => (r.action ? fmtDate(r.action.dueDate) : '') }, { key: 'result', header: 'Result', width: 180, value: (r) => r.action?.doneNote || '' },
  ];
  return <>
    <Kpis items={[{ label: 'No action yet', value: count('NEW'), tone: 'red' }, { label: 'Late', value: count('LATE'), tone: 'red' }, { label: 'In progress', value: count('OPEN'), tone: 'amber' }, { label: 'Done', value: count('DONE'), tone: 'green' }]} />
    <DataGrid storageKey="quality-follow-up" exportName="quality-follow-up" rows={rows} columns={columns} rowKey={(r) => r.refKey} emptyText="Nothing to follow up" onRowClick={onOpen} quick={statusQuick<FollowUp>(FOLLOW, (r) => r.state, ['NEW', 'LATE', 'OPEN', 'DONE'])} />
  </>;
}
