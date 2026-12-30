// Demo mode: yarn, knitting, dyeing and the two fabric stores. What one section gives out is what the next one gets.
import { jobKey } from '../../apps/api/src/management/management.rules';
import { countOf } from '../../apps/api/src/yarn-knit/yk.rules';
import { addDays, between, daysFrom, type Fill, isSunday, part, PEOPLE, pick, round } from './base';

const DEFECTS = ['No defect', 'No defect', 'Hole', 'Needle line', 'Oil spot', 'Drop stitch', 'Thick & thin / slub', 'Barre / patta'];
const LATE = ['Yarn not received', 'Machine breakdown', 'Program received late', 'Yarn quality problem', 'Sample not approved'];
const n = (v: unknown) => Number(v) || 0, ymd = (d: any): string => (d ? new Date(d).toISOString().slice(0, 10) : ''), sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
const no = (prefix: string, day: string, i: number) => `${prefix}-${day.slice(2, 4)}${day.slice(5, 7)}-${String(i).padStart(4, '0')}`;

type Knit = { id: string; job: string; buyer: string; colour: string; count: string | null; own: boolean; factory: string; machine: string | null; order: number; left: number; close: string; wait: number; issued: boolean };

/** The records of one desk: read once, changed in memory, written once. */
class Slices {
  constructor(private f: Fill, private table: 'StoreSlice' | 'DyeingStateSlice', private data: Record<string, any>) {}
  static async of(f: Fill, table: 'StoreSlice' | 'DyeingStateSlice', desk?: string) { return new Slices(f, table, Object.fromEntries((await f.rows(`select slice, data from "${table}" ${desk ? 'where desk = $1' : ''}`, desk ? [desk] : [])).map((r) => [r.slice, r.data]))); }
  get<T>(slice: string, empty: T): T { return (this.data[slice] ??= empty); }
  async save(slices: string[], desk?: string) {
    for (const s of slices) await this.f.rows(`insert into "${this.table}" (${desk ? 'desk, ' : ''}slice, data, version, "updatedById", "updatedAt") values (${desk ? `'${desk}', ` : ''}$1, $2::jsonb, 1, $3, now()) on conflict (${desk ? 'desk, ' : ''}slice) do update set data = excluded.data, version = "${this.table}".version + 1, "updatedAt" = now()`, [s, JSON.stringify(this.data[s]), this.f.admin.id]);
  }
}

export async function fabric(f: Fill, from: string, first: boolean) {
  const greige = await Slices.of(f, 'StoreSlice', 'GREIGE');
  await knitting(f, from, first, greige);
  await dyeing(f, from, first, greige);
  await greige.save(['kdel', 'kseq', 'req', 'rseq', 'giss', 'gseq'], 'GREIGE');
}

async function knitting(f: Fill, from: string, first: boolean, store: Slices) {
  const by = f.admin.id, codes = (await f.rows('select code from "YarnCount"')).map((c) => c.code);
  const machines = (await f.rows('select id, "capKgDay" cap from "KnitMachine" where active order by id')).map((m) => ({ id: m.id as string, cap: n(m.cap) }));
  const lines: Knit[] = (await f.rows(`select l.*, coalesce(p.kg, 0) made, coalesce(p.wait, 0) wait, o.factory outside, q."machineId" machine, exists (select 1 from "YarnIssue" i where i."knitLineId" = l.id) issued
    from "KnitLine" l left join (select "knitLineId" id, sum("knittedKg") kg, sum("knittedKg" - "deliveredKg" - "rejectedKg") wait from "KnitProduction" group by 1) p on p.id = l.id left join "KnitOutsideAllocation" o on o."knitLineId" = l.id left join "KnitQueueItem" q on q."knitLineId" = l.id order by q.position nulls last, l."taClose" nulls last, l.id`)).map((l) => {
    const order = n(l.finalKg) || n(l.orderKg);
    return { id: l.id, job: l.jobCode, buyer: l.buyer, colour: l.colour, count: countOf(codes, l.countType, l.yarnCount), own: l.mode === 'IN_HOUSE', factory: l.outside || '', machine: l.machine, order, left: order - n(l.openingKnitKg) - n(l.made), close: ymd(l.taClose), wait: n(l.wait) > 1 && order - n(l.openingKnitKg) - n(l.made) > 1 ? n(l.wait) : 0, issued: l.issued };
  });
  const names = new Map<string, string>(), mills = (await f.rows(`select data->>'kc' kc, count(*) n from "StoreLine" where desk = 'GREIGE' and not coalesce(data->>'kc', '') = any($1) group by 1 having count(*) > 20 order by 2 desc`, [['', 'NFL', 'Stock', 'P.Due', 'Cancel']])).map((x) => x.kc as string);
  for (const x of await f.rows(`select id, trim(substring(remarks from 'Factory: ([^·]*)')) f from "KnitLine" where mode = 'OUTSOURCE'`)) if (x.f && x.f !== 'Cancel') names.set(x.id, x.f);
  const outside = lines.filter((l) => !l.own && l.left > 1);
  for (const l of outside) l.factory ||= names.get(l.id) || (mills.length ? pick(mills, l.job) : 'Knitting Unit 1');
  await f.add('KnitOutsideAllocation', outside.map((l, i) => { const end = l.close || addDays(f.today, 20); return { knitLineId: l.id, factory: l.factory, programNo: `KP-${3001 + i}`, startDate: addDays(end, -14), endDate: end, allocatedById: by }; }));
  await f.add('KnitFactoryBooking', [...new Set(outside.map((l) => l.factory))].map((factory) => ({ factory, tonsPerDay: round(between(0.6, 2.4, factory), 0.1) })));

  const made: any[] = [], inspected: any[] = [], start = new Map<string, string>(), deliver = new Map<string, number>(); let inspNo = await f.count('KnitInspection');
  const knit = (l: Knit, d: string, kg: number, machineId: string | null) => {
    const out = Math.round(l.wait), bad = part(l.id, d, 'bad') < 0.12 ? round(kg * between(0.004, 0.02, l.id, d), 0.5) : 0;
    l.left -= kg; l.wait = kg - bad; if (l.left <= 1 && d < f.today) { l.wait = 0; }
    const half = first && d === from && l.wait ? Math.round(kg / 2) : 0, given = half || (l.wait ? out : out + Math.round(kg - bad)); l.wait -= half;
    const id = f.id('kp'); made.push({ id, knitLineId: l.id, date: d, machineId, source: 'EXECUTION', knittedKg: kg, deliveredKg: given, rejectedKg: bad, createdById: by });
    if (!start.has(l.id)) start.set(l.id, d);
    if (part(l.id, d, 'insp') < 0.4) { const defect = pick(DEFECTS, l.id, d), some = defect !== 'No defect', q = Math.round(kg * between(0.3, 0.8, d, l.id)); if (q > 4) inspected.push({ id: f.id('ki'), inspNo: `KI-${String(++inspNo).padStart(4, '0')}`, knitLineId: l.id, date: d, machine: machineId || l.factory, rolls: Math.max(1, Math.round(q / 22)), inspectedKg: q, defect, defectKg: some ? round(q * between(0.01, 0.06, l.id, d, 'k'), 0.5) : 0, rejectedKg: Math.min(bad, q), decision: some && part(d, l.id, 'hold') < 0.08 ? 'HOLD' : 'PASS', createdById: by }); }
    deliver.set(id, given); return { id, given };
  };
  /** Last month's knitting: the report has only the total of a line, so the total gets its days. */
  if (first) {
    const old = lines.filter((l) => l.close >= addDays(from, -30)), was = new Map((await f.rows('select id, "openingKnitKg" kg from "KnitLine" where "openingKnitKg" > 0')).map((x) => [x.id, n(x.kg)])), began: string[] = [];
    for (const own of [true, false]) {
      const list = old.filter((l) => l.own === own && was.has(l.id)), day = sum(list.map((l) => was.get(l.id)!)) / 30, rows = own ? machines : [{ id: null, cap: 1500 }]; let at = 0, left = list[0] ? was.get(list[0].id)! : 0, turn = 0;
      for (let d = 0; d < 30; d++) {
        let room = d === 29 ? Infinity : day * between(0.85, 1.15, d, own);
        while (room > 1 && list[at]) {
          const l = list[at], m = rows[turn++ % rows.length], kg = Math.min(left, Math.ceil(room), m.cap), keep = l.left; if (left === was.get(l.id)) began.push(l.id);
          knit(l, addDays(from, d - 30), kg, m.id); made[made.length - 1].deliveredKg = round(kg - made[made.length - 1].rejectedKg, 0.01); l.left = keep; l.wait = 0; left = round(left - kg, 0.01); room -= kg;
          if (left <= 0) left = list[++at] ? was.get(list[at].id)! : 0;
        }
      }
    }
    await f.set('KnitLine', { openingKnitKg: 'numeric' }, began.map((id) => [id, 0]));
  }

  const kdel = store.get<any[]>('kdel', []), at = new Map((await f.rows(`select "sourceRow" i, data->>'j' j, data->>'c' c from "StoreLine" where desk = 'GREIGE' and kind = 'G'`)).map((x) => [x.i, `${x.j}|${x.c}`]));
  let ch = Number(store.get('kseq', 0));
  // Positions of the greige lines: the knitting report opened both lists in the same order.
  const row = (l: Knit) => { const i = Number(/^ff_k(\d+)$/.exec(l.id)?.[1]) - 1; return at.get(i) === `${l.job}|${l.colour}` ? i : null; };
  const challan = (l: Knit, d: string, p: { id: string; given: number }) => {
    const i = row(l); if (!(p.given > 0) || i === null) return;
    const src = l.own ? 'NFL' : l.factory, kg = round(p.given * between(0.99, 1, p.id), 0.5), st = d >= f.today ? 'Pending' : !l.own && d >= addDays(f.today, -1) ? 'QC pending' : 'Accepted';
    kdel.push({ id: `p${p.id}`, i, ch: `KD-${String(++ch).padStart(4, '0')}`, src, kg: p.given, rolls: Math.max(1, Math.round(p.given / 22)), d, by: 'Knitting', st, ...(st === 'Pending' ? {} : { acc: { kg, d, by: pick(PEOPLE, d) } }), ...(st === 'Accepted' && !l.own ? { qc: { res: 'Pass', d, by: pick(PEOPLE, l.id), pts: Math.round(between(6, 18, l.id, d)) } } : {}) });
  };
  const queue = new Map(machines.map((m) => [m.id, lines.filter((l) => l.machine === m.id && l.left > 1)])), taken = new Set([...queue.values()].flat().map((l) => l.id));
  const waiting = lines.filter((l) => l.own && l.left > 1 && !taken.has(l.id)); let next = 0;
  for (let d = from; d <= f.today; d = addDays(d, 1)) {
    for (const m of machines) {
      let room = m.cap * between(0.7, 0.96, m.id, d); const list = queue.get(m.id)!;
      if (part(m.id, d, 'stop') < 0.04) continue;
      for (let turn = 0; turn < 3 && room > 20; turn++) { if (!list[0]) { const l = waiting[next++]; if (!l) break; list.push(l); } const l = list[0], kg = Math.round(Math.min(l.left, room)); if (kg > 0) challan(l, d, knit(l, d, kg, m.id)); room -= kg; if (l.left <= 1) list.shift(); }
    }
    let room = 6000 * between(0.7, 1.15, d, 'out');
    for (const l of outside) { if (room < 100) break; if (l.left <= 1 || (l.close && addDays(l.close, -14) > d) || part(l.id, d) < 0.45) continue; const kg = Math.round(Math.min(l.left, room, 500 + part(l.id) * 700)); if (kg > 0) challan(l, d, knit(l, d, kg, null)); room -= kg; }
  }
  store.get('kseq', 0); (store as any).data.kseq = ch;
  await f.add('KnitProduction', made); await f.add('KnitInspection', inspected);
  for (const list of queue.values()) while (list.length < 4 && next < waiting.length) list.push(waiting[next++]);
  await f.rows('delete from "KnitQueueItem"');
  await f.add('KnitQueueItem', [...queue].flatMap(([machineId, l]) => l.map((x, position) => ({ knitLineId: x.id, machineId, position }))));
  await f.add('KnitRemark', lines.filter((l) => l.left > 1 && l.close && l.close < f.today).map((l) => ({ id: `dm_kr_${l.id}`, knitLineId: l.id, date: f.today, dept: 'Knitting', type: 'DELAY_REASON', reason: pick(LATE, l.id, 'late'), createdById: by })));
  await yarn(f, from, first, lines, start, codes);
}

async function yarn(f: Fill, from: string, first: boolean, lines: Knit[], start: Map<string, string>, codes: string[]) {
  const by = f.admin.id, history = addDays(from, -30), since = first ? history : from;
  const lots = (await f.rows(`select l.id, l."countCode" code, l.supplier, coalesce(sum(y.kg), 0) kg from "YarnLot" l left join "YarnLedger" y on y."lotId" = l.id where l."countCode" is not null and l."qcStatus" = 'PASSED' group by l.id order by l."receivedAt" nulls last, l.id`)).map((l) => ({ id: l.id as string, code: l.code as string, supplier: l.supplier as string, kg: n(l.kg), day: '' }));
  const spinners = [...new Set(lots.map((l) => l.supplier).filter(Boolean))].slice(0, 12); if (!spinners.length) spinners.push('Spinning Mill 1', 'Spinning Mill 2');
  const ledger: any[] = [], newLots: any[] = [], receipts: any[] = [], reqs: any[] = [], pos: any[] = [], got: [string, number][] = [];
  let grn = await f.count('YarnReceipt'), reqNo = await f.count('YarnRequisition'), issueNo = await f.count('YarnIssue');
  const receive = (p: { id: string; code: string; supplier: string }, d: string, kg: number) => {
    const id = f.id('yr'), lot = f.id('yl'), hold = daysFrom(d, f.today) < 2 && part(id, 'qc') < 0.3; grn++;
    newLots.push({ id: lot, yarnDesc: `${p.code} combed`, countCode: p.code, supplier: p.supplier, lotNo: `L${10000 + Math.floor(part(id) * 89999)}`, lpNo: `${600 + grn}/26`, receivedAt: d, location: `Y-${1 + Math.floor(part(id, 'y') * 9)}`, qcStatus: hold ? 'PENDING' : 'PASSED' });
    receipts.push({ id, grnNo: no('GRN', d, grn), date: d, purchaseLineId: p.id, lotId: lot, kg, bags: Math.ceil(kg / 50), cones: Math.ceil(kg / 2), invoiceNo: `INV-${4000 + grn}`, challanNo: `YC-${7000 + grn}`, qcStatus: hold ? 'PENDING' : 'PASSED', createdById: by });
    ledger.push({ id: f.id('yg'), lotId: lot, kind: 'RECEIPT', kg, date: d, refType: 'YARN_RECEIPT', refId: id, createdById: by });
    if (!hold) lots.push({ id: lot, code: p.code, supplier: p.supplier, kg, day: d });
  };
  if (first) {
    // Every order has its own requisition. Orders that ship later are asked for week by week.
    const jobs = new Map<string, any>(), need = new Map<string, Map<string, number>>(), open = new Map<string, number>();
    for (const s of await f.rows(`select o."jobNo" job, b.name buyer, s."styleNo" style, s.quantity qty, min(coalesce(p.ccd, p."shipmentDate")) ship from "Style" s join "Order" o on o.id = s."orderId" join "Buyer" b on b.id = o."buyerId" left join "PurchaseOrder" p on p."styleId" = s.id group by s.id, o.id, b.id order by s.id`)) if (!jobs.has(jobKey(s.job))) jobs.set(jobKey(s.job), { ...s, ship: ymd(s.ship) });
    for (const l of lines) { if (!l.count) continue; const k = jobKey(l.job), m = need.get(k) || new Map(); m.set(l.count, (m.get(l.count) || 0) + l.order); need.set(k, m); open.set(k, (open.get(k) || 0) + Math.max(0, l.left)); }
    for (const [k, j] of jobs) if (!need.has(k) && j.ship && j.ship <= addDays(f.today, 100) && j.ship > f.today && part(k, 'ask') < 0.8) need.set(k, new Map([[pick(codes.filter((c) => /^(26|28|30|34)\/1 (BCI|ORG) C$/.test(c)).concat(codes[0]), k), round(j.qty * between(0.18, 0.32, k), 10)]]));
    for (const [k, counts] of need) {
      const j = jobs.get(k); if (!j) continue;
      const left = open.get(k), done = left !== undefined && left <= 1, asked = addDays(j.ship || f.today, -Math.round(between(80, 95, k))), kgs = [...counts].map(([countCode, kg]) => ({ countCode, kg: round(kg * 1.03, 5) })).filter((x) => x.kg > 0), id = f.id('yq'), supplier = pick(spinners, k); if (!kgs.length) continue;
      const created = asked < f.today ? asked : addDays(f.today, -Math.floor(part(k, 'c') * 9)), bought = done || left !== undefined || part(k, 'po') < 0.6;
      reqs.push({ id, reqNo: no('YR', created, ++reqNo), type: 'BULK', source: 'MERCHANDISER', basis: 'CONFIRMED', jobNo: j.job, styleNo: j.style, buyerName: j.buyer, lines: kgs, totalKg: sum(kgs.map((x) => x.kg)), status: 'WITH_PURCHASE', requiredDate: addDays(created, 25), createdById: by, createdAt: created });
      if (!bought) continue;
      const eta = addDays(created, Math.round(between(18, 30, k, 'eta'))), lc = part(k, 'lc') < 0.85;
      for (const x of kgs) {
        const p = f.id('yp'), part1 = done ? 1 : left !== undefined ? pick([1, 1, 0.6], p) : eta < f.today ? pick([1, 0.5, 0], p) : 0; let kg = round(x.kg * part1, 5);
        pos.push({ id: p, poNo: `YP-${5000 + reqNo}`, requisitionId: id, countCode: x.countCode, supplier, piNo: `PI-${6000 + reqNo}`, ...(lc ? { lcNo: `LC-${8000 + reqNo}`, lcDate: addDays(created, 6) } : {}), eta, orderedKg: x.kg, receivedKg: kg, status: kg >= x.kg ? 'RECEIVED' : kg ? 'PARTLY_RECEIVED' : lc ? 'LC_OPENED' : 'ORDERED', createdById: by, createdAt: addDays(created, 3) });
        // shortcut: only the last 30 days have their receipts one by one, older yarn is in the opening stock.
        if (kg && !done) receive({ id: p, code: x.countCode, supplier }, eta >= history && eta <= f.today ? eta : addDays(history, Math.floor(part(p, 'd') * 28)), kg);
      }
    }
    // Yarn that is under its minimum stock is bought without an order.
    const stock = new Map<string, number>(); for (const l of lots) stock.set(l.code, (stock.get(l.code) || 0) + l.kg);
    for (const [i, c] of (await f.rows('select code, "moqKg" moq from "YarnCount"')).entries()) if (n(c.moq) > (stock.get(c.code) || 0)) pos.push({ id: f.id('yp'), poNo: `YM-${601 + i}`, countCode: c.code, supplier: pick(spinners, c.code), piNo: `PI-M${601 + i}`, eta: addDays(f.today, Math.round(between(4, 30, c.code))), orderedKg: round(n(c.moq) - (stock.get(c.code) || 0) + 500, 100), receivedKg: 0, status: 'ORDERED', createdById: by, createdAt: addDays(f.today, -12) });
  } else {
    for (const p of await f.rows(`select id, "countCode" code, supplier, "orderedKg" o, "receivedKg" r, eta from "YarnPurchaseLine" where id like 'dm%' and eta <= $1 and "receivedKg" < "orderedKg" - 1`, [f.today])) { const kg = round(n(p.o) - n(p.r), 1), eta = ymd(p.eta); receive(p, eta >= from ? eta : from, kg); got.push([p.id, n(p.o)]); }
  }
  const issues: any[] = [], returns: any[] = [], byCode = new Map<string, typeof lots>(); for (const l of lots) push(byCode, l.code, l);
  for (const l of lines) {
    const d = start.get(l.id); if (!d || l.issued || !l.count || d < since) continue;
    let kg = Math.round(l.order * 1.01);
    for (const lot of byCode.get(l.count) || []) {
      if (kg < 1) break; const q = Math.floor(Math.min(kg, lot.kg)); if (q < 1 || lot.day > d) continue;
      const id = f.id('yi'); lot.kg -= q; kg -= q; issueNo++;
      issues.push({ id, issueNo: no('YI', d, issueNo), date: d, lotId: lot.id, knitLineId: l.id, jobCode: l.job, colour: l.colour, party: l.own ? 'NFL' : l.factory || 'Subcontract', programNo: `KP-${2000 + issueNo}`, kg: q, bags: Math.ceil(q / 50), cones: Math.ceil(q / 2), challanNo: `YD-${2000 + issueNo}`, createdById: by });
      ledger.push({ id: f.id('yg'), lotId: lot.id, kind: 'ISSUE', kg: -q, date: d, refType: 'YARN_ISSUE', refId: id, createdById: by });
      if (l.left <= 1 && q > 200 && part(id, 'back') < 0.12) { const r = f.id('yb'), back = round(q * 0.01, 1), on = addDays(d, 4) > f.today ? f.today : addDays(d, 4); returns.push({ id: r, returnNo: no('YB', on, returns.length + 1 + issueNo), date: on, lotId: lot.id, party: l.own ? 'NFL' : l.factory || 'Subcontract', jobCode: l.job, knitLineId: l.id, kg: back, reason: 'Left after knitting', createdById: by }); ledger.push({ id: f.id('yg'), lotId: lot.id, kind: 'RETURN', kg: back, date: on, refType: 'YARN_RETURN', refId: r, createdById: by }); }
    }
  }
  await f.add('YarnLot', newLots); await f.add('YarnRequisition', reqs); await f.add('YarnPurchaseLine', pos); await f.set('YarnPurchaseLine', { receivedKg: 'numeric', status: 'text' }, got.map(([id, kg]) => [id, kg, 'RECEIVED']));
  await f.add('YarnReceipt', receipts); await f.add('YarnIssue', issues); await f.add('YarnReturn', returns); await f.add('YarnLedger', ledger);
}

const DYERS = ['MC-04', 'MC-05', 'MC-06', 'MC-07', 'MC-08', 'MC-10', 'MC-03', 'MC-11', 'MC-09', 'SM-08'], CAP: Record<string, number> = { 'MC-03': 175, 'MC-04': 525, 'MC-05': 700, 'MC-06': 1050, 'MC-07': 1400, 'MC-08': 1200, 'MC-09': 75, 'MC-10': 450, 'MC-11': 150, 'SM-08': 50 };
const TESTS = { t: { Shrinkage: 'Pass', GSM: 'Pass', 'Wash fastness': 'Pass', 'Rubbing fastness': 'Pass', 'Perspiration fastness': 'Pass', pH: 'Pass', 'Yarn composition': 'Pass' }, v: { Shrinkage: { got: 'L -4%, W -3%', need: '±5%' }, 'Wash fastness': { got: '4-5', need: '4' }, 'Rubbing fastness': { got: '4', need: '4' }, 'Perspiration fastness': { got: '4', need: '3-4' }, pH: { got: '6.4', need: '4.0-7.5' } } };
type Dye = { id: string; x: any; need: number; dyed: number; gone: number; sent: number; sentOn: string; own: boolean; g: number | null; f: number | null; days: { d: string; q: number; b: string }[] };

async function dyeing(f: Fill, from: string, first: boolean, store: Slices) {
  const desk = await Slices.of(f, 'DyeingStateSlice'), fin = await Slices.of(f, 'StoreSlice', 'FINISHED');
  const ent = desk.get<Record<string, any[]>>('ent', {}), tests = desk.get<Record<string, any>>('tests', {}), fqc = desk.get<Record<string, any>>('fqc', {}), rft = desk.get<any[]>('rft', []), dips = desk.get<Record<string, any>>('labdip', {});
  const kdel = store.get<any[]>('kdel', []), req = store.get<any[]>('req', []), giss = store.get<any[]>('giss', []), ddel = fin.get<any[]>('ddel', []), cut = fin.get<any[]>('cut', []); let gseq = Number(store.get('gseq', 0)), dseq = Number(fin.get('dseq', 0)), cseq = Number(fin.get('cseq', 0));
  const G = (await f.rows(`select data from "StoreLine" where desk = 'GREIGE' and kind = 'G' order by "sourceRow"`)).map((r) => r.data), F = (await f.rows(`select data from "StoreLine" where desk = 'FINISHED' and kind = 'F' order by "sourceRow"`)).map((r) => r.data);
  const key = (x: any, fab: unknown) => [x.j, x.c, fab].map((v) => String(v ?? '').trim().toLowerCase()).join('|'), gAt = new Map<string, number[]>(); G.forEach((g, i) => push(gAt, key(g, g.ft), i));
  const stock = G.map((g) => n(g.rq) - n(g.iq)); for (const d of kdel) if (d.st === 'Accepted') stock[d.i] += n(d.acc?.kg); for (const x of giss) stock[x.i] -= n(x.kg);
  let k = 0;
  const lines: Dye[] = (await f.rows('select id, data from "DyeingLine" order by source, "sourceRow"')).flatMap(({ id, data: x }) => {
    if (!x.c) return []; const at = k++, same = F[at]?.j === x.j && F[at]?.c === x.c ? at : null, mine = ent[id] || [], of = (...t: string[]) => sum(mine.filter((e) => t.includes(e.t)).map((e) => n(e.q)));
    return [{ id, x, need: n(x.rb) + n(x.rl) + n(x.rs) || n(x.rt), dyed: n(x.dt) + of('dye', 'drcv'), gone: n(x.vt) + of('dlv'), sent: n(x.sq) + of('gsub'), sentOn: mine.find((e) => e.t === 'gsub')?.d || x.sd || '', own: x.df === 'NFL', g: gAt.get(key(x, x.f))?.[0] ?? null, f: same, days: mine.filter((e) => e.t === 'dye' || e.t === 'drcv').map((e) => ({ d: e.d, q: n(e.q), b: e.b || '' })) }];
  }).filter((l) => l.need > 0 && l.x.df);
  /** Body, rib and single jersey of a quantity, as the order needs them. */
  const parts = (l: Dye, q: number) => { const all = n(l.x.rb) + n(l.x.rl) + n(l.x.rs); if (!all) return { q, body: q, lrib: 0, sj: 0 }; const lrib = Math.round((q * n(l.x.rl)) / all), sj = Math.round((q * n(l.x.rs)) / all); return { q, body: q - lrib - sj, lrib, sj }; };
  const post = (l: Dye, t: string, d: string, q: number, more: object = {}) => push2(ent, l.id, { id: f.id('de'), t, d, ...(t === 'gsub' || t === 'giss' || t === 'grcv' ? { q } : parts(l, q)), by: pick(PEOPLE, l.id, t), ...more });
  const lot = (l: Dye, b: string) => `${l.x.j}|${l.x.c}|${b}`, colour = (l: Dye) => `${l.x.j}|${l.x.c}`;
  const check = (l: Dye, b: string, d: string, days: number) => { const at = addDays(d, 1); if (at > f.today) return; const bad = part(l.id, b, 'lab') < 0.04; if (!tests[lot(l, b)]) tests[lot(l, b)] = { b, res: 'Pass', ...TESTS, d: at, ...(bad ? { note: 'Passed after re-test' } : {}) }; if (!fqc[lot(l, b)] && days > 0) fqc[lot(l, b)] = { b, res: 'Pass', rl: Math.max(1, Math.round(l.dyed / 24)), d: at }; };
  const shade = (l: Dye, b: string, d: string) => { const bad = part(l.id, b, 'rft') < 0.07; rft.push({ d, i: l.id, b, c: l.x.c, res: bad ? 'NRFT' : 'RFT', ...(bad ? { rs: pick(['Shade', 'Uneven', 'Stain', 'GSM / dia'], l.id, b) } : {}) }); };
  const wanted = (l: Dye) => l.x.tps || l.x.tpe || '9999';

  if (first) {
    // Lab dips of every colour; results of what the report shows as dyed in the last two months.
    for (const l of lines) {
      const c = colour(l), days = daysFrom(f.today, wanted(l) === '9999' ? f.today : wanted(l)), sure = l.dyed > 0 || l.gone > 0 || days < 12, r = part(c, 'dip'); if (dips[c]?.st === 'Approved' || (dips[c] && !sure)) continue;
      const st = sure || r < 0.55 ? 'Approved' : r < 0.85 ? 'Submitted' : r < 0.93 ? 'Rejected' : null; if (!st) continue;
      const sent = addDays(wanted(l) === '9999' || days > 25 ? f.today : wanted(l), -Math.round(between(28, 40, c))), ok = addDays(sent, Math.round(between(4, 9, c, 'ok')));
      dips[c] = { st, rd: 1 + Math.floor(part(c, 'rd') * 2.4), pt: `${11 + Math.floor(part(c, 'p') * 8)}-${1000 + Math.floor(part(c, 'q') * 4900)} TCX`, ld: `LD-${2000 + Math.floor(part(c, 'l') * 7999)}`, op: pick(['A', 'B', 'C'], c), ds: sent, ...(st === 'Submitted' ? {} : { da: ok }) };
    }
    for (const l of lines) { const d = l.x.dd || l.x.rd || l.x.as; if (!(l.dyed > 0 || l.gone > 0) || !d || d < addDays(f.today, -60)) continue; const b = l.x.bn || ''; check(l, b, d, l.gone > 0 || part(l.id, 'q') < 0.6 ? 1 : 0); if (l.own && l.x.dd) shade(l, b, d); }
  }
  const at = lines.filter((l) => l.dyed < l.need * 0.9 && !(l.gone > l.need * 0.8)).sort((a, b) => (wanted(a) < wanted(b) ? -1 : wanted(a) > wanted(b) ? 1 : a.id < b.id ? -1 : 1)), open = new Set(lines.filter((l) => l.dyed - l.gone > 5 && l.gone < l.need * 0.9 && (l.x.tps || '') > addDays(f.today, -90)));
  const issue = (l: Dye, d: string, kg: number, t: 'giss' | 'gsub', ref: string) => {
    if (l.g !== null) { gseq++; const id = f.id('gr'); req.push({ id, no: `GR-${String(gseq).padStart(4, '0')}`, i: l.g, type: l.own ? 'In-house batch' : 'Subcontract WO', ref, fac: l.x.df, kg, d, by: 'Dyeing', st: 'Done' }); giss.push({ no: `GI-${String(gseq).padStart(4, '0')}`, i: l.g, req: id, kg, d, by: 'Greige Store' }); stock[l.g] -= kg; }
    post(l, t, d, kg, { ch: `GI-${String(gseq).padStart(4, '0')}`, ...(l.own ? {} : { f: l.x.df }) });
  };
  // Greige for the order: from the store when the store has the line, and only as much as it has.
  const greigeFor = (l: Dye, kg: number) => (l.g === null ? kg : stock[l.g] >= kg * 0.85 ? Math.floor(Math.min(kg, stock[l.g])) : 0);
  let batch = 0;
  for (let d = from; d <= f.today; d = addDays(d, 1)) {
    const rest = isSunday(d) ? 0.5 : 1; let own = 10500 * rest * between(0.85, 1.1, d, 'dye'), sub = 7500 * rest * between(0.8, 1.15, d, 'sub'), back = 7000 * rest, out = 17000 * rest * between(0.85, 1.1, d, 'dlv');
    for (const l of at) {
      const left = l.need * 1.03 - l.dyed; if (left < 10 || wanted(l) > addDays(d, 12)) continue;
      if (l.own && own > 40) { const kg = greigeFor(l, Math.round(Math.min(left * 1.08, 1190, own + 200))); if (kg < 10) continue; const b = `B${d.slice(5, 7)}${d.slice(8)}${String(++batch).padStart(3, '0')}`; issue(l, d, kg, 'giss', b); const q = Math.min(Math.round(left), Math.round(kg / 1.05)); post(l, 'dye', d, q, { b }); l.dyed += q; l.days.push({ d, q, b }); own -= q; shade(l, b, d); open.add(l); dipOk(l, d); }
      else if (!l.own && l.sent < l.need && sub > 40) { const kg = greigeFor(l, Math.round(Math.min(l.need * 1.08 - l.sent, sub + 300))); if (kg < 10) continue; issue(l, d, kg, 'gsub', `WO-${l.x.j}`); l.sent += kg; l.sentOn ||= d; sub -= kg; dipOk(l, d); }
    }
    for (const l of at) if (!l.own && back > 40 && l.sent > 10 && l.sentOn && daysFrom(l.sentOn, d) >= 6 + Math.floor(part(l.id) * 6)) { const q = Math.round(Math.min(l.sent * 0.97 - l.dyed, l.need * 1.03 - l.dyed, 1500)); if (q < 10) continue; const b = `${String(l.x.df).slice(0, 2).toUpperCase()}${7000 + ++batch}`; post(l, 'drcv', d, q, { b, f: l.x.df }); l.dyed += q; l.days.push({ d, q, b }); back -= q; open.add(l); }
    // Two days after dyeing: lab and inspection passed, offered and delivered to the finished fabric store.
    for (const l of open) {
      const lots = l.days.length ? l.days : [{ d: l.x.dd || l.x.rd || addDays(from, -3), q: l.dyed, b: l.x.bn || '' }]; const ready = lots.filter((x) => daysFrom(x.d, d) >= 2 + Math.floor(part(l.id, x.b) * 2)); for (const x of lots) if (daysFrom(x.d, d) >= 1) check(l, x.b, x.d, daysFrom(x.d, d) - 1);
      let left = Math.floor(l.dyed - l.gone); if (left < 5) { open.delete(l); continue; }
      for (const x of ready) {
        const free = Math.min(left, Math.floor(x.q - n((x as any).out))); if (free < 5 || out < 0) continue; out -= free; (x as any).out = n((x as any).out) + free; left -= free; l.gone += free; dseq++;
        const ch = `FD-${String(dseq).padStart(4, '0')}`, p = parts(l, free); post(l, 'dlv', d, free, { b: x.b || '-', ch });
        if (l.f === null) continue; const got = d < f.today, shelf = `${1 + Math.floor(part(l.x.j) * 12)}-S0${1 + Math.floor(part(l.x.c) * 3)}`;
        ddel.push({ id: f.id('dd'), i: l.f, ch, d, body: p.body, lrib: p.lrib, sj: p.sj, b: x.b, rolls: Math.max(1, Math.round(free / 24)), by: 'Dyeing', st: got ? 'Accepted' : 'Pending', ...(got ? { acc: { d, body: p.body, lrib: p.lrib, sj: p.sj, shelf, by: pick(PEOPLE, d, 'store') } } : {}) });
        const on = addDays(d, 2 + Math.floor(part(l.id, 'cut') * 5)); if (got && on <= f.today) { cseq++; cut.push({ no: `FC-${String(cseq).padStart(4, '0')}`, id: `fc_${cseq}_${d}`, i: l.f, d: on, lot: `${l.x.j}-${1 + (cseq % 4)}`, body: p.body, lrib: p.lrib, sj: p.sj, by: pick(PEOPLE, on), from: [{ k: shelf, kg: free }] }); }
      }
      for (const x of l.days.filter((x) => daysFrom(x.d, d) === 1 && !(x as any).offered && x.b)) { (x as any).offered = 1; const q = Math.floor(x.q - n((x as any).out)); if (q > 5) post(l, 'offer', d, q, { b: x.b }); }
    }
  }
  function dipOk(l: Dye, d: string) { const c = colour(l); if (dips[c]?.st !== 'Approved') dips[c] = { ...(dips[c] || { rd: 1, ld: `LD-${2000 + Math.floor(part(c, 'l') * 7999)}`, op: 'A', ds: addDays(d, -14) }), st: 'Approved', da: addDays(d, -7) }; }

  // Work orders of what went to outside dyeing in the last two months, one per job and factory.
  const orders = desk.get<any[]>('wos', []), rowWo = desk.get<Record<string, string>>('rowWo', {}), outside = new Map<string, Dye[]>(); let woSeq = Number(desk.get('woSeq', 0));
  for (const l of lines) if (!l.own && l.sent > 0 && l.sentOn > addDays(f.today, -60) && !rowWo[l.id]) { const k = `${l.x.j}|${l.x.df}`; push(outside, k, l); }
  for (const l of [...outside.values()].sort((a, b) => (a[0].sentOn < b[0].sentOn ? -1 : 1))) {
    const x = l[0].x, no = `DWO-${f.today.slice(2, 4)}-${String(++woSeq).padStart(4, '0')}`, at = addDays(l[0].sentOn, -2), open = daysFrom(l[0].sentOn, f.today) < 2 && part(no) < 0.5;
    orders.push({ no, name: [x.b, x.j].filter(Boolean).join(' '), job: x.j, route: 'Subcontract', fac: x.df, proc: part(x.j, 'peach') < 0.2 ? ['peach', 'fin'] : ['heat', 'fin'], rows: l.map((r) => r.id), kg: Math.round(sum(l.map((r) => r.need))), st: open ? 'Awaiting approval' : 'Approved', by: 'Dyeing Planner', at, rm: '', ...(open ? {} : { apBy: 'Planning & Control', apAt: addDays(at, 1) }) }); for (const r of l) rowWo[r.id] = no;
  }

  // Machine plan of the next days, for colours whose lab dip is approved.
  const plan = desk.get<any[]>('batches', []).filter((b) => b.d >= f.today || b.conf), next = at.filter((l) => l.own && l.need - l.dyed > 30 && dips[colour(l)]?.st === 'Approved' && !plan.some((b) => b.parts.some((p: any) => p.i === l.id)));
  for (let d = 0, i = 0; d < 7; d++) for (const m of DYERS) for (let turn = 0; turn < (d < 4 ? 2 : 1); turn++) {
    const l = next[i]; if (!l || plan.filter((b) => b.m === m && b.d === addDays(f.today, d)).length > turn) continue; const cap = Math.floor(CAP[m] * 0.85), kg = Math.min(cap, Math.round(l.need - l.dyed)); if (kg < cap * 0.35 && CAP[m] > 500 && next[i + 1]) { i++; continue; }
    plan.push({ id: f.id('bt'), m, d: addDays(f.today, d), kg, parts: [{ i: l.id, kg }], shade: pick(['Dark', 'Light', 'Medium'], colour(l)), c: l.x.c }); i++;
  }
  Object.assign((desk as any).data, { batches: plan, wos: orders, rowWo, woSeq }); Object.assign((store as any).data, { gseq, rseq: gseq }); Object.assign((fin as any).data, { dseq, cseq });
  await desk.save(['ent', 'tests', 'fqc', 'rft', 'labdip', 'batches', 'wos', 'rowWo', 'woSeq']); await fin.save(['ddel', 'dseq', 'cut', 'cseq'], 'FINISHED');
}
function push2(o: Record<string, any[]>, k: string, v: any) { (o[k] ||= []).push(v); }
