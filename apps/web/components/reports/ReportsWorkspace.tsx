'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Cut, cutRows, isCut, NO_CUT, picks, Who } from '../../lib/reports';
import { Kpis, LoadError, Text } from '../fabric/kit';
import Shell from '../Shell';
import { Button, DataGrid, FactorySelect, FilterSelect, GridColumn, SkeletonTable, useCross, FilterRow, useFresh } from '../ui';
import '../management/management.css';
import '../quality/quality.css';
import { AMBER, BLUE, Chart } from './charts';

type R = Record<string, any>;
const red = (on: boolean, v: React.ReactNode) => <span style={on ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{v}</span>;
const num = (key: string, header: string, width = 95, total = true): GridColumn<R> => ({ key, header, width, numeric: true, total, value: (r) => r[key], render: (r) => (r[key] === null || r[key] === undefined ? '' : fmtNum(r[key])) });
const date = (key: string, header: string, width = 95): GridColumn<R> => ({ key, header, width, value: (r) => fmtDate(r[key]) });
const job: GridColumn<R>[] = [{ key: 'buyer', header: 'Buyer', width: 125, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 115, value: (r) => displayJobNo(r.jobNo, r.buyer) }, { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' }, { key: 'factory', header: 'Factory', width: 85, value: (r) => r.factory || '' }];
const average = (rows: R[], key: string) => { const v = rows.map((r) => r[key]).filter((x) => x !== null && x !== undefined && x >= 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const LEAD: [string, string][] = [['sheetToCut', 'Fabric sheet to cut'], ['cutToInput', 'Cut to input'], ['inputToOutput', 'Input to output'], ['sewToPack', 'Sewing to packing'], ['cutToShip', 'Cut to shipment']];
const NONE: R[] = [];

/** How long every step of a job took, for all jobs that passed one. */
export default function ReportsWorkspace() {
  const router = useRouter(), open = (j: string) => router.push(`/jobs/${encodeURIComponent(j)}`);
  const [all, setAll] = useState<R[] | null>(null), [error, setError] = useState(''), [cut, setCut] = useState<Cut>(NO_CUT);
  const load = useCallback(async () => { try { const d = await api('/management/reports/lead-time'); if (!Array.isArray(d)) throw new Error('The ERP server is not connected'); setAll(d); setError(''); } catch (e: any) { setError(e.message); } }, []);
  useEffect(() => { load(); }, [load]); useFresh(load);
  const rows = useMemo(() => cutRows((all || NONE) as Who[], cut) as R[], [all, cut]);
  const wide = useMemo(() => cutRows((all || NONE) as Who[], cut, 'buyer') as R[], [all, cut]);
  const pick = (key: 'buyer' | 'mr', label: string, any: string) => <FilterSelect aria-label={label} value={cut[key]} onChange={(e) => setCut({ ...cut, [key]: e.target.value })}><option value="">{any}</option>{picks((all || NONE) as Who[], cut, key).map((v) => <option key={v}>{v}</option>)}</FilterSelect>;
  return (
    <Shell title="Lead Time">
      <div className="fl-page">
        <FilterRow><Text aria-label="Search job or style" placeholder="Job or style" className={cut.q ? 'is-on' : ''} value={cut.q} onText={(q) => setCut({ ...cut, q })} /><FactorySelect keep={false} value={cut.factory} onPick={(factory) => setCut({ ...cut, factory })} />{pick('mr', 'Merchandiser', 'All merchandisers')}{pick('buyer', 'Buyer', 'All buyers')}{isCut(cut) && <Button size="sm" variant="quiet" onClick={() => setCut(NO_CUT)}>Clear</Button>}</FilterRow>
        <LoadError error={error} retry={load} />
        {!all && !error && <SkeletonTable rows={8} />}
        {all && <LeadTime rows={rows} wide={wide} buyer={cut.buyer} onBuyer={(id) => setCut({ ...cut, buyer: cut.buyer === id ? '' : id })} open={open} />}
      </div>
    </Shell>
  );
}

function LeadTime({ rows, wide, buyer, onBuyer, open }: { rows: R[]; /** without the choice of a buyer */ wide: R[]; buyer: string; onBuyer: (id: string) => void; open: (job: string) => void }) {
  const day = (v: number | null) => (v === null ? '—' : v.toFixed(1)), x = useCross<R>([{ key: 'late', label: 'Shipped after CCD', tone: 'red', test: (r) => r.shipDelay > 0 }, { key: 'time', label: 'Shipped in time', tone: 'green', test: (r) => r.shipDelay !== null && r.shipDelay !== undefined && r.shipDelay <= 0 }]), seen = x.rows(rows, 'cards'), left = x.rows(rows), shipped = seen.filter((r) => r.shipDelay !== null && r.shipDelay !== undefined), late = shipped.filter((r) => r.shipDelay > 0);
  const of = x.rows(wide), buyers = [...new Set(of.map((r) => r.buyer))].map((name) => ({ name, days: average(of.filter((r) => r.buyer === name), 'cutToShip') })).filter((x) => x.days !== null).sort((a, b) => b.days! - a.days!).filter((r, i) => i < 10 || r.name === buyer), steps = LEAD.slice(0, 4).map(([k, name]) => ({ name, days: average(left, k) })).filter((x) => x.days !== null);
  return <>
    <Kpis {...x.cards} items={[...LEAD.filter(([k]) => ['cutToInput', 'inputToOutput', 'cutToShip'].includes(k)).map(([k, label]) => ({ label, value: day(average(seen, k)), unit: 'days', tone: 'blue' as const })), { label: 'Shipped after CCD', value: shipped.length ? `${late.length} / ${shipped.length}` : '—', unit: 'jobs', tone: 'red' as const, pick: 'late' }]} />
    {steps.length > 0 && <div className="mg-two"><Chart title="Average of each step (days)" data={steps} series={[['days', 'Days', BLUE]]} />{buyers.length > 0 && <Chart title="Cut to shipment, by buyer (days)" data={buyers} picked={buyer} onPick={onBuyer} series={[['days', 'Days', AMBER]]} />}</div>}
    <DataGrid storageKey="report-lead-time" exportName="lead-time" {...x.table(rows)} rowKey={(r) => r.id} frozenColumns={2} emptyText="No job has passed a step yet" onRowClick={(r) => open(r.jobNo)} columns={[...job, num('qty', 'Order'), date('FABRIC_SHEET', 'Fabric sheet', 105), date('FILE_HANDOVER', 'File handover', 115), date('PP_MEETING', 'PP meeting', 105), date('CUT', 'First cut'), date('INPUT', 'First input'), date('SEW', 'First output', 105), date('PACK', 'First packing', 115), date('SHIP_LAST', 'Last shipment', 115), date('ccd', 'CCD'), ...LEAD.map(([k, l]) => num(k, l, 150, false)), { ...num('shipDelay', 'Days after CCD', 125, false), render: (r) => (r.shipDelay === null || r.shipDelay === undefined ? '' : red(r.shipDelay > 0, r.shipDelay)) }]} />
  </>;
}
