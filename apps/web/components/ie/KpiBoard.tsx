'use client';
import { useScreenState } from '../../lib/screens';
import { PageSheet } from '../ui/PageSheet';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import history from '../../data/factory-kpi-master.json';
import { api } from '../../lib/api';
import { demoMode } from '../../lib/demo-mode';
import { KPI_DEPARTMENTS, KPI_METRICS_BY_DEPARTMENT, KpiMetricDefinition } from '../../lib/factoryKpiMaster';
import { fmtNum } from '../../lib/format';
import { Facts, Field, LoadError, N, Num, PickList, post, SidePanel, Text, Tools } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Button, SkeletonTable, ToastProvider, useToast } from '../ui';
import '../quality/quality.css';
import './ie.css';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], HISTORY_YEAR = 2026;
/** For these a smaller value is the better one. */
const LOW = /loss|wastage|dhu|oql|defective|rejection|absenteeism|migration|lost time|not satisfied|re-check/i, SUM = new Set(['Pcs', 'kg', 'Projects', 'Person', 'Styles']);
type Cell = { value: number; from: 'typed' | 'auto' | 'sheet'; by?: string | null; remarks?: string | null };
type Open = { m: KpiMetricDefinition; month: number; cell?: Cell; auto?: number };

export default function KpiBoard() { return <Shell title="Factory KPI"><ToastProvider><Board /></ToastProvider></Shell>; }
/** Twelve months of every KPI: the ERP's own value where it has one, the factory's KPI sheet for the months before, and typed values over both. */
function Board() {
  const { show } = useToast(), thisYear = Number(todayDhaka().slice(0, 4)), [year, setYear] = useScreenState('KpiBoard.Board.year', thisYear), [section, setSection] = useScreenState('KpiBoard.Board.section', ''), [data, setData] = useState<any>(null), [error, setError] = useState(''), [open, setOpen] = useState<Open | null>(null), [write, setWrite] = useState(false);
  const load = useCallback(() => { api(`/ie-floor/kpi?year=${year}`).then((d) => { if (!Array.isArray(d?.auto)) throw new Error('The ERP server is not connected'); setData(d); setError(''); }).catch((e) => setError(e.message)); }, [year]);
  useEffect(load, [load]);
  useEffect(() => { api('/auth/me').then((u) => setWrite((u?.user?.roles || []).some((r: string) => ['ADMIN', 'IE', 'MANAGEMENT'].includes(r)))).catch(() => {}); }, []);
  const cells = useMemo(() => {
    const m = new Map<string, Cell>(), auto = new Map<string, number>(), id = (s: string, n: string, month: number) => `${s}|${n}|${month}`;
    if (year === HISTORY_YEAR && demoMode() !== 'off') for (const r of (history as any).kpiTracker2026) MONTHS.forEach((k, i) => { if (typeof r[k] === 'number') m.set(id(r.department, r.particular, i + 1), { value: r[k], from: 'sheet' }); });
    for (const a of data?.auto || []) { auto.set(id(a.section, a.name, a.month), a.value); if (!m.has(id(a.section, a.name, a.month))) m.set(id(a.section, a.name, a.month), { value: a.value, from: 'auto' }); }
    for (const t of data?.manual || []) if (t.value !== null) m.set(id(t.section, t.name, t.month), { value: t.value, from: 'typed', by: t.by, remarks: t.remarks });
    return { get: (d: KpiMetricDefinition, month: number) => m.get(id(d.department, d.particular, month)), auto: (d: KpiMetricDefinition, month: number) => auto.get(id(d.department, d.particular, month)) };
  }, [data, year]);
  const show1 = (v: number) => fmtNum(v, Math.abs(v) < 1000 && v % 1 ? 1 : 0), tone = (d: KpiMetricDefinition, v: number) => (!d.defaultTarget || d.unit === 'Hours' || d.unit === 'SMV' || /MMR/.test(d.particular) ? '' : (LOW.test(d.particular) ? v <= d.defaultTarget : v >= d.defaultTarget) ? 'is-done' : 'is-due');
  // The year of a percentage is the average of its months; pieces and kg are added up.
  const total = (d: KpiMetricDefinition) => { const v = MONTHS.flatMap((_, i) => { const c = cells.get(d, i + 1); return c ? [c.value] : []; }); return v.length ? v.reduce((a, x) => a + x, 0) / (SUM.has(d.unit) && !/productivity/i.test(d.particular) ? 1 : v.length) : null; };
  return (
    <div className="fl-page">
      <Tools><PickList aria-label="Year" value={String(year)} onText={(v) => setYear(Number(v))} options={[thisYear - 1, thisYear, thisYear + 1].map(String)} /><div className="fl-seg"><button type="button" aria-pressed={!section} onClick={() => setSection('')}>All</button>{KPI_DEPARTMENTS.map((d) => <button type="button" key={d} aria-pressed={section === d} onClick={() => setSection(d)}>{d}</button>)}</div></Tools>
      <LoadError error={error} retry={load} />
      {!data ? !error && <SkeletonTable rows={10} /> : <PageSheet><table className="ie-kpi">
        <thead><tr><th>KPI</th><th>Target</th>{MONTHS.map((m) => <th key={m}>{m[0].toUpperCase() + m.slice(1)}</th>)}<th>Year</th></tr></thead>
        <tbody>{KPI_DEPARTMENTS.filter((d) => !section || d === section).map((d) => <React.Fragment key={d}><tr className="is-group"><th colSpan={15}>{d}</th></tr>{KPI_METRICS_BY_DEPARTMENT[d].map((k) => <tr key={k.particular}>
          <th scope="row">{k.particular.replace(/ ?-2026$/, '')}</th><td>{k.defaultTarget ? show1(k.defaultTarget) : ''}</td>
          {MONTHS.map((m, i) => { const c = cells.get(k, i + 1); return <td key={m}><button type="button" className={c ? `${tone(k, c.value)} ${c.from === 'auto' ? 'is-auto' : ''}` : ''} aria-label={`${k.particular}, ${m}`} title={c ? { typed: 'Typed', auto: 'From the ERP', sheet: 'From the KPI sheet' }[c.from] : undefined} onClick={() => setOpen({ m: k, month: i + 1, cell: c, auto: cells.auto(k, i + 1) })}>{c ? show1(c.value) : '·'}</button></td>; })}
          <td>{(() => { const t = total(k); return t === null ? '' : <b className={SUM.has(k.unit) ? '' : tone(k, t)}>{show1(t)}</b>; })()}</td></tr>)}</React.Fragment>)}</tbody>
      </table></PageSheet>}
      {open && <CellPanel key={`${open.m.particular}${open.month}`} open={open} year={year} canWrite={write} onClose={() => setOpen(null)} onDone={(t) => { show(t); setOpen(null); load(); }} />}
    </div>
  );
}
function CellPanel({ open, year, canWrite, onClose, onDone }: { open: Open; year: number; canWrite: boolean; onClose: () => void; onDone: (t: string) => void }) {
  const [value, setValue] = useState(open.cell ? String(open.cell.value) : ''), [remarks, setRemarks] = useState(open.cell?.remarks || ''), key = { year, month: open.month, section: open.m.department, kpiName: open.m.particular, unit: open.m.unit };
  return <SidePanel title={open.m.particular} onClose={onClose} onSave={canWrite ? async () => { await post('/ie-ops/kpi/manual', { ...key, value: N(value), remarks: remarks || undefined }); onDone('KPI saved'); } : undefined} extra={canWrite && open.cell?.from === 'typed' && <Button type="button" onClick={async () => { await post('/ie-ops/kpi/manual', key); onDone('Typed value removed'); }}>Remove typed value</Button>}>
    <Facts rows={[['Month', `${String(open.month).padStart(2, '0')}.${year}`], ['Target', open.m.defaultTarget && `${fmtNum(open.m.defaultTarget, open.m.defaultTarget % 1 ? 1 : 0)} ${open.m.unit}`], ['From the ERP', open.auto === undefined ? '' : fmtNum(open.auto, open.auto % 1 ? 2 : 0)], ['Typed by', open.cell?.from === 'typed' ? open.cell.by : '']]} />
    {canWrite && <><Field label={`Value (${open.m.unit})`}><Num required min={undefined} value={value} onText={setValue} /></Field><Field label="Remarks" wide><Text maxLength={300} value={remarks} onText={setRemarks} /></Field></>}
  </SidePanel>;
}
