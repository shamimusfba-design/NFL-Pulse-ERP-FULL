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
export const TRACK_DATES = ['knit', 'dye', 'pattern', /** the buyer's comments on the sample before it */ 'comments', 'fabric', 'trims', 'cut', 'printOut', 'printIn', 'embOut', 'embIn', 'sewStart', 'finish', /** given to the merchandiser, who sends it */ 'handover'] as const;
export type Track = Partial<Record<(typeof TRACK_DATES)[number] | 'printTo' | 'embTo' | /** courier number */ 'dhl' | /** what somebody marked as due by hand: "pattern+comments" */ 'due', string>>;
/** Checks what a person has typed. Returns what is wrong, or ''. */
export function trackProblem(raw: unknown, today: string): string {
  const t = (raw || {}) as Record<string, unknown>;
  for (const k of TRACK_DATES) if (t[k]) { if (!isDate(t[k])) return 'A date is not valid'; if ((t[k] as string) > today) return 'A step cannot be in the future'; }
  for (const [out, back, name] of [['printOut', 'printIn', 'print'], ['embOut', 'embIn', 'embroidery']]) if (t[back]) { if (t[out] && (t[back] as string) < (t[out] as string)) return `It cannot be back from ${name} before it was sent`; }
  return '';
}
/** Keeps only what can be right: a wrong day in the Excel is left out and does not stop the import. */
export function cleanTrack(raw: unknown, today: string): Track | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const t = raw as Record<string, unknown>, out: Track = {};
  for (const k of TRACK_DATES) if (isDate(t[k]) && (t[k] as string) <= today) out[k] = t[k] as string;
  if (out.printIn && out.printOut && out.printIn < out.printOut) delete out.printIn;
  if (out.embIn && out.embOut && out.embIn < out.embOut) delete out.embIn;
  for (const [k, o] of [['printTo', 'printOut'], ['embTo', 'embOut']] as const) { const v = text(t[k], 60); if (v && out[o]) out[k] = v; }
  const dhl = text(t.dhl, 60), due = text(t.due, 60); if (dhl) out.dhl = dhl; if (due) out.due = due;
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
  id: string; round?: number; sampleStyleId: string | null; sheetNo: string; buyerName: string; subBrand: string | null; styleNo: string; sampleType: string; coll: string | null; status: string; createdAt: Date; requiredDate: Date | null; plannedDelivery: Date | null; tna: unknown; fabric: unknown; makeStage: string | null; sewnQty: number; sewnOn: Date | null; place: string | null; delayReason: string | null; makeNote: string | null; track?: unknown;
  sentAt: Date | null; sentQty: number | null; result: string | null; updatedAt: Date; colors: { color: string; qty: number }[];
};
export const firstStage = (sampleType: string) => (sampleType === 'Proto' ? 'Pattern due' : 'Fabric due');
export function orderedLine(s: OrderedSheet, merchandiser: string | null) {
  const plan = (s.tna || {}) as Record<string, { s?: string; e?: string }>, at = (v?: string) => date(v), qty = s.colors.reduce((t, c) => t + c.qty, 0), due = s.plannedDelivery || s.requiredDate;
  return {
    id: `order-${s.id}`, round: s.round, sampleStyleId: s.sampleStyleId, sheetNo: s.sheetNo, month: (due || s.createdAt).toISOString().slice(0, 7), category: s.sampleType === 'SMS' ? 'SMS' : s.sampleType.split(' + ').includes('PP') ? 'PP' : 'OTHERS', buyer: s.buyerName, brand: s.subBrand, merchandiser, styleNo: s.styleNo, types: s.sampleType.split('+').map((t) => t.trim()),
    color: s.colors.map((c) => c.color).join(', '), coll: s.coll, finish: null, qty, receivedOn: s.createdAt, dyeClose: at(plan.Dyeing?.e), sewStart: at(plan.Sewing?.s), sewClose: at(plan.Sewing?.e), dueOn: due,
    sewnQty: s.sentAt ? qty : Math.min(qty, s.sewnQty), sewnOn: s.sewnOn, deliveredQty: s.sentAt ? qty : 0, deliveredOn: s.sentAt, stage: s.result === 'APPROVED' ? 'Approved' : s.result === 'REVISE' ? 'Revised' : s.makeStage || (s.sentAt ? 'Sewing ok' : firstStage(s.sampleType)), place: s.place, delayReason: s.delayReason, note: s.makeNote, track: (s.track || null) as Track | null, updatedByName: null, editedAt: null,
  };
}
/** A sample that is ordered in the ERP and also stands in that month's Excel counts once: the ERP's own is kept. A remake is another sample than the one in the Excel. */
export const sampleKeys = (r: { month: string; styleNo: string; types: string[]; round?: number }) => ((r.round || 1) > 1 ? [] : r.types).map((t) => `${r.month}|${r.styleNo.trim().toLowerCase()}|${t.toLowerCase()}`);

/** What the sample room ticks for one or many samples (page Sample Room > Daily Work). `sewn` and `send` count pieces, the others are days in the track. */
export const ROOM_STEPS = ['pattern', 'comments', 'knit', 'dye', 'fabric', 'trims', 'cut', 'printOut', 'printIn', 'embOut', 'embIn', 'sewStart', 'sewn', 'finish', 'handover', 'send'] as const;
export type RoomStep = (typeof ROOM_STEPS)[number];
export type RoomLine = { stage: string; finish: string | null; track: Track | null; qty: number; sewnQty: number; deliveredQty: number };
const isTrack = (k: RoomStep): k is Exclude<RoomStep, 'sewn' | 'send'> => k !== 'sewn' && k !== 'send';
/** The step is saved for this line already. */
export const hasStep = (l: RoomLine, step: RoomStep) => (step === 'send' ? l.deliveredQty >= l.qty : step === 'sewn' ? l.sewnQty >= l.qty : !!l.track?.[step]);
/** The steps a status says are still to come. In the report a day can stand there all the same: the first pieces of a sample were made before the rest. The status counts. */
export function notYet(stage: string): RoomStep[] {
  const from: RoomStep | null = stage === 'Pattern due' || stage === 'Fabric due' ? 'fabric' : ['Trims due', 'Fabric ok', 'Need cut'].includes(stage) ? 'cut' : ['Print / Emb due', 'Print / Emb out', 'Ready for sewing'].includes(stage) ? 'sewStart' : null;
  return from ? ROOM_STEPS.slice(ROOM_STEPS.indexOf(from)).filter((s) => s !== 'trims') : [];
}
/** The status after a step. A status never goes back because an earlier step is written later. */
function stageAfter(l: RoomLine, step: RoomStep, t: Track): string {
  const print = /print/i.test(l.finish || '') || !!t.printOut, emb = /emb/i.test(l.finish || '') || !!t.embOut, out = (t.printOut && !t.printIn) || (t.embOut && !t.embIn), due = (print && !t.printOut && !t.printIn) || (emb && !t.embOut && !t.embIn);
  const cloth = l.stage === 'Trims due' && !t.trims ? l.stage : l.stage === 'Pattern due' && !t.pattern ? l.stage : t.fabric || ['Trims due', 'Fabric ok'].includes(l.stage) ? 'Need cut' : 'Fabric due';
  const next = step === 'knit' || step === 'dye' ? l.stage : step === 'pattern' || step === 'comments' || step === 'fabric' || step === 'trims' ? cloth : step === 'cut' || step === 'printIn' || step === 'embIn' ? (out ? 'Print / Emb out' : due ? 'Print / Emb due' : 'Ready for sewing') : step === 'printOut' || step === 'embOut' ? 'Print / Emb out' : step === 'sewStart' ? 'Sewing running' : 'Sewing ok';
  const at = (s: string) => MAKE_STAGES.indexOf(s); return at(next) > at(l.stage) ? next : l.stage;
}
/** The status when a step that was saved by mistake is taken back. Steps without an entry leave it as it is. */
const STAGE_BEFORE: Partial<Record<RoomStep, string>> = { fabric: 'Fabric due', cut: 'Need cut', printOut: 'Print / Emb due', embOut: 'Print / Emb due', printIn: 'Print / Emb out', embIn: 'Print / Emb out', sewStart: 'Ready for sewing', sewn: 'Sewing running', send: 'Sewing ok' };
/** What has to be done before this can be taken back: later steps first. */
const AFTER: Partial<Record<RoomStep, RoomStep[]>> = { fabric: ['cut'], cut: ['printOut', 'embOut', 'printIn', 'embIn', 'sewStart', 'sewn'], printOut: ['printIn'], embOut: ['embIn'], printIn: ['sewStart', 'sewn'], embIn: ['sewStart', 'sewn'], sewStart: ['sewn'], sewn: ['finish', 'handover', 'send'], finish: ['handover', 'send'], handover: ['send'] };
export type RoomChange = { stage: string; track: Track | null; sewnQty?: number; sewnOn?: string | null; deliveredQty?: number; deliveredOn?: string | null };
/** Saves a step on its day, or takes it back (`day` null). A text says why it cannot be. */
export function roomStep(l: RoomLine, step: RoomStep, day: string | null, note?: string | null): RoomChange | string {
  const t: Track = { ...(l.track || {}) }, to = step === 'printOut' ? 'printTo' : step === 'embOut' ? 'embTo' : step === 'send' ? 'dhl' : null, word = note?.trim().slice(0, 60);
  if (day === null) {
    const later = (AFTER[step] || []).find((s) => (s === 'sewn' ? l.sewnQty > 0 : s === 'send' ? l.deliveredQty > 0 : hasStep(l, s))); if (later) return 'a later step is saved';
    if (isTrack(step)) delete t[step]; if (to) delete t[to];
    const out = (t.printOut && !t.printIn) || (t.embOut && !t.embIn);
    return { stage: out && (to || step === 'printIn' || step === 'embIn') ? 'Print / Emb out' : STAGE_BEFORE[step] ?? l.stage, track: Object.keys(t).length ? t : null, ...(step === 'sewn' && { sewnQty: 0, sewnOn: null }), ...(step === 'send' && { deliveredQty: 0, deliveredOn: null }) };
  }
  if (isTrack(step)) t[step] = day; if (to && word) t[to] = word;
  if ((step === 'printIn' && t.printOut && day < t.printOut) || (step === 'embIn' && t.embOut && day < t.embOut)) return 'it cannot be back before it was sent';
  const sewn = step === 'sewn' || step === 'finish' || step === 'handover' || step === 'send';
  return { stage: stageAfter(l, step, t), track: Object.keys(t).length ? t : null, ...(sewn && l.sewnQty < l.qty && { sewnQty: l.qty, sewnOn: day }), ...(step === 'send' && { deliveredQty: l.qty, deliveredOn: day }) };
}
