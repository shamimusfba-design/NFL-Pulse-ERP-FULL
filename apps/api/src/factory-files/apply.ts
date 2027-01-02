import { ASSUMED, BROUGHT } from '../management/present-status';
import { Prisma } from '@prisma/client';
import { DyeingDeskController } from '../dyeing/desk.controller';
import { Actor, audit, toJson } from '../merch/merch.common';
import { before } from '../management/management.rules';
import { recompute, StepMap, STEPS } from '../merch/merch.rules';
import type { PrismaService } from '../prisma.service';
import { sewingPlaces, Places } from '../production/places';
import { sheetEfficiency } from '../report-profiles';
import { loadQuotaFiles } from '../quota/quota.load';
import { SampleScheduleController } from '../samples/schedule.controller';
import { colourKey, firstJob } from './cells';
import { Job, Merged, lastDate, mergeFiles, Segment, workDays } from './merge';
import { Kind, Piece } from './readers';
import { applyShipPlans, SHIP_PLAN } from './ship-plan';
/** An extension moves the closing date too. */
const closing = (j: Job) => [j.dates.ccd, lastDate(j)].filter(Boolean).sort().pop() || '';

/** Everything the importer writes has an id that starts with this: a new import takes its own rows back and leaves what people typed. */
export const MARK = 'ff_';
type Tx = Prisma.TransactionClient;
const at = (d?: string | null) => (d ? new Date(`${d}T00:00:00.000Z`) : null), n = (v: unknown) => Number(v) || 0, r2 = (v: number) => Math.round(v * 100) / 100;
const iso = (d?: string) => (d ? `${d}T00:00:00.000Z` : undefined);
async function many<T>(rows: T[], write: (part: T[]) => Promise<unknown>, size = 1000) { for (let i = 0; i < rows.length; i += size) await write(rows.slice(i, i + size)); }

/**
 * Data that belongs to jobs, parents first. Masters, users, settings, buyers, yarn and machine stock, HR and the Trims Store are not here.
 * TRUNCATE without CASCADE is on purpose: a table that points to one of these and is not in the list stops the clearing.
 */
export const JOB_TABLES = [
  'Order', 'Style', 'StyleBreakdown', 'PurchaseOrder', 'PurchaseOrderDelivery', 'PurchaseOrderBreakdown', 'CartonMove', 'ProductionLot', 'ProductionLotAllocation', 'Task', 'MerchStep', 'TrimsChecklist', 'TrimsChecklistLine', 'LabDip', 'CostSheet',
  'SampleOrderSheet', 'SampleStyle', 'SampleOrderColor', 'JobFile', 'CadVersion', 'LayPlan', 'PlanningRecord', 'CuttingPlanLine', 'ProductionEntry', 'QualityCheck', 'SectionCheck', 'QualityAction', 'NeedleLog',
  'KnitJob', 'KnitLine', 'KnitQueueItem', 'KnitOutsideAllocation', 'KnitProduction', 'KnitRemark', 'KnitInspection', 'DyeingLine', 'DyeingStateSlice', 'DyeingChange', 'StoreLine', 'StoreSlice', 'StoreChange', 'ReuseStock', 'ReuseReservation',
  'IeTargetEntry', 'IeNptRecord', 'IeQcoRecord', 'IeActualAssignment', 'MisPerformanceRecord', 'MisSummarySnapshot', 'SampleScheduleLine', 'ImportBatch', 'ImportRow', 'ImportProjection', 'ImportMutation', 'LiveEntry',
  'FabricOrder', 'FabricOrderComponent', 'GreigeRoll', 'DyeingBatch', 'DyeingQualityLog', 'MultiProcessMovement', 'FinishingRun', 'FinishedFabricDelivery',
] as const;
const quoted = (t: string) => Prisma.raw(`"${t.replace(/[^A-Za-z]/g, '')}"`);

/** Every row of the job tables, to be kept before they are cleared. */
export async function backup(prisma: PrismaService) {
  const tables: Record<string, unknown[]> = {};
  for (const t of JOB_TABLES) { const rows = await prisma.$queryRaw<{ v: unknown }[]>`SELECT to_jsonb(x) v FROM ${quoted(t)} x`; if (rows.length) tables[t] = rows.map((r) => r.v); }
  return { made: new Date().toISOString(), tables };
}
async function clear(tx: Tx) { await tx.$executeRaw`TRUNCATE ${Prisma.join(JOB_TABLES.map(quoted))}`; }
/** Puts a backup back in the place of what is there now. */
export async function restore(prisma: PrismaService, a: Actor, file: { made?: string; tables?: Record<string, unknown[]> }) {
  const known = new Set<string>([...JOB_TABLES, 'SampleQuota' /* in older backups; the limits are masters now */]), given = Object.keys(file?.tables || {}); if (!given.length || given.some((t) => !known.has(t) || !Array.isArray(file.tables![t]))) throw new Error('This is not a backup of the job data');
  await prisma.$transaction(async (tx) => {
    await clear(tx);
    for (const t of JOB_TABLES) await many(file.tables![t] || [], (part) => tx.$executeRaw`INSERT INTO ${quoted(t)} SELECT * FROM jsonb_populate_recordset(NULL::${quoted(t)}, ${JSON.stringify(part)}::jsonb)`, 2000);
    await audit(tx, a, 'FACTORY_FILES_RESTORED', 'FACTORY_FILES', String(file.made || ''), null, { tables: given.length });
  }, { timeout: 300_000, maxWait: 20_000 });
}

/** Name of a line in the plan sheet or in MIS → a line of the ERP. "K-1", "A 2", the second row "R", the second row of NCL line 9, "D1A" (shift A of D1). */
export function lineFinder(places: Places) {
  const all = new Map([...places.by.values()].map((l) => [`${l.factory}|${l.line.toUpperCase()}`, l]));
  return (factory: string, raw: string, nth = 1) => {
    const name = raw.toUpperCase().replace(/[\s-]+/g, ''), get = (x: string) => all.get(`${factory}|${x}`);
    if (factory === 'NCL') return get(name) || get(`${name}${nth > 1 ? 'B' : 'A'}`) || get(name.replace(/[AB]$/, '')) || null;
    if (nth > 1 && /^[A-Z]+$/.test(name)) return get(`${name}${nth}`) || get(name) || null;
    const shift = name.match(/^([A-Z]+\d?)[AB]$/)?.[1];
    return get(name) || get(`${name}1`) || (/\d1$|^[A-Z]+1$/.test(name) ? get(name.slice(0, -1)) : null) || (shift ? get(shift) || get(`${shift}1`) : null) || (/^[A-Z]+\d$/.test(name) ? get(`${name.slice(0, -1)}1`) : null) || null;
  };
}
type Finder = ReturnType<typeof lineFinder>;
const lineText = (find: Finder, factory: string, v?: string) => { if (!v) return null; const [name, nth] = v.split('#'); return find(factory, name, Number(nth) || 1) || find('NFL', name, Number(nth) || 1); };

function ganttOf(j: Job, find: Finder, today: string) {
  const spots = j.plan.map((s) => ({ s, l: find(s.factory, s.line, s.nth) })).filter((x) => x.l) as { s: Segment; l: NonNullable<ReturnType<Finder>> }[]; if (!spots.length) return null;
  const by = new Map<string, { l: (typeof spots)[0]['l']; qty: number; start: string; end: string; machines: number }>();
  for (const { s, l } of spots) { const had = by.get(l.key); if (had) { had.qty += s.qty; if (s.start < had.start) had.start = s.start; if (s.end > had.end) had.end = s.end; had.machines ||= s.machines; } else by.set(l.key, { l, qty: s.qty, start: s.start, end: s.end, machines: s.machines }); }
  const lines = [...by.values()].sort((x, y) => y.qty - x.qty), main = lines[0], all = lines.reduce((a, x) => a + x.qty, 0) || 1, start = lines.map((x) => x.start).sort()[0], end = lines.map((x) => x.end).sort().pop()!, days = workDays(start, end).length;
  const qty = lines.length > 1 ? Math.round((j.qty * main.qty) / all) : j.qty, perDay = Math.max(1, Math.ceil(qty / days)), machines = main.machines || j.bulletin?.machines || 0, eff = sheetEfficiency(machines), ccd = closing(j), buffer = ccd ? Math.floor((Date.parse(ccd) - Date.parse(end)) / 864e5) : null, sewn = j.totals.sewn >= j.qty * 0.97;
  return {
    fromLinePlan: true, status: 'APPROVED', released: true, locked: false, skipSunday: true, planningStatus: sewn ? 'COMPLETED' : j.totals.sewn || start <= today ? 'RUNNING' : 'PLANNED',
    lineId: main.l.ids[0], lineCode: main.l.line, factoryCode: main.l.factory, floorCode: main.l.floor, floorName: main.l.floor, ...(lines.length > 1 ? { lineDates: Object.fromEntries(lines.map((x) => [`${x.l.factory}|${x.l.line}`.toUpperCase(), [x.start, x.end]])) } : {}), sheetPlace: j.plan.map((s) => s.line).join('+'), lineAssignments: lines.map((x) => x.l.line), startDate: iso(start), finishDate: iso(end), workingHours: 8, overtimeHours: 0, totalHours: 8,
    smv: j.bulletin?.smv || undefined, machineQty: machines || undefined, targetPerHour: j.bulletin?.tgt || undefined, efficiencyPct: eff, learningEfficiencyPct: eff, learningDays: 0, dailyTarget: perDay, baseDailyTarget: perDay, dayTargets: Array.from({ length: Math.max(1, Math.ceil(qty / perDay)) }, () => perDay), requiredDays: days,
    splitPlan: lines.slice(1).map((x) => ({ lineId: x.l.ids[0], lineCode: x.l.line, factoryCode: x.l.factory, floorCode: x.l.floor, pct: Math.round((x.qty / all) * 100), qty: Math.round((j.qty * x.qty) / all) })),
    bufferDays: buffer, risk: buffer === null ? 'UNKNOWN' : sewn ? 'ON_TRACK' : buffer < 0 ? 'CRITICAL' : buffer <= 2 ? 'RISK' : 'ON_TRACK', actualQty: j.totals.sewn,
  };
}
const clean = (x: any): any => { if (Array.isArray(x) || !x || typeof x !== 'object') return x; const o: any = {}; for (const [k, v] of Object.entries(x)) if (v !== undefined && v !== '' && v !== null) o[k] = clean(v); return o; };
/** What merchandising, planning and IE know about the job, in the form the pages read. */
function metaOf(old: any, j: Job, find: Finder, today: string) {
  const d = j.dates, b = j.bulletin, gantt = ganttOf(j, find, today), place = gantt || null, cutKg = j.fabricRcv;
  const planning = {
    ...(j.approved ? { taStatus: 'APPROVED' } : {}), taPlanDate: iso(d.ta), poReceivedDate: iso(d.po), yarnDyeingStart: iso(d.ydStart), yarnDyeingEnd: iso(d.ydEnd), knittingStart: iso(d.knitStart), knittingEnd: iso(d.knitEnd), dyeingFinishingStart: iso(d.dyeStart), dyeingFinishingEnd: iso(d.dyeEnd), aopStart: iso(d.aopStart), aopEnd: iso(d.aopEnd),
    trimsInhouseDate: iso(d.trims), fileHandoverDate: iso(d.file), ppMeetingDate: iso(d.ppm), cuttingStart: iso(d.cutStart), cuttingEnd: iso(d.cutEnd), printingStart: iso(d.printStart), printingEnd: iso(d.printEnd), stoneStart: iso(d.stoneStart), stoneEnd: iso(d.stoneEnd), embroideryStart: iso(d.embStart), embroideryEnd: iso(d.embEnd),
    sewingStartDate: iso(d.sewStart), sewingEnd: iso(d.sewEnd), garmentWashStart: iso(d.washStart), garmentWashEnd: iso(d.washEnd), finishingEnd: iso(d.finish), preFinalInspection: iso(d.preFinal), finalInspection: iso(d.final), exFactoryDate: iso(d.exFactory), cargoClosingDate: iso(d.ccd || j.ship), line: place?.lineCode || j.lineText, floor: place?.floorCode || j.floor,
  };
  return clean({
    ...old, factoryFiles: { from: j.from, colourGuess: j.colourGuess || undefined, brand: j.brand, group: j.group || undefined, printPos: j.printPos, embPos: j.embPos }, item: j.item || old.item, merchandisingFollowUp: { ...old.merchandisingFollowUp, presentStatus: j.status, merchandiser: j.merch, ppStatus: j.pp, ppSentDate: j.ppSent, remarks: j.remarks }, planning: { ...old.planning, ...clean(planning) },
    production: { ...old.production, fabricRequired: j.fabricReq || undefined, fabricReceived: cutKg || undefined, fabricBalance: j.fabricReq ? r2(Math.max(0, j.fabricReq - cutKg)) : undefined },
    sectionData: { ...old.sectionData, trims: j.trims ? { ...old.sectionData?.trims, status: j.trims.status, remarks: j.trims.remarks, planEnd: j.trims.due } : old.sectionData?.trims, sizeSet: j.size ? { ...j.size, key: undefined } : old.sectionData?.sizeSet },
    // A bulletin with its operations, made in the ERP, says more than a line of the summary.
    ieBulletin: old.ieBulletin?.operations?.length || !b ? old.ieBulletin : { ...old.ieBulletin, status: 'RELEASED', smv: b.smv, machineQty: b.machines, targetPerHour: b.tgt, workingHours: 8, dailyTarget: b.tgt ? b.tgt * 8 : undefined, cuttingSmv: b.cutSmv, garment: b.item, bulletinDate: b.on, dataSource: 'FACTORY_FILES' },
    ganttPlan: old.ganttPlan?.locked ? old.ganttPlan : gantt || old.ganttPlan,
  });
}
/** The T&A status says how far the papers are too: with a test cut the file is handed over, with "PPM Due" the size set is finished, with "Need Cut" the PP meeting is held. */
function stepsOf(j: Job): Partial<Record<(typeof STEPS)[number], string>> {
  const s = String(j.status).toLowerCase(), told = before(j.status || ''), size = String(j.size?.status || '').toLowerCase(), cut = j.totals.cut > 0 || /cut (ok|run)/.test(s), pp = !!j.size?.ppmDone || cut || (told === 6 && !/\b(fb|fab)\b/.test(s)), set = pp || told === 5 || /report ok|direct bulk|ppm d/.test(size), file = set || told >= 1 || !!j.size?.fileIn, pre = set || told >= 2, any = j.dates.po || j.dates.ta || '';
  const done = (yes: unknown, d?: string) => (yes ? d || any || '2026-01-01' : undefined);
  return { ORDER: done(1, j.dates.po), CAD: done(j.size?.cadDone || file, j.size?.cadDone), IE: done(j.bulletin, j.bulletin?.on), PP_SAMPLE: done(/ok|apv|app/i.test(j.pp) || file, j.ppSent), THREAD: done(cut), FABRIC_SHEET: done(j.approved, j.dates.ta), TNA: done(j.approved, j.dates.ta), FILE_HANDOVER: done(file, j.size?.fileIn || j.dates.file), PRE_PRODUCTION: done(pre, j.size?.fileIn), SIZE_SET: done(set, j.size?.reportOn), PP_MEETING: done(pp, j.size?.ppmDone || j.dates.ppm) };
}

/** Orders, styles, colours, dates and the pieces of every step. */
async function writeJobs(tx: Tx, a: Actor, m: Merged, find: Finder, today: string, since?: Date) {
  const factories = new Map((await tx.factory.findMany({ select: { id: true, code: true } })).map((f) => [f.code, f.id])), buyers = new Map<string, string>();
  for (const name of new Set(m.jobs.map((j) => j.buyer))) { const code = name.slice(0, 80); buyers.set(name, (await tx.buyer.upsert({ where: { code }, update: {}, create: { code, name, active: name !== 'Buyer not given' } })).id); }
  // A job that somebody has already opened in the ERP, "ONL 50015", is the same job as 50015 of the sheets.
  const have = new Map<string, { id: string; styles: any[] }>(); for (const o of await tx.order.findMany({ select: { id: true, jobNo: true, styles: { select: { id: true, styleNo: true, sourceMetadata: true } } } })) { const k = firstJob(o.jobNo); if (k && !have.has(k)) have.set(k, o); }
  // The merchandisers of the sheets have to be people of the ERP, so that the lists can be filtered by them. Somebody new comes in without a sign-in; Users & Masters opens it.
  const users = new Map((await tx.user.findMany({ where: { roles: { some: { role: { code: { startsWith: 'MERCH' } } } } }, select: { id: true, name: true }, orderBy: { active: 'asc' } })).map((u) => [u.name.trim().toLowerCase(), u.id])), merchRole = await tx.role.findFirst({ where: { code: 'MERCH_BULK' }, select: { id: true } });
  if (merchRole) for (const name of new Set(m.jobs.map((j) => j.merch.trim()).filter(Boolean))) if (!users.has(name.toLowerCase())) { const email = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@merchandiser.invalid`; users.set(name.toLowerCase(), (await tx.user.upsert({ where: { email }, update: {}, create: { email, name, active: false, passwordHash: '!', roles: { create: { roleId: merchRole.id } } } })).id); }
  const styleOf = new Map<string, string>(), orders: any[] = [], orderFix: any[] = [], styles: any[] = [], styleFix: any[] = [], colours: any[] = [], pos: any[] = [], steps: any[] = [], id = (t: string, k: string) => `${MARK}${t}_${k.replace('|', '_')}`;
  for (const j of m.jobs) {
    const old = have.get(j.key), same = old?.styles.find((s) => s.styleNo === j.style) || old?.styles[0], orderId = old?.id || id('o', j.key), styleId = same?.id || id('s', j.key), factoryId = factories.get(j.factory) || [...factories.values()][0], merchandiserId = users.get(j.merch.trim().toLowerCase()) || null; styleOf.set(j.key, styleId);
    if (old) orderFix.push({ id: orderId, totalQty: j.qty, buyerId: buyers.get(j.buyer), factoryId, merchandiserId }); else orders.push({ id: orderId, jobNo: j.jobNo, factoryId, buyerId: buyers.get(j.buyer), merchandiserId, source: 'IMPORT', totalQty: j.qty, createdById: a.id, confirmedAt: at(j.dates.po) || new Date(), sourceMetadata: toJson({ factoryFiles: true }) });
    const row = { id: styleId, orderId, styleNo: j.style, itemDescription: (j.desc || j.item || '').slice(0, 400) || null, quantity: j.qty, printEmbType: j.printEmb, printEmbDesc: j.printEmbDesc.slice(0, 500) || null, planningItemDesc: (j.desc || j.item || '').slice(0, 300) || null, sourceMetadata: toJson(metaOf(same?.sourceMetadata || {}, j, find, today)) };
    if (same) styleFix.push({ ...row, styleNo: same.styleNo }); else styles.push(row);
    if (!same || same.id.startsWith(MARK)) { // the colours, sizes and purchase orders that merchandising entered stay as they are
      const seen = new Set<string>(); j.colours.forEach((c, i) => { let name = c.colour || 'All colours'; if (seen.has(name)) name = `${name} (${i + 1})`; seen.add(name); colours.push({ id: `${id('c', j.key)}_${i}`, styleId, color: name, size: 'ALL', qty: c.qty }); });
      pos.push({ id: id('p', j.key), styleId, poNumber: 'IMPORT-MASTER', referenceType: 'IMPORTED_TNA', totalQty: j.qty, ccd: at(closing(j)), shipmentDate: at(lastDate(j)) });
    }
    if (j.approved && j.totals.shipped < j.qty * 0.95) { const s = stepsOf(j), map = Object.fromEntries(STEPS.map((x) => [x, s[x] ? 'DONE' : ['IE', 'CAD', 'PP_SAMPLE'].includes(x) ? 'READY' : 'WAIT'])) as StepMap; recompute(map); for (const step of STEPS) steps.push({ id: `${id('m', j.key)}_${step}`, styleId, step, status: map[step], doneAt: at(s[step]), data: toJson({ factoryFiles: true, ...(step === 'FABRIC_SHEET' && s[step] && (j.fabricReq > 0 || j.totals.cut > 0) && { release: { at: at(j.dates.knitStart || s[step]), by: 'Factory reports', totalFinishKg: j.fabricReq } }) }) }); }
  }
  await tx.styleBreakdown.deleteMany({ where: { id: { startsWith: MARK } } }); await tx.purchaseOrder.deleteMany({ where: { id: { startsWith: MARK }, cartonMoves: { none: {} } } });
  // An order with cartons in the Finished Goods Warehouse keeps its row, so that they keep their place.
  const stay = new Set((await tx.purchaseOrder.findMany({ where: { id: { startsWith: MARK } }, select: { id: true } })).map((p) => p.id));
  for (const p of pos) if (stay.has(p.id)) await tx.purchaseOrder.update({ where: { id: p.id }, data: { totalQty: p.totalQty, ccd: p.ccd, shipmentDate: p.shipmentDate } });
  await many(orders, (data) => tx.order.createMany({ data })); await many(styles, (data) => tx.style.createMany({ data }), 500);
  await many(orderFix, (p) => tx.$executeRaw`UPDATE "Order" o SET "totalQty" = x."totalQty", "buyerId" = x."buyerId", "factoryId" = x."factoryId", "merchandiserId" = coalesce(o."merchandiserId", x."merchandiserId"), "updatedAt" = now() FROM jsonb_to_recordset(${JSON.stringify(p)}::jsonb) AS x(id text, "totalQty" int, "buyerId" text, "factoryId" text, "merchandiserId" text) WHERE o.id = x.id`);
  await many(styleFix, (p) => tx.$executeRaw`UPDATE "Style" s SET "styleNo" = x."styleNo", "itemDescription" = coalesce(x."itemDescription", s."itemDescription"), quantity = x.quantity, "printEmbType" = CASE WHEN s."sourceMetadata" ? 'garment' THEN s."printEmbType" ELSE x."printEmbType" END, "printEmbDesc" = CASE WHEN s."sourceMetadata" ? 'garment' THEN s."printEmbDesc" ELSE coalesce(x."printEmbDesc", s."printEmbDesc") END, "planningItemDesc" = coalesce(s."planningItemDesc", x."planningItemDesc"), "sourceMetadata" = x."sourceMetadata" FROM jsonb_to_recordset(${JSON.stringify(p)}::jsonb) AS x(id text, "styleNo" text, "itemDescription" text, quantity int, "printEmbType" text, "printEmbDesc" text, "planningItemDesc" text, "sourceMetadata" jsonb) WHERE s.id = x.id`, 500);
  await many(colours, (data) => tx.styleBreakdown.createMany({ data })); await many(pos.filter((p) => !stay.has(p.id)), (data) => tx.purchaseOrder.createMany({ data }));
  // Print and embroidery that Planning entered by part in the ERP (sourceMetadata.garment) are kept above.
  // A step that is over stays over; the sheets only add what they know.
  await many(steps, (p) => tx.$executeRaw`INSERT INTO "MerchStep" (id, "styleId", step, status, data, "doneAt", "updatedAt") SELECT x.id, x."styleId", x.step, x.status, x.data, x."doneAt", now() FROM jsonb_to_recordset(${JSON.stringify(p)}::jsonb) AS x(id text, "styleId" text, step text, status text, data jsonb, "doneAt" timestamp) ON CONFLICT ("styleId", step) DO UPDATE SET status = excluded.status, "doneAt" = excluded."doneAt", "updatedAt" = now() WHERE "MerchStep".status <> 'DONE' AND (excluded.status = 'DONE' OR ("MerchStep".status = 'WAIT' AND excluded.status = 'READY'))`, 2000);

  // ---- pieces ----
  await tx.productionEntry.deleteMany({ where: { id: { startsWith: MARK } } });
  const typed = new Map<string, number>(); for (const r of await tx.productionEntry.groupBy({ by: ['styleId', 'color', 'process'], where: { entryDate: { lte: at(m.asOf)! } }, _sum: { qty: true } })) typed.set(`${r.styleId}|${r.color}|${r.process}`, r._sum.qty || 0);
  const entries: any[] = []; let k = 0;
  for (const j of m.jobs) for (const x of j.moves) {
    // The reports count what was typed here up to their day as well: it is taken off, never counted twice.
    const key = `${styleOf.get(j.key)}|${x.colour}|${x.process}`, own = typed.get(key) || 0, off = Math.min(Math.max(0, own), x.qty), qty = x.qty - off + Math.max(0, -own); if (own) typed.set(key, own > 0 ? own - off : 0); if (qty <= 0) continue;
    const line = x.process === 'INPUT' || x.process === 'SEW' ? lineText(find, x.factory || j.factory, x.line) : null;
    entries.push({ id: `${MARK}e${++k}`, entryDate: at(x.date), process: x.process, styleId: styleOf.get(j.key), color: x.colour, qty, lineId: line?.ids[0] || null, lineName: line?.line || null, party: x.party || null, poNo: x.po || null, shipMode: x.mode ? (/air/i.test(x.mode) ? (/sea/i.test(x.mode) ? 'SEA_AIR' : 'AIR') : /road/i.test(x.mode) ? 'ROAD' : 'SEA') : null, challanNo: x.challan || null, cartons: x.cartons || null, remarks: x.assumed ? ASSUMED : x.opening ? BROUGHT : null, createdById: a.id, createdByName: 'Factory reports' });
  }
  await many(entries, (data) => tx.productionEntry.createMany({ data }), 2000);
  return { styleOf, orders: orders.length, updated: orderFix.length, entries: entries.length, dropped: since ? await dropJobs(tx, since, [...styleOf.values()]) : undefined };
}

/** A report was taken back: the jobs that only it had brought go, unless somebody has worked on them. Those are named. */
async function dropJobs(tx: Tx, since: Date, still: string[]) {
  const has = new Set(still), late = (await tx.order.findMany({ where: { id: { startsWith: MARK }, createdAt: { gte: since } }, include: { styles: { select: { id: true } } } })).filter((o) => !o.styles.some((s) => has.has(s.id))); if (!late.length) return { gone: 0, kept: [] as string[] };
  await tx.merchStep.deleteMany({ where: { id: { startsWith: MARK }, styleId: { in: late.flatMap((o) => o.styles.map((s) => s.id)) } } });
  const used = async (table: string, ids: string[]) => {
    const links = await tx.$queryRaw<{ t: string; c: string }[]>`SELECT c.relname::text t, a.attname::text c FROM pg_constraint x JOIN pg_class c ON c.oid = x.conrelid JOIN pg_class p ON p.oid = x.confrelid JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = x.conkey[1] WHERE x.contype = 'f' AND x.connamespace = current_schema()::regnamespace AND p.relname = ${table}`, out = new Set<string>();
    for (const l of links) if (!(table === 'Order' && l.t === 'Style')) for (const r of await tx.$queryRaw<{ v: string }[]>`SELECT DISTINCT ${Prisma.raw(`"${l.c}"`)} v FROM ${Prisma.raw(`"${l.t}"`)} WHERE ${Prisma.raw(`"${l.c}"`)} = ANY(${ids})`) out.add(r.v); return out;
  };
  const style = await used('Style', late.flatMap((o) => o.styles.map((s) => s.id))), order = await used('Order', late.map((o) => o.id)), free = late.filter((o) => !order.has(o.id) && !o.styles.some((s) => style.has(s.id)));
  await tx.style.deleteMany({ where: { orderId: { in: free.map((o) => o.id) } } }); await tx.order.deleteMany({ where: { id: { in: free.map((o) => o.id) } } });
  return { gone: free.length, kept: late.filter((o) => !free.includes(o)).map((o) => o.jobNo) };
}

/** What every line made on every day, IE's targets and the quality reports. */
async function writeDays(tx: Tx, a: Actor, m: Merged, find: Finder, styleOf: Map<string, string>, files: Map<Kind, string>) {
  const jobNo = new Map(m.jobs.map((j) => [j.key, j])), records = new Map<string, any>(), targets: any[] = [], source = files.get('MIS') || 'Daily MIS'; let k = 0;
  const days = [...new Set(m.mis.map((x) => x.date))].map((d) => at(d)!);
  for (const { date, key, keys, row: r } of m.mis) {
    const l = find('NFL', r.line), j = jobNo.get(key)!, id = `${MARK}${date}_${r.line}`;
    records.set(id, { id, date: at(date), factoryCode: 'NFL', floorCode: r.floor || l?.floor || null, lineCode: r.line, jobNo: j.jobNo, styleNo: j.style, smv: r.smv || null, employee: r.people || null, operator: r.op || 0, helper: r.hel || 0, finishing: r.fin || 0, normalWorkers: r.people || null, normalHours: r.hours || null, overtimeHours: r.ot || 0, spentMinutes: r.spent || null, cumulativeSpentMinutes: r.spentAll || null, targetEfficiencyPct: r.tgtPct || null, targetPerHour: r.tph || null, dailyTarget: r.tgt || null, hourlyOutput: r.hour || [], totalOutput: r.made || 0, cumulativeOutput: r.cum || null, efficiencyPct: r.eff || 0, cumulativeEfficiencyPct: r.effAll || null, achievedProducedMinutes: r.prodMin || null, cumulativeAchievedMinutes: r.prodMinAll || null, productivity: r.op ? r.made / r.op : null, remarks: r.remarks || null, sourceFileName: source, sourceSheet: date, extra: toJson({ job: r.job, jobs: keys.map((x) => jobNo.get(x)!.jobNo), input: r.ttlIn, output: r.ttlOut, wip: r.wip }) });
    if (l && r.tgt) targets.push({ id: `${MARK}t${++k}`, date: at(date), factoryCode: 'NFL', floorCode: l.floor, lineCode: r.line, jobNo: j.jobNo, styleNo: j.style, styleId: styleOf.get(key) || null, smv: r.smv || 0, effectiveSmv: r.smv || 0, wipQty: r.wip || 0, manpower: r.people || 0, plannedHours: r.hours || 8, targetEfficiency: r.tgtPct || 0, targetPerHour: r.tph || 0, finalTarget: r.tgt, actualOutput: r.made || 0, status: 'RELEASED', createdByName: 'Factory reports', releasedByName: 'Factory reports', releasedAt: at(date) });
  }
  // MIS of the same days that came in another way is replaced: a line has one MIS row a day.
  if (days.length) await tx.misPerformanceRecord.deleteMany({ where: { factoryCode: 'NFL', date: { in: days }, sourceFileName: { not: null } } });
  await tx.ieTargetEntry.deleteMany({ where: { id: { startsWith: MARK } } });
  await many([...records.values()], (data) => tx.misPerformanceRecord.createMany({ data, skipDuplicates: true }), 500);
  const byHand = new Set((await tx.ieTargetEntry.findMany({ where: { date: { in: days } }, select: { date: true, lineCode: true } })).map((x) => `${+x.date}|${x.lineCode}`)); await many(targets.filter((x) => !byHand.has(`${+x.date}|${x.lineCode}`)), (data) => tx.ieTargetEntry.createMany({ data }));

  const checks: any[] = [], sections: any[] = [], needles: any[] = [], who = { createdById: a.id, createdByName: 'Factory reports' };
  for (const q of m.quality) {
    const r = q.row, l = find('NFL', r.line), styleId = styleOf.get(q.key), base = { id: `${MARK}q${++k}`, lineId: l?.ids[0] || null, lineName: l?.line || r.line, ...who };
    if (q.kind === 'NEEDLE') { if (l) needles.push({ ...base, logDate: at(q.date), machines: r.machines || null, changed: r.changed || 0, broken: r.broken || 0, missing: r.missing || 0 }); continue; }
    if (!styleId) continue; const checked = Math.max(r.checked || 0, r.defective || 0); if (!checked) continue;
    if (q.kind === 'END_LINE') checks.push({ ...base, checkDate: at(q.date), checkType: 'END_LINE', styleId, checkedQty: checked, defectiveQty: r.defective || 0, totalDefects: Math.max(r.total || 0, r.defective || 0), defects: r.defects });
    else if (q.kind === 'CUT_FEEDBACK') sections.push({ ...base, checkDate: at(q.date), stage: 'CUT_FEEDBACK', styleId, lotQty: r.lot || null, checkedQty: checked, defectiveQty: r.defective || 0, totalDefects: Math.max(r.total || 0, r.defective || 0), defects: r.defects || [], rectifiedQty: r.fixed || 0 });
    else if (q.kind === 'LINE_AUDIT') sections.push({ ...base, checkDate: at(q.date), stage: 'LINE_AUDIT', styleId, lotQty: r.lot || null, checkedQty: checked, defectiveQty: r.total || 0, totalDefects: r.total || 0, defects: [], result: (r.fail || 0) > (r.pass || 0) ? 'FAIL' : 'PASS', remarks: `${r.pass || 0} audits passed, ${r.fail || 0} failed` });
  }
  for (const t of [tx.qualityCheck, tx.sectionCheck, tx.needleLog] as any[]) await t.deleteMany({ where: { id: { startsWith: MARK } } });
  await many(checks, (data) => tx.qualityCheck.createMany({ data })); await many(sections, (data) => tx.sectionCheck.createMany({ data })); await many(needles, (data) => tx.needleLog.createMany({ data }));
  return { mis: records.size, checks: checks.length + sections.length + needles.length };
}

/** Knitting lines, and the greige store that receives from them. */
async function writeKnitting(tx: Tx, rows: any[], fabric: any[], shipped: Set<string>, since?: Date) {
  if (!rows.length && !since) return { knit: 0 };
  const made = new Map((await tx.knitProduction.groupBy({ by: ['knitLineId'], _sum: { knittedKg: true } })).map((x) => [x.knitLineId, n(x._sum.knittedKg)])), old = await tx.knitLine.findMany({ where: { source: 'EXECUTION_REPORT' } });
  const keyOf = (x: any) => [x.jobCode, x.colour, x.fabric, x.gsm || '', x.yarnCount || ''].join('|').toUpperCase(), free = new Map<string, any[]>(); for (const l of old) free.set(keyOf(l), [...(free.get(keyOf(l)) || []), l]);
  const add: any[] = [], fix: any[] = [], used = new Set<string>(); let k = old.length;
  for (const r of rows) {
    const data = { buyer: r.buyer || '-', jobCode: r.job, colour: r.colour || '-', fabric: r.fabric, fabricType: r.fabric.slice(0, 60), gsm: r.gsm || null, dia: r.mcDia || null, countType: r.countType || null, yarnCount: r.count || null, brand: r.brand || null, yarnLot: r.lot || null, finishWidth: r.dia || null, orderKg: r.order, mode: /^nfl$|^ncl$/i.test(r.factory || '') ? 'IN_HOUSE' : /p\.? ?due|^stock$|^$/i.test(r.factory || '') ? 'IN_HOUSE' : 'OUTSOURCE', stage: 'ACTIVE', fosDate: at(r.fos), slot: r.slot || null, season: r.season || null, taClose: at(r.end), shipDate: at(r.ship), remarks: [r.factory && !/^n[fc]l$/i.test(r.factory) ? `Factory: ${r.factory}` : '', r.remarks].filter(Boolean).join(' · ') || null };
    const hit = free.get(keyOf(data))?.shift(), id = hit?.id || `${MARK}k${++k}`; used.add(id); const row = { id, source: 'EXECUTION_REPORT', ...data, openingKnitKg: Math.max(0, r2(n(r.made) - (made.get(id) || 0))) }; (hit ? fix : add).push(row);
  }
  await many(add, (data) => tx.knitLine.createMany({ data })); for (const { id, ...data } of fix) { const had = old.find((o) => o.id === id)!; if (n(had.openingKnitKg) !== data.openingKnitKg || n(had.orderKg) !== data.orderKg || had.remarks !== data.remarks) await tx.knitLine.update({ where: { id }, data }); }
  if (since) await tx.knitLine.deleteMany({ where: { id: { startsWith: MARK, notIn: [...used] }, createdAt: { gte: since }, jobId: null, queue: null, outside: null, production: { none: {} }, notes: { none: {} }, inspections: { none: {} } } });

  // Greige store: received = what knitting delivered; given to dyeing as soon as the fabric report shows the colour dyed.
  const dyed = new Map<string, number>(); for (const f of fabric) if (f.c && (f.dt || f.db || f.vt)) dyed.set(`${firstJob(f.j)}|${colourKey(f.c)}`, 1);
  const lines = rows.map((r) => ({ m: r.month || undefined, b: r.buyer, j: r.job, c: r.colour || '-', ft: r.fabric, gsm: r.gsm, dia: r.dia, yb: r.brand, yl: r.lot, fq: r.order, gq: r.order, rq: r.delivered, rd: r.done || (r.delivered ? r.end || r.fos : undefined), ...(r.delivered && (dyed.has(`${r.key}|${colourKey(r.colour)}`) || shipped.has(r.key)) ? { iq: r.delivered } : {}), kc: r.factory, ks: r.start, ke: r.end, sl: r.slot }));
  await storeLines(tx, 'GREIGE', 'G', lines, (x) => [x.b, x.j, x.c, x.ft, x.gsm, x.yl].join('|'), since);
  return { knit: rows.length };
}
/** Lines of a store keep their position, because the store's own records point to it: known ones are changed, new ones go to the end. */
async function storeLines(tx: Tx, desk: 'GREIGE' | 'FINISHED', kind: string, rows: any[], keyOf: (x: any) => string, since?: Date) {
  const old = await tx.storeLine.findMany({ where: { desk, kind }, orderBy: { sourceRow: 'asc' } }), free = new Map<string, number[]>(); for (const l of old) free.set(keyOf(l.data), [...(free.get(keyOf(l.data)) || []), l.sourceRow]);
  let next = (old[old.length - 1]?.sourceRow ?? -1) + 1; const add: any[] = [], fix: any[] = [], at_: number[] = [];
  for (const x of rows) { const data = toJson(clean(x)), hit = free.get(keyOf(data))?.shift(); if (hit !== undefined) { fix.push({ r: hit, d: data }); at_.push(hit); } else { add.push({ id: `${MARK}${kind}${next}`, desk, kind, sourceRow: next, data }); at_.push(next++); } }
  await many(add, (data) => tx.storeLine.createMany({ data }), 2000); await many(fix, (p) => tx.$executeRaw`UPDATE "StoreLine" l SET data = x.d FROM jsonb_to_recordset(${JSON.stringify(p)}::jsonb) AS x(r int, d jsonb) WHERE l.desk = ${desk} AND l.kind = ${kind} AND l."sourceRow" = x.r`, 2000);
  if (since) { // the last lines go when only a report that was taken back had them and nothing points to one of them
    const late = await tx.storeLine.findMany({ where: { desk, kind, id: { startsWith: MARK }, createdAt: { gte: since }, sourceRow: { notIn: at_ } }, select: { id: true, sourceRow: true } }), text = JSON.stringify((await tx.storeSlice.findMany({ where: { desk, slice: { not: 'cut' } } })).map((s) => s.data)), own = JSON.stringify(((await tx.storeSlice.findUnique({ where: { desk_slice: { desk, slice: 'cut' } } }))?.data as any[] || []).filter?.((x) => !String(x.id).startsWith(MARK)) || []);
    if (late.length && !late.some((l) => new RegExp(`"i":${l.sourceRow}\\b|"${kind}?${l.sourceRow}"`).test(text + own)) && !at_.some((x) => x > Math.min(...late.map((l) => l.sourceRow)))) await tx.storeLine.deleteMany({ where: { id: { in: late.map((l) => l.id) } } });
  }
  return at_;
}
/** Finished fabric store: what dyeing delivered, and what went to cutting by the store's own stock report. */
async function writeFinished(tx: Tx, fabric: any[], stock: any[], jobs: Map<string, Job>, asOf: string, since?: Date) {
  const rows = fabric.filter((f) => f.c); if (!rows.length && !since) return;
  const KEEP = ['m', 'b', 'j', 'st', 'c', 'f', 'gsm', 'dia', 'ap', 'rb', 'rl', 'rs', 'vb', 'vl', 'vs', 'ch', 'ae', 'df', 'tpe', 'sl', 'mr'], at_ = await storeLines(tx, 'FINISHED', 'F', rows.map((f) => Object.fromEntries(KEEP.map((k) => [k, f[k]]))), (x) => [x.b, x.j, x.c, x.f, x.gsm, x.sl].join('|'), since);
  const books = new Map<string, { inB: number; outB: number; inR: number; outR: number }>(); for (const s of stock) { const k = `${s.key}|${colourKey(s.colour)}`, b = books.get(k) || { inB: 0, outB: 0, inR: 0, outR: 0 }; for (const f of ['inB', 'outB', 'inR', 'outR'] as const) b[f] += n(s[f]); books.set(k, b); }
  const slice = await tx.storeSlice.findUnique({ where: { desk_slice: { desk: 'FINISHED', slice: 'cut' } } }), own = ((slice?.data as any[]) || []).filter((x) => !String(x.id).startsWith(MARK)), typed = new Map<number, number>(); for (const x of own) if ((x.d || '') <= asOf) typed.set(x.i, (typed.get(x.i) || 0) + n(x.body) + n(x.lrib) + n(x.sj));
  const out: any[] = [];
  rows.forEach((f, i) => {
    const j = jobs.get(firstJob(f.j)), b = books.get(`${firstJob(f.j)}|${colourKey(f.c)}`), cut = j ? Math.min(1, j.totals.cut / Math.max(1, j.qty)) : 0, share = (o: number, q: number) => (b && q ? Math.min(1, o / q) : cut > 0.95 ? 1 : cut), left = Math.max(0, typed.get(at_[i]) || 0), body = r2(Math.max(0, n(f.vb) * share(b?.outB || 0, b?.inB || 0) - left)), lrib = r2(n(f.vl) * share(b?.outR || 0, b?.inR || 0)), sj = r2(n(f.vs) * share(b?.outB || 0, b?.inB || 0));
    if (body + lrib + sj > 0) out.push({ id: `${MARK}${at_[i]}`, i: at_[i], d: j?.dates.cutStart && j.dates.cutStart < asOf ? j.dates.cutStart : asOf, body, lrib, sj, by: 'Store report' });
  });
  const data = toJson([...out, ...own]); await tx.storeSlice.upsert({ where: { desk_slice: { desk: 'FINISHED', slice: 'cut' } }, update: { data, version: { increment: 1 } }, create: { desk: 'FINISHED', slice: 'cut', data, version: 1 } });
}

/** Puts the newest reports together and brings the whole ERP to them. */
export async function applyFiles(prisma: PrismaService, a: Actor, today: string, wipe: boolean, until?: string, /** a report uploaded then was taken back */ since?: Date) {
  const before = (await prisma.factoryFile.findUnique({ where: { kind_part: { kind: 'RESULT', part: '' } } }))?.data as any, shippedTo: string = until ?? before?.shippedTo ?? ''; // stays from one import to the next
  const stored = await prisma.factoryFile.findMany({ where: { kind: { notIn: ['RESULT', SHIP_PLAN] } }, orderBy: [{ kind: 'asc' }, { part: 'asc' }] }); if (!stored.length) throw new Error('Give the reports first');
  const pieces = stored.map((f) => ({ kind: f.kind as Kind, part: f.part, date: f.reportDate, rows: f.data as any[] })) as Piece[], rowsOf = (k: Kind) => pieces.filter((p) => p.kind === k).flatMap((p) => p.rows), m = mergeFiles(pieces, today, shippedTo), files = new Map(stored.map((f) => [f.kind as Kind, f.fileName]));
  if (!m.jobs.length) throw new Error('There is no job in these reports. Give the T&A Plan & Execution Summary first');
  const find = lineFinder(await sewingPlaces(prisma)), jobs = new Map(m.jobs.map((j) => [j.key, j])), shipped = new Set(m.jobs.filter((j) => j.totals.cut >= j.qty * 0.95).map((j) => j.key));
  const done = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('factory-files'))`; if (wipe) await clear(tx);
    const jobsDone = await writeJobs(tx, a, m, find, today, since), days = await writeDays(tx, a, m, find, jobsDone.styleOf, files), knit = await writeKnitting(tx, rowsOf('KNITTING'), rowsOf('FABRIC'), shipped, since); await writeFinished(tx, rowsOf('FABRIC'), rowsOf('FABRIC_STOCK'), jobs, m.asOf, since);
    await applyShipPlans(tx); const { styleOf: _, ...counts } = jobsDone; return { ...counts, ...days, ...knit };
  }, { timeout: 600_000, maxWait: 20_000 });
  const req = { user: { ...a, roles: ['ADMIN'] } }, fabricDate = stored.find((f) => f.kind === 'FABRIC')?.reportDate || '', failed: string[] = [];
  const own = async (name: string, run: () => Promise<unknown>) => { try { await run(); } catch (e: any) { failed.push(`${name}: ${e?.message || e}`); } };
  if (rowsOf('FABRIC').length) await own('Dyeing', () => new DyeingDeskController(prisma).importReport(req, { date: fabricDate && fabricDate <= today ? fabricDate : today, file: files.get('FABRIC')!, lines: rowsOf('FABRIC') } as any));
  const samples = stored.find((f) => f.kind === 'SAMPLES'); if (samples) await own('Samples', () => new SampleScheduleController(prisma).load(req, { month: samples.part || today.slice(0, 7), rows: samples.data as any[], file: samples.fileName } as any));
  await own('Quota', () => loadQuotaFiles(prisma, stored, a.name || null));
  const sum = (f: (j: Job) => number) => m.jobs.reduce((x, j) => x + f(j), 0), result = {
    at: new Date().toISOString(), by: a.name || '', asOf: m.asOf, shippedTo, wiped: wipe, jobs: m.jobs.length, ...done, fabricLines: rowsOf('FABRIC').length, planned: m.jobs.filter((j) => j.plan.length).length,
    pieces: { order: sum((j) => j.qty), cut: sum((j) => j.totals.cut), input: sum((j) => j.totals.input), sewn: sum((j) => j.totals.sewn), shipped: sum((j) => j.totals.shipped) }, notes: m.notes, differ: m.differ, failed,
  };
  await prisma.factoryFile.upsert({ where: { kind_part: { kind: 'RESULT', part: '' } }, update: { data: toJson(result), reportDate: m.asOf, uploadedAt: new Date(), uploadedByName: a.name || null }, create: { kind: 'RESULT', fileName: '-', data: toJson(result), reportDate: m.asOf, uploadedByName: a.name || null } });
  await prisma.auditLog.create({ data: { userId: a.id, action: 'FACTORY_FILES_APPLIED', entityType: 'FACTORY_FILES', entityId: m.asOf, after: toJson(result) } });
  return result;
}
/** Day of the newest report of a kind, for pages that say how old their figures are. */
export async function fileDay(prisma: { factoryFile: PrismaService['factoryFile'] }, kind: Kind) { return (await prisma.factoryFile.findFirst({ where: { kind }, orderBy: { reportDate: 'desc' }, select: { reportDate: true } }))?.reportDate || ''; }
