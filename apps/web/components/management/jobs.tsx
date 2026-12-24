import { fmtDate, fmtNum } from '../../lib/format';
import { displayJobNo } from '../../lib/display';
import type { GridColumn } from '../ui';
import { Status, StatusMap, statusText } from '../fabric/kit';

export type JobRow = { id: string; jobNo: string; buyer: string; styleNo: string; item: string | null; orderQty: number; ccd: string | null; daysLeft: number | null; stage: string; fabricRequired: number; fabricDelivered: number; fabricPct: number | null; CUT: number; INPUT: number; SEW: number; FINISH: number; PACK: number; SHIP: number; reject: number };
export const STAGE: StatusMap = { NOT_STARTED: ['Not started', null], DYEING: ['Dyeing', 'blue'], FABRIC_READY: ['Fabric ready', 'blue'], CUTTING: ['Cutting', 'amber'], SEWING: ['Sewing', 'amber'], FINISHING: ['Finishing', 'amber'], PACKING: ['Packing', 'green'], PART_SHIPPED: ['Part shipped', 'green'], SHIPPED: ['Shipped', 'green'] };
export const STAGE_ORDER = Object.keys(STAGE);
const pcs = (key: keyof JobRow, header: string): GridColumn<JobRow> => ({ key, header, width: 95, numeric: true, total: true, unit: 'pcs', value: (r) => Number(r[key]) || 0, render: (r) => fmtNum(Number(r[key]) || 0) });
export const JOB_COLUMNS: GridColumn<JobRow>[] = [
  { key: 'jobNo', header: 'Job', width: 120, value: (r) => displayJobNo(r.jobNo, r.buyer) }, { key: 'buyer', header: 'Buyer', width: 125, value: (r) => r.buyer }, { key: 'styleNo', header: 'Style', width: 150, value: (r) => r.styleNo }, { key: 'item', header: 'Item', width: 200, value: (r) => r.item || '' },
  pcs('orderQty', 'Order'), { key: 'ccd', header: 'CCD', width: 90, value: (r) => (r.ccd ? fmtDate(r.ccd) : '') },
  { key: 'daysLeft', header: 'Days left', width: 90, numeric: true, value: (r) => r.daysLeft, render: (r) => (r.daysLeft === null ? '' : <span style={{ color: r.daysLeft < 0 ? 'var(--nos-balance)' : r.daysLeft <= 14 ? 'var(--nos-mid)' : undefined }}>{r.daysLeft}</span>) },
  { key: 'stage', header: 'Stage', width: 120, value: (r) => statusText(STAGE, r.stage), render: (r) => <Status map={STAGE} value={r.stage} /> },
  { key: 'fabricPct', header: 'Fabric %', width: 90, numeric: true, value: (r) => r.fabricPct }, pcs('CUT', 'Cut'), pcs('INPUT', 'Input'), pcs('SEW', 'Sewn'), pcs('FINISH', 'Finished'), pcs('PACK', 'Packed'), pcs('SHIP', 'Shipped'),
  { key: 'balance', header: 'To ship', width: 95, numeric: true, total: true, unit: 'pcs', value: (r) => Math.max(0, r.orderQty - r.SHIP) },
];
