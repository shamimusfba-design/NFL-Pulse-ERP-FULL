'use client';
import React, { useMemo } from 'react';
import { sum } from '../../lib/cutting';
import { hasWork, linePlace, type StateRow } from '../../lib/floor-state';
import { fmtDate, fmtNum } from '../../lib/format';
import { daysBetween } from '../../lib/planning';
import { DataGrid, type GridColumn } from '../ui';
import { nowColumn } from './NowStatus';
import { jobText, weekColumn } from './parts';
import { floorText } from './PlanningReport';

const red = (on: boolean, v: React.ReactNode) => (on ? <b style={{ color: 'var(--nos-balance)' }}>{v}</b> : v);
const printEmb = (j: StateRow) => { const p = hasWork(j, 'PRINT'), e = hasWork(j, 'EMB'); return p && e ? 'Both' : p ? 'Print' : e ? 'Embroidery' : ''; };
const trims = (j: StateRow) => (j.trimsMissing === null ? 'No data' : j.trimsMissing || 'All OK');

/** The job list of Planning, the same for Central Planning and for the sewing floors. Order and columns are the factory's own (2 January 2027). */
function columnsOf(today: string): GridColumn<StateRow>[] {
  const days = (j: StateRow) => (j.ccd && !j.shipped ? daysBetween(today, j.ccd) : ''), sewing = (j: StateRow) => j.steps.find((s) => s.key === 'sewing')?.start || null;
  const qty = (key: string, header: string, of: (j: StateRow) => number): GridColumn<StateRow> => ({ key, header, width: 90, numeric: true, total: true, value: (j) => of(j) || '' });
  const left = (key: string, header: string, of: (j: StateRow) => number, has: (j: StateRow) => boolean = () => true): GridColumn<StateRow> => ({ key, header, width: 90, numeric: true, total: true, value: (j) => (has(j) ? of(j) : ''), render: (j) => (has(j) ? red(of(j) > 0, fmtNum(of(j))) : '') });
  const print = (j: StateRow) => hasWork(j, 'PRINT'), emb = (j: StateRow) => hasWork(j, 'EMB'), kg = (key: string, header: string, of: (j: StateRow) => number): GridColumn<StateRow> => qty(key, header, (j) => Math.round(of(j)));
  return [
    { key: 'line', header: 'Line', width: 65, value: (j) => j.lineName || '', order: linePlace }, { key: 'buyer', header: 'Buyer', width: 115, value: (j) => j.buyer }, { key: 'jobNo', header: 'Job', width: 110, value: jobText },
    { key: 'floor', header: 'Floor', width: 80, value: (j) => floorText(j.at).replace(' Sewing', '') }, { key: 'styleNo', header: 'Style', width: 130, value: (j) => j.styleNo }, { key: 'item', header: 'Item', width: 150, value: (j) => j.item || '' },
    { key: 'printType', header: 'Print/Emb', width: 110, value: printEmb }, { key: 'printDesc', header: 'Description', width: 190, value: (j) => j.printEmb },
    { key: 'machines', header: 'Machine', width: 80, numeric: true, value: (j) => j.machines }, { key: 'smv', header: 'SMV', width: 70, numeric: true, value: (j) => j.smv },
    weekColumn<StateRow>((j) => j.ccd), { key: 'days', header: 'Days Left', width: 105, numeric: true, value: days, render: (j) => red(Number(days(j)) < 0, days(j)) }, { key: 'sewStart', header: 'T&A Start', width: 110, value: (j) => fmtDate(sewing(j)), order: sewing },
    { ...nowColumn<StateRow>((j) => j.made || {}), header: 'Status', width: 250 }, { key: 'trims', header: 'Trims', width: 210, value: trims, render: (j) => red(!!j.trimsMissing, trims(j)) },
    qty('orderQty', 'Order', (j) => j.orderQty),
    kg('fabricNeed', 'Fab Req kg', (j) => j.fabricRequired), kg('fabricIn', 'Fab Del kg', (j) => j.fabricDelivered),
    { key: 'fabricLeft', header: 'Fab Bal kg', width: 90, numeric: true, value: (j) => (j.left.fabric === null ? 'No data' : Math.round(j.left.fabric)), order: (j) => j.left.fabric ?? -1, render: (j) => (j.left.fabric === null ? 'No data' : red(j.left.fabric >= 0.5, fmtNum(Math.round(j.left.fabric)))), totalOf: (l) => fmtNum(Math.round(sum(l, (j) => j.left.fabric || 0))) },
    qty('cut', 'Cut', (j) => j.cut), left('cutLeft', 'Cut Bal', (j) => j.left.cutting),
    qty('print', 'Print', (j) => j.made?.PRINT_RECEIVE || 0), left('printLeft', 'Print Bal', (j) => j.left.print, print), qty('emb', 'Emb', (j) => j.made?.EMB_RECEIVE || 0), left('embLeft', 'Emb Bal', (j) => j.left.emb, emb),
    qty('input', 'Input', (j) => j.input), left('inputLeft', 'Input Bal', (j) => j.left.input), qty('sewn', 'Sew', (j) => j.sewn), left('sewLeft', 'Sew Bal', (j) => j.left.sew), qty('packed', 'Pack', (j) => j.packed), left('packLeft', 'Pack Bal', (j) => j.left.pack),
    qty('ready', 'Insp Ready', (j) => j.left.ready), qty('pass', 'Insp Pass', (j) => j.left.pass), qty('sent', 'Shipped', (j) => j.left.sent), left('balance', 'Ship Bal', (j) => j.left.balance),
    { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (j) => j.merchandiser || '' }, { key: 'ccd', header: 'Ship Date', width: 95, value: (j) => fmtDate(j.ccd), order: (j) => j.ccd },
  ];
}
type Grid = React.ComponentProps<typeof DataGrid<StateRow>>;
/** Short lists of the same columns, for a click on a card. */
const SHORT: Record<string, string[]> = { passed: ['jobNo', 'buyer', 'balance', 'ccd', 'days', 'now', 'merchandiser'], trims: ['jobNo', 'buyer', 'trims', 'sewStart', 'ccd', 'days', 'now', 'merchandiser'] };
export function JobTable({ today, list = '', ...grid }: { today: string; list?: string } & Omit<Grid, 'columns' | 'rowKey'>) {
  const short = SHORT[list], columns = useMemo(() => { const all = columnsOf(today); return short ? short.map((k) => all.find((c) => c.key === k)!) : all; }, [today, short]);
  return <DataGrid<StateRow> key={short ? list : ''} storageKey={short ? `planning-jobs-${list}` : 'planning-jobs-3'} exportName={short ? `planning-${list}` : 'planning'} {...grid} columns={columns} rowKey={(j) => j.id} frozenColumns={short ? 1 : 3} emptyText="No job here" toolbarLeft={<b className="sr-title">Job list</b>} />;
}
