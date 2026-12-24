/** Monthly sample schedule, pure rules. The sheet is read in the browser; the server checks every line again. */
export const STAGES = ['Pattern due', 'Fabric due', 'Trims due', 'Fabric ok', 'Need cut', 'Ready for sewing', 'Print / Emb out', 'Sewing running', 'Sewing ok', 'Comments due', 'Approved', 'Revised', 'In stock', 'Cancelled'] as const;
export const CATEGORIES = ['SMS', 'PP', 'OTHERS'] as const;
export type ScheduleInput = {
  category: string; buyer: string; brand?: string | null; merchandiser?: string | null; styleNo: string; types: string[]; color: string; coll?: string | null; finish?: string | null; qty: number; receivedOn?: string | null; dyeClose?: string | null; sewStart?: string | null; sewClose?: string | null; dueOn?: string | null;
  sewnQty?: number; sewnOn?: string | null; deliveredQty?: number; deliveredOn?: string | null; stage: string; place?: string | null; delayReason?: string | null; note?: string | null;
};
const text = (v: unknown, max: number) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max) || null;
export const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const date = (v: unknown) => (isDate(v) ? new Date(`${v}T00:00:00.000Z`) : null);
const int = (v: unknown) => { const x = Number(v ?? 0); return Number.isFinite(x) && x > 0 ? Math.round(x) : 0; };

/** Cleans the lines of one month and gives each a key that stays the same when the sheet is imported again. */
export function scheduleLines(rows: ScheduleInput[]) {
  const errors: string[] = [], seen = new Map<string, number>();
  const lines = rows.map((r, i) => {
    const buyer = text(r.buyer, 80), styleNo = text(r.styleNo, 120), color = text(r.color, 120) || '—', category = String(r.category || '').toUpperCase(), qty = int(r.qty), types = [...new Set((Array.isArray(r.types) ? r.types : []).map((t) => text(t, 40)).filter(Boolean) as string[])];
    const problem = !buyer ? 'buyer is missing' : !styleNo ? 'style is missing' : !qty ? 'quantity is missing' : !(CATEGORIES as readonly string[]).includes(category) ? 'sheet type is not known' : !(STAGES as readonly string[]).includes(r.stage) ? `status "${r.stage}" is not known` : '';
    if (problem) errors.push(`Line ${i + 1}: ${problem}`);
    const base = [category, buyer, styleNo, types.join('+'), color, text(r.coll, 40) || ''].join('|').toLowerCase(), n = (seen.get(base) || 0) + 1; seen.set(base, n);
    return {
      rowKey: `${base}|${n}`, category, buyer: buyer || '', brand: text(r.brand, 80), merchandiser: text(r.merchandiser, 80), styleNo: styleNo || '', types, color, coll: text(r.coll, 40), finish: text(r.finish, 30), qty,
      receivedOn: date(r.receivedOn), dyeClose: date(r.dyeClose), sewStart: date(r.sewStart), sewClose: date(r.sewClose), dueOn: date(r.dueOn) || date(r.sewClose), sewnQty: Math.min(qty, int(r.sewnQty)), sewnOn: date(r.sewnOn), deliveredQty: Math.min(qty, int(r.deliveredQty)), deliveredOn: int(r.deliveredQty) ? date(r.deliveredOn) : null,
      stage: r.stage, place: text(r.place, 40), delayReason: text(r.delayReason, 80), note: text(r.note, 300),
    };
  });
  return { lines, errors };
}

export type DeliveryState = 'CANCELLED' | 'DELIVERED' | 'PARTLY' | 'LATE' | 'PENDING';
export function deliveryState(r: { stage: string; qty: number; deliveredQty: number; dueOn: string | null }, today: string): DeliveryState {
  if (r.stage === 'Cancelled') return 'CANCELLED';
  if (r.deliveredQty >= r.qty) return 'DELIVERED';
  if (r.dueOn && r.dueOn < today) return 'LATE';
  return r.deliveredQty > 0 ? 'PARTLY' : 'PENDING';
}
