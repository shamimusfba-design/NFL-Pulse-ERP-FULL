'use client';
import React, { useMemo, useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { Kpis, LoadError, PickList, Tools, useLists } from '../fabric/kit';
import Shell from '../Shell';
import { DataGrid, GridColumn, SkeletonTable, useCross, useFresh } from '../ui';
import '../management/management.css';
import { AMBER, BLUE, Chart, GREEN, RED, sumBy } from './charts';

type R = Record<string, any>;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "2026-10" and "December-26" both become a sortable month. */
const monthKey = (m: string | null) => { if (!m) return ''; if (/^\d{4}-\d{2}/.test(m)) return m.slice(0, 7); const x = m.match(/^([A-Za-z]+)\D*(\d{2,4})/), i = x ? MONTHS.findIndex((n) => n.toLowerCase().startsWith(x[1].toLowerCase().slice(0, 3))) : -1; return x && i >= 0 ? `20${x[2].slice(-2)}-${String(i + 1).padStart(2, '0')}` : m; };
const monthName = (k: string) => (/^\d{4}-\d{2}$/.test(k) ? `${MONTHS[Number(k.slice(5)) - 1].slice(0, 3)} ${k.slice(2, 4)}` : k);
const text = (key: string, header: string, width: number): GridColumn<R> => ({ key, header, width, value: (r) => r[key] || '' });
const kg = (key: string, header: string): GridColumn<R> => ({ key, header, width: 105, numeric: true, total: true, unit: 'kg', value: (r) => r[key], render: (r) => fmtNum(r[key]) });

/** Dyeing and finished fabric reports: the monthly report lines plus everything entered on the desks since. */
export default function FabricReport({ kind }: { kind: 'dyeing' | 'finished' }) {
  const dyeing = kind === 'dyeing', { data, ready, error, load } = useLists({ d: '/management/reports/fabric' });
  useFresh(load);
  const [month, setMonth] = useState(''), [buyer, setBuyer] = useState('');
  const all: R[] = useMemo(() => (data.d?.[kind] || []).map((r: R) => ({ ...r, mk: monthKey(r.month) })), [data, kind]);
  const uniq = (k: string) => [...new Set(all.map((r) => r[k]).filter(Boolean) as string[])].sort(), open = dyeing ? 'toDye' : 'toCome';
  const scope = useMemo(() => all.filter((r) => (!month || r.mk === month) && (!buyer || r.buyer === buyer)), [all, month, buyer]), noMonth = all.filter((r) => !buyer || r.buyer === buyer), noBuyer = all.filter((r) => !month || r.mk === month);
  const x = useCross<R>([{ key: 'open', label: dyeing ? 'To dye' : 'To come', tone: 'red', test: (r) => r[open] > 0 }, ...(dyeing ? [] : [{ key: 'stock', label: 'Not sent to cutting', tone: 'blue' as const, test: (r: R) => r.stock > 0 }])], { factory: { of: (r) => r.factory }, fabric: { of: (r) => r.fabric } }), seen = x.rows(scope, 'cards'), sum = (k: string) => seen.reduce((a, r) => a + (r[k] || 0), 0);
  const series: [string, string, string][] = dyeing ? [['dyed', 'Dyed', GREEN], ['toDye', 'To dye', RED]] : [['received', 'Received', GREEN], ['toCome', 'To come', RED]], values = Object.fromEntries(series.map(([k]) => [k, (r: R) => r[k]]));
  const by = (l: R[], f: (r: R) => string | null, top?: number) => sumBy(l, f, { required: (r) => r.required, ...values }, top), onBuyer = (id: string) => setBuyer(buyer === id ? '' : id), months = by(x.rows(noMonth), (r) => r.mk || null, 24).sort((a, b) => a.name.localeCompare(b.name)).map((m) => ({ ...m, id: m.name, name: monthName(m.name) }));
  const third = dyeing ? <Chart title="By dyeing factory (kg)" stack data={by(x.rows(scope, 'factory'), (r) => r.factory, 8)} {...x.chart('factory')} series={series} /> : <Chart title="Not sent to cutting, by buyer (kg)" picked={buyer} onPick={onBuyer} data={sumBy(x.rows(noBuyer), (r) => r.buyer, { stock: (r) => r.stock })} series={[['stock', 'Not sent', BLUE]]} />;
  return (
    <Shell title={dyeing ? 'Dyeing Report' : 'Finished Fabric Report'}>
      <div className="fl-page">
        <LoadError error={error} retry={load} />
        {!ready && !error && <SkeletonTable rows={8} />}
        {ready && <>
          <Tools><PickList aria-label="Month" value={month} onText={setMonth} empty="All months" options={uniq('mk').map((m) => [m, monthName(m)])} /><PickList aria-label="Buyer" value={buyer} onText={setBuyer} empty="All buyers" options={uniq('buyer')} /></Tools>
          <Kpis {...x.cards} items={dyeing ? [{ label: 'Required', value: sum('required'), unit: `kg${sum('required') ? ` · ${Math.round((1 - sum('toDye') / sum('required')) * 100)}% done` : ''}`, tone: 'blue' }, { label: 'Dyed', value: sum('dyed'), unit: 'kg', tone: 'green' }, { label: 'Delivered', value: sum('delivered'), unit: 'kg', tone: 'green' }, { label: 'To dye', value: sum('toDye'), unit: 'kg', tone: 'red', pick: 'open' }]
            : [{ label: 'Received', value: sum('received'), unit: `kg of ${fmtNum(Math.round(sum('required')))}`, tone: 'green' }, { label: 'To cutting and reuse', value: sum('issued'), unit: 'kg', tone: 'amber' }, { label: 'Not sent to cutting', value: sum('stock'), unit: 'kg', tone: 'blue', pick: 'stock' }, { label: 'To come', value: sum('toCome'), unit: 'kg', tone: 'red', pick: 'open' }]} />
          <div className="mg-two"><Chart title="By month (kg)" stack picked={month} onPick={(id) => setMonth(month === id ? '' : id)} data={months} series={series} /><Chart title="By buyer (kg)" stack picked={buyer} onPick={onBuyer} data={by(x.rows(noBuyer), (r) => r.buyer)} series={series} />{third}<Chart title="By fabric (kg)" {...x.chart('fabric')} data={by(x.rows(scope, 'fabric'), (r) => r.fabric, 8)} series={[['required', 'Required', AMBER]]} /></div>
          <DataGrid storageKey={`report-${kind}`} exportName={`${kind}-report`} {...x.table(scope)} rowKey={(r) => r.id} frozenColumns={1} emptyText="No lines here" columns={[text('buyer', 'Buyer', 120), text('jobNo', 'Job', 150), text('styleNo', 'Style', 140), text('color', 'Colour', 140), text('fabric', 'Fabric', 150), { key: 'month', header: 'Month', width: 85, value: (r) => monthName(r.mk) }, ...(dyeing ? [text('factory', 'Factory', 100), kg('required', 'Required'), kg('dyed', 'Dyed'), kg('delivered', 'Delivered'), kg('toDye', 'To dye'), kg('toDeliver', 'To deliver'), { key: 'planEnd', header: 'Plan end', width: 95, value: (r: R) => fmtDate(r.planEnd) }] : [text('location', 'Place', 90), kg('required', 'Required'), kg('received', 'Received'), kg('issued', 'Issued'), kg('stock', 'Not sent'), kg('toCome', 'To come')])]} />
        </>}
      </div>
    </Shell>
  );
}
