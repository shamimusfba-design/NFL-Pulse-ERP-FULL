import { fmtDate } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { isSoon, Quick, statusQuick } from '../../lib/quick';
import { isOpen, needs } from '../../lib/sample-room';
import { outside, TrackDate } from '../../lib/sample-track';
import { Status, statusText } from '../fabric/kit';
import type { GridColumn } from '../ui';
import { DELIVERY, ScheduleRow } from './schedule';

/** Columns of the list of samples. `short`: the dashboard opens with the ones that are looked at every day; the others are in its column list. */
export function lineColumns(today: string, short = false): GridColumn<ScheduleRow>[] {
  const more = { hiddenByDefault: short }, date = (key: keyof ScheduleRow, header: string, width = 95): GridColumn<ScheduleRow> => ({ key, header, width, value: (r) => fmtDate(r[key] as string), order: (r) => (r[key] as string) || '9' }), step = (key: TrackDate, header: string, width = 95): GridColumn<ScheduleRow> => ({ key, header, width, value: (r) => fmtDate(r.track?.[key] || null), order: (r) => r.track?.[key] || '9' }), text = (key: keyof ScheduleRow, header: string, width: number): GridColumn<ScheduleRow> => ({ key, header, width, value: (r) => (r[key] as string) || '' });
  return [
    text('buyer', 'Buyer', 125), text('styleNo', 'Style', 130), { ...text('brand', 'Brand', 120), ...more }, { key: 'types', header: 'Sample type', width: 116, value: (r) => r.types.join(' + ') }, text('color', 'Colour', 160), text('merchandiser', 'Merchandiser', 120), { key: 'qty', header: 'Qty', width: 75, numeric: true, total: true, value: (r) => r.qty },
    text('stage', 'Status', 130), { key: 'delivery', header: 'Delivery', width: 175, value: (r) => statusText(DELIVERY, r.delivery), render: (r) => <Status map={DELIVERY} value={r.delivery} /> }, date('dueOn', 'Due'),
    { ...step('fabric', 'Fabric in'), ...more }, { ...step('cut', 'Cut on'), ...more }, { ...text('finish', 'Print / emb', 100), ...more }, { key: 'out', header: 'Days at print', width: 110, numeric: true, ...more, value: (r) => (isOpen(r) ? outside(r.track, today)?.days ?? '' : '') },
    { key: 'sewnQty', header: 'Sewn', width: 75, numeric: true, total: true, value: (r) => r.sewnQty }, { key: 'deliveredQty', header: 'Delivered', width: 100, numeric: true, total: true, value: (r) => r.deliveredQty }, { ...date('deliveredOn', 'Delivered on', 115), ...more },
    text('delayReason', 'Reason', 130), { key: 'note', header: 'Note', width: 220, ...more, value: (r) => r.note || '' }, { ...text('place', 'Place', 110), ...more }, { ...text('coll', 'Collection', 70), ...more }, { ...date('receivedOn', 'Order sheet', 105), ...more }, { ...date('dyeClose', 'Dyeing end', 105), ...more }, { ...date('sewStart', 'Sewing start', 110), ...more }, { ...date('sewClose', 'Sewing end', 105), ...more }, { key: 'sheetNo', header: 'ERP order', width: 130, ...more, value: (r) => r.sheetNo || '' },
  ];
}
export const lineQuick = (today: string): Quick<ScheduleRow>[] => {
  const status = (...keys: string[]) => statusQuick<ScheduleRow>(DELIVERY, (r) => r.delivery, keys);
  return [...status('LATE'), { key: 'soon', label: `Due in ${LIMIT.sampleSoon} days`, tone: 'amber', test: (r) => isOpen(r) && isSoon(r.dueOn, today, LIMIT.sampleSoon) }, { key: 'wait', label: 'Waiting', tone: 'amber', test: (r) => needs(r, 'wait', today) }, { key: 'ready', label: 'Sewn, not delivered', tone: 'green', test: (r) => needs(r, 'ready', today) }, ...status('PARTLY', 'DELIVERED', 'CLOSED')];
};
