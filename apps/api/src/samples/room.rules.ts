/**
 * The sample room (pure rules): present status, trims, buyer's approval, day plan and target. The web app reads this file too.
 * Told by the factory on 2026-12-28. Covered by room.rules.spec.ts.
 */
import { buyerName } from '../buyer-name';
import { notYet, RoomLine, STAGES, Track } from './schedule.rules';

/** Present status, in the order of the work. Several can stand at once: "Fabric Due" with "Pattern Due", "Print Send" with "Emb Send". */
export const WORDS = ['To order', 'With Planning', 'Returned by Planning', 'To Accept', 'Fabric Due', 'Comments Due', 'Pattern Due', 'Need Cut', 'Cutting Plan', 'Cut ok', 'Print Send', 'Emb Send', 'Print / Emb. ok', 'Ready for Sewing', 'Sewing Plan', 'Sewing Running', 'Sewing Complete', 'Partial Delivery', 'Delivery Complete', 'In Stock', 'Cancelled', 'Dropped'] as const;
export type Word = (typeof WORDS)[number];
/** The words of a sample the sample room still has to work on. */
export const LIVE_WORDS: readonly string[] = WORDS.slice(4, 18);
export const DUES = ['fabric', 'comments', 'pattern'] as const;
export type Due = (typeof DUES)[number];
const DUE_WORD: Record<Due, Word> = { fabric: 'Fabric Due', comments: 'Comments Due', pattern: 'Pattern Due' };
const BEFORE: Record<string, Word> = { 'To order': 'To order', 'T&A pending': 'With Planning', 'Returned by Planning': 'Returned by Planning', Dropped: 'Dropped', Cancelled: 'Cancelled', 'In stock': 'In Stock' };
export type Unit = Omit<RoomLine, 'track'> & {
  track: Track; kind: string; round: number; /** ordered in the ERP; the monthly report tells only what holds a sample up */ erp: boolean; /** the sample room has accepted the work order */ accepted: boolean; /** dyeing has delivered all of its fabric */ cloth: boolean; trims: string | null; planned: { cut: boolean; sew: boolean };
};
const at = (stage: string) => (STAGES as readonly string[]).indexOf(stage), CUT = at('Print / Emb due'), SEWN = at('Sewing ok'), FABRIC = at('Fabric ok');
/** What still has to come before the cutting. */
export function duesOf(x: Unit): Due[] {
  const t = x.track, known = at(x.stage) >= FABRIC && at(x.stage) <= SEWN, said: string[] = t.due !== undefined ? t.due.split('+') : x.erp ? [...(known ? [] : ['fabric']), 'comments', 'pattern'] : x.stage === 'Pattern due' ? ['pattern'] : x.stage === 'Fabric due' ? ['fabric'] : x.stage === 'Comments due' ? ['comments'] : [];
  return DUES.filter((k) => said.includes(k) && !t[k] && !(k === 'fabric' && x.cloth));
}
/** Marks one of them as due again, or as due although nobody had said so. */
export const markDue = (x: Unit, k: Due): Track => { const { [k]: _, ...t } = x.track; return { ...t, due: DUES.filter((d) => d === k || duesOf(x).includes(d)).join('+') }; };
/** Entered by the Trims Store. null: nobody has said anything, as for the samples of the monthly report. */
export const trimsOf = (x: Pick<Unit, 'trims' | 'track' | 'stage'>): string | null => x.trims || (x.track.trims ? 'IN_HOUSE' : x.stage === 'Trims due' ? 'NOT_STARTED' : null);
export const TRIMS_IN = ['IN_HOUSE', 'NOT_NEEDED'];
const trimsIn = (x: Unit) => { const t = trimsOf(x); return t === null ? !x.erp : TRIMS_IN.includes(t); };
export const needsPrint = (x: { finish: string | null; track: Track }) => /print|aop/i.test(x.finish || '') || !!x.track.printOut || !!x.track.printIn, needsEmb = (x: { finish: string | null; track: Track }) => /emb/i.test(x.finish || '') || !!x.track.embOut || !!x.track.embIn;
export const isCut = (x: Pick<Unit, 'stage' | 'track'>) => (at(x.stage) >= CUT && at(x.stage) <= SEWN) || (!!x.track.cut && !notYet(x.stage).includes('cut'));

export function presentOf(x: Unit): Word[] {
  const t = x.track, before = BEFORE[x.stage]; if (before) return [before];
  if ((x.qty > 0 && x.deliveredQty >= x.qty) || ['Approved', 'Revised', 'Delivered'].includes(x.stage)) return ['Delivery Complete'];
  const part: Word[] = x.deliveredQty > 0 ? ['Partial Delivery'] : [], out = (l: Word[]) => [...l, ...part];
  if ((x.qty > 0 && x.sewnQty >= x.qty) || x.stage === 'Sewing ok') return part.length ? part : ['Sewing Complete'];
  if (!x.accepted) return ['To Accept'];
  if (!isCut(x)) { const due = duesOf(x); return out(due.length ? due.map((k) => DUE_WORD[k]) : [x.planned.cut ? 'Cutting Plan' : 'Need Cut']); }
  if (x.stage === 'Sewing running' || (t.sewStart && !notYet(x.stage).includes('sewStart'))) return out(['Sewing Running']);
  const print = needsPrint(x), emb = needsEmb(x), told = x.stage === 'Print / Emb out' && !t.printOut && !t.embOut; // the report says "sent" without the day
  const away: Word[] = [...((t.printOut && !t.printIn) || (told && (print || !emb)) ? ['Print Send' as const] : []), ...((t.embOut && !t.embIn) || (told && emb) ? ['Emb Send' as const] : [])]; if (away.length) return out(away);
  if (x.stage !== 'Ready for sewing' && ((print && !t.printIn) || (emb && !t.embIn))) return out(['Cut ok']);
  return out([!trimsIn(x) ? (print || emb ? 'Print / Emb. ok' : 'Cut ok') : x.planned.sew ? 'Sewing Plan' : 'Ready for Sewing']);
}
export const orderOf = (word: string) => (WORDS as readonly string[]).indexOf(word);
/** Only these can be planned and worked on. */
export const CAN_CUT: readonly string[] = ['Need Cut', 'Cutting Plan'], CAN_SEW: readonly string[] = ['Ready for Sewing', 'Sewing Plan', 'Sewing Running'];
/** A plan of any day takes only what is ready: Need Cut for cutting, Ready for Sewing (or the rest of one that is running) for sewing. */
export const canPlan = (work: 'CUT' | 'SEW', word: string) => (work === 'CUT' ? CAN_CUT : CAN_SEW).includes(word);

/** Buyer approval: starts when everything is delivered. An order is the answer to a salesman sample, so nothing is due for it. */
export function approvalOf(x: { stage: string; kind: string; qty: number; deliveredQty: number; result?: string | null }): string {
  if (x.result === 'APPROVED' || x.stage === 'Approved') return `${x.kind} ok`;
  if (x.result === 'REVISE' || x.stage === 'Revised') return 'Revised';
  return x.qty > 0 && x.deliveredQty >= x.qty && !/^(sms|salesman)$/i.test(x.kind) && !BEFORE[x.stage] ? 'Comments Due' : '';
}

/** Any delivered sample can get comments, a salesman sample too. */
export const canAnswer = (x: { approval: string; now: readonly string[] }) => x.approval === 'Comments Due' || (!x.approval && x.now[0] === 'Delivery Complete');

/** The lines of the sample room with their productivity, pcs per person per hour. Planning can change the rates. */
export type SewLine = { id: string; name: string; rate: number };
export const SAMPLE_LINES: SewLine[] = [
  { id: 'SMS', name: 'Salesman', rate: 1.8 }, { id: 'SMS_A', name: 'Salesman, Sample Line A', rate: 1.8 }, { id: 'SMS_B', name: 'Salesman, Sample Line B', rate: 3.5 }, { id: 'PP', name: 'PP', rate: 0.6 }, { id: 'OTHERS', name: 'Others', rate: 0.6 }, { id: 'NCL', name: 'Others from NCL', rate: 0.6 },
];
export const SAMPLE_LINES_KEY = 'SAMPLE_LINES', SAMPLE_MONTHS_KEY = 'SAMPLE_MONTHS';
export function linesOf(raw: unknown): SewLine[] { const r = (raw || {}) as Record<string, unknown>; return SAMPLE_LINES.map((l) => { const v = Number(r[l.id]); return { ...l, rate: v > 0 && v <= 100 ? v : l.rate }; }); }
export const lineFor = (group: string) => (group === 'SMS' ? 'SMS' : group === 'PP' ? 'PP' : 'OTHERS');
export type Power = { people: number; hours: number; rate: number };
/** Of sewing only; cutting is one tick. */
export const targetOf = (p: Power | undefined) => (p ? Math.round(p.rate * p.people * p.hours) : 0);
/** People of each line and the working hours, each from the day it was typed until it is changed, so that past targets stay; `days`: hours of one day only, 0 = closed. */
export type Crew = { people: Record<string, Record<string, number>>; hours: Record<string, number>; days: Record<string, number> };
export const SAMPLE_CREW_KEY = 'SAMPLE_CREW', DAY_HOURS = 10;
export const crewOf = (raw: unknown): Crew => ({ people: {}, hours: {}, days: {}, ...((raw || {}) as Partial<Crew>) });
const lastOf = <T>(by: Record<string, T>, day: string): T | undefined => by[Object.keys(by).filter((d) => d <= day).sort().at(-1) || ''];
export const peopleOn = (c: Crew, day: string) => lastOf(c.people, day) || {};
/** Sunday is closed unless its own hours are typed. */
export const usualHours = (c: Crew, day: string) => (new Date(day).getUTCDay() === 0 ? 0 : lastOf(c.hours, day) ?? DAY_HOURS);
export const hoursOn = (c: Crew, day: string) => c.days[day] ?? usualHours(c, day);
/** Cutting capacity as the factory told it on 2026-12-28. A rate is of the whole team with the people typed beside it: small samples in styles of a day of DAY_HOURS, salesman samples in pcs an hour by fabric. */
export type CutTeam = { id: string; name: string; people: number };
export type CutRate = { id: string; team: string; name: string; unit: 'styles' | 'pcs'; rate: number };
export type Cutting = { teams: CutTeam[]; rates: CutRate[] };
export const CUT_TEAMS: CutTeam[] = [{ id: 'BS', name: 'PP, Fit, Bestseller', people: 4 }, { id: 'BUYERS', name: 'PP, Fit, other buyers', people: 2 }, { id: 'SMS', name: 'Salesman', people: 4 }];
export const CUT_RATES: CutRate[] = [
  { id: 'BS', team: 'BS', name: 'PP, Fit and other small samples', unit: 'styles', rate: 30 }, { id: 'BUYERS', team: 'BUYERS', name: 'PP, Fit and other small samples', unit: 'styles', rate: 10 },
  { id: 'JERSEY', team: 'SMS', name: 'Single jersey, basic T-shirt', unit: 'pcs', rate: 50 }, { id: 'VISCOSE', team: 'SMS', name: 'Viscose', unit: 'pcs', rate: 40 }, { id: 'SWEAT', team: 'SMS', name: 'Sweat, terry, fleece', unit: 'pcs', rate: 30 }, { id: 'YARN_DYED', team: 'SMS', name: 'Yarn dyed', unit: 'pcs', rate: 25 }, { id: 'CUT_SEW', team: 'SMS', name: 'Cut and sew', unit: 'pcs', rate: 25 },
];
export const SAMPLE_CUTTING_KEY = 'SAMPLE_CUTTING';
export function cuttingOf(raw: unknown): Cutting {
  const r = (raw || {}) as { people?: Record<string, unknown>; rates?: Record<string, unknown> };
  return { teams: CUT_TEAMS.map((t) => { const v = Number(r.people?.[t.id] ?? t.people); return { ...t, people: v >= 0 && v <= 500 ? v : t.people }; }), rates: CUT_RATES.map((l) => { const v = Number(r.rates?.[l.id]); return { ...l, rate: v > 0 && v <= 10_000 ? v : l.rate }; }) };
}
const BESTSELLER = ['ONLY', 'Only & Sons', 'Name It'];
/** Which rate a sample is cut at: the one chosen in its plan, or by itself. The kind of fabric is read from its name, a "Y/D" colour, its GSM, the item and the sub-brand; without any of them it is plain jersey. */
export function cutRateOf(r: Pick<RoomRow, 'group' | 'buyer' | 'brand' | 'item' | 'styleName' | 'finish' | 'color' | 'fabric' | 'gsm' | 'plan'>): string {
  const own = r.plan.CUT?.line; if (own && CUT_RATES.some((l) => l.id === own)) return own;
  if (r.group !== 'SMS') return BESTSELLER.includes(buyerName(r.buyer)) ? 'BS' : 'BUYERS';
  const what = `${r.item} ${r.styleName || ''} ${r.finish || ''}`, cloth = r.fabric || '';
  if (/\bcut\s*(&|and|n|\+)\s*sew|\bc\s*&\s*s\b/i.test(`${what} ${cloth}`)) return 'CUT_SEW';
  if (/\by\s*\/\s*d\b|yarn[\s-]*dye/i.test(`${r.color} ${what} ${cloth}`)) return 'YARN_DYED';
  if (/terry|fleece|sweat/i.test(cloth)) return 'SWEAT';
  if (/visc/i.test(`${cloth} ${what}`)) return 'VISCOSE';
  if (r.gsm) return r.gsm > HEAVY_GSM ? 'SWEAT' : 'JERSEY';
  return /sweat|hood/i.test(what) || /\bswt\b|sweat/i.test(r.brand) ? 'SWEAT' : 'JERSEY';
}
/** Above it a fabric is of the terry and fleece kind (owner, 2026-12-28). 220 itself is jersey: in their fabric report 72 of the 98 fabrics of 220 are S/J. */
export const HEAVY_GSM = 220;
export type FabricOf = { fabric: string | null; gsm: string | null; kg: number };
/** The fabric of the body: the heaviest one that is no rib, collar or cuff. A yard or piece quantity in the GSM cell is no GSM. */
export function mainFabric(lines: FabricOf[]): { fabric: string | null; gsm: number | null } {
  const [m] = lines.filter((l) => l.fabric && l.kg > 0 && !/rib|collar|cuff/i.test(l.fabric)).sort((a, b) => b.kg - a.kg), n = Number(/^\s*(\d{2,3})(\s*-\s*\d{2,3})?\s*(gsm)?\s*$/i.exec(m?.gsm || '')?.[1]);
  return { fabric: m?.fabric || null, gsm: n >= 60 ? n : null };
}
/** What Planning wants of a month. */
export type MonthPlan = { pcs?: number; styles?: number; overtime?: number };
export function monthsOf(raw: unknown): Record<string, MonthPlan> {
  const out: Record<string, MonthPlan> = {};
  for (const [m, v] of Object.entries((raw || {}) as Record<string, Record<string, unknown>>)) if (/^20\d{2}-(0[1-9]|1[0-2])$/.test(m)) out[m] = Object.fromEntries((['pcs', 'styles', 'overtime'] as const).flatMap((k) => { const n = Number(v?.[k]); return n > 0 && n <= 1e7 ? [[k, Math.round(n)]] : []; }));
  return out;
}
/** Results of a month that are known without the daily entries: typed by hand, or from the factory's KPI report. rft is a percentage. */
export const KPI_MAX = { made: 1e7, days: 31, delivered: 1e5, onTime: 1e5, rft: 100, remake: 1e6, overtime: 1e6 };
export type KpiField = keyof typeof KPI_MAX;
export type KpiMonth = Partial<Record<KpiField, number>>;
export const SAMPLE_KPI_KEY = 'SAMPLE_KPI', SAMPLE_KPI_FILE_KEY = 'SAMPLE_KPI_FILE';
/** An empty cell is no figure; 0 is one. */
export function kpisOf(raw: unknown): Record<string, KpiMonth> {
  const out: Record<string, KpiMonth> = {};
  for (const [m, v] of Object.entries((raw || {}) as Record<string, Record<string, unknown>>)) if (/^20\d{2}-(0[1-9]|1[0-2])$/.test(m)) out[m] = Object.fromEntries((Object.keys(KPI_MAX) as KpiField[]).flatMap((k) => { const n = v?.[k]; return typeof n === 'number' && n >= 0 && n <= KPI_MAX[k] ? [[k, k === 'rft' ? Math.round(n * 10) / 10 : Math.round(n)]] : []; }));
  return out;
}
/** Production of a line on a day from the factory's own report, which does not name the samples. ROOM: PP and others of the sample room together. */
export type LineDay = { day: string; line: string; pcs: number; manHours: number };
export const SAMPLE_PRODUCTION_KEY = 'SAMPLE_PRODUCTION', REPORT_LINES = ['ROOM', 'SMS', 'SMS_A', 'SMS_B', 'NCL'];
/** Kept as { day: { line: [pcs, man-hours] } }. */
export type Produced = Record<string, Record<string, [number, number]>>;
export const lineDays = (raw: unknown): LineDay[] => Object.entries((raw || {}) as Produced).flatMap(([day, l]) => Object.entries(l).map(([line, [pcs, manHours]]) => ({ day, line, pcs, manHours })));
/** A day of the new report takes the place of the same day of the old one; what is older than `from` goes. */
export function addDaysOf(raw: unknown, rows: LineDay[], from: string): Produced {
  const out: Produced = { ...((raw || {}) as Produced) }, fresh: Produced = {}; for (const r of rows) (fresh[r.day] ||= {})[r.line] = [r.pcs, r.manHours];
  return Object.fromEntries(Object.entries({ ...out, ...fresh }).filter(([day]) => day >= from).sort(([a], [b]) => a.localeCompare(b)));
}
/** New pieces of a colour fill its lines one after the other; taken away from the last one first. */
export function spread(lines: { qty: number; have: number }[], change: number): number[] {
  let left = change; const out = lines.map((l) => l.have);
  if (left > 0) for (let i = 0; i < out.length && left; i++) { const n = Math.min(left, lines[i].qty - out[i]); if (n > 0) { out[i] += n; left -= n; } }
  else for (let i = out.length - 1; i >= 0 && left; i--) { const n = Math.min(-left, out[i]); out[i] -= n; left += n; }
  return out;
}

/** One colour of one sample, as the pages of the sample room show it. */
export type RoomRow = {
  id: string; /** plan and production are saved under it */ key: string; rowId: string; from: 'ERP' | 'REPORT'; sheetId: string | null; sheetNo: string | null; workOrderNo: string | null; sampleStyleId: string | null; styleKey: string; buyer: string; brand: string; styleNo: string; styleName: string | null; image: string | null; item: string; coll: string | null; kind: string; group: string; round: number; month: string;
  color: string; finish: string | null; merchandiser: string | null; qty: number; now: string[]; dues: Due[]; approval: string; trims: string | null; needKg: number | null; dyedKg: number | null; knitKg: number | null; /** kg that dyeing still has to deliver */ fabricLeft: number | null; /** team of the sub-brand, for the pages of planning */ team?: string; /** tapes and collars, which have no kg */ pieces: string; /** of the body */ fabric: string | null; gsm: number | null; sewn: number; sent: number; sewnOn: string | null;
  received: string | null; dyeEnd: string | null; cutStart: string | null; sewStart: string | null; sewEnd: string | null; expected: string | null; deliveries: [string | null, number][]; delayReason: string | null; note: string | null; remarks: [string, string][]; track: Track; late: boolean; ended: boolean; result: string | null; resultOn: string | null; remakeReason: string | null; comments: string | null; trimsList: string | null; place: string | null; plan: Partial<Record<'CUT' | 'SEW', { day: string; line: string }>>;
};
export type Made = { what: string; key: string; day: string; line: string | null; qty: number };
