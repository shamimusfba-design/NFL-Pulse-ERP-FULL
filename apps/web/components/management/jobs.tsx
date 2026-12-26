import { fmtDate, fmtNum } from '../../lib/format';
import { displayJobNo } from '../../lib/display';
import { JobRow, STAGE_NAME, toShip } from '../../lib/jobs';
import { nowColumn } from '../planning/NowStatus';
import { weekColumn } from '../planning/parts';
import type { GridColumn } from '../ui';
import { Status, StatusMap, statusText } from '../fabric/kit';

export type { JobRow };
const TONE: Record<string, StatusMap[string][1]> = { DYEING: 'blue', FABRIC_READY: 'blue', CUTTING: 'amber', SEWING: 'amber', FINISHING: 'amber', PACKING: 'green', PART_SHIPPED: 'green', SHIPPED: 'green' };
export const STAGE: StatusMap = Object.fromEntries(Object.entries(STAGE_NAME).map(([k, name]) => [k, [name, TONE[k] || null]]));
export const STAGE_ORDER = Object.keys(STAGE);
const pcs = (key: keyof JobRow, header: string): GridColumn<JobRow> => ({ key, header, width: 95, numeric: true, total: true, unit: 'pcs', value: (r) => Number(r[key]) || 0, render: (r) => fmtNum(Number(r[key]) || 0) });
export const JOB_COLUMNS: GridColumn<JobRow>[] = [
  { key: 'buyer', header: 'Buyer', width: 125, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 120, value: (r) => displayJobNo(r.jobNo, r.buyer) }, { key: 'styleNo', header: 'Style', width: 150, value: (r) => r.styleNo }, { key: 'item', header: 'Item', width: 200, value: (r) => r.item || '' }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' },
  pcs('orderQty', 'Order'), { key: 'ccd', header: 'CCD', width: 90, value: (r) => (r.ccd ? fmtDate(r.ccd) : '') }, weekColumn<JobRow>((r) => r.ccd),
  { key: 'daysLeft', header: 'Days left', width: 90, numeric: true, value: (r) => r.daysLeft, render: (r) => (r.daysLeft === null ? '' : <span style={{ color: r.daysLeft < 0 ? 'var(--nos-balance)' : r.daysLeft <= 14 ? 'var(--nos-mid)' : undefined }}>{r.daysLeft}</span>) },
  { key: 'stage', header: 'Stage', width: 120, hiddenByDefault: true, value: (r) => statusText(STAGE, r.stage), render: (r) => <Status map={STAGE} value={r.stage} /> }, nowColumn<JobRow>((r) => r as unknown as Record<string, number>), { key: 'factory', header: 'Factory', width: 85, value: (r) => r.factory || '' }, { key: 'line', header: 'Line', width: 75, value: (r) => r.line || '' },
  { key: 'fabricPct', header: 'Fabric %', width: 90, numeric: true, value: (r) => r.fabricPct }, pcs('CUT', 'Cut'), pcs('INPUT', 'Input'), pcs('SEW', 'Sewn'), pcs('FINISH', 'Finished'), pcs('PACK', 'Packed'), pcs('SHIP', 'Shipped'),
  { key: 'balance', header: 'To ship', width: 95, numeric: true, total: true, unit: 'pcs', value: toShip },
];
