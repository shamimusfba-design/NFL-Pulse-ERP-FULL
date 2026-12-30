// Demo mode: sample room, samples before the order, quota, KPI and the work order sheets.
import { fabricLines } from '../../apps/api/src/samples/fabric.rules';
import { CAN_CUT, CAN_SEW } from '../../apps/api/src/samples/room.rules';
import { scheduleLines } from '../../apps/api/src/samples/schedule.rules';
import { DELIVERY } from '../../apps/api/src/work-orders/sheet';
import { addDays, between, daysFrom, EMBROIDERERS, type Fill, isSunday, part, PEOPLE, pick, PRINTERS, round } from './base';
import type { jobsOf } from './merch';

export type Api = (method: string, url: string, body?: unknown) => Promise<any>;
type Job = Awaited<ReturnType<typeof jobsOf>>[number];
const n = (v: unknown) => Number(v) || 0, ymd = (d: any): string => (d ? new Date(d).toISOString().slice(0, 10) : ''), month = (d: string) => d.slice(0, 7);
const months = (from: string, k: number) => { const [y, m] = from.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + k, 1)).toISOString().slice(0, 7); };
const RATE: Record<string, [number, number]> = { SMS: [1.8, 22], SMS_A: [1.8, 18], SMS_B: [3.5, 14], PP: [0.6, 16], OTHERS: [0.6, 14], NCL: [0.6, 10] };

export async function samples(f: Fill, jobs: Job[], first: boolean) {
  await schedule(f, jobs, first); await settings(f, first);
  if (first) await quota(f, jobs);
}

/** Days and stage of a sample that is due on a day: finished before today, in work around it, waiting after it. */
function progress(f: Fill, id: string, due: string, finish: string) {
  const left = daysFrom(f.today, due) + Math.round(between(-4, 3, id, 'speed')), print = /print|aop/i.test(finish), emb = /emb/i.test(finish), at = (k: number) => { const d = addDays(due, k); return d > f.today ? f.today : d; };
  const track: Record<string, string> = {}; let stage = 'Fabric due';
  if (left <= 13) { track.pattern = at(-13); track.comments = at(-12); }
  if (left <= 10) { stage = 'Need cut'; track.fabric = at(-10); track.trims = at(-9); }
  if (left <= 7) { track.cut = at(-7); stage = print || emb ? 'Print / Emb due' : 'Ready for sewing'; }
  if (left <= 6 && print) { track.printOut = at(-6); track.printTo = pick(PRINTERS, id); stage = 'Print / Emb out'; }
  if (left <= 6 && emb) { track.embOut = at(-6); track.embTo = pick(EMBROIDERERS, id); stage = 'Print / Emb out'; }
  if (left <= 4) { if (print) track.printIn = at(-4); if (emb) track.embIn = at(-4); stage = 'Ready for sewing'; }
  if (left <= 2) { track.sewStart = at(-2); stage = 'Sewing running'; }
  if (left <= 0) { stage = 'Sewing ok'; track.finish = at(0); }
  const sent = left <= -2; if (sent) { track.handover = at(2); stage = 'Sewing ok'; }
  return { track, stage, sewn: left <= 0 ? at(-1) : null, sent: sent ? at(left < -6 && part(id, 'late') < 0.18 ? 4 : part(id) < 0.5 ? 0 : 1) : null };
}

async function schedule(f: Fill, jobs: Job[], first: boolean) {
  const own = await f.rows(`select id, "dueOn", "receivedOn", month, stage, finish, qty from "SampleScheduleLine" where "editedAt" is null and "dueOn" is not null and "deliveredQty" < qty and stage not in ('Cancelled', 'In stock', 'Approved', 'Revised')`), change: unknown[][] = [];
  for (const l of own) {
    let due = ymd(l.dueOn); if (l.receivedOn && daysFrom(due, ymd(l.receivedOn)) > 182) due = `${n(due.slice(0, 4)) + 1}${due.slice(4)}`; // a day typed without its year
    const p = progress(f, l.id, due, l.finish || ''); change.push([l.id, due, p.stage, p.track, p.sewn ? l.qty : 0, p.sewn, p.sent ? l.qty : 0, p.sent, p.sent || due >= f.today ? null : pick(['Fabric Delay', 'Print / Emb. Delay', 'Comments Delay', 'Trims Delay'], l.id)]);
  }
  await f.set('SampleScheduleLine', { dueOn: 'date', stage: 'text', track: 'jsonb', sewnQty: 'int', sewnOn: 'date', deliveredQty: 'int', deliveredOn: 'date', delayReason: 'text' }, change);
  await f.rows(`update "SampleScheduleLine" set "sewClose" = "dueOn" - 1, "sewStart" = "dueOn" - 4, "dyeClose" = coalesce(case when "dyeClose" > "receivedOn" then least("dyeClose", "dueOn" - 9) end, "dueOn" - 10) where "editedAt" is null and "dueOn" is not null and id = any($1)`, [change.map((c) => c[0])]);

  // Samples of the orders that the monthly report does not have: PP and size set before the bulk, salesman samples for the season after it.
  const names = new Map((await f.rows('select o.id, u.name from "Order" o join "User" u on u.id = o."merchandiserId"')).map((x) => [x.id, x.name])), from = first ? -95 : -10, rows: any[] = [];
  for (const j of jobs) for (const [type, ahead, share] of [['PP', 45, 0.55], ['Size set', 32, 0.3], ['SMS', 75, 0.3], ['Fit', 85, 0.15]] as const) {
    const due = addDays(j.ship, -ahead), at = daysFrom(f.today, due); if (at < from || at > 26 || part(j.id, type) > share) continue;
    const id = `${j.id}|${type}`, finish = j.print && j.emb ? 'Print + Emb.' : j.print ? 'Print' : j.emb ? 'Emb.' : 'Solid', color = Object.keys(j.colours)[0], p = progress(f, id, due, finish); if (!color) continue;
    const qty = type === 'SMS' ? 12 + Math.floor(part(id, 'q') * 50) : 2 + Math.floor(part(id, 'q') * 8), r = part(id, 'answer'), old = p.sent && daysFrom(p.sent, f.today) > 5;
    rows.push({ category: type === 'SMS' ? 'SMS' : type === 'PP' ? 'PP' : 'OTHERS', buyer: j.buyer, merchandiser: names.get(j.orderId), styleNo: j.style, types: [type], color, qty, receivedOn: addDays(due, -21), dyeClose: addDays(due, -10), sewStart: addDays(due, -4), sewClose: addDays(due, -1), dueOn: due, sewnQty: p.sewn ? qty : 0, sewnOn: p.sewn, deliveredQty: p.sent ? qty : 0, deliveredOn: p.sent, stage: old ? (r < 0.88 ? 'Approved' : 'Revised') : p.stage, coll: String(1 + (Number(j.ship.slice(5, 7)) % 6)), finish, place: 'Sample room', track: p.track, delayReason: (p.sent && p.sent > due) || (!p.sent && at < 0) ? pick(['Fabric Delay', 'Print / Emb. Delay', 'Comments Delay', 'Trims Delay'], id) : null });
  }
  const have = new Set((await f.rows('select "rowKey" k from "SampleScheduleLine"')).map((x) => x.k)), { lines } = scheduleLines(rows, addDays(f.today, 1));
  await f.add('SampleScheduleLine', lines.filter((l: any) => !have.has(l.rowKey)).map((l: any) => ({ ...l, id: f.id('ss'), month: month(ymd(l.dueOn)), updatedById: f.admin.id, updatedByName: f.admin.name })));

  // Knitting and dyeing of the sample fabric, one line per sample.
  await f.rows(`delete from "SampleFabricLine" where id like 'dm\\_%' and "editedAt" is null`);
  const cloth: any[] = [], known = new Set((await f.rows('select "rowKey" k from "SampleFabricLine"')).map((x) => x.k));
  for (const l of await f.rows(`select * from "SampleScheduleLine" where "dueOn" >= $1::date - 95 and stage <> 'Cancelled'`, [f.today])) {
    const due = ymd(l.dueOn), left = daysFrom(f.today, due), kg = round(l.qty * between(0.25, 0.5, l.id) + 6, 1), fabric = pick(['S/J', '1x1 Rib', 'L/Terry', 'Lycra S/J', 'Fleece'], l.styleNo), knit = left < 15 ? 1 : left < 18 ? 0.5 : 0, dyed = left < 11, d = (k: number) => addDays(due, -k);
    cloth.push({ month: l.month, buyer: l.buyer, sampleType: l.types?.[0] || l.category, coll: l.coll, styleNo: l.styleNo, process: 'Solid', colour: l.color, fabric, gsm: fabric === 'Fleece' ? '280' : fabric === 'L/Terry' ? '240' : '160', orderKg: kg, receivedOn: d(21), knitKg: round(kg * 1.05 * knit, 0.5), knitStart: d(19), knitEnd: d(16), ...(knit === 1 ? { challan: `SK-${1000 + Math.floor(part(l.id, 'ch') * 8999)}`, knitClosedOn: d(16) } : {}), dyeStart: d(15), dyeEnd: d(11), ...(dyed ? { batch: `S${2000 + Math.floor(part(l.id, 'bt') * 7999)}`, dyedOn: d(12), deliveredKg: kg, deliveredOn: d(11) } : {}), merchandiser: l.merchandiser });
  }
  await f.add('SampleFabricLine', fabricLines(cloth).lines.map((l, i) => ({ ...l, id: f.id('sf'), month: cloth[i].month })).filter((l) => !known.has(l.rowKey)));
}

async function settings(f: Fill, first: boolean) {
  const put = async (key: string, value: object, more = false) => { const [had] = await f.rows('select value from "FactorySetting" where key = $1', [key]); if (had && !more) return; await f.rows(`insert into "FactorySetting" (key, value, "updatedByName", "updatedAt") values ($1, $2::jsonb, $3, now()) on conflict (key) do update set value = excluded.value, "updatedAt" = now()`, [key, JSON.stringify({ ...value, ...(had?.value || {}) }), f.admin.name]); };
  const made: Record<string, Record<string, [number, number]>> = {}, kpi: Record<string, any> = {}, plan: Record<string, any> = {}, start = addDays(f.today, first ? -200 : -12);
  for (let d = start; d < f.today; d = addDays(d, 1)) if (!isSunday(d)) made[d] = Object.fromEntries(Object.entries(RATE).map(([l, [rate, people]]) => { const hours = Math.round(people * between(0.88, 1, l, d) * 10); return [l, [Math.round(hours * rate * between(0.72, 1.08, d, l)), hours]]; }).reduce((a: [string, [number, number]][], [l, v]: any) => { const k = l === 'PP' || l === 'OTHERS' ? 'ROOM' : l, had = a.find((x) => x[0] === k); if (had) { had[1][0] += v[0]; had[1][1] += v[1]; } else a.push([k, v]); return a; }, []));
  for (let k = -12; k < 3; k++) { const m = months(f.today, k), pcs = Math.round(between(15500, 21000, m)); plan[m] = { pcs: 20000, styles: 420, overtime: 900 }; if (k < 0) { const styles = Math.round(between(330, 440, m, 's')); kpi[m] = { made: pcs, days: 26, delivered: styles, onTime: Math.round(styles * between(0.72, 0.9, m, 'o')), rft: round(between(84, 94, m, 'r'), 0.1), remake: Math.round(between(8, 26, m, 'x')), overtime: Math.round(between(500, 1150, m, 'ot')) }; } }
  // The present month's target follows the pace of its days, so its KPI stays near 100%
  const now = months(f.today, 0), days = Object.entries(made).filter(([d]) => d.startsWith(now)), pcs = days.reduce((a, [, l]) => a + Object.values(l).reduce((b, x) => b + x[0], 0), 0);
  if (days.length) plan[now].pcs = Math.round((pcs / days.length) * 26 * 1.05 / 100) * 100;
  await put('SAMPLE_PRODUCTION', made, true); await put('SAMPLE_KPI', kpi, true); await put('SAMPLE_MONTHS', plan, true);
  await put('SAMPLE_CREW', { people: { [addDays(f.today, -200)]: Object.fromEntries(Object.entries(RATE).map(([l, [, p]]) => [l, p])) }, hours: { [addDays(f.today, -200)]: 10 }, days: {} });
}

async function quota(f: Fill, jobs: Job[]) {
  const avg = new Map<string, number>(); for (const j of jobs) if (month(j.ship) >= months(f.today, -2) && month(j.ship) <= months(f.today, 1)) avg.set(j.buyer, (avg.get(j.buyer) || 0) + j.qty / 4);
  if (!(await f.count('QuotaLine'))) await f.add('QuotaLine', [...avg].map(([name, q], i) => ({ id: f.id('ql'), team: `Team ${1 + (i % 4)}`, leader: PEOPLE[i % 4], name: `${name} Main`, buyers: [name], monthQty: Math.max(5000, round(q * 1.1, 1000)), devQuota: 15 + (i % 3) * 5, smsQuota: 30, otherQuota: 40, position: i + 1 })));
  await f.rows(`update "QuotaLine" set "monthQty" = coalesce("monthQty", $1), "devQuota" = coalesce("devQuota", 15), "smsQuota" = coalesce("smsQuota", 30), "otherQuota" = coalesce("otherQuota", 40)`, [30000]);
  const lines = await f.rows('select id, "monthQty" q from "QuotaLine" where active'), rows: any[] = [];
  for (const l of lines) for (let k = 0; k < 7; k++) { const m = months(f.today, k); rows.push({ id: f.id('qm'), month: m, name: `#${l.id}`, lineId: l.id, projected: round(n(l.q) * between(0.1, 0.3 + k * 0.08, l.id, m), 500) }); }
  await f.add('QuotaMonth', rows); const total = lines.reduce((a, l) => a + n(l.q), 0);
  await f.add('QuotaTarget', Array.from({ length: 7 }, (_, k) => ({ month: months(f.today, k), target: round(total * 1.02, 1000) })));
}

/** Entered through the ERP itself, so numbers, tasks and rules are its own: samples before an order, and the sheets for suppliers. */
export async function papers(f: Fill, jobs: Job[], api: Api) {
  const buyers = await f.rows(`select b.id, b.name, count(o.id) n from "Buyer" b join "Order" o on o."buyerId" = b.id where b.name <> 'Buyer not given' group by b.id order by 3 desc limit 8`), day = (k: number) => addDays(f.today, k); if (!buyers.length) return;
  const colors = [{ color: 'Black', qty: 4 }, { color: 'Navy', qty: 4 }], fabric = [['Body', 'S/J', '2', '2']];
  // The browser may be closed in the middle, so both parts go on from what is there
  const own = await f.count('SampleStyle', `"styleNo" like 'DV-6%'`);
  if (own === await f.count('SampleStyle')) for (let i = own; i < 16; i++) {
    const depth = i % 8, b = buyers[i % buyers.length], post = (id: string, what: string, body: unknown) => api('POST', `/merch/samples/${id}/${what}`, body);
    let d = await api('POST', '/merch/samples', { buyerId: b.id, subBrand: b.name, styleNo: `DV-${6001 + i}`, styleName: pick(['Kids tee', 'Ladies top', 'Mens polo', 'Pyjama set', 'Hoody'], i), season: `SS${n(f.today.slice(2, 4)) + 1}`, rounds: ['Proto', 'SMS'], techPackDate: day(-26 + (i % 5)), requiredDate: day(6 + i) });
    if (depth < 1) continue; await post(d.id, 'design', { date: day(-20), designer: PEOPLE[i % PEOPLE.length] }); if (depth < 2) continue;
    const round_ = async (kind: string, ago: number, tna: boolean, send: boolean) => { d = await post(d.id, 'orders', { kind, colors, fabric, requiredDate: day(5) }); if (!tna) return; await api('POST', `/merch/sample/sheets/${d.sheets.at(-1).id}/tna`, { activities: { Sewing: { s: day(-ago - 2), e: day(-ago) } }, plannedDelivery: day(2), quotaReason: 'Approved with the buyer' }); if (send) await post(d.id, 'send', { date: day(-ago), qty: 4, reference: `AWB-${i + 1}` }); };
    await round_('Proto', 10, depth > 2, depth > 3); if (depth < 5) continue;
    await post(d.id, 'result', { result: 'APPROVED', date: day(-7), comments: 'Fit is good' }); await round_('SMS', 3, depth > 5, depth > 6);
  }
  let there = await f.count('WorkOrderSheet');
  const open = jobs.filter((j) => j.left > 15 && j.left < 80 && Object.keys(j.colours).length), NAME: Record<string, string> = { PRINTING: 'Chest print, water based, 3 colours', EMBROIDERY: 'Chest logo, 6 x 4 cm' };
  const make = async (kind: string, own: Job[], supplier: string, price: number, currency: string, issue: boolean, only?: RegExp) => {
    if (!own.length || there-- > 0) return; const p = await api('GET', `/work-orders/prefill?kind=${kind}&styles=${own.map((j) => j.id).join(',')}`), lines = p.lines.filter((l: any) => !only || only.test(l.item)).slice(0, 30).map((l: any, i: number) => ({ ...l, qty: l.qty || 40 + i * 15, item: l.item || NAME[kind] || '', part: l.part || (NAME[kind] ? 'Front' : ''), count: l.count || (kind === 'YARN_DYEING' ? '30/1 combed' : ''), price })); if (!lines.length) return;
    const { id } = await api('POST', '/work-orders', { kind, supplier, address: 'Industrial Area, Gazipur', contact: pick(PEOPLE, supplier), payment: 'LC', delivery: DELIVERY, currency, per: 'dz', issueDate: day(-3), closeDate: day(12), lines }); if (issue) await api('POST', `/work-orders/${id}/issue`).catch((e) => console.warn(String(e))); // it stays a draft
  };
  const listed = new Set((await f.rows(`select "styleId" id from "TrimsChecklist" where status = 'READY'`)).map((x) => x.id)), ready = open.filter((j) => listed.has(j.id));
  const printed = open.filter((j) => j.print), embroidered = open.filter((j) => j.emb);
  for (let i = 0; i < 4; i++) { await make('TRIMS', ready.slice(i * 3, i * 3 + 2), ['Thread Supplier 1', 'Label Supplier 1', 'Carton Supplier 1', 'Tag Supplier 1'][i], [0.0006, 0.02, 0.6, 0.03][i], 'USD', i < 3, [/thread/i, /label/i, /carton/i, /tag/i][i]); await make('PRINTING', printed.slice(i * 2, i * 2 + 2), PRINTERS[i % PRINTERS.length], 0.95 + i * 0.1, 'USD', i < 3); }
  for (let i = 0; i < 2; i++) { await make('EMBROIDERY', embroidered.slice(i * 2, i * 2 + 2), EMBROIDERERS[i], 1.1, 'USD', true); await make('DYEING', open.slice(14 + i, 15 + i), `Dyeing Unit ${1 + i}`, 135, 'BDT', !i); await make('KNITTING', open.slice(18 + i, 19 + i), `Knitting Unit ${1 + i}`, 18, 'BDT', !i); }
  await make('YARN_DYEING', open.slice(22, 23), 'Yarn Dyeing Unit 1', 1.35, 'USD', true);
}

/** What the sample room cuts and sews today: the samples that are due first. */
export async function dayPlan(f: Fill, api: Api) {
  const { rows } = await api('GET', '/merch/sample-room');
  for (const [work, ready, most] of [['CUT', CAN_CUT, 14], ['SEW', CAN_SEW, 18]] as const) {
    const keys = rows.filter((r: any) => ready.includes(r.now?.[0]) && !r.plan?.[work]).slice(0, most).map((r: any) => r.key);
    if (keys.length) await api('POST', '/merch/sample-room/plan', { work, on: true, day: f.today, keys }).catch((e) => console.warn('Sample day plan', e.message));
  }
}
