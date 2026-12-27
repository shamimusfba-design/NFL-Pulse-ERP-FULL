/** Monthly sample schedule, pure rules. The sheet is read in the browser; the server checks every line again. */
export const STAGES = ['Pattern due', 'Fabric due', 'Trims due', 'Fabric ok', 'Need cut', 'Print / Emb due', 'Print / Emb out', 'Ready for sewing', 'Sewing running', 'Sewing ok', 'Comments due', 'Approved', 'Revised', 'In stock', 'Cancelled'] as const;
/** Where a sample is while the sample room works on it. */
export const MAKE_STAGES: readonly string[] = STAGES.slice(0, 10);
/** The buyer has approved it, or the piece is there already: nothing left to make or deliver. */
const CLOSED: readonly string[] = ['Approved', 'In stock'];
export const CATEGORIES = ['SMS', 'PP', 'OTHERS'] as const;
export type ScheduleInput = {
  category: string; buyer: string; brand?: string | null; merchandiser?: string | null; styleNo: string; types: string[]; color: string; coll?: string | null; finish?: string | null; qty: number; receivedOn?: string | null; dyeClose?: string | null; sewStart?: string | null; sewClose?: string | null; dueOn?: string | null;
  sewnQty?: number; sewnOn?: string | null; deliveredQty?: number; deliveredOn?: string | null; stage: string; place?: string | null; delayReason?: string | null; note?: string | null; track?: unknown;
};
const text = (v: unknown, max: number) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max) || null;
export const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const date = (v: unknown) => (isDate(v) ? new Date(`${v}T00:00:00.000Z`) : null);
const HALF_YEAR = 182 * 864e5, PLAN_DAYS = ['dyeClose', 'sewStart', 'sewClose', 'dueOn'] as const;
type PlanDays = Partial<Record<(typeof PLAN_DAYS)[number], Date | null>> & { receivedOn?: Date | null };
/** Excel adds the present year to a day typed without one: "4-Jan" typed in December becomes the January that is long past. A planned day half a year or more before its order sheet belongs to the next year. */
export function planYear<T extends PlanDays>(r: T): T {
  const out = { ...r }, from = r.receivedOn; if (!from) return out;
  for (const k of PLAN_DAYS) { const d = r[k]; if (d && +from - +d > HALF_YEAR) { const next = new Date(d); next.setUTCFullYear(d.getUTCFullYear() + 1); (out as PlanDays)[k] = next; } }
  return out;
}
/** The days of the steps in the sample room. The web app works the status out from them (web/lib/sample-track.ts). */
export const TRACK_DATES = ['knit', 'dye', 'pattern', 'fabric', 'trims', 'cut', 'printOut', 'printIn', 'embOut', 'embIn', 'sewStart', 'finish'] as const;
export type Track = Partial<Record<(typeof TRACK_DATES)[number] | 'printTo' | 'embTo', string>>;
/** Checks what a person has typed. Returns what is wrong, or ''. */
export function trackProblem(raw: unknown, today: string): string {
  const t = (raw || {}) as Record<string, unknown>;
  for (const k of TRACK_DATES) if (t[k]) { if (!isDate(t[k])) return 'A date is not valid'; if ((t[k] as string) > today) return 'A step cannot be in the future'; }
  for (const [out, back, name] of [['printOut', 'printIn', 'print'], ['embOut', 'embIn', 'embroidery']]) if (t[back]) { if (!t[out]) return `Give the day it was sent to ${name}`; if ((t[back] as string) < (t[out] as string)) return `It cannot be back from ${name} before it was sent`; }
  return '';
}
/** Keeps only what can be right: a wrong day in the Excel is left out and does not stop the import. */
export function cleanTrack(raw: unknown, today: string): Track | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const t = raw as Record<string, unknown>, out: Track = {};
  for (const k of TRACK_DATES) if (isDate(t[k]) && (t[k] as string) <= today) out[k] = t[k] as string;
  if (out.printIn && (!out.printOut || out.printIn < out.printOut)) delete out.printIn;
  if (out.embIn && (!out.embOut || out.embIn < out.embOut)) delete out.embIn;
  for (const [k, o] of [['printTo', 'printOut'], ['embTo', 'embOut']] as const) { const v = text(t[k], 60); if (v && out[o]) out[k] = v; }
  return Object.keys(out).length ? out : undefined;
}
const int = (v: unknown) => { const x = Number(v ?? 0); return Number.isFinite(x) && x > 0 ? Math.round(x) : 0; };

/** Cleans the lines of one month and gives each a key that stays the same when the sheet is imported again. */
export function scheduleLines(rows: ScheduleInput[], today = '9999') {
  const errors: string[] = [], seen = new Map<string, number>();
  const lines = rows.map((r, i) => {
    const buyer = text(r.buyer, 80), styleNo = text(r.styleNo, 120), color = text(r.color, 120) || '—', category = String(r.category || '').toUpperCase(), qty = int(r.qty), types = [...new Set((Array.isArray(r.types) ? r.types : []).map((t) => text(t, 40)).filter(Boolean) as string[])];
    const problem = !buyer ? 'buyer is missing' : !styleNo ? 'style is missing' : !qty ? 'quantity is missing' : !(CATEGORIES as readonly string[]).includes(category) ? 'sheet type is not known' : !(STAGES as readonly string[]).includes(r.stage) ? `status "${r.stage}" is not known` : '';
    if (problem) errors.push(`Line ${i + 1}: ${problem}`);
    const base = [category, buyer, styleNo, types.join('+'), color, text(r.coll, 40) || ''].join('|').toLowerCase(), n = (seen.get(base) || 0) + 1; seen.set(base, n);
    return planYear({
      rowKey: `${base}|${n}`, category, buyer: buyer || '', brand: text(r.brand, 80), merchandiser: text(r.merchandiser, 80), styleNo: styleNo || '', types, color, coll: text(r.coll, 40), finish: text(r.finish, 30), qty,
      receivedOn: date(r.receivedOn), dyeClose: date(r.dyeClose), sewStart: date(r.sewStart), sewClose: date(r.sewClose), dueOn: date(r.dueOn) || date(r.sewClose), sewnQty: Math.min(qty, int(r.sewnQty)), sewnOn: date(r.sewnOn), deliveredQty: Math.min(qty, int(r.deliveredQty)), deliveredOn: int(r.deliveredQty) ? date(r.deliveredOn) : null,
      stage: r.stage, place: text(r.place, 40), delayReason: text(r.delayReason, 80), note: text(r.note, 300), track: cleanTrack(r.track, today),
    });
  });
  return { lines, errors };
}

export type DeliveryState = 'CANCELLED' | 'CLOSED' | 'DELIVERED' | 'PARTLY' | 'LATE' | 'PENDING';
export function deliveryState(r: { stage: string; qty: number; deliveredQty: number; dueOn: string | null }, today: string): DeliveryState {
  if (r.stage === 'Cancelled') return 'CANCELLED';
  if (r.deliveredQty >= r.qty) return 'DELIVERED';
  if (CLOSED.includes(r.stage)) return 'CLOSED';
  if (r.dueOn && r.dueOn < today) return 'LATE';
  return r.deliveredQty > 0 ? 'PARTLY' : 'PENDING';
}

/** One line per sample ordered in the ERP, in the same shape as a line of the schedule. */
export type OrderedSheet = {
  id: string; sampleStyleId: string | null; sheetNo: string; buyerName: string; subBrand: string | null; styleNo: string; sampleType: string; coll: string | null; status: string; createdAt: Date; requiredDate: Date | null; plannedDelivery: Date | null; tna: unknown; fabric: unknown; makeStage: string | null; sewnQty: number; sewnOn: Date | null; place: string | null; delayReason: string | null; makeNote: string | null; track?: unknown;
  sentAt: Date | null; sentQty: number | null; result: string | null; updatedAt: Date; colors: { color: string; qty: number }[];
};
export const firstStage = (sampleType: string) => (sampleType === 'Proto' ? 'Pattern due' : 'Fabric due');
export function orderedLine(s: OrderedSheet, merchandiser: string | null) {
  const plan = (s.tna || {}) as Record<string, { s?: string; e?: string }>, at = (v?: string) => date(v), qty = s.colors.reduce((t, c) => t + c.qty, 0), due = s.plannedDelivery || s.requiredDate;
  return {
    id: `order-${s.id}`, sampleStyleId: s.sampleStyleId, sheetNo: s.sheetNo, month: (due || s.createdAt).toISOString().slice(0, 7), category: s.sampleType === 'SMS' ? 'SMS' : s.sampleType === 'PP' ? 'PP' : 'OTHERS', buyer: s.buyerName, brand: s.subBrand, merchandiser, styleNo: s.styleNo, types: s.sampleType.split('+').map((t) => t.trim()),
    color: s.colors.map((c) => c.color).join(', '), coll: s.coll, finish: null, qty, receivedOn: s.createdAt, dyeClose: at(plan.Dyeing?.e), sewStart: at(plan.Sewing?.s), sewClose: at(plan.Sewing?.e), dueOn: due,
    sewnQty: s.sentAt ? qty : Math.min(qty, s.sewnQty), sewnOn: s.sewnOn, deliveredQty: s.sentAt ? qty : 0, deliveredOn: s.sentAt, stage: s.result === 'APPROVED' ? 'Approved' : s.result === 'REVISE' ? 'Revised' : s.makeStage || (s.sentAt ? 'Sewing ok' : firstStage(s.sampleType)), place: s.place, delayReason: s.delayReason, note: s.makeNote, track: (s.track || null) as Track | null, updatedByName: null, editedAt: null,
  };
}
/** A sample that is ordered in the ERP and also stands in that month's Excel counts once: the ERP's own is kept. */
export const sampleKeys = (r: { month: string; styleNo: string; types: string[] }) => r.types.map((t) => `${r.month}|${r.styleNo.trim().toLowerCase()}|${t.toLowerCase()}`);
