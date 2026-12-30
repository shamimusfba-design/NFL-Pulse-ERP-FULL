// Demo mode: papers of merchandising, CAD, planning and cutting that the reports do not have. Prices, consumptions and suppliers are made up.
import { solveLay } from '../../apps/api/src/cutting/cutting.rules';
import { calcCost, NEEDS, type Step, STEPS } from '../../apps/api/src/merch/merch.rules';
import { fabConstruction, fabType } from '../../apps/api/src/reuse/reuse.rules';
import { addDays, between, daysFrom, EMBROIDERERS, type Fill, part, PEOPLE, pick, PRINTERS, round } from './base';
import { smvOf } from './floor';

const iso = (d: string) => `${d}T00:00:00.000Z`, n = (v: unknown) => Number(v) || 0, ymd = (d: any): string => (d ? new Date(d).toISOString().slice(0, 10) : '');
type Job = { id: string; orderId: string; job: string; buyer: string; style: string; item: string | null; qty: number; ship: string; left: number; print: boolean; emb: boolean; cut: number; sewn: number; shipped: number; smv: number; kg: number; colours: Record<string, number>; plan: Record<string, string>; steps: Record<string, string> | null };

export async function jobsOf(f: Fill): Promise<Job[]> {
  const cloth = new Map((await f.rows(`select data->>'j' job, sum(coalesce((data->>'rt')::float, 0)) kg from "DyeingLine" group by 1`)).map((x) => [x.job, n(x.kg)]));
  const rows = await f.rows(`with c as (select "styleId" id, jsonb_object_agg(color, qty) colours from (select "styleId", color, sum(qty)::int qty from "StyleBreakdown" group by 1, 2) x group by 1),
    m as (select "styleId" id, sum(qty) filter (where process = 'CUT') cut, sum(qty) filter (where process = 'SEW') sewn, sum(qty) filter (where process = 'SHIP') shipped from "ProductionEntry" group by 1),
    p as (select "styleId" id, min(coalesce(ccd, "shipmentDate")) ship from "PurchaseOrder" group by 1), t as (select "styleId" id, jsonb_object_agg(step, status) steps from "MerchStep" group by 1)
    select s.id, s."orderId", o."jobNo" job, b.name buyer, s."styleNo" style, s."itemDescription" item, s.quantity qty, s."printEmbType" pe, s."sourceMetadata"->'planning' plan, s."sourceMetadata"->'ieBulletin'->>'smv' smv, c.colours, m.cut, m.sewn, m.shipped, p.ship, t.steps
    from "Style" s join "Order" o on o.id = s."orderId" join "Buyer" b on b.id = o."buyerId" left join c on c.id = s.id left join m on m.id = s.id left join p on p.id = s.id left join t on t.id = s.id order by s.id`);
  return rows.map((r) => { const ship = ymd(r.ship) || ymd(r.plan?.exFactoryDate) || addDays(f.today, 60), print = /print|both/i.test(r.pe || ''), emb = /emb|both/i.test(r.pe || ''), kg = cloth.get(r.job.replace(/^[^0-9]*/, '')) || 0;
    return { ...r, ship, left: daysFrom(f.today, ship), print, emb, cut: n(r.cut), sewn: n(r.sewn), shipped: n(r.shipped), smv: n(r.smv) || smvOf(r.item, r.id), kg: kg > r.qty * 0.08 && kg < r.qty * 0.7 ? kg : r.qty * between(0.15, 0.3, r.id, 'kg'), colours: r.colours || {}, plan: r.plan || {} }; });
}

const LINKS: Partial<Record<Step, number>> = { CAD: 78, IE: 78, PP_SAMPLE: 52, THREAD: 68, FABRIC_SHEET: 74, TNA: 66, FILE_HANDOVER: 44, PRE_PRODUCTION: 38, SIZE_SET: 32, PP_MEETING: 27 }; // days before the shipment
const PARTS = [['Body', 'S/J', 160, '100% Cotton', 0.88], ['Neck', '1x1 Rib', 200, '95% Cotton 5% Elastane', 0.12]] as const;
const TRIMS: [string, string, number, string, string][] = [['Main label', 'pcs', 1, 'Label Supplier 1', 'Woven, centre fold'], ['Care label', 'pcs', 1, 'Label Supplier 1', 'Printed satin'], ['Sewing thread', 'm', 128, 'Thread Supplier 1', 'Tkt 120'], ['Hang tag', 'pcs', 1, 'Tag Supplier 1', '350 GSM board'], ['Price sticker', 'pcs', 1, 'Tag Supplier 1', ''], ['Poly bag', 'pcs', 1, 'Poly Supplier 1', '30 micron'], ['Carton', 'pcs', 0.04, 'Carton Supplier 1', '7 ply'], ['Size sticker', 'pcs', 1, 'Tag Supplier 1', '']];

export async function merch(f: Fill, first: boolean) {
  const jobs = await jobsOf(f), by = f.admin.id, who = { updatedById: by, updatedByName: f.admin.name };
  await people(f);
  await f.rows(`update "Style" s set season = case when extract(month from p.ship) between 2 and 7 then 'SS' else 'AW' end || to_char(p.ship, 'YY'), collection = coalesce(s.collection, 'Collection-' || extract(month from p.ship)) from (select "styleId" id, min(coalesce(ccd, "shipmentDate")) ship from "PurchaseOrder" group by 1) p where p.id = s.id and s.season is null and p.ship is not null`);

  // Steps from the CAD to the PP meeting: finished as many days before the shipment as the work needs, never backwards.
  const steps: any[] = [], cads: any[] = [], change: unknown[][] = [];
  // What waits for Planning: the orders with the most time left. Everything else is released to knitting. Once only: what is approved stays approved the next day.
  const wait = new Map((first ? jobs : []).filter((j) => j.left > 70 && !j.cut && !j.shipped).sort((a, b) => b.left - a.left || (a.id < b.id ? -1 : 1)).slice(0, 26).map((j, i) => [j.id, i % 3]));
  for (const j of jobs) {
    const now: Record<string, string> = { ...(j.steps || {}) }, begun = j.cut > 0 || j.sewn > 0 || j.shipped > 0, day = (s: Step) => { const d = addDays(j.ship, -(LINKS[s] || 90) + Math.round(between(-6, 6, j.id, s))); return d > f.today ? f.today : d; };
    for (const s of STEPS) if (now[s] !== 'DONE') { const sent = now[s] === 'SENT', ok = s === 'ORDER' || (NEEDS[s].every((x) => now[x] === 'DONE') && (begun || j.left < (LINKS[s] || 0) + between(-9, 9, j.id, s))); now[s] = ok ? 'DONE' : NEEDS[s].every((x) => now[x] === 'DONE') ? ((s === 'FABRIC_SHEET' || s === 'TNA') && (sent || part(j.id, s, 'sent') < 0.5) ? 'SENT' : 'READY') : 'WAIT'; }
    const turn = wait.get(j.id); if (turn !== undefined) { Object.assign(now, { ORDER: 'DONE', CAD: 'DONE', IE: 'DONE', THREAD: 'DONE', FABRIC_SHEET: turn ? 'DONE' : 'SENT', TNA: turn === 1 ? 'SENT' : turn ? 'DONE' : 'READY' }); for (const s of STEPS.slice(STEPS.indexOf('TNA') + 1)) now[s] = 'WAIT'; }
    const kgDz = round((j.kg / Math.max(1, j.qty)) * 12, 0.01), cadParts = PARTS.map(([p, fabric, gsm, comp, share]) => ({ part: p, fabric, gsm, comp, consKgDz: round(kgDz * share, 0.001) }));
    const data: Partial<Record<Step, object>> = {
      CAD: { parts: cadParts, finishKg: round(j.kg, 0.1) }, IE: { smv: j.smv, operations: Math.round(8 + j.smv * 0.9), machines: Math.round(10 + j.smv * 1.1) }, THREAD: { lines: [{ name: 'Sewing thread Tkt 120', metersPerPc: Math.round(70 + j.smv * 7) }, { name: 'Overlock thread Tkt 180', metersPerPc: Math.round(45 + j.smv * 4) }] },
      FABRIC_SHEET: { ...(turn === undefined ? { release: { at: iso(day('FABRIC_SHEET')), by: 'Central Planning', totalFinishKg: Math.round(j.kg) } } : {}), finishKg: round(j.kg, 0.1), lossPct: 8, colorCodes: Object.fromEntries(Object.keys(j.colours).map((c) => [c, `${11 + Math.floor(part(c, 'p') * 8)}-${1000 + Math.floor(part(c, 'q') * 4900)} TCX`])) }, PP_MEETING: now.PP_MEETING === 'DONE' ? { date: day('PP_MEETING'), time: '11:00' } : { planned: { date: addDays(j.ship, -25) < f.today ? addDays(f.today, 2) : addDays(j.ship, -25), time: '11:00' } },
    };
    for (const s of STEPS) {
      const done = now[s] === 'DONE';
      if (!j.steps?.[s]) steps.push({ id: f.id('ms'), styleId: j.id, step: s, status: now[s], ...(done ? { doneAt: day(s), doneById: by } : {}), data: done || s === 'PP_MEETING' ? data[s] || {} : {} });
      else change.push([j.id, s, now[s], done && j.steps[s] !== 'DONE' ? day(s) : null, done || s === 'PP_MEETING' ? data[s] || null : null]);
    }
    if (now.CAD === 'DONE') cads.push({ id: `dm_cad_${j.id}`, styleId: j.id, version: 1, qty: j.qty, kgDz, finishKg: round(j.kg, 0.1), parts: cadParts, createdById: by, createdByName: pick(PEOPLE, j.id, 'cad'), createdAt: day('CAD') });
    j.steps = now;
  }
  for (let at = 0; at < change.length; at += 2000) await f.rows(`update "MerchStep" m set status = v->>2, "doneAt" = coalesce(m."doneAt", (v->>3)::timestamp), "doneById" = case when v->>3 is null then m."doneById" else $2 end, data = case when jsonb_typeof(v->4) = 'object' then coalesce(m.data, '{}'::jsonb) || (v->4) - 'factoryFiles' else m.data end from jsonb_array_elements($1::jsonb) v where m."styleId" = v->>0 and m.step = v->>1 and (m.status <> v->>2 or m.data is null or m.data ? 'factoryFiles')`, [JSON.stringify(change.slice(at, at + 2000)), by]);
  if (first) {
    await f.rows(`update "MerchStep" set data = data - 'release', "updatedAt" = $2::timestamp - (length("styleId") % 5) * interval '1 day' where step in ('FABRIC_SHEET', 'TNA') and "styleId" = any($1)`, [[...wait.keys()], iso(f.today)]);
    await f.rows(`update "Style" set "planningItemDesc" = coalesce("planningItemDesc", "itemDescription"), "printEmbDesc" = case when "printEmbType" is null or "printEmbType" = 'None' then "printEmbDesc" else coalesce("printEmbDesc", "printEmbType" || ', chest') end where "planningItemDesc" is null or "printEmbDesc" is null`);
  }
  await f.add('MerchStep', steps); await f.add('CadVersion', cads);

  const dips: any[] = [], costs: any[] = [], lists: any[] = [], items: any[] = [], fob: unknown[][] = [];
  for (const j of jobs) {
    for (const color of Object.keys(j.colours)) { const r = part(j.job, color, 'dip'), st = j.left < 55 || j.cut || r < 0.5 ? 'APPROVED' : r < 0.8 ? 'SUBMITTED' : r < 0.88 ? 'REJECTED' : 'NOT_STARTED'; dips.push({ id: f.id('ld'), styleId: j.id, color, status: st, rounds: st === 'NOT_STARTED' ? 0 : 1 + Math.floor(r * 2.5) }); }
    const kgDz = (j.kg / Math.max(1, j.qty)) * 12, input = { rate: 118, fabs: [{ d: 'S/J 160 GSM, 100% Cotton', cons: round(kgDz * 0.9, 0.01), cw: 5, yarns: [{ c: '30/1 combed', p: 3.2, pc: 100 }], knit: 18, dye: 125, wp: 10 }, { d: '1x1 Rib', cons: round(kgDz * 0.1, 0.01), cw: 5, yarns: [{ c: '30/1 combed', p: 3.2, pc: 95 }, { c: '40D elastane', p: 6, pc: 5 }], knit: 25, dye: 125, wp: 10 }], cm: round(j.smv * between(0.85, 1.05, j.id, 'cm'), 0.1), sp: j.print ? round(between(1.2, 3.4, j.id, 'sp'), 0.1) : 0, emb: j.emb ? round(between(1, 2.8, j.id, 'em'), 0.1) : 0, ml: 0.18, cl: 0.12, ht: 0.3, pt: 0.12, bp: 0.35, st: 0.4, ct: 0.5, ex: 5, com: 2, profit: Math.round(between(6, 13, j.id, 'pr')) }, price = round(calcCost(input).fob, 0.01);
    costs.push({ id: `dm_cost_${j.id}`, entityType: 'STYLE', entityId: j.id, data: input, fob: price, status: part(j.id, 'cs') < 0.9 || j.left < 60 ? 'APPROVED' : 'DRAFT', updatedById: by, createdAt: addDays(j.ship, -100) > f.today ? f.today : addDays(j.ship, -100) }); fob.push([j.id, price]);
    if (j.left > 95 && part(j.id, 'list') < 0.6) continue;
    const id = `dm_tc_${j.id}`, r = part(j.id, 'tc'), status = j.left < 60 || j.cut ? 'READY' : r < 0.8 ? 'READY' : r < 0.86 ? 'SUBMITTED' : 'DRAFT', at = addDays(j.ship, -65) > f.today ? addDays(f.today, -4) : addDays(j.ship, -65);
    lists.push({ id, styleId: j.id, status, createdAt: at, ...(status === 'DRAFT' ? {} : { submittedAt: at }), ...(status === 'READY' ? { approvedAt: addDays(at, 1) } : {}) });
    TRIMS.forEach(([name, unit, perPc, supplier, spec], sortNo) => { const need = Math.ceil(j.qty * perPc * 1.03), ordered = status === 'READY' && (j.left < 55 || part(j.id, name) < 0.8), got = !ordered ? 0 : j.cut || j.left < 18 ? 1 : j.left < 48 ? pick([1, 1, 0.5, 0], j.id, name, 'got') : 0; items.push({ id: `${id}_${sortNo}`, checklistId: id, sortNo, name, unit, perPc, wastePct: 3, requiredQty: need, supplier, spec: spec || null, orderStatus: ordered ? 'ORDERED' : 'NOT_ORDERED', ...(ordered ? { orderedAt: addDays(at, 3) } : {}), receivedQty: Math.floor(need * got) }); });
  }
  await f.add('LabDip', dips); await f.add('CostSheet', costs); await f.rows(`update "Style" s set fob = c.fob from "CostSheet" c where c."entityId" = s.id and s.fob is null`);
  const has = new Set((await f.rows('select "styleId" id from "TrimsChecklist"')).map((x) => x.id)), fresh = lists.filter((l) => !has.has(l.styleId)), ids = new Set(fresh.map((l) => l.id));
  await f.add('TrimsChecklist', fresh); await f.add('TrimsChecklistLine', items.filter((l) => ids.has(l.checklistId)));

  await cutting(f, jobs); await planning(f, jobs, who);
  if (first) await reuse(f, jobs);
  return jobs;
}

/** Every job has a merchandiser of its buyer, and every print and embroidery challan its factory. */
async function people(f: Fill) {
  const teams = new Map<string, string[]>(); for (const r of await f.rows(`select b.name buyer, o."merchandiserId" id, count(*) n from "Order" o join "Buyer" b on b.id = o."buyerId" where o."merchandiserId" is not null group by 1, 2 order by 1, 3 desc`)) teams.set(r.buyer, [...(teams.get(r.buyer) || []), r.id]);
  const all = [...teams.values()].map((l) => l[0]); if (all.length) { const gaps = (await f.rows('select o.id, b.name buyer from "Order" o join "Buyer" b on b.id = o."buyerId" where o."merchandiserId" is null')).map((o) => [o.id, pick((teams.get(o.buyer) || all).slice(0, 6), o.id)]); await f.set('Order', { merchandiserId: 'text' }, gaps); }
  const missing = await f.rows(`select distinct "styleId" id, split_part(process, '_', 1) p from "ProductionEntry" where process ~ '^(PRINT|EMB)_' and party is null`);
  for (const p of ['PRINT', 'EMB']) for (const name of p === 'PRINT' ? PRINTERS : EMBROIDERERS) { const ids = missing.filter((m) => m.p === p && pick(p === 'PRINT' ? PRINTERS : EMBROIDERERS, m.id) === name).map((m) => m.id); if (ids.length) await f.rows(`update "ProductionEntry" set party = $1 where party is null and process like $2 and "styleId" = any($3)`, [name, `${p}\\_%`, ids]); }
}

/** Marker plans of the jobs that are cut now or soon, and the tables' plan of the next days. */
async function cutting(f: Fill, jobs: Job[]) {
  const by = f.admin.id, name = f.admin.name, tables = (await f.rows(`select distinct "tableCode" t from "ProductionEntry" where "tableCode" is not null order by 1`)).map((x) => x.t as string);
  const sizes = new Map<string, Map<string, number[]>>(), order = new Map<string, string[]>();
  for (const r of await f.rows('select "styleId" id, color, size, sum(qty)::int qty from "StyleBreakdown" group by 1, 2, 3 order by 1, 2, min(id)')) { const list = order.get(r.id) || []; if (!list.includes(r.size)) list.push(r.size); order.set(r.id, list); const c = sizes.get(r.id) || new Map(); const q = c.get(r.color) || []; q[list.indexOf(r.size)] = r.qty; c.set(r.color, q); sizes.set(r.id, c); }
  const plans: any[] = [], next = jobs.filter((j) => j.cut < j.qty * 0.98 && j.left > -20 && j.left < 60 && j.qty >= 300).sort((a, b) => a.left - b.left);
  for (const j of next.slice(0, 45)) {
    const names = order.get(j.id), c = sizes.get(j.id); if (!names || !c || c.size > 6 || names.length > 12) continue;
    const p: any = { sizes: names, qty: Object.fromEntries([...c].map(([k, q]) => [k, names.map((_, i) => q[i] || 0)])), allowance: 3, tolerancePct: 2, maxPly: 100, maxGarments: 8, goal: 'balanced', ratio: [], rows: [] };
    p.rows = solveLay(p); plans.push({ id: `dm_lay_${j.id}`, styleId: j.id, status: j.left < 30 ? 'APPROVED' : 'DRAFT', ...(j.left < 30 ? { approvedByName: pick(PEOPLE, j.id), approvedAt: addDays(f.today, -3) } : {}), data: p, updatedById: by, updatedByName: name });
  }
  await f.add('LayPlan', plans);
  if (!tables.length) return;
  const rows: any[] = []; let i = 0;
  for (let d = 0; d < 6; d++) { const day = addDays(f.today, d); if (new Date(day).getUTCDay() === 0) continue; for (const t of tables) for (let k = 0; k < 2; k++) { const j = next[i++ % Math.max(1, next.length)]; if (!j) break; const color = Object.keys(j.colours)[0]; if (!color) continue; const qty = Math.min(4000, Math.max(200, round((j.colours[color] - (j.cut / Math.max(1, j.qty)) * j.colours[color]) * 1.03, 10))); rows.push({ id: f.id('cp'), kind: 'CUT', planDate: day, tableCode: t, styleId: j.id, color, qty, updatedById: by, updatedByName: name }, { id: f.id('cp'), kind: 'RELAX', planDate: addDays(day, -1), tableCode: t, styleId: j.id, color, qty, fabricIn: d < 2, updatedById: by, updatedByName: name }); } }
  await f.add('CuttingPlanLine', rows);
}

async function planning(f: Fill, jobs: Job[], who: object) {
  const open = jobs.filter((j) => j.shipped < j.qty * 0.95 && j.left > -40 && j.left < 90).sort((a, b) => a.left - b.left), late = open.filter((j) => j.left < 0);
  const rows: any[] = [], add = (kind: string, recordKey: string, styleId: string, data: object) => rows.push({ id: f.id('pr'), kind, recordKey, styleId, data, ...who });
  for (const j of open) add('FABRIC_TRIMS', j.id, j.id, { fabricRequiredKg: Math.round(j.kg), fabricReceivedKg: Math.round(j.kg * (j.cut || j.left < 15 ? 1 : j.left < 35 ? pick([1, 0.7, 0.4], j.id) : 0)), remarks: '' });
  for (const j of open.slice(0, 60)) if (part(j.id, 'sp') < 0.5) add('SAMPLE_PLAN', `${j.id}|PP`, j.id, { sampleType: 'PP', sampleQty: 4 + Math.floor(part(j.id) * 6), targetDispatchDate: addDays(j.ship, -45), actualDispatchDate: j.cut ? addDays(j.ship, -44) : '', awbNo: '', remarks: '' });
  late.concat(open.slice(0, 12)).slice(0, 16).forEach((j, i) => add('SHIPMENT_MEETING', `dm-meeting-${f.today}-${i}`, j.id, { meetingDate: addDays(f.today, -(i % 7)), bottleneck: pick(['Print receive is late', 'Fabric short by 5%', 'Low output on the line', 'Trims received late'], j.id), decision: pick(['Second shift for two days', 'One more line for three days', 'Two hours overtime this week'], j.id, 'd'), revisedCommitmentDate: addDays(f.today, 3 + (i % 9)), actionItems: [{ owner: pick(PEOPLE, j.id), department: pick(['Planning', 'Sewing', 'Printing', 'Trims Store'], j.id), action: 'Follow up every day', dueDate: addDays(f.today, 2), status: i % 3 ? 'OPEN' : 'DONE' }] }));
  await f.add('PlanningRecord', rows);
  await f.rows(`update "Style" s set "sourceMetadata" = jsonb_set(s."sourceMetadata", '{ganttPlan,delayReason}', v->1) from jsonb_array_elements($1::jsonb) v where s.id = v->>0 and s."sourceMetadata" ? 'ganttPlan' and coalesce(s."sourceMetadata"->'ganttPlan'->>'delayReason', '') = ''`, [JSON.stringify(jobs.filter((j) => j.left < 12 && j.sewn < j.qty * 0.95 && j.shipped < j.qty * 0.95).map((j) => [j.id, pick(['FABRIC', 'TRIMS', 'PRINT_EMB', 'CUTTING', 'LOW_OUTPUT', 'BUYER', 'LINE_BUSY'], j.id, 'why')]))]);
  // Kg of fabric per job: the planning pages ask for them beside the pieces.
  await f.rows(`update "Style" s set "sourceMetadata" = jsonb_set(coalesce(s."sourceMetadata", '{}'), '{production}', v->1) from jsonb_array_elements($1::jsonb) v where s.id = v->>0 and coalesce(s."sourceMetadata"->'production'->>'fabricRequired', '') = ''`, [JSON.stringify(jobs.map((j) => { const kg = Math.round(j.kg), got = j.cut ? kg : 0; return [j.id, { fabricRequired: kg, fabricReceived: got, fabricBalance: kg - got }]; }))]);
}

async function reuse(f: Fill, jobs: Job[]) {
  const done = jobs.filter((j) => j.shipped >= j.qty * 0.9 && Object.keys(j.colours).length).slice(0, 60);
  await f.add('ReuseStock', done.map((j, i) => { const fabric = pick(['S/J', '1x1 Rib', 'L/Terry', 'CVC Fleece', 'Lycra S/J'], j.id); return { id: `dm_ru_${j.id}`, store: i % 3 ? 'FINISHED' : 'GREIGE', source: i % 3 ? 'LEFT_AFTER_CUTTING' : 'LEFT_AFTER_DYEING', buyer: j.buyer, jobNo: j.job, fabric, fabricType: fabType(fabric), construction: fabConstruction(fabric), composition: '100% Cotton', gsm: 140 + (i % 5) * 20, dia: `${62 + (i % 6) * 2}"`, colour: Object.keys(j.colours)[0], kg: round(between(12, 260, j.id, 'ru'), 0.5), location: `${1 + (i % 12)} / shelf ${1 + (i % 3)}`, createdAt: addDays(f.today, -(i % 50)) }; }));
}
