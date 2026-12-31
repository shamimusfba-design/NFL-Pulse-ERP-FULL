'use client';
import { useScreenState } from '../../lib/screens';
import React, { useMemo, useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { Card, isDyed, Line } from '../../lib/dyeing';
import { PARTS } from '../../lib/dye-lots';
import { STEPS } from '../../lib/dyeing-program';
import { batchSizes, dyedBatches, monthsIn, SIZES, slotsIn, slotSummary } from '../../lib/dyeing-summary';
import { fmtDate, fmtNum } from '../../lib/format';
import { monthText } from '../../lib/week';
import { kg, PickList, Tabs } from '../fabric/kit';
import { DataGrid, GridColumn } from '../ui';

type Col = GridColumn<Line>;
const PART = { body: 'Body', lrib: 'L Rib', sj: 'S.Jersey' } as const;
const word = (key: string, header: string, width: number, f: (r: Line) => string | null | undefined, band?: string): Col => ({ key, header, width, band, value: (r) => f(r) || '' });
const day = (key: string, header: string, f: (r: Line) => string | null | undefined, band?: string): Col => ({ key, header, width: 92, band, value: (r) => { const d = f(r); return d ? fmtDate(d) : ''; } });
/** Nothing is left blank, so that a figure stands out in a wide table. */
const qty = (key: string, header: string, f: (r: Line) => number, band?: string): Col => ({ key, header, width: 78, band, numeric: true, total: true, value: (r) => Math.round(f(r)) || '', render: (r) => { const v = Math.round(f(r)); return v ? fmtNum(v) : ''; } });
const minus = (key: string, header: string, f: (r: Line) => number, band?: string): Col => ({ ...qty(key, header, f, band), render: (r) => { const v = Math.round(f(r)); return v ? <span className={v < 0 ? 'is-balance' : ''}>{fmtNum(v)}</span> : ''; } });

/** Every column of "Finish Fabric Plan & Execution Status", in the order of the sheet. `state` are the columns of the ERP: status, late, shipment, lab. */
export function programColumns(status: Col, state: Col[]): Col[] {
  const parts = (band: string, key: string, f: (r: Line) => Record<string, number>) => PARTS.map((p) => qty(`${key}_${p.id}`, PART[p.id], (r) => f(r)[p.id], band));
  return [
    word('buyer', 'Buyer', 118, (r) => r.buyer), word('job', 'Job', 112, (r) => displayJobNo(r.job)), { ...status, band: 'Order' },
    word('st', 'Style no.', 180, (r) => r.st, 'Order'), word('ap', 'Additional process', 120, (r) => r.ap, 'Order'), word('gsm', 'GSM', 80, (r) => r.gsm, 'Order'), word('dia', 'Width / dia', 90, (r) => r.dia, 'Order'), word('colour', 'Colour', 170, (r) => r.colour, 'Order'), word('f', 'Fabric', 150, (r) => (r.it ? `${fmtNum(r.iq || 0)} ${String(r.iu || '').toLowerCase()}` : r.f), 'Order'),
    ...parts('Order qty (kg)', 'need', (r) => r.p.need), qty('required', 'Total', (r) => r.required, 'Order qty (kg)'),
    day('ks', 'Start', (r) => r.ks, 'Knitting plan'), day('ke', 'End', (r) => r.ke, 'Knitting plan'),
    qty('gb', PART.body, (r) => Number(r.gb) || 0, 'Grey received (kg)'), qty('gl', PART.lrib, (r) => Number(r.gl) || 0, 'Grey received (kg)'), qty('gs', PART.sj, (r) => Number(r.gs) || 0, 'Grey received (kg)'), qty('greige', 'Grey ready', (r) => r.greige, 'Grey received (kg)'),
    word('factory', 'Factory', 105, (r) => r.factory, 'Dyeing'), word('bn', 'Batch no.', 175, (r) => r.p.batch, 'Dyeing'), day('dd', 'Dyeing date', (r) => r.p.dyedOn, 'Dyeing'), day('sd', 'Send date', (r) => r.p.subSent, 'Dyeing'), qty('sq', 'Send qty', (r) => r.p.subKg, 'Dyeing'), day('rd', 'Receive date', (r) => r.p.subBack, 'Dyeing'),
    ...parts('Dyeing', 'dyed', (r) => r.p.dyed), qty('dyedAll', 'Total dyeing', (r) => r.dyed, 'Dyeing'),
    ...STEPS.flatMap(([k, name]): Col[] => [word(`${k}_f`, 'Factory', 100, (r) => r.p.steps[k]?.factory, name), day(`${k}_sd`, 'Send date', (r) => r.p.steps[k]?.sent, name), qty(`${k}_sq`, 'Send qty', (r) => r.p.steps[k]?.sentKg || 0, name), day(`${k}_rd`, 'Receive date', (r) => r.p.steps[k]?.back, name), qty(`${k}_rq`, 'Receive qty', (r) => r.p.steps[k]?.backKg || 0, name), minus(`${k}_b`, 'Balance qty', (r) => r.p.steps[k]?.balance || 0, name)]),
    { key: 'pending', header: 'Delivery pending (days)', width: 100, numeric: true, value: (r) => r.p.pending ?? '' },
    day('tps', 'Start', (r) => r.tps, 'Dyeing delivery plan'), day('tpe', 'End', (r) => r.tpe, 'Dyeing delivery plan'), day('tas', 'AOP start', (r) => r.tas, 'Dyeing delivery plan'), day('tae', 'AOP end', (r) => r.tae, 'Dyeing delivery plan'),
    day('as', 'Start', (r) => r.p.firstOut, 'Actual delivery'), day('ae', 'End', (r) => r.p.lastOut, 'Actual delivery'),
    ...PARTS.flatMap((p) => [word(`ch_${p.id}`, 'Challan no.', 100, (r) => r.p.challan[p.id], 'Delivered (kg)'), qty(`out_${p.id}`, PART[p.id], (r) => r.p.gone[p.id], 'Delivered (kg)')]), qty('delivered', 'Total delivery', (r) => r.delivered, 'Delivered (kg)'),
    ...PARTS.map((p) => minus(`bal_${p.id}`, PART[p.id], (r) => r.p.balance[p.id], 'Balance (kg)')), minus('short', 'Total', (r) => r.p.short, 'Balance (kg)'),
    { key: 'shortPct', header: 'Balance %', width: 80, band: 'Balance (kg)', numeric: true, value: (r) => r.p.shortPct || '', render: (r) => (r.p.shortPct ? <span className="is-balance">{r.p.shortPct}%</span> : ''), totalOf: (l) => { const need = l.reduce((a, r) => a + r.required, 0); return need ? `${Math.round((l.reduce((a, r) => a + r.p.short, 0) / need) * 1000) / 10}%` : ''; } },
    word('br', 'Brand', 100, (r) => r.br, 'Follow-up'), word('merch', 'Merchandiser', 125, (r) => r.merch, 'Follow-up'), word('rm', 'Remarks', 170, (r) => r.reason || r.rm, 'Follow-up'), word('sl', 'Slot no.', 80, (r) => String(r.sl || ''), 'Follow-up'),
    ...state.map((c) => ({ ...c, band: 'Follow-up' })),
  ];
}

// ---------- machine schedule ----------
type Load = { id: string; card: Card; line?: Line; i: string; kg: number };
/** Every job of every batch, as in the factory's Dyeing Machine Schedule. */
export function Schedule({ batches, byId, ent, show, onOpen }: { batches: Card[]; byId: Map<string, Line>; ent: Record<string, any[]>; /** the lines that the filter has found */ show: Set<string> | null; onOpen: (b: Card) => void }) {
  const rows = useMemo(() => batches.flatMap((card) => card.parts.filter((p) => !show || show.has(p.i)).map((p): Load => ({ id: `${card.id}-${p.i}`, card, line: byId.get(p.i), i: p.i, kg: p.kg }))).sort((a, b) => a.card.m.localeCompare(b.card.m, undefined, { numeric: true }) || a.card.d.localeCompare(b.card.d)), [batches, byId, show]);
  const w = (key: string, header: string, width: number, f: (r: Load) => any): GridColumn<Load> => ({ key, header, width, value: (r) => f(r) || '' }), d = (key: string, header: string, f: (r: Load) => string | undefined): GridColumn<Load> => w(key, header, 95, (r) => { const x = f(r); return x ? fmtDate(x) : ''; });
  const columns = [
    w('buyer', 'Buyer', 118, (r) => r.line?.buyer), w('job', 'Job', 112, (r) => r.line && displayJobNo(r.line.job)), w('m', 'M/C no.', 100, (r) => r.card.m), d('d', 'Date', (r) => r.card.d), w('ok', 'S.L', 80, (r) => (isDyed(r.card, ent) ? 'OK' : r.card.conf ? 'Run' : 'Plan')),
    w('c', 'Colour', 170, (r) => r.line?.colour || r.card.c), w('f', 'Fabric type', 150, (r) => r.line?.f || r.card.f), { key: 'kg', header: 'Qty (kg)', width: 95, numeric: true, total: true, value: (r) => Math.round(r.kg) } as GridColumn<Load>,
    d('tps', 'T&A start', (r) => r.line?.tps), d('tpe', 'T&A end', (r) => r.line?.tpe), w('knit', 'Knitting status', 125, (r) => { const need = r.line?.required || 0, have = r.line?.greige || 0; return have >= need * 0.98 && have > 0 ? 'OK' : have > 0 ? `${kg(have)} kg` : ''; }),
    w('mw', 'Matching with', 125, (r) => (r.card as any).mw), w('mr', 'Merchandiser', 125, (r) => r.line?.merch), w('rm', 'Remarks', 160, (r) => (r.card as any).rm || r.line?.reason), w('card', 'Batch card', 140, (r) => r.card.card), d('cc', 'CC date', (r) => (r.card as any).cc),
  ];
  return <DataGrid storageKey="dyeing-schedule" exportName="dyeing-machine-schedule" rows={rows} columns={columns} rowKey={(r) => r.id} frozenColumns={2} emptyText="No batch is planned yet" onRowClick={(r) => onOpen(r.card)} />;
}

// ---------- summaries ----------
export function SlotSummary({ lines }: { lines: Line[] }) {
  const months = useMemo(() => monthsIn(lines), [lines]), [picked, setPicked] = useScreenState('program.SlotSummary.picked', ''), now = new Date().toISOString().slice(0, 7), month = months.includes(picked) ? picked : months.includes(now) ? now : months[0] || '';
  const rows = useMemo(() => slotSummary(lines, month), [lines, month]), slots = useMemo(() => slotsIn(lines.filter((l) => l.m === month)), [lines, month]);
  type R = (typeof rows)[number];
  const three = (band: string, key: string, f: (r: R) => R['all'] | undefined): GridColumn<R>[] => ([['required', 'Required'], ['delivered', 'Delivered'], ['balance', 'Balance']] as const).map(([k, header]) => ({ key: `${key}_${k}`, header, band, width: 95, numeric: true, total: true, value: (r) => Math.round(f(r)?.[k] || 0) || '', render: (r) => { const v = Math.round(f(r)?.[k] || 0); return v ? <span className={v < 0 ? 'is-balance' : ''}>{fmtNum(v)}</span> : ''; } }));
  return <>
    <DataGrid key={month} storageKey="dyeing-slots" exportName={`dyeing-by-slot-${month}`} toolbarLeft={<PickList aria-label="Program month" value={month} onText={setPicked} options={months.map((m) => [m, monthText(m)])} />} rows={rows} rowKey={(r) => r.id} frozenColumns={1} emptyText="No program in this month" columns={[{ key: 'buyer', header: 'Buyer', width: 130, value: (r) => r.buyer }, ...slots.flatMap((s) => three(`Slot ${s} (kg)`, `s${s}`, (r) => r.slots[s])), ...three(`${monthText(month)}, all slots (kg)`, 'all', (r) => r.all)]} />
  </>;
}
export function BatchSizes({ lines, from, to }: { lines: Line[]; from: string; to: string }) {
  const [by, setBy] = useScreenState<'buyer' | 'merch'>('program.BatchSizes.by', 'buyer'), list = useMemo(() => dyedBatches(lines, from, to), [lines, from, to]), rows = useMemo(() => batchSizes(list, by), [list, by]);
  type R = (typeof rows)[number];
  const RANGE = { Small: 'Small, 1 to 300 kg', Medium: 'Medium, 301 to 650 kg', Large: 'Large, above 650 kg' }, add = (l: R[], f: (r: R) => number) => l.reduce((a, r) => a + f(r), 0), pc = (a: number, b: number) => (a && b ? `${Math.round((a / b) * 100)}%` : '');
  return <>
    <DataGrid key={by} storageKey="dyeing-batch-size" exportName={`batch-size-by-${by}`} toolbarLeft={<Tabs value={by} onChange={setBy} items={[['buyer', 'Buyer'], ['merch', 'Merchandiser']]} />} rows={rows} rowKey={(r) => r.id} frozenColumns={1} emptyText="No batch in this period" columns={[
      { key: 'name', header: by === 'buyer' ? 'Buyer' : 'Merchandiser', width: 150, value: (r) => r.name }, { key: 'batches', header: 'Total batches', width: 120, numeric: true, total: true, value: (r) => r.batches },
      ...SIZES.flatMap((s): GridColumn<R>[] => [{ key: s, header: 'Batches', band: RANGE[s], width: 100, numeric: true, total: true, value: (r) => r.size[s] || '' }, { key: `${s}p`, header: '%', band: RANGE[s], width: 80, value: (r) => pc(r.size[s], r.batches), totalOf: (l) => pc(add(l, (r) => r.size[s]), add(l, (r) => r.batches)) }]),
      { key: 'combined', header: 'Combined batches', width: 140, numeric: true, total: true, value: (r) => r.combined || '' }, { key: 'kg', header: 'Dyed (kg)', width: 105, numeric: true, total: true, value: (r) => Math.round(r.kg) }]} />
  </>;
}
