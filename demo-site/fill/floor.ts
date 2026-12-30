// Cutting to shipment, day by day from the last entry to today, by the same rules as the floor: no step gives more than the step before it.
import { needsOf } from '../../apps/api/src/production/production.rules';
import { PUBLIC_HOLIDAYS } from '../../apps/api/src/planning.holidays';
import { addDays, between, EMBROIDERERS, type Fill, isSunday, part, pick, PRINTERS, round } from './base';

export type Unit = {
  styleId: string; color: string; order: number; needs: { print: boolean; emb: boolean }; line: string | null; start: string; ccd: string; smv: number; kg: number; po: string | null;
  /** good and rejected pieces of every process */ in: Record<string, number>; bad: Record<string, number>; out: { kind: 'PRINT' | 'EMB'; day: string; qty: number }[];
};
export type Line = { id: string; name: string; factory: string; people: number; hours: number; eff: number };
export type Entry = { entryDate: string; process: string; styleId: string; color: string; qty: number; rejectQty?: number; lineId?: string; lineName?: string; hour?: number; party?: string; challanNo?: string; tableCode?: string; fabricKg?: number; cartons?: number; poNo?: string | null; shipMode?: string };

const closed = new Set(PUBLIC_HOLIDAYS.map((h) => h.date));
const got = (u: Unit, p: string) => u.in[p] || 0, gone = (u: Unit, p: string) => got(u, p) + (u.bad[p] || 0);
const atPrint = (u: Unit) => got(u, 'PRINT_SEND') - gone(u, 'PRINT_RECEIVE'), atEmb = (u: Unit) => got(u, 'EMB_SEND') - gone(u, 'EMB_RECEIVE');
const inCutting = (u: Unit) => got(u, 'CUT') - (got(u, 'PRINT_SEND') - got(u, 'PRINT_RECEIVE')) - (got(u, 'EMB_SEND') - got(u, 'EMB_RECEIVE')) - got(u, 'INPUT');
/** Cut panels that sewing can take: with print or embroidery only what came back good. */
export const ready = (u: Unit) => Math.max(0, Math.min(inCutting(u), u.needs.print ? got(u, 'PRINT_RECEIVE') - got(u, 'INPUT') : Infinity, u.needs.emb ? got(u, 'EMB_RECEIVE') - got(u, 'INPUT') : Infinity));
const wip = (u: Unit) => got(u, 'INPUT') - gone(u, 'SEW'), unfinished = (u: Unit) => got(u, 'SEW') - gone(u, 'FINISH'), packed = (u: Unit) => got(u, 'PACK') - got(u, 'SHIP');
/** All pieces at once when little is left, so that no day has a rest of three pieces. */
const take = (have: number, want: number) => (have <= want * 1.1 ? have : Math.floor(want));

/** One day on the floor. Changes the units and gives the entries of the day. */
export function oneDay(day: string, units: Unit[], lines: Line[], last: boolean): Entry[] {
  const out: Entry[] = [], rest = isSunday(day) || closed.has(day);
  const enter = (u: Unit, process: string, qty: number, more: Partial<Entry> = {}) => {
    if (qty <= 0) return; const bad = more.rejectQty || 0;
    u.in[process] = got(u, process) + qty; if (bad) u.bad[process] = (u.bad[process] || 0) + bad;
    out.push({ entryDate: day, process, styleId: u.styleId, color: u.color, qty, ...more });
  };
  const byDate = (a: Unit, b: Unit) => a.ccd.localeCompare(b.ccd) || a.styleId.localeCompare(b.styleId);

  // Shipment: everything that is packed and due. A job goes when all of it is packed; after a week of delay also in part.
  const jobs = new Map<string, Unit[]>(); for (const u of units) jobs.set(u.styleId, [...(jobs.get(u.styleId) || []), u]);
  let room = rest ? 0 : 140_000;
  for (const list of [...jobs.values()].sort((a, b) => byDate(a[0], b[0]))) {
    const stock = list.reduce((n, u) => n + packed(u), 0); if (stock <= 0 || list[0].ccd > addDays(day, 1)) continue;
    const whole = list.every((u) => got(u, 'PACK') >= u.order * 0.97), late = list[0].ccd < addDays(day, -7); if (!whole && !late) continue;
    if (room <= 0) break; room -= stock;
    const id = list[0].styleId, shipMode = late && part(id, 'mode') < 0.25 ? 'AIR' : part(id, 'mode') > 0.95 ? 'SEA_AIR' : 'SEA', challanNo = `EX-${day.slice(2).replaceAll('-', '')}-${10 + Math.floor(part(id, day) * 90)}`;
    for (const u of list) enter(u, 'SHIP', packed(u), { poNo: u.po, shipMode, challanNo, cartons: Math.ceil(packed(u) / 24) });
  }

  // Finishing and packing of what was sewn until the day before
  room = (rest ? 45_000 : 112_000) * between(0.86, 1.1, day, 'finish');
  for (const u of units.filter((x) => unfinished(x) > 0).sort(byDate)) {
    if (room <= 0) break; const have = unfinished(u), n = take(have, Math.min(room, 9000)), rejectQty = Math.floor(n * between(0, 0.006, u.styleId, day)); room -= n;
    enter(u, 'FINISH', n - rejectQty, { rejectQty }); const q = got(u, 'FINISH') - got(u, 'PACK'); enter(u, 'PACK', q, { cartons: Math.ceil(q / 24) });
  }

  // Sewing: every line takes input for about two days and works on it
  const own = new Map<string, Unit[]>(), free: Unit[] = []; for (const u of units) if (gone(u, 'SEW') < u.order || wip(u) > 0) { if (u.line) own.set(u.line, [...(own.get(u.line) || []), u]); else free.push(u); }
  free.sort(byDate);
  const works = new Map<string, number>(), hungry: { line: Line; perDay: number; queue: Unit[] }[] = [];
  for (const line of lines) {
    const queue = (own.get(line.id) || []).sort((a, b) => Number(wip(b) > 0) - Number(wip(a) > 0) || a.start.localeCompare(b.start) || a.styleId.localeCompare(b.styleId));
    if (rest && part(line.id, day, 'open') > 0.6) continue; if (part(line.id, day, 'stop') > 0.96) continue;
    let minutes = line.people * line.hours * 60 * line.eff * between(0.88, 1.1, line.id, day) * (rest ? 0.8 : 1);
    const all = minutes, perDay = all / (queue.find((u) => wip(u) > 0 || ready(u) > 0 || got(u, 'CUT') < u.order)?.smv || 8);
    let want = perDay * 2.2 - queue.reduce((n, u) => n + wip(u), 0);
    for (const u of queue) { if (want < perDay * 0.15) break; if (ready(u) <= 0) continue; const n = take(ready(u), want); want -= n; enter(u, 'INPUT', n, { lineId: line.id, lineName: line.name }); }
    for (const u of queue) {
      if (wip(u) <= 0) continue; if (minutes < all * 0.08) break;
      const n = take(wip(u), minutes / u.smv), rejectQty = Math.min(Math.floor(n * between(0, 0.007, u.styleId, day, line.id)), Math.max(0, n - 1)), good = n - rejectQty; minutes -= n * u.smv; if (n <= 0) continue;
      const at = { lineId: line.id, lineName: line.name }; works.set(line.id, (works.get(line.id) || 0) + good);
      if (!last || good < 80) enter(u, 'SEW', good, { ...at, rejectQty }); // the present day stands by the hour
      else for (let h = 1, left = good; h <= 8; h++) { const q = h === 8 ? left : Math.min(left, Math.round((good / 8) * between(0.85, 1.15, u.styleId, u.color, day, h))); left -= q; enter(u, 'SEW', q, { ...at, hour: h, rejectQty: h === 8 ? rejectQty : 0 }); }
    }
    if (!rest) hungry.push({ line, perDay, queue });
  }

  // Print and embroidery: back after about three days, out on the day after cutting
  for (const u of units) for (const kind of ['PRINT', 'EMB'] as const) {
    if (rest || !(kind === 'PRINT' ? u.needs.print : u.needs.emb)) continue;
    const away = kind === 'PRINT' ? atPrint(u) : atEmb(u), due = u.out.filter((x) => x.kind === kind && x.day <= addDays(day, -2 - Math.floor(part(u.styleId, kind) * 3))).reduce((n, x) => n + x.qty, 0), n = Math.min(away, due), party = pick(kind === 'PRINT' ? PRINTERS : EMBROIDERERS, u.styleId, kind);
    if (n > 0) { u.out = u.out.filter((x) => !(x.kind === kind && x.day <= addDays(day, -2 - Math.floor(part(u.styleId, kind) * 3)))); const rejectQty = Math.floor(n * between(0, 0.009, u.styleId, day, kind)); enter(u, `${kind}_RECEIVE`, n - rejectQty, { rejectQty, party, challanNo: `${kind[0]}R-${1000 + Math.floor(part(u.styleId, u.color, day) * 8999)}` }); }
    const waits = kind === 'PRINT' ? Math.min(got(u, 'CUT') - got(u, 'PRINT_SEND'), inCutting(u)) : Math.min(u.needs.print ? got(u, 'PRINT_RECEIVE') - got(u, 'EMB_SEND') : got(u, 'CUT') - got(u, 'EMB_SEND'), inCutting(u));
    if (waits > 0) { enter(u, `${kind}_SEND`, waits, { party, challanNo: `${kind[0]}S-${1000 + Math.floor(part(u.styleId, u.color, day, 's') * 8999)}` }); u.out.push({ kind, day, qty: waits }); }
  }

  // The cutting that keeps the lines supplied: first the lines with the least cut pieces
  const stock = (q: Unit[]) => q.reduce((n, u) => n + inCutting(u) + atPrint(u) + atEmb(u), 0); room = 108_000;
  for (const { line, perDay, queue } of hungry.sort((a, b) => stock(a.queue) / a.perDay - stock(b.queue) / b.perDay)) {
    if (room <= 0) break;
    let need = perDay * 5 - stock(queue);
    // A line without work of its own takes the oldest job that has no line yet
    while (need > perDay && !queue.some((u) => got(u, 'CUT') < u.order && u.start <= addDays(day, 14)) && free.length) { const id = free[0].styleId; for (let i = free.length - 1; i >= 0; i--) if (free[i].styleId === id) { const [u] = free.splice(i, 1); u.line = line.id; u.start = day; queue.push(u); } if (queue.some((u) => got(u, 'CUT') < u.order)) break; }
    for (const u of queue) {
      if (need < perDay * 0.2) break; const full = Math.ceil(u.order * 1.03), left = full - got(u, 'CUT'); if (got(u, 'CUT') >= u.order || u.start > addDays(day, 14)) continue;
      const n = take(left, Math.max(200, round(Math.min(need, 5000), 10))); need -= n; room -= n; const table = line.factory === 'NFL' ? pick(['T1', 'T2', 'T3', 'T4', 'T5', 'T6'], line.id) : undefined;
      enter(u, 'CUT', n, { tableCode: table, fabricKg: round(n * u.kg * between(0.97, 1.03, u.styleId, day), 0.1) });
    }
  }
  return out;
}

const SMV: [RegExp, number][] = [[/hood|jacket/i, 19], [/sw(ea)?t/i, 13], [/dress|pyjama|set\b/i, 16], [/polo|placket/i, 14], [/legging|short|pant|jogger/i, 8], [/tank|vest|hat/i, 6.2], [/\bLS\b/, 9]];
export const smvOf = (item: string | null, id: string) => round((SMV.find(([re]) => re.test(item || ''))?.[1] ?? 7.4) * between(0.92, 1.12, id, 'smv'), 0.01);

export async function roll(f: Fill, from: string): Promise<Line[]> {
  const eff = new Map<string, { people: number; eff: number }>();
  for (const r of await f.rows(`select "lineCode" c, avg(employee) p, avg("efficiencyPct") e from "MisPerformanceRecord" where employee > 5 and "efficiencyPct" > 20 and date >= $1::date - 14 group by 1`, [from])) { const c = r.c.replace(/^(.*\d)[AB]$/, '$1').replace(/^([A-Z])[AB]$/, '$1'); if (!eff.has(c)) eff.set(c, { people: Math.round(Number(r.p)), eff: Math.min(0.78, Math.max(0.5, Number(r.e) / 100)) }); }
  const lines: Line[] = (await f.rows(`select l.id, l.name, l.code, x.code factory from "Line" l join "Floor" o on o.id = l."floorId" join "Section" s on s.id = o."sectionId" join "Factory" x on x.id = s."factoryId" where l.active and (s.code like 'SEW%' or s.code like 'S-%') order by x.code, l.code`))
    .map((l) => { const e = l.factory === 'NFL' ? eff.get(l.code) : undefined; return { id: l.id, name: l.name, factory: l.factory, people: e?.people || Math.round(between(28, 48, l.id)), hours: 9, eff: e?.eff || between(0.52, 0.7, l.id, 'eff') }; });
  if (from > f.today) return lines;

  const units = new Map<string, Unit>(), iso = (v: unknown) => (v ? new Date(v as string).toISOString().slice(0, 10) : '');
  for (const s of await f.rows(`select s.id, s."printEmbType", s."sourceMetadata"->'ganttPlan' g, s."sourceMetadata"->'ieBulletin'->>'smv' smv, s."sourceMetadata"->'production'->>'fabricRequired' kg, s."sourceMetadata"->'sectionData' sd, s.quantity, coalesce(s."planningItemDesc", s."itemDescription") item,
      (select min(coalesce(p.ccd, p."shipmentDate")) from "PurchaseOrder" p where p."styleId" = s.id) ccd, (select min(p."poNumber") from "PurchaseOrder" p where p."styleId" = s.id having count(*) = 1) po, b.color, sum(b.qty)::int qty
    from "Style" s join "StyleBreakdown" b on b."styleId" = s.id group by s.id, b.color`)) {
    const kg = Number(s.kg) / s.quantity, g = s.g || {};
    if (['CANCELLED', 'REJECTED'].includes(String(g.status || g.planningStatus || '').toUpperCase())) continue;
    units.set(`${s.id}|${s.color.toLowerCase()}`, { styleId: s.id, color: s.color, order: s.qty, needs: needsOf({ printEmbType: s.printEmbType, sourceMetadata: { sectionData: s.sd } }), line: g.lineId || null, start: iso(g.startDate) || '9999', ccd: iso(s.ccd) || '9999-12-31', smv: Number(g.smv || s.smv) || smvOf(s.item, s.id), kg: kg > 0.03 && kg < 1.5 ? kg : 0.2, po: s.po, in: {}, bad: {}, out: [] });
  }
  for (const e of await f.rows(`select "styleId", lower(color) c, process, sum(qty)::int q, sum("rejectQty")::int b, max("entryDate") d from "ProductionEntry" group by 1, 2, 3`)) { const u = units.get(`${e.styleId}|${e.c}`); if (u) { u.in[e.process] = e.q; u.bad[e.process] = e.b; } }
  // A job that is on a line stays there; one that has gone needs nothing more
  for (const e of await f.rows(`select distinct on ("styleId") "styleId", "lineId" from "ProductionEntry" where process in ('INPUT', 'SEW') and "lineId" is not null order by "styleId", "entryDate" desc`)) for (const u of units.values()) if (u.styleId === e.styleId) u.line = e.lineId;
  const known = new Set(lines.map((l) => l.id)), jobs = new Map<string, { order: number; ship: number }>();
  for (const u of units.values()) { const j = jobs.get(u.styleId) || { order: 0, ship: 0 }; j.order += u.order; j.ship += got(u, 'SHIP'); jobs.set(u.styleId, j); if (u.line && !known.has(u.line)) u.line = null; }
  const open = [...units.values()].filter((u) => { const j = jobs.get(u.styleId)!; return j.ship < j.order * 0.9; });
  for (const u of open) for (const kind of ['PRINT', 'EMB'] as const) { const n = kind === 'PRINT' ? atPrint(u) : atEmb(u); if (n > 0) u.out.push({ kind, day: addDays(from, -1 - Math.floor(part(u.styleId, 'out') * 3)), qty: n }); }

  const by = { createdById: f.admin.id, createdByName: 'Factory' }, sewn = new Set<string>();
  for (let day = from; day <= f.today; day = addDays(day, 1)) {
    const list = oneDay(day, open, lines, day === f.today); for (const e of list) if (e.process === 'SEW') sewn.add(e.styleId);
    await f.add('ProductionEntry', list.map((e) => ({ id: f.id('e'), rejectQty: 0, createdAt: `${day}T${e.process === 'SHIP' ? 11 : 9}:00:00Z`, ...e, ...by })));
  }
  // The line plan of the jobs that moved on
  const plan = new Map<string, { sew: number; order: number; line: string | null; start: string }>(); for (const u of open) if (sewn.has(u.styleId)) { const p = plan.get(u.styleId) || { sew: 0, order: 0, line: u.line, start: u.start }; p.sew += got(u, 'SEW'); p.order += u.order; plan.set(u.styleId, p); }
  await f.db.query(`update "Style" s set "sourceMetadata" = jsonb_set(s."sourceMetadata", '{ganttPlan}', (s."sourceMetadata"->'ganttPlan') || jsonb_build_object('actualQty', (v->>1)::int, 'planningStatus', v->>2)) from jsonb_array_elements($1::jsonb) v where s.id = v->>0 and s."sourceMetadata" ? 'ganttPlan'`, [JSON.stringify([...plan].map(([id, p]) => [id, p.sew, p.sew >= p.order * 0.97 ? 'COMPLETED' : 'RUNNING']))]);
  return lines;
}
