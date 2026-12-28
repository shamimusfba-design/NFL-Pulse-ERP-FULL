import type { Track } from '../../lib/sample-track';
import type { StatusMap } from '../fabric/kit';

export type ScheduleRow = {
  id: string; month: string; category: string; buyer: string; brand: string | null; merchandiser: string | null; styleNo: string; types: string[]; color: string; coll: string | null; finish: string | null; qty: number; receivedOn: string | null; dyeClose: string | null; sewStart: string | null; sewClose: string | null; dueOn: string | null;
  sewnQty: number; sewnOn: string | null; deliveredQty: number; deliveredOn: string | null; stage: string; place: string | null; delayReason: string | null; note: string | null; track?: Track | null; delivery: string; updatedByName: string | null; editedAt: string | null;
  /** set on a sample that is ordered in the ERP: it is changed in the panel of its style */ sampleStyleId?: string | null; sheetNo?: string;
};
export const DELIVERY: StatusMap = { LATE: ['Late', 'red'], PENDING: ['Pending', 'blue'], PARTLY: ['Part delivered', 'amber'], DELIVERED: ['Delivered', 'green'], CLOSED: ['Approved / in stock', 'green'], CANCELLED: ['Cancelled', null] };
export const CATEGORY: Record<string, string> = { SMS: 'SMS', PP: 'PP', OTHERS: 'Others' };
export const STAGES = ['Pattern due', 'Fabric due', 'Trims due', 'Fabric ok', 'Need cut', 'Print / Emb due', 'Print / Emb out', 'Ready for sewing', 'Sewing running', 'Sewing ok', 'Comments due', 'Approved', 'Revised', 'In stock', 'Cancelled'];
export const MAKE_STAGES = STAGES.slice(0, 10);
export const SAMPLE_TYPES: Record<string, string[]> = { SMS: ['SMS'], PP: ['PP', 'Size set'], OTHERS: ['Development', 'Proto', 'Fit', 'Offer', 'Photo', 'APP', 'Size set'] };

export * from '../../../api/src/samples/schedule.sheet';
