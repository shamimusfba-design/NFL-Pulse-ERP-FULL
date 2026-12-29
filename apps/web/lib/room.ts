/** The sample room in the web app: the rows of /merch/sample-room, their filter, and the figures of Daily Work, Target Setting and the dashboard. The words come from apps/api/src/samples/room.rules.ts. */
import { slotOf } from './ta';
import { weekOf } from './week';
import { canPlan, Crew, CutRate, Cutting, cutRateOf, DAY_HOURS, hoursOn, KpiField, KpiMonth, LineDay, LIVE_WORDS, Made, needsEmb, needsPrint, MonthPlan, orderOf, peopleOn, RoomRow, SewLine, targetOf, TRIMS_IN } from '../../api/src/samples/room.rules';

export * from '../../api/src/samples/room.rules';
export type PowerRow = { day: string; line: string; /** man-hours */ overtime: number };
export type RoomData = { today: string; rows: RoomRow[]; made: Made[]; power: PowerRow[]; crew: Crew; cutting: Cutting; lines: SewLine[]; months: Record<string, MonthPlan>; /** the factory's production report, by line and day */ produced: LineDay[]; /** results of a month: typed by hand, and from the KPI report */ kpi: { typed: Record<string, KpiMonth>; file: Record<string, KpiMonth> }; can: { room: boolean; plan: boolean; trims: boolean; print: boolean; emb: boolean; merch: boolean; remark: string[] } };
export type RoomFilter = { q: string; buyer: string; brand: string; merchandiser: string; kind: string; coll: string; word: string; /** a delivery date, or "late" */ day: string; trims: string; approval: string; reason: string; /** month of the expected delivery */ month: string; /** first day of the delivery week */ week: string; /** ten days, as on the Capacity page: 2027-01-3 */ slot: string; team: string; /** due, in, or none: nobody wrote its fabric yet */ fabric: string; /** open, done or all */ show: string };
export const NO_ROOM: RoomFilter = { q: '', buyer: '', brand: '', merchandiser: '', kind: '', coll: '', word: '', day: '', trims: '', approval: '', reason: '', month: '', week: '', slot: '', team: '', fabric: '', show: 'open' };
export const isLive = (r: RoomRow) => !r.ended && LIVE_WORDS.includes(r.now[0]);
export const filteredRoom = (f: RoomFilter) => (Object.keys(f) as (keyof RoomFilter)[]).some((k) => f[k] !== NO_ROOM[k]);
/** A sample made for two types, such as "PP + Photo", belongs to each of them. */
export const kindsOf = (r: Pick<RoomRow, 'kind'>) => r.kind.split('+').map((k) => k.trim()).filter(Boolean).map((k) => (/^col(ou?r)?\.? ?ref/i.test(k) ? 'Colour reference' : k));
const TEST: Record<keyof RoomFilter, (r: RoomRow, v: string) => boolean> = {
  q: (r, v) => { const q = v.trim().toLowerCase(); return [r.styleNo, r.styleName, r.color, r.buyer, r.brand, r.merchandiser, r.workOrderNo, r.sheetNo, r.item].some((x) => x?.toLowerCase().includes(q)); },
  buyer: (r, v) => r.buyer === v, brand: (r, v) => r.brand === v, merchandiser: (r, v) => r.merchandiser === v, kind: (r, v) => kindsOf(r).includes(v), coll: (r, v) => r.coll === v, word: (r, v) => (v === 'Delayed' ? r.late : r.now.includes(v)), day: (r, v) => (v === 'late' ? r.late : (r.expected || 'none') === v),
  trims: (r, v) => (v === 'NONE' ? !r.trims : v === 'OUT' ? !!r.trims && !TRIMS_IN.includes(r.trims) : r.trims === v), approval: (r, v) => r.approval === v, reason: (r, v) => r.delayReason === v, month: (r, v) => monthOf(r) === v, week: (r, v) => weekOf(r.expected) === v, slot: (r, v) => LOAD_KEY.slot(r) === v, team: (r, v) => r.team === v, fabric: (r, v) => fabricOf(r) === v, show: (r, v) => v === 'all' || (v === 'done') === r.ended,
};
/** `without`: a band counts without its own choice, so that its other parts stay. */
export function cutRoom(rows: RoomRow[], f: RoomFilter, without: (keyof RoomFilter)[] = []): RoomRow[] {
  const on = (Object.keys(f) as (keyof RoomFilter)[]).filter((k) => f[k] && !without.includes(k)); return rows.filter((r) => on.every((k) => TEST[k](r, f[k])));
}
/** Earliest delivery first; on the same day PP first, because the file and the bulk wait for it. */
export const byExpected = (a: RoomRow, b: RoomRow) => Number(a.ended) - Number(b.ended) || (a.expected || '9').localeCompare(b.expected || '9') || Number(b.group === 'PP') - Number(a.group === 'PP') || a.styleNo.localeCompare(b.styleNo) || a.color.localeCompare(b.color);
/** `n` counts colours, `ids` the samples. */
export type Band = { id: string; n: number; late: number; pcs: number; ids: Set<string>; lateIds: Set<string> };
const add = (by: Map<string, Band>, id: string, r: RoomRow) => { const b = by.get(id) || { id, n: 0, late: 0, pcs: 0, ids: new Set<string>(), lateIds: new Set<string>() }; b.n += 1; b.ids.add(r.rowId); if (r.late) b.lateIds.add(r.rowId); b.late += Number(r.late); b.pcs += r.qty; by.set(id, b); };
/** Rows on each status, in the order of the work. A row with two ticks counts on both. */
export function stageBand(rows: RoomRow[]): Band[] { const by = new Map<string, Band>(); for (const r of rows) for (const w of r.now) add(by, w, r); return [...by.values()].sort((a, b) => orderOf(a.id) - orderOf(b.id)); }
export function dateBand(rows: RoomRow[]): Band[] { const by = new Map<string, Band>(); for (const r of rows) add(by, r.expected || 'none', r); return [...by.values()].sort((a, b) => (a.id === 'none' ? '9' : a.id).localeCompare(b.id === 'none' ? '9' : b.id)); }
/** Words of several rows on one line, for a folded style. */
export const wordsOf = (rows: RoomRow[]) => [...new Set(rows.flatMap((r) => r.now))].sort((a, b) => orderOf(a) - orderOf(b));
export const toneOf = (word: string): 'balance' | 'done' | 'info' | 'mid' | 'quiet' => (['Returned by Planning', 'Dropped'].includes(word) ? 'balance' : ['Ready for Sewing', 'Sewing Complete', 'Delivery Complete', 'In Stock'].includes(word) ? 'done' : / Due$|^To |^With Planning/.test(word) ? 'mid' : word === 'Cancelled' ? 'quiet' : 'info');
export const lastOut = (r: RoomRow) => r.deliveries.map(([d]) => d).filter((d): d is string => !!d).sort().at(-1) || null;
const sum = <T>(l: T[], g: (x: T) => number) => l.reduce((n, x) => n + g(x), 0), pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);

/** What can be saved for a colour now: only its next steps, so that the buttons of a page never offer what the server refuses. */
export type Act = 'fabric' | 'comments' | 'pattern' | 'cut' | 'printOut' | 'embOut' | 'printIn' | 'embIn' | 'sew' | 'deliver';
export function actsOf(r: RoomRow): Act[] {
  if (r.ended || !isLive(r)) return []; const t = r.track, is = (w: string) => r.now.includes(w), cut = orderOf(r.now[0]) >= orderOf('Cut ok');
  return [...r.dues, ...(is('Need Cut') || is('Cutting Plan') ? ['cut' as const] : []), ...(cut && !r.sewn && needsPrint(r) && !t.printOut && !t.printIn && !is('Print Send') ? ['printOut' as const] : []), ...(cut && !r.sewn && needsEmb(r) && !t.embOut && !t.embIn && !is('Emb Send') ? ['embOut' as const] : []), ...(is('Print Send') ? ['printIn' as const] : []), ...(is('Emb Send') ? ['embIn' as const] : []), ...(is('Ready for Sewing') || is('Sewing Plan') || is('Sewing Running') ? (r.sewn < r.qty ? ['sew' as const] : []) : []), ...(r.sewn > r.sent ? ['deliver' as const] : [])];
}

// ---- day plan
export type Work = 'CUT' | 'SEW';
export const plannable = (r: RoomRow, w: Work) => !r.ended && canPlan(w, r.now[0]);
/** The day a sample is planned for. What was not done on its day stands under today. One that went back, to Fabric Due for example, leaves the plan and its capacity until it is ready again. */
export const planDay = (r: RoomRow, w: Work, today: string) => { const day = plannable(r, w) ? r.plan[w]?.day : undefined; return day && (day < today ? today : day); };
/** Pieces still to cut or to sew. */
export const planPcs = (r: RoomRow, w: Work) => (w === 'SEW' ? r.qty - r.sewn : r.qty);
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
/** Every day from today to the last planned one, at least `least` days, with its styles and pcs. */
export function planDays(rows: RoomRow[], w: Work, today: string, least: number): { day: string; styles: number; pcs: number }[] {
  const by = new Map<string, { day: string; ids: Set<string>; pcs: number }>(), last = rows.map((r) => planDay(r, w, today) || '').sort().at(-1) || '';
  for (let i = 0; i < least || addDays(today, i) <= last; i++) { const day = addDays(today, i); by.set(day, { day, ids: new Set(), pcs: 0 }); }
  for (const r of rows) { const x = by.get(planDay(r, w, today) || ''); if (x) { x.ids.add(r.rowId); x.pcs += planPcs(r, w); } }
  return [...by.values()].map(({ ids, ...x }) => ({ ...x, styles: ids.size }));
}

// ---- targets
export type TargetRow = { line: string; name: string; rate: number; people: number; hours: number; overtime: number; target: number; /** pcs in the sewing plan of the day */ plan: number; prevTarget: number };
const powerOn = (d: Pick<RoomData, 'crew'>, day: string, l: SewLine) => ({ people: peopleOn(d.crew, day)[l.id] || 0, hours: hoursOn(d.crew, day), rate: l.rate });
const targetOn = (d: Pick<RoomData, 'crew' | 'lines'>, day: string) => sum(d.lines, (l) => targetOf(powerOn(d, day, l)));
/** What each sewing line can make on a day, beside what is planned. */
export function targetRows(d: RoomData, day: string): TargetRow[] {
  let prev = addDays(day, -1); for (let i = 0; i < 7 && !targetOn(d, prev); i++) prev = addDays(prev, -1);
  return d.lines.map((l) => { const p = powerOn(d, day, l); return { line: l.id, name: l.name, ...p, overtime: d.power.find((x) => x.day === day && x.line === l.id)?.overtime || 0, target: targetOf(p), plan: sum(d.rows.filter((r) => r.plan.SEW?.line === l.id && planDay(r, 'SEW', d.today) === day), (r) => r.qty - r.sewn), prevTarget: targetOf(powerOn(d, prev, l)) }; });
}

/** `used`: hours the team needs for them; `can`: its working hours of the day. */
export type CutLoad = { team: string; name: string; unit: CutRate['unit']; styles: number; pcs: number; used: number; can: number };
export const isPlanned = (d: Pick<RoomData, 'today'>, r: RoomRow, w: Work, day: string) => planDay(r, w, d.today) === day;
/** Load of each cutting team. Styles and pcs cannot be added up, so each sample counts with the time it takes. */
export function cutLoads(d: Pick<RoomData, 'today' | 'crew' | 'cutting'>, day: string, rows: RoomRow[], rateOf: (r: RoomRow) => string = cutRateOf): CutLoad[] {
  return d.cutting.teams.map((t) => {
    const parts = d.cutting.rates.filter((l) => l.team === t.id).map((l) => { const of = rows.filter((r) => rateOf(r) === l.id), styles = samplesIn(of), pcs = sum(of, (r) => planPcs(r, 'CUT')); return { styles, pcs, used: l.unit === 'styles' ? (styles / l.rate) * DAY_HOURS : pcs / l.rate, unit: l.unit }; });
    return { team: t.id, name: t.name, unit: parts[0].unit, styles: sum(parts, (x) => x.styles), pcs: sum(parts, (x) => x.pcs), used: sum(parts, (x) => x.used), can: hoursOn(d.crew, day) };
  });
}

// ---- dashboard. A sample is one style, type and round; it belongs to the month of its expected delivery date.
export const samplesIn = (rows: RoomRow[]) => new Set(rows.map((r) => r.rowId)).size;
export type Sum = { id: string; name: string; styles: number; pcs: number; outStyles: number; outPcs: number; onTime: number; week: number; more: number; /** past its date and not delivered */ open: number; onTimePct: number | null; remakePcs: number; remakePct: number | null; rft: number | null };
/** Whole samples: delivered when every colour is; the day is that of the last colour. */
const whole = (rows: RoomRow[]) => { const by = new Map<string, RoomRow[]>(); for (const r of rows) by.set(r.rowId, [...(by.get(r.rowId) || []), r]); return [...by.values()].map((l) => ({ l, qty: sum(l, (r) => r.qty), sent: sum(l, (r) => r.sent), round: l[0].round, out: l.every((r) => r.now[0] === 'Delivery Complete') ? l.map(lastOut).filter(Boolean).sort().at(-1) || null : null, expected: l.map((r) => r.expected).filter(Boolean).sort().at(-1) || null, approval: l.some((r) => r.approval === 'Revised') ? 'Revised' : l.map((r) => r.approval).find((a) => / ok$/.test(a)) || '' })); };
export function sumOf(rows: RoomRow[], today: string, id = '', name = ''): Sum {
  const l = whole(rows.filter((r) => !['Cancelled', 'Dropped', 'In Stock'].includes(r.now[0]))), out = l.filter((s) => s.out), days = (s: (typeof l)[number]) => (s.out && s.expected ? Math.round((Date.parse(s.out) - Date.parse(s.expected)) / 864e5) : 0), onTime = out.filter((s) => days(s) <= 0), again = l.filter((s) => s.round > 1), told = l.filter((s) => s.approval), pcs = sum(l, (s) => s.qty), remakePcs = sum(again, (s) => s.qty);
  return { id, name: name || id, styles: l.length, pcs, outStyles: out.length, outPcs: sum(l, (s) => s.sent), onTime: onTime.length, week: out.filter((s) => days(s) > 0 && days(s) <= 7).length, more: out.filter((s) => days(s) > 7).length, open: l.filter((s) => !s.out && s.expected && s.expected < today).length, onTimePct: pct(onTime.length, out.length), remakePcs, remakePct: pct(remakePcs, pcs), rft: pct(told.filter((s) => s.approval !== 'Revised' && s.round === 1).length, told.length) };
}
export const monthOf = (r: RoomRow) => (r.expected || '').slice(0, 7);
export function sumsBy(rows: RoomRow[], key: (r: RoomRow) => string, today: string): Sum[] { const by = new Map<string, RoomRow[]>(); for (const r of rows) by.set(key(r), [...(by.get(key(r)) || []), r]); return [...by].map(([k, l]) => sumOf(l, today, k)).sort((a, b) => b.styles - a.styles || a.id.localeCompare(b.id)); }
/** The days of a month until today. */
const daysOf = (month: string, today: string) => { const out: string[] = []; for (let day = `${month}-01`; day.startsWith(month) && day <= today; day = addDays(day, 1)) out.push(day); return out; };
export type Day = { day: string; target: number; made: number };
const rateOf = (d: RoomData, line: string) => d.lines.find((l) => l.id === (line === 'ROOM' ? 'OTHERS' : line))?.rate || 0;
/** Sewing of a month, day by day. The factory's report wins over the entries of a day, and its people and hours give the target where none was set. The report names no buyer, so this is always the whole room. */
export function sewDays(d: RoomData, month: string): Day[] {
  const by = new Map<string, Day>(), at = (day: string) => { const x = by.get(day) || { day, target: 0, made: 0 }; by.set(day, x); return x; }, told = new Map<string, LineDay[]>();
  for (const day of daysOf(month, d.today)) { const target = targetOn(d, day); if (target) at(day).target = target; } for (const p of d.produced) if (p.day.startsWith(month)) told.set(p.day, [...(told.get(p.day) || []), p]);
  for (const m of d.made) if (m.what === 'SEW' && m.day.startsWith(month) && !told.has(m.day)) at(m.day).made += m.qty;
  for (const [day, l] of told) { const x = at(day); x.made = sum(l, (p) => p.pcs); x.target ||= Math.round(sum(l, (p) => p.manHours * rateOf(d, p.line))); }
  return [...by.values()].sort((a, b) => a.day.localeCompare(b.day));
}
export const monthBefore = (m: string, n = 1) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 1 - n, 1)).toISOString().slice(0, 7);
export type Kpi = Record<KpiField, number | null> & { month: string; target: number | null; madePct: number | null; avg: number | null; onTimePct: number | null; remakePct: number | null };
/** What a month gives without a typed figure. The daily production report wins over the KPI report, the KPI report over the entries of the ERP, because a month may have begun before the ERP was used. */
export function foundKpi(d: RoomData, month: string): Record<KpiField, number | null> {
  const days = sewDays(d, month), s = sumOf(d.rows.filter((r) => monthOf(r) === month), d.today), file = d.kpi.file[month] || {}, some = (n: number) => n || null, daily = d.produced.some((p) => p.day.startsWith(month)), out = s.outStyles > 0;
  const own: Record<KpiField, number | null> = { made: some(sum(days, (x) => x.made)), days: some(days.filter((x) => x.made).length), delivered: some(s.outStyles), onTime: out ? s.onTime : null, rft: s.rft, remake: out ? s.remakePcs : null, overtime: some(sum(d.power.filter((p) => p.day.startsWith(month)), (p) => p.overtime)) };
  return daily ? { ...own, ...file, made: own.made, days: own.days } : { ...own, ...file };
}
/** The figures with their percentages. */
export function kpiWith(month: string, target: number | null, k: Record<KpiField, number | null>): Kpi {
  const rate = (a: number | null, b: number | null) => (a !== null && b ? Math.round((a / b) * 1000) / 10 : null);
  return { month, target, ...k, madePct: rate(k.made, target), avg: k.made && k.days ? Math.round(k.made / k.days) : null, onTimePct: k.onTime !== null && k.onTime <= (k.delivered || 0) ? rate(k.onTime, k.delivered) : null, remakePct: rate(k.remake, k.made) };
}
/** A figure typed by hand wins over everything. */
export const kpiOf = (d: RoomData, month: string): Kpi => kpiWith(month, d.months[month]?.pcs || null, { ...foundKpi(d, month), ...d.kpi.typed[month] });
/** Production against the target of the last twelve months that have any. */
export const sewMonths = (d: RoomData, until: string) => Array.from({ length: 12 }, (_, i) => monthBefore(until, 11 - i)).map((month) => ({ month, target: d.months[month]?.pcs || 0, made: kpiOf(d, month).made || 0 })).filter((x) => x.made || x.target);
/** Pieces left of the month's target, and the days left for them: today and later, Sundays closed. */
export function toGo(days: Day[], target: number, month: string, today: string): { pcs: number; days: number } | null {
  if (!target) return null; let n = 0; for (let x = today; x.startsWith(month); x = addDays(x, 1)) n += Number(new Date(x).getUTCDay() !== 0 && !(x === today && days.some((d) => d.day === x && d.made)));
  return { pcs: Math.max(0, target - sum(days, (d) => d.made)), days: n };
}
/** Running samples of each buyer or merchandiser: a sample is late when one of its colours is. */
export function runningBy(rows: RoomRow[], key: (r: RoomRow) => string): { id: string; n: number; late: number; pcs: number }[] {
  const by = new Map<string, RoomRow[]>(); for (const r of rows) by.set(key(r), [...(by.get(key(r)) || []), r]);
  return [...by].map(([id, l]) => ({ id, n: samplesIn(l), late: samplesIn(l.filter((r) => r.late)), pcs: sum(l, (r) => r.qty - r.sent) })).sort((a, b) => b.n - a.n || a.id.localeCompare(b.id));
}
export type LineRate = { id: string; name: string; rate: number; /** pcs per person per hour; null without manpower */ real: number | null };
/** Total pcs over total man-hours, never an average of averages. Only the days that have manpower count. */
export function lineRates(d: RoomData, month: string): LineRate[] {
  const told = d.produced.filter((p) => p.day.startsWith(month) && p.manHours > 0), names: Record<string, string> = { ROOM: 'PP and others' };
  if (told.length) return [...new Set(told.map((p) => p.line))].map((id) => { const l = told.filter((p) => p.line === id); return { id, name: names[id] || d.lines.find((x) => x.id === id)?.name || id, rate: rateOf(d, id), real: Math.round((sum(l, (p) => p.pcs) / sum(l, (p) => p.manHours)) * 100) / 100 }; });
  return d.lines.map((l) => { const days = new Set(daysOf(month, d.today).filter((day) => targetOf(powerOn(d, day, l)) > 0)), hours = sum([...days], (day) => { const p = powerOn(d, day, l); return p.people * p.hours; }), pcs = sum(d.made.filter((m) => m.what === 'SEW' && m.line === l.id && days.has(m.day)), (m) => m.qty); return { id: l.id, name: l.name, rate: l.rate, real: hours ? Math.round((pcs / hours) * 100) / 100 : null }; });
}

// ---- load of the sample room, for Central Planning
export type LoadBy = 'kind' | 'day' | 'week' | 'slot' | 'month' | 'buyer' | 'merchandiser' | 'team';
export const LOAD_KEY: Record<LoadBy, (r: RoomRow) => string> = { kind: (r) => r.kind, day: (r) => r.expected || 'none', week: (r) => weekOf(r.expected), slot: (r) => (r.expected ? slotOf(r.expected) : 'none'), month: (r) => monthOf(r) || 'none', buyer: (r) => r.buyer, merchandiser: (r) => r.merchandiser || '', team: (r) => r.team || '' };
/** Where the fabric of a colour is: still to come, delivered, or not written by anybody. */
export const fabricOf = (r: RoomRow): 'due' | 'in' | 'none' => (r.needKg === null && !r.pieces ? 'none' : r.fabricLeft ? 'due' : 'in');
export type Load = { samples: number; styles: number; pcs: number; left: number; late: number; needKg: number; knitKg: number; inKg: number; leftKg: number; /** samples without any fabric entry */ noFabric: number; trimsIn: number; trimsOut: number; noTrims: number };
/** Running samples with their pcs, fabric and trims. The same cloth of two sample types of a style is one line of the fabric report and counts once. */
export function loadOf(rows: RoomRow[]): Load {
  const live = rows.filter(isLive), told = live.filter((r) => fabricOf(r) !== 'none'), cloth = [...new Map(told.map((r) => [[r.styleKey, ['SMS', 'PP'].includes(r.group) ? r.group : '', r.round, r.color.trim().toUpperCase()].join('|'), r])).values()], n = samplesIn(live), count = (f: (r: RoomRow) => boolean) => samplesIn(live.filter(f));
  return { samples: n, styles: new Set(live.map((r) => r.styleKey)).size, pcs: sum(live, (r) => r.qty), left: sum(live, (r) => Math.max(0, r.qty - r.sent)), late: count((r) => r.late), needKg: sum(cloth, (r) => r.needKg || 0), knitKg: sum(cloth, (r) => r.knitKg || 0), inKg: sum(cloth, (r) => r.dyedKg || 0), leftKg: sum(cloth, (r) => r.fabricLeft || 0), noFabric: n - samplesIn(told), trimsIn: count((r) => TRIMS_IN.includes(r.trims || '')), trimsOut: count((r) => !!r.trims && !TRIMS_IN.includes(r.trims)), noTrims: count((r) => !r.trims) };
}
export type LoadLine = Load & { id: string; rows: RoomRow[]; /** delivered samples behind the on time % */ out: number; onTimePct: number | null; rft: number | null };
const TIMES: LoadBy[] = ['day', 'week', 'slot', 'month'];
/** One line per type, date, person and so on. Dates stand in their order and only while something runs; names stay for their on time % and RFT %. */
export function loadsBy(rows: RoomRow[], by: LoadBy, today: string): LoadLine[] {
  const m = new Map<string, RoomRow[]>(), key = LOAD_KEY[by], time = TIMES.includes(by); for (const r of rows) for (const k of by === 'kind' ? kindsOf(r) : [key(r)]) m.set(k, [...(m.get(k) || []), r]);
  return [...m].map(([id, l]) => { const s = sumOf(l, today); return { id, rows: l, ...loadOf(l), out: s.outStyles, onTimePct: s.onTimePct, rft: s.rft }; }).filter((x) => x.samples || (!time && (x.onTimePct !== null || x.rft !== null))).sort((a, b) => (time ? (a.id === 'none' ? '9' : a.id).localeCompare(b.id === 'none' ? '9' : b.id) : b.samples - a.samples || a.id.localeCompare(b.id)));
}
/** Months that have production or results, the newest first. The report of a month comes late: until the current month stands in it, the last month of the report is shown first. */
export function resultMonths(d: RoomData): { months: string[]; first: string } {
  const now = d.today.slice(0, 7), told = [...new Set(d.produced.map((p) => p.day.slice(0, 7)))].sort();
  return { months: [...new Set([now, ...told, ...Object.keys(d.kpi.typed), ...Object.keys(d.kpi.file), ...d.made.filter((m) => m.what === 'SEW').map((m) => m.day.slice(0, 7))])].filter((m) => m <= now).sort().reverse(), first: told.at(-1) || now };
}
/** Only a choice of buyer, person, type and so on cuts the results of a month; the report names none of them. */
export const isWhole = (f: RoomFilter) => !(['q', 'buyer', 'brand', 'kind', 'merchandiser', 'team'] as const).some((k) => f[k]);
/** On time, RFT and remake of a month: of the whole room from the KPI, of a choice from its own samples. */
export function resultsOf(d: RoomData, rows: RoomRow[], whole: boolean, month: string): { onTimePct: number | null; onTime: number | null; delivered: number | null; rft: number | null; remakePct: number | null; remake: number | null } {
  if (whole) return kpiOf(d, month); const s = sumOf(rows.filter((r) => monthOf(r) === month), d.today); return { onTimePct: s.onTimePct, onTime: s.onTime, delivered: s.outStyles, rft: s.rft, remakePct: s.remakePct, remake: s.remakePcs };
}
