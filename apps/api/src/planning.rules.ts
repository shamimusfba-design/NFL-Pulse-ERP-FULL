import { buyerLead, daysOf, kindsOf, says } from './planning-records/lead.rules';
import { buyerName } from './buyer-name';
import { FLOW, flowTitle } from './tasks/flow.rules';

export const TA_DATE_FIELDS = [
  'orderConfirmDate', 'yarnInhouseDate', 'ppSampleApprovalDate',
  'yarnDyeingStart', 'yarnDyeingEnd', 'knittingStart', 'knittingEnd',
  'dyeingFinishingStart', 'dyeingFinishingEnd', 'aopStart', 'aopEnd',
  'trimsInhouseDate', 'fileHandoverDate', 'ppMeetingDate',
  'testCuttingDate',
  'cuttingStart', 'cuttingEnd', 'printingStart', 'printingEnd',
  'stoneStart', 'stoneEnd', 'embroideryStart', 'embroideryEnd',
  'sewingStartDate', 'sewingEnd', 'garmentWashStart', 'garmentWashEnd',
  'finishingStart', 'finishingEnd', 'preFinalInspection', 'finalInspection', 'exFactoryDate', 'cargoClosingDate',
] as const;

export type TaDateField = typeof TA_DATE_FIELDS[number];

export type HolidayEntry = {
  date: string; // YYYY-MM-DD
  name: string;
  factor?: number; // 0 = full closure (default), 0.5 = half day, 1 = the factory works, also on a Sunday
  work?: 'GENERAL' | 'OT'; // how an opened day is worked
  floor?: string; // "NFL|Sewing-01": only on this sewing floor
};
/** Days without work, from the weekly Sunday and the list of days. A day that is in the list with work on it is open, also a Sunday. Days of one floor count only after `holidaysOn`. */
export function offDays(holidays: HolidayEntry[] = []) {
  const days = new Map(holidays.filter((h) => h?.date && !h.floor).map((h) => [String(h.date).slice(0, 10), Number(h.factor ?? 0) > 0]));
  return (day: string, sunday = true) => (days.has(day) ? !days.get(day) : sunday && new Date(day).getUTCDay() === 0);
}
/** The days of one sewing floor: those of the factory, and over them its own. */
export const holidaysOn = (holidays: HolidayEntry[], floor?: string | null): HolidayEntry[] => [...holidays.filter((h) => !h.floor), ...holidays.filter((h) => h.floor && h.floor === floor).map(({ floor: _, ...h }) => h)];
/** The same as a set of dates for the follow-ups: closed days, and "+day" for a day that was opened. */
export const closedSet = (holidays: HolidayEntry[] = []) => new Set(holidays.filter((h) => !h.floor).map((h) => `${Number(h.factor ?? 0) > 0 ? '+' : ''}${String(h.date).slice(0, 10)}`));
export const isOffDay = (day: string, closed: { has(d: string): boolean }) => closed.has(day) || (new Date(day).getUTCDay() === 0 && !closed.has(`+${day}`));

export type TaActivityTrack = {
  actualStart?: string;
  actualFinish?: string;
  status?: 'PENDING' | 'IN_PROGRESS' | 'DONE' | 'DELAYED' | 'FAILED';
  delayReason?: string;
  remarks?: string;
};

export type TaProcessRow = {
  key: string;
  label: string;
  startField?: TaDateField;
  endField?: TaDateField;
  dateField?: TaDateField;
  duration: number;
  minDuration: number;
  /** free days after the step before; minus when the two overlap */
  slackBefore: number;
  minSlack: number;
  basis: string;
};

export function addDays(date: Date, days: number) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

export function iso(date: Date) {
  return date.toISOString();
}

export function dateOnly(value?: string | Date | null) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

export function dayOnlyUtc(value: Date) {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

export function inclusiveDays(a: Date, b: Date) {
  return Math.floor((dayOnlyUtc(b).getTime() - dayOnlyUtc(a).getTime()) / 86400000) + 1;
}

export function diffDays(plannedIso?: string | null, actualIso?: string | null): number | null {
  if (!plannedIso || !actualIso) return null;
  const p = new Date(plannedIso);
  const a = new Date(actualIso);
  if (Number.isNaN(p.getTime()) || Number.isNaN(a.getTime())) return null;
  return Math.round((dayOnlyUtc(a).getTime() - dayOnlyUtc(p).getTime()) / 86400000);
}

/**
 * Earliest CCD across all POs on a style.
 */
export function firstCcd(style: any): Date | null {
  const values = (style?.purchaseOrders || [])
    .map((p: any) => p.ccd || p.cargoClosingDate || p.shipmentDate)
    .filter(Boolean)
    .map((v: any) => new Date(v))
    .filter((d: Date) => !Number.isNaN(d.getTime()));
  values.sort((a: Date, b: Date) => a.getTime() - b.getTime());
  return values[0] || null;
}

export function slotForDate(date: Date) {
  const day = date.getUTCDate();
  return day <= 10 ? 1 : day <= 20 ? 2 : 3;
}

export function monthKey(date: Date) {
  return date.toISOString().slice(0, 7);
}

export function daysInMonth(year: number, monthIndex: number) {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

/**
 * Computes effective working days in a 10-day slot (1: 1-10, 2: 11-20, 3: 21-end).
 * - Weekly holiday is Sunday (`getUTCDay() === 0`), applying `sundayFactor` (e.g., 0.5 for Knitting, 0 for other sections).
 * - Factory holidays / Eid closures in `holidays` override that date's working factor (`factor ?? 0`).
 */
export function daysInSlot(
  year: number,
  monthIndex: number,
  slot: number,
  sundayFactor = 0,
  holidays: HolidayEntry[] = [],
) {
  const maxDay = daysInMonth(year, monthIndex);
  const start = slot === 1 ? 1 : slot === 2 ? 11 : 21;
  const end = slot === 1 ? 10 : slot === 2 ? 20 : maxDay;
  const holidayMap = new Map<string, number>();
  for (const h of holidays || []) {
    if (h?.date) {
      holidayMap.set(String(h.date).slice(0, 10), typeof h.factor === 'number' ? Math.max(0, Math.min(1, h.factor)) : 0);
    }
  }
  let equivalent = 0;
  for (let day = start; day <= end; day += 1) {
    const d = new Date(Date.UTC(year, monthIndex, day));
    const dateKey = d.toISOString().slice(0, 10);
    if (holidayMap.has(dateKey)) {
      equivalent += holidayMap.get(dateKey)!;
    } else if (d.getUTCDay() === 0) {
      // Weekly holiday is Sunday
      equivalent += sundayFactor;
    } else {
      equivalent += 1;
    }
  }
  return Number(equivalent.toFixed(2));
}

/** Finished fabric of a dozen by buyer, as Planning's own Order Summary estimates it; every other buyer 2.5 kg. */
const KG_PER_DOZEN: Record<string, number> = { UTG: 3, OVS: 3, "Sainsbury's": 3, 'Only & Sons': 4.5 };
/** Kg of one piece while no section has worked out the fabric of the job yet. */
export function estimateKgPerPiece(style: any) {
  const brand = String(style?.sourceMetadata?.factoryFiles?.brand || ''), raw = style?.order?.buyer?.name || style?.buyerName || brand, buyer = buyerName(raw), text = `${raw} ${brand} ${style?.itemDescription || ''} ${style?.planningItemDesc || ''}`;
  if (buyer === 'New Look') return (/\b(mens?|boys?)\b/i.test(text) ? 3 : 4) / 12;
  if (buyer === 'ONLY' && /sweat|\bswt?\b|hood/i.test(text)) return 5 / 12;
  return (KG_PER_DOZEN[buyer] || 2.5) / 12;
}
export function styleFacts(style: any) {
  const sm = (style?.sourceMetadata || {}) as any;
  const sectionData = sm.sectionData || {};
  const production = sm.production || {};
  const qty = Math.max(1, Number(style?.quantity || 0));
  const fabricKg = Math.max(0, Number(sm.planning?.fabricRequiredKg || production.fabricRequired || sectionData.knitting?.requiredKg || qty * estimateKgPerPiece(style)));
  const route = Array.isArray(sm.processRouting) ? sm.processRouting.map((x: any) => String(x).toUpperCase()) : [];
  const finishProcesses = Array.isArray(sectionData.fabricFinishing?.processes) ? sectionData.fabricFinishing.processes.map((x: any) => String(x).toUpperCase()) : [];
  const printApplicable = route.includes('PRINTING') || sectionData.printing?.applicable === true || Number(production.printQty || 0) > 0 || sm.planning?.printOutsidePlan === true;
  const embApplicable = route.includes('EMBROIDERY') || sectionData.embroidery?.applicable === true || Number(production.embroideryQty || 0) > 0 || sm.planning?.embroideryOutsidePlan === true;
  const yarnDyeKg = Math.max(0, Number(sectionData.yarnDyeing?.requiredKg || sectionData.yarnDyeing?.greySentKg || 0));
  const yarnDyeingApplicable = route.includes('YARN_DYEING') || yarnDyeKg > 0;
  const aopApplicable = route.some((x: string) => ['AOP', 'BRUSH', 'PEACH', 'FABRIC_FINISHING'].includes(x)) || finishProcesses.some((x: string) => /(AOP|BRUSH|PEACH)/.test(x));
  const washApplicable = route.some((x: string) => /(GARMENT_WASH|GARMENT_DYE|WASH)/.test(x)) || /WASH|DYE/.test(String(sectionData.specialProcess?.process || '').toUpperCase());
  // What the job says of its fabric and its print: the CAD consumption, the order and the description.
  const cad = (style?.merchSteps || []).find((x: any) => x.step === 'CAD')?.data?.parts, parts: any[] = Array.isArray(cad) ? cad : [];
  const fabricText = [...parts.flatMap((x) => [x.fabric, x.comp]), sectionData.knitting?.fabricType, sectionData.fabric?.description, ...finishProcesses, ...route].filter(Boolean).join(' · ');
  const printText = [style?.printEmbDesc, sm.printEmbDescription].filter(Boolean).join(' · ');
  // Fleece is always brushed (all 173 fleece lines of the 2026 fabric reports without AOP are).
  const allOver = says(fabricText, 'aop, all over print'), told = { aop: allOver, brush: says(fabricText, allOver ? 'brush, brushed' : 'brush, brushed, fleece'), peach: says(fabricText, 'peach, peached') };
  const stone = printApplicable || embApplicable ? kindsOf('stone', printText).length > 0 : false;
  // What the planner switched on or off in the T&A wins over what the order says.
  const set: Record<string, boolean | undefined> = sm.planning?.applicableProcesses || {}, own: string[] | undefined = sm.planning?.fabricProcesses, finish = Array.isArray(own) ? { aop: own.includes('AOP'), brush: own.includes('BRUSH'), peach: own.includes('PEACH') } : told;
  return {
    sm, sectionData, production, qty, fabricKg, yarnDyeKg, printApplicable: set.printing ?? printApplicable, embApplicable: set.embroidery ?? embApplicable, yarnDyeingApplicable: set.yarnDyeing ?? (yarnDyeingApplicable || says(fabricText, 'y/d, yd, yarn dyed')),
    aopApplicable: set.aop ?? (aopApplicable || finish.aop || finish.brush || finish.peach), stoneApplicable: set.stone ?? stone, finish, fabricText, printText,
    /** the print is only a label at the neck or the waist */ labelOnly: /label|\bnk\b|neck|waist/i.test(printText) && !/chest|front|\bfr\b|\bbk\b|\bback\b|thigh|leg|slv|sleeve|rub|pig|puff|photo|foil|flock/i.test(printText),
    buyer: String(style?.order?.buyer?.name || style?.buyerName || ''),
    washApplicable: set.wash ?? washApplicable, knitApplicable: set.knitting ?? true, dyeApplicable: set.dyeing ?? true,
  };
}

export function sewingLeadDays(facts: ReturnType<typeof styleFacts>, fallback: number) {
  const ie = facts.sm.ieBulletin || facts.sectionData.ie || {};
  const smv = Number(ie.smv || 0);
  const machines = Number(ie.machineQty || facts.sectionData.sewing?.machineQty || 0);
  const hours = Math.max(1, Number(facts.sm.ganttPlan?.workingHours || facts.sm.planning?.workingHours || 8));
  const efficiencyPct = Math.max(1, Number(ie.achievableEfficiencyPct || facts.sectionData.sewing?.efficiencyPct || 65));
  if (smv > 0 && machines > 0) {
    const requiredMinutes = facts.qty * smv;
    const dailyMinutes = machines * hours * 60 * (efficiencyPct / 100);
    return Math.max(1, Math.ceil(requiredMinutes / Math.max(1, dailyMinutes)));
  }
  return fallback;
}

export function timelineSpan(rows: TaProcessRow[]) {
  if (!rows.length) return 0;
  return rows.reduce((sum, row, index) => sum + Math.max(1, row.duration) + (index ? row.slackBefore : 0), 0);
}

/** Takes days out of the plan, never below the shortest of a step: first the waiting between the steps, then the steps themselves, always where most is left. */
export function compressRows(rows: TaProcessRow[], shortageInput: number) {
  let shortage = Math.max(0, shortageInput);
  const recovered = { slack: 0, leadTime: 0 };
  const take = (left: (r: TaProcessRow, i: number) => number, cut: (r: TaProcessRow) => void, key: keyof typeof recovered) => {
    while (shortage > 0) {
      const most = rows.map((r, i) => ({ r, left: left(r, i) })).sort((a, b) => b.left - a.left)[0];
      if (!most || most.left <= 0) return;
      cut(most.r); shortage -= 1; recovered[key] += 1;
    }
  };
  take((r, i) => (i ? r.slackBefore - r.minSlack : 0), (r) => { r.slackBefore -= 1; }, 'slack');
  take((r) => r.duration - r.minDuration, (r) => { r.duration -= 1; }, 'leadTime');
  return { remaining: shortage, recovered };
}

/** The steps of the T&A in their order, with the days each needs for this order: fabric, kg, pieces, print, embroidery, wash and buyer decide (`lead.rules.ts`). */
export function buildTaRows(style: any) {
  const facts = styleFacts(style), kg = facts.fabricKg, qty = facts.qty, rows: TaProcessRow[] = [];
  const days = (key: string) => daysOf(key, kg, qty), more = (list: { days: number }[]) => Math.max(0, ...list.map((k) => k.days));
  /** wait = days from the end of the step before to this one; one day later is 0 free days between them. */
  const step = (key: string, label: string, startField: TaDateField, endField: TaDateField, [normal, short]: [number, number], [wait, least]: [number, number], basis: string, extra = 0) =>
    rows.push({ key, label, startField, endField, duration: normal + extra, minDuration: short + extra, slackBefore: rows.length ? wait - 1 : 0, minSlack: rows.length ? least - 1 : 0, basis });
  const point = (key: string, label: string, dateField: TaDateField, [wait, least]: [number, number], basis: string) => rows.push({ key, label, dateField, duration: 1, minDuration: 1, slackBefore: rows.length ? wait - 1 : 0, minSlack: rows.length ? least - 1 : 0, basis });
  const apart = (a: [number, number], b: [number, number]): [number, number] => [a[0] - b[0], Math.min(a[0] - b[0], a[1] - b[1])], none: [number, number] = [0, 0];
  const kilos = `${Math.round(kg).toLocaleString('en-US')} kg`, pieces = `${qty.toLocaleString('en-US')} pcs`, named = (list: { name: string }[]) => list.map((k) => k.name).join(', ');

  if (facts.yarnDyeingApplicable) step('yarnDyeing', 'Yarn Dyeing', 'yarnDyeingStart', 'yarnDyeingEnd', days('yarnDyeing'), none, kilos);
  const fabrics = kindsOf('knitting', facts.fabricText);
  if (facts.knitApplicable) step('knitting', 'Knitting', 'knittingStart', 'knittingEnd', days('knitting'), days('yarnToKnit'), [kilos, named(fabrics)].filter(Boolean).join(' · '), more(fabrics));
  if (facts.dyeApplicable) step('dyeing', 'Dyeing / Fabric Finishing', 'dyeingFinishingStart', 'dyeingFinishingEnd', days(facts.yarnDyeingApplicable ? 'dyeingYd' : 'dyeing'), days('knitToDye'), [kilos, facts.yarnDyeingApplicable && 'Yarn dyed'].filter(Boolean).join(' · '), more(kindsOf('dyeing', facts.fabricText)));
  if (facts.aopApplicable) {
    const f = facts.finish, on = f.aop || f.brush || f.peach ? f : { aop: true, brush: false, peach: false }, list = (['aop', 'brush', 'peach'] as const).filter((k) => on[k]), all = list.map(days), kinds = kindsOf('aop', facts.fabricText);
    step('aop', 'AOP / Brush / Peach', 'aopStart', 'aopEnd', [all.reduce((a, d) => a + d[0], 0), all.reduce((a, d) => a + d[1], 0)], days('dyeToFinish'), `${list.map((k) => ({ aop: 'AOP', brush: 'Brush', peach: 'Peach' })[k]).join(' + ')} · ${kilos}`, more(kinds));
  }
  // The PP meeting waits for the fabric, the trims, the file and the size set. Each has its own days before it.
  const fabric = days('fabricToPp'), trims = days('trimsToPp'), file = days('fileToPp'), set = days('sizeSetToPp');
  point('trims', 'Trims In-house', 'trimsInhouseDate', apart(fabric, trims), 'Before the PP meeting');
  point('file', 'File Handover', 'fileHandoverDate', apart(trims, file), 'Before the PP meeting');
  point('testCutting', 'Test Cutting / Size Set', 'testCuttingDate', apart(file, set), 'Before the PP meeting');
  point('pp', 'PP Meeting', 'ppMeetingDate', set, 'After fabric, trims, file and size set');
  step('cutting', 'Cutting', 'cuttingStart', 'cuttingEnd', days('cutting'), days('ppToCut'), pieces);
  const prints = kindsOf('printing', facts.printText), stones = kindsOf('stone', facts.printText), embs = kindsOf('embroidery', facts.printText);
  let before = 'cutToSew';
  const place = (key: string, label: string, a: TaDateField, b: TaDateField, row: string, kinds: { name: string; days: number }[], note = '') => { step(key, label, a, b, days(row), days(before === 'cutToSew' ? 'cutToPrint' : 'printToEmb'), [pieces, note, named(kinds)].filter(Boolean).join(' · '), more(kinds)); before = 'printToSew'; };
  if (facts.printApplicable) place('printing', 'Printing', 'printingStart', 'printingEnd', facts.labelOnly ? 'printLabel' : 'printing', prints, facts.labelOnly ? 'Neck or waist only' : '');
  if (facts.stoneApplicable) place('stone', 'Stone Attach', 'stoneStart', 'stoneEnd', 'stone', stones);
  if (facts.embApplicable) place('embroidery', 'Embroidery', 'embroideryStart', 'embroideryEnd', 'embroidery', embs);
  const sew = days('sewing'), smv = facts.sm.ieBulletin?.smv, need = sewingLeadDays(facts, sew[0]);
  // With a bulletin the days come from SMV and machines; a second line can press them by a third at most.
  step('sewing', 'Sewing', 'sewingStartDate', 'sewingEnd', [need, smv ? Math.ceil(need * 0.67) : sew[1]], days(before), `${pieces}${smv ? ` · SMV ${smv}` : ''}`);
  if (facts.washApplicable) step('garmentWash', 'Garment Wash / Dye', 'garmentWashStart', 'garmentWashEnd', days('garmentWash'), days('sewToWash'), pieces);
  // Finishing runs beside sewing and ends a day or two after it: a bigger order starts earlier.
  const pack = Math.max(1, Math.min(8, Math.ceil(rows[rows.length - 1].duration / 2))), end = days('sewToFinish');
  step('finishing', 'Finishing / Packing', 'finishingStart', 'finishingEnd', [pack, pack], [end[0] - pack + 1, end[1] - pack + 1], pieces);
  const buyer = buyerLead(facts.buyer);
  point('preFinal', 'Pre-Final Inspection', 'preFinalInspection', days('finishToPre'), 'Inspection');
  point('final', 'Final Inspection', 'finalInspection', days('preToFinal'), 'Inspection');
  point('exFactory', 'Ex-Factory', 'exFactoryDate', [buyer.finalToEx, Math.min(1, buyer.finalToEx)], buyer.name);
  point('ccd', 'CCD / Shipment Date', 'cargoClosingDate', [buyer.exToShip, buyer.exToShip], buyer.name);
  return { rows, facts };
}

/** The dates of the rows, counted back from the ship date. A date on a Sunday or a closed day moves to the working day before; knitting runs on Sundays. */
function countBack(rows: TaProcessRow[], ccd: Date, off: ReturnType<typeof offDays>) {
  // Holidays never bring the fabric or the trims nearer to the PP meeting than the shortest days of the table.
  const fabricRow = rows[rows.findIndex((r) => r.key === 'trims') - 1]?.key, least: Record<string, number> = { trims: daysOf('trimsToPp', 0, 0)[1], ...(fabricRow ? { [fabricRow]: daysOf('fabricToPp', 0, 0)[1] } : {}) };
  const on = new Map<string, { start: Date; end: Date }>();
  const open = (d: Date, key: string) => { for (let i = 0; i < 40 && key !== 'ccd' && off(d.toISOString().slice(0, 10), key !== 'knitting'); i += 1) d = addDays(d, -1); return d; };
  let cursor = dayOnlyUtc(ccd);
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const r = rows[i], pp = on.get('pp')?.end, cap = pp && least[r.key] ? addDays(pp, -least[r.key]) : cursor, end = open(cap < cursor ? cap : cursor, r.key), start = r.dateField ? end : open(addDays(end, -(Math.max(1, r.duration) - 1)), r.key);
    on.set(r.key, { start, end });
    cursor = addDays(start, -(r.slackBefore + 1));
  }
  return on;
}

/**
 * All T&A dates counted back from the earliest ship date. When there is less time than the normal days, every step is pressed towards its
 * shortest; when even that is not enough, the ship date stays, the late steps stand on today and the plan says how many days are missing.
 */
export function scheduleFromCcd(style: any, referenceToday = new Date(), holidays: HolidayEntry[] = []) {
  const ccd = firstCcd(style) || addDays(referenceToday, 45), today = dayOnlyUtc(referenceToday), tomorrow = addDays(today, 1);
  const closed = offDays(holidays);
  const { rows, facts } = buildTaRows(style), first = (m: ReturnType<typeof countBack>) => [...m.values()].reduce((a, x) => (x.start < a ? x.start : a), dayOnlyUtc(ccd));
  let on = countBack(rows, ccd, closed);
  const normalStart = first(on), baselineRequiredDays = inclusiveDays(normalStart, ccd), availableDays = Math.max(0, inclusiveDays(tomorrow, ccd)), shortageDays = Math.max(0, diffDays(iso(normalStart), iso(tomorrow)) || 0);
  const recovered = { slack: 0, leadTime: 0 };
  for (let guard = 0; guard < 400 && first(on) < tomorrow; guard += 1) {
    const r = compressRows(rows, 1); if (r.remaining) break;
    recovered.slack += r.recovered.slack; recovered.leadTime += r.recovered.leadTime; on = countBack(rows, ccd, closed);
  }
  const missing = Math.max(0, diffDays(iso(first(on)), iso(tomorrow)) || 0), result: Record<string, any> = {}, floor = (d: Date) => iso(d < today ? today : d);
  for (const r of rows) {
    const { start, end } = on.get(r.key)!;
    if (r.dateField) result[r.dateField] = r.key === 'ccd' ? iso(end) : floor(end); else { result[r.startField!] = floor(start); result[r.endField!] = floor(end); }
  }
  // Where the factory's list says that a kind of work is made outside, the T&A says so too.
  const out = (list: { place: string }[]) => list.some((k) => k.place === 'OUT') && !list.some((k) => k.place === 'IN');
  result.madeOutside = { ...(facts.aopApplicable && out(kindsOf('aop', facts.fabricText)) ? { aop: true } : {}), ...(facts.printApplicable && out(kindsOf('printing', facts.printText)) ? { printing: true } : {}), ...(facts.embApplicable && out(kindsOf('embroidery', facts.printText)) ? { embroidery: true } : {}) };
  result.taGeneration = {
    engineVersion: '3.0', generatedAt: referenceToday.toISOString(), fixedCcd: iso(dayOnlyUtc(ccd)), scheduleFeasibility: missing ? 'PLANNING_REVIEW_REQUIRED' : 'FEASIBLE', mode: missing ? 'SHORT' : shortageDays ? 'COMPRESSED' : 'STANDARD',
    baselineRequiredDays, availableDays, shortageDays, recoveredDays: recovered.slack + recovered.leadTime, recovery: recovered, remainingGapDays: missing, fabricRequiredKg: Number(facts.fabricKg.toFixed(2)), garmentOrderQty: facts.qty,
    processBasis: rows.map((r) => ({ key: r.key, process: r.label, leadTimeDays: r.dateField ? null : r.duration, slackBeforeDays: r.slackBefore, basis: r.basis })),
  };
  return result;
}

/** Days by which the open steps come too late for the ship date, when what is left of each takes its shortest time and finished steps take none. */
function missingDays(rows: TaProcessRow[], steps: { key: string; plannedEnd: string | null; done: boolean }[], ship: Date, today: string, shares: Record<string, number>) {
  const by = new Map(steps.map((s) => [s.key, s])), meetings = ['trims', 'file', 'testCutting', 'pp'];
  // Packing runs beside sewing: once sewing is finished only its last days are left.
  const beside = (i: number) => (rows[i].key === 'finishing' && by.get(rows[i - 1].key)!.done ? Math.min(0, rows[i].minSlack) : 0);
  const open = rows.flatMap((r, i) => { const s = by.get(r.key)!; return s.done || (!s.plannedEnd && meetings.includes(r.key)) ? [] : [{ ...r, slackBefore: r.minSlack, duration: r.dateField ? 1 : Math.max(1, Math.ceil(r.minDuration * (1 - Math.min(100, shares[r.key] || 0) / 100)) + beside(i)) }]; });
  const latest = countBack(open, ship, offDays());
  return Math.max(0, ...open.filter((r) => by.get(r.key)!.plannedEnd && r.key !== 'ccd').map((r) => diffDays(iso(latest.get(r.key)!.end), iso(addDays(new Date(`${today}T00:00:00Z`), r.duration - 1))) || 0));
}

/**
 * Gap 1 & Gap 2: Computes Plan vs Actual variance, Failed/Delayed activities,
 * Critical Path (0-slack or negative-slack activities), Projected Shipment Date, and Shipment Risk Level.
 */
export function computeCriticalPathAndRisk(style: any, referenceToday = new Date(), actuals: Record<string, { start?: string; finish?: string; done: boolean }> = {}, /** finished part of a step in % */ shares: Record<string, number> = {}) {
  const sm = (style?.sourceMetadata || {}) as any;
  const p = sm.planning || {};
  const actualDates: Record<string, string> = p.actualDates || {};
  const activityTracking: Record<string, TaActivityTrack> = p.activityTracking || {};
  const { rows } = buildTaRows(style);
  const todayStr = dateOnly(referenceToday) || new Date().toISOString().slice(0, 10);

  // The worst delay in the plan: of the last finished step, or of a step that is overdue now.
  let carried = 0, overdue = 0;
  const activities = rows.map((row) => {
    const endField = (row.dateField || row.endField) as string;
    const startField = (row.startField || row.dateField) as string;
    const plannedStart = dateOnly(p[startField]);
    const plannedEnd = dateOnly(p[endField]);
    const track = activityTracking[row.key] || {};
    const actualEnd = dateOnly(track.actualFinish || actualDates[endField] || actuals[row.key]?.finish);
    const done = Boolean(actualEnd) || Boolean(actuals[row.key]?.done);
    const actualStart = dateOnly(track.actualStart || (startField ? actualDates[startField] : undefined) || actuals[row.key]?.start);
    const varianceDays = plannedEnd && actualEnd
      ? diffDays(plannedEnd, actualEnd)
      : plannedEnd && !done && plannedEnd < todayStr
        ? diffDays(plannedEnd, todayStr)
        : 0;

    let status: 'PENDING' | 'IN_PROGRESS' | 'DONE' | 'DELAYED' | 'FAILED' = track.status || 'PENDING';
    if (actualEnd) {
      status = (varianceDays ?? 0) > 0 ? 'DELAYED' : 'DONE';
    } else if (done) {
      status = 'DONE';
    } else if (plannedEnd && plannedEnd < todayStr && status !== 'DONE') {
      status = (varianceDays ?? 0) >= 3 ? 'FAILED' : 'DELAYED';
    } else if (actualStart && !actualEnd && status === 'PENDING') {
      status = 'IN_PROGRESS';
    }

    const isCritical = row.slackBefore <= 0 || ['printing', 'embroidery', 'finishing'].includes(row.key) || row.key === 'sewing' || row.key === 'cutting' || row.key === 'ccd';
    if (actualEnd && plannedEnd) carried = Math.max(0, varianceDays ?? 0);
    else if (!done) overdue = Math.max(overdue, varianceDays ?? 0);

    return {
      key: row.key,
      label: row.label,
      plannedStart,
      plannedEnd,
      actualStart,
      actualEnd,
      done,
      varianceDays: varianceDays ?? 0,
      slackBefore: row.slackBefore,
      isCritical,
      status,
      delayReason: track.delayReason || '',
    };
  });

  const shipped = activities.some((a) => a.key === 'exFactory' && a.done);
  // The shipment moves by the days that are missing when every open step takes its shortest time, and never by more than the plan is late.
  const ship = firstCcd(style), missing = shipped || !ship ? 0 : missingDays(rows, activities, ship, todayStr, shares);
  const past = ship ? Math.max(0, diffDays(dateOnly(ship), todayStr) || 0) : 0, maxDelayDays = shipped ? 0 : ship ? Math.max(past, Math.min(Math.max(carried, overdue), missing)) : Math.max(carried, overdue);
  const criticalPath = activities.filter((a) => a.isCritical);
  const delayedActivities = activities.filter((a) => a.varianceDays > 0);
  const failedActivities = activities.filter((a) => a.status === 'FAILED');

  const ccdDate = firstCcd(style) || (p.cargoClosingDate ? new Date(p.cargoClosingDate) : null);
  const exFactoryBase = p.exFactoryDate ? new Date(p.exFactoryDate) : ccdDate ? addDays(ccdDate, -1) : null;
  const projectedExFactoryDate = exFactoryBase ? dateOnly(addDays(exFactoryBase, Math.max(0, maxDelayDays))) : null;
  const projectedShipmentDate = ccdDate ? dateOnly(addDays(ccdDate, Math.max(0, maxDelayDays))) : null;
  const ccdSlipDays = ccdDate && projectedShipmentDate ? Math.max(0, diffDays(dateOnly(ccdDate), projectedShipmentDate) || 0) : maxDelayDays;

  const riskLevel: 'ON_TRACK' | 'AT_RISK' | 'CRITICAL' =
    ccdSlipDays > 2
      ? 'CRITICAL'
      : ccdSlipDays > 0
        ? 'AT_RISK'
        : 'ON_TRACK';

  return {
    activities,
    criticalPath,
    delayedActivities,
    failedActivities,
    maxDelayDays,
    ccdDate: dateOnly(ccdDate),
    projectedExFactoryDate,
    projectedShipmentDate,
    ccdSlipDays,
    riskLevel,
    shipped,
  };
}

/**
 * Gap 10: Builds downstream section tasks to create automatically when a T&A is approved.
 */
export function buildSectionTasksForApprovedTa(order: { id: string; jobNo: string }, style: { id: string; styleNo: string }, plan: Record<string, any>) {
  const label = `${order.jobNo} (${style.styleNo})`, day = (v: unknown) => { const d = v ? new Date(v as string) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };
  const made = (title: string, module: string, ownerRoleCode: string, dueDate: Date, flowKey: string | null, high: boolean) => ({ title, module, ownerRoleCode, orderId: order.id, entityType: 'STYLE', entityId: style.id, dueDate, flowKey, priority: (high ? 'HIGH' : 'NORMAL') as 'HIGH' | 'NORMAL' });
  const tasks: ReturnType<typeof made>[] = [];
  for (const s of FLOW.filter((x) => !x.onArrival)) {
    const due = s.due.map((k) => day(plan[k])).find(Boolean);
    if (due) tasks.push(made(flowTitle(s, order.jobNo, style.styleNo), s.module, s.role, due, s.key, ['trims', 'input'].includes(s.key)));
  }
  const file = day(plan.fileHandoverDate), test = day(plan.testCuttingDate);
  if (file) tasks.push(made(`Complete File Handover & PP Readiness for ${label}`, 'MERCHANDISING', 'MERCH_BULK', file, null, true));
  if (test) tasks.push(made(`Complete Test Cutting / Size Set for ${label}`, 'CUTTING', 'CUTTING', test, null, true));
  return tasks;
}

/** Steps `count` working days from `start` (start is day 1 when it is a working day). Sundays and full holidays are skipped. */
export function addWorkingDays(start: Date, count: number, holidays: HolidayEntry[] = [], skipSunday = true) {
  const off = offDays(holidays), isOff = (d: Date) => off(d.toISOString().slice(0, 10), skipSunday);
  let cursor = dayOnlyUtc(start);
  while (isOff(cursor)) cursor = addDays(cursor, 1);
  for (let done = 1; done < Math.max(1, count); ) { cursor = addDays(cursor, 1); if (!isOff(cursor)) done += 1; }
  return cursor;
}

/** Working days from start to finish, both included; at least 1. */
export function workingDays(start: Date, finish: Date, holidays: HolidayEntry[] = [], skipSunday = true) {
  const off = offDays(holidays);
  let n = 0;
  for (let c = dayOnlyUtc(start); c <= dayOnlyUtc(finish); c = addDays(c, 1)) if (!off(c.toISOString().slice(0, 10), skipSunday)) n += 1;
  return Math.max(1, n);
}

/** The same date some working days later, or earlier when the number is negative. */
export function shiftWorkingDays(date: Date, days: number, holidays: HolidayEntry[] = []) {
  if (days >= 0) return addWorkingDays(date, days + 1, holidays);
  const off = offDays(holidays);
  let c = dayOnlyUtc(date);
  for (let left = -days; left > 0; ) { c = addDays(c, -1); if (!off(c.toISOString().slice(0, 10))) left -= 1; }
  return c;
}

/** Steps that have to be ready before sewing, with the T&A dates they carry. */
export const FOLLOW_STEPS = [
  { key: 'fabric', label: 'Fabric', start: 'dyeingFinishingStart', end: 'dyeingFinishingEnd' },
  { key: 'trims', label: 'Trims', start: null, end: 'trimsInhouseDate' },
  { key: 'cutting', label: 'Cutting', start: 'cuttingStart', end: 'cuttingEnd' },
  { key: 'printing', label: 'Printing', start: 'printingStart', end: 'printingEnd' },
  { key: 'embroidery', label: 'Embroidery', start: 'embroideryStart', end: 'embroideryEnd' },
] as const;
export type FollowStep = { key: string; label: string; start: string | null; end: string | null; taStart: string | null; taEnd: string | null };
/**
 * When the line plan starts on another day than the T&A says, the steps before sewing move by the same number of working days.
 * The approved T&A is not changed. A finished step is left out; of a step that has begun only the end still counts.
 */
export function followDates(planning: Record<string, any> | null | undefined, sewingStart: string | Date | null | undefined, state: Record<string, 'DONE' | 'RUNNING' | undefined> = {}, holidays: HolidayEntry[] = []): { days: number; steps: FollowStep[] } {
  const ta = dateOnly(planning?.sewingStartDate), now = dateOnly(sewingStart);
  if (!ta || !now || ta === now) return { days: 0, steps: [] };
  const [a, b] = ta < now ? [ta, now] : [now, ta], days = (workingDays(new Date(a), new Date(b), holidays) - 1) * (ta < now ? 1 : -1);
  if (!days) return { days: 0, steps: [] };
  const move = (v: string | null) => v && dateOnly(shiftWorkingDays(new Date(v), days, holidays));
  const steps = FOLLOW_STEPS.flatMap(({ key, label, start, end }) => {
    const taStart = start ? dateOnly(planning![start]) : null, taEnd = dateOnly(planning![end]);
    if ((!taStart && !taEnd) || state[key] === 'DONE' || planning!.applicableProcesses?.[key] === false) return [];
    return [{ key, label, taStart, taEnd, start: state[key] === 'RUNNING' ? null : move(taStart), end: move(taEnd) }];
  });
  return { days, steps };
}

export const T_AND_A_SECTION = 'SEW-TNA';
const lineNameKey = (line: any) => `${String(line?.floor?.section?.factory?.code || '').toUpperCase()}|${String(line?.name || line?.code || '').trim().toUpperCase().replace(/\s+/g, '')}`;
/**
 * The T&A import creates "reference lines" (section SEW-TNA) from the workbook's line names. When the factory already has a
 * physical line with that name (D1, G2 …) the reference copy is dropped, so a line is shown and loaded once.
 * Names without a physical line (S+T, N/1 …) stay, because imported plans sit on them.
 */
export function dropReferenceCopies<T>(lines: T[]): T[] {
  const isRef = (l: any) => l?.floor?.section?.code === T_AND_A_SECTION;
  const physical = new Set(lines.filter((l) => !isRef(l)).map(lineNameKey));
  return lines.filter((l) => !isRef(l) || !physical.has(lineNameKey(l)));
}

export type LinePlan = { styleId: string; jobNo: string; startDate: string; finishDate: string; locked?: boolean; approved?: boolean; /** Sews on more than one line. */ split?: boolean };
/** Plans on one line that share a day with the new plan. Dates are inclusive. */
export function overlappingPlans(plans: LinePlan[], start: string, finish: string) {
  const s = start.slice(0, 10), f = finish.slice(0, 10);
  return plans.filter((p) => p.startDate.slice(0, 10) <= f && p.finishDate.slice(0, 10) >= s).sort((a, b) => a.startDate.localeCompare(b.startDate));
}

/**
 * Moves the plans that start on or after the new plan so that each begins after the one before it, keeping their working days.
 * A plan that is already running when the new one starts, or that is locked, cannot be moved and is returned in `blockedBy`.
 */
export function pushLaterPlans(plans: LinePlan[], start: string, finish: string, holidays: HolidayEntry[] = []) {
  const s = start.slice(0, 10);
  const running = overlappingPlans(plans, start, finish).filter((p) => p.startDate.slice(0, 10) < s);
  const moved: Array<LinePlan & { newStart: Date; newFinish: Date }> = [];
  let end = new Date(finish);
  for (const p of plans.filter((x) => x.startDate.slice(0, 10) >= s).sort((a, b) => a.startDate.localeCompare(b.startDate))) {
    if (p.startDate.slice(0, 10) > end.toISOString().slice(0, 10)) break;
    if (p.locked) return { moved: [], blockedBy: p };
    const newStart = addWorkingDays(addDays(end, 1), 1, holidays);
    const newFinish = addWorkingDays(newStart, workingDays(new Date(p.startDate), new Date(p.finishDate), holidays), holidays);
    moved.push({ ...p, newStart, newFinish });
    end = newFinish;
  }
  return running.length ? { moved: [], blockedBy: running[0] } : { moved, blockedBy: null };
}

/**
 * Bug Fix 3: Validates Gantt floor capacity and flags unconfigured floors (capacity === 0)
 * or missing machine counts (machineQty === 0) instead of silently skipping them.
 */
export function validateGanttFloorCapacity(
  allStyles: Array<{ id: string; styleNo?: string; sourceMetadata?: any }>,
  targetIds: Set<string>,
  floorCapacity: Map<string, number>,
) {
  const loads = new Map<string, { used: number; jobs: string[] }>();
  const unconfiguredIssues: string[] = [];
  const overloads: string[] = [];

  for (const row of allStyles) {
    const sm = (row.sourceMetadata || {}) as any;
    const g = sm.ganttPlan;
    if (!g?.startDate || !g?.finishDate || !g?.floorCode) continue;
    const include = g.status === 'APPROVED' || targetIds.has(row.id);
    if (!include) continue;

    const factoryCode = g.factoryCode || 'NFL';
    const floorKey = `${factoryCode}|${g.floorCode}`;
    const cap = floorCapacity.get(floorKey) || 0;
    const machineQty = Math.max(0, Number(sm.ieBulletin?.machineQty || g.machineQty || 0));
    const label = row.styleNo || row.id;

    if (cap <= 0) {
      unconfiguredIssues.push(`Floor ${floorKey} (Style ${label}) has 0 configured active machines in Line Master`);
      continue;
    }
    if (machineQty <= 0) {
      unconfiguredIssues.push(`Style ${label} on ${floorKey} (${g.lineCode || 'Line'}) has 0 machine count`);
      continue;
    }

    const start = new Date(g.startDate);
    const finish = new Date(g.finishDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(finish.getTime())) continue;
    const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
    const end = new Date(Date.UTC(finish.getUTCFullYear(), finish.getUTCMonth(), finish.getUTCDate()));
    while (cursor <= end) {
      const day = cursor.toISOString().slice(0, 10);
      const key = `${floorKey}|${day}`;
      const current = loads.get(key) || { used: 0, jobs: [] };
      current.used += machineQty;
      current.jobs.push(row.id);
      loads.set(key, current);
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
  }

  for (const [key, load] of loads.entries()) {
    const [factoryCode, floorCode, day] = key.split('|');
    const floorKey = `${factoryCode}|${floorCode}`;
    const cap = floorCapacity.get(floorKey) || 0;
    if (cap > 0 && load.used > cap) {
      overloads.push(`${floorKey} machine capacity exceeded on ${day}: ${load.used} planned / ${cap} max`);
    }
  }

  return {
    ok: unconfiguredIssues.length === 0 && overloads.length === 0,
    unconfiguredIssues,
    overloads,
    loads,
  };
}

/** Most machines and operators of a sewing line. `set`: Planning or IE wrote them, so they are a limit; before that they only warn. */
export function lineLimit(pools: { machineCount: number; active?: boolean; capability?: unknown }[]) {
  const on = pools.filter((p) => p.active !== false), cap = on.map((p) => (p.capability || {}) as { operators?: number; limitSet?: boolean });
  return { machines: on.reduce((a, p) => a + Number(p.machineCount || 0), 0), operators: cap.reduce((a, c) => a + Number(c.operators || 0), 0), set: cap.some((c) => c.limitSet === true) };
}
/** Why a job does not fit on a line; '' when it fits or the figures are not known. */
export function overLimit(need: { machines: number; operators: number }, max: { machines: number; operators: number }) {
  const over = (what: string, n: number, m: number) => (m > 0 && Math.ceil(n) > m ? `${Math.ceil(n)} ${what} needed, the line has ${m}` : '');
  return [over('machines', need.machines, max.machines), over('operators', need.operators, max.operators)].filter(Boolean).join('; ');
}
/** Days in hand before the ship date, and the colour of the plan. */
export function riskOf(ccd: Date | null, finish: Date) {
  const bufferDays = ccd ? Math.floor((ccd.getTime() - finish.getTime()) / 86400000) : null;
  return { bufferDays, risk: bufferDays === null ? 'UNKNOWN' : bufferDays < 0 ? 'CRITICAL' : bufferDays <= 2 ? 'RISK' : 'ON_TRACK' };
}
