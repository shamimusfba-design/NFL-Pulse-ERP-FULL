// What the sections write every day beside the pieces: quality, MIS, targets, stops, people, machines. Only for days and kinds that have nothing.
import { GARMENT_DEFECTS, resultOf, type Stage, STAGES } from '../../apps/api/src/production/section.rules';
import { addDays, between, type Fill, isSunday, part, PEOPLE, pick, round } from './base';
import type { Line } from './floor';

type Made = { day: string; process: string; styleId: string; color: string; lineId: string | null; lineName: string | null; hour: number | null; qty: number; bad: number; print: boolean; emb: boolean; jobNo: string; styleNo: string; buyer: string; smv: number };
const NAMES = GARMENT_DEFECTS;
/** Few defect names are common and the rest are rare, as on a real floor. */
function defectsOf(names: string[], pieces: number, ...seed: unknown[]) {
  const m = new Map<string, number>(); let left = pieces, i = 0;
  while (left > 0) { const n = Math.max(1, Math.ceil(left * between(0.3, 0.6, ...seed, i))), name = names[Math.floor(part(...seed, i++, 'n') ** 1.7 * names.length)]; m.set(name, (m.get(name) || 0) + n); left -= n; }
  return [...m].map(([name, qty]) => ({ name, qty }));
}
const sum = (l: { qty: number }[]) => l.reduce((n, x) => n + x.qty, 0);

export async function daily(f: Fill, from: string, lines: Line[]) {
  const by = { createdById: f.admin.id, createdByName: 'Quality' }, have = async (table: string, day: string, kind: string) => new Set((await f.rows(`select distinct "${day}"::date::text || '|' || ${kind} k from "${table}" where "${day}" >= $1::date`, [from])).map((r) => r.k));
  const [checked, staged, needled, mis, target, stops, change] = await Promise.all([have('QualityCheck', 'checkDate', '"checkType"'), have('SectionCheck', 'checkDate', 'stage'), have('NeedleLog', 'logDate', `'N'`), have('MisPerformanceRecord', 'date', `coalesce("factoryCode",'') || '|' || regexp_replace("lineCode", '[AB]$', '')`), have('IeTargetEntry', 'date', `coalesce("factoryCode",'') || '|' || regexp_replace("lineCode", '[AB]$', '')`), have('IeNptRecord', 'date', `'N'`), have('IeQcoRecord', 'date', `'N'`)]);
  const made: Made[] = await f.rows(`select e."entryDate"::text "day", e.process, e."styleId", e.color, e."lineId", e."lineName", e.hour, sum(e.qty)::int qty, sum(e."rejectQty")::int bad, coalesce(s."printEmbType", '') ilike '%print%' print, coalesce(s."printEmbType", '') ilike '%emb%' emb, o."jobNo", s."styleNo", y.name buyer,
      coalesce(nullif(s."sourceMetadata"->'ganttPlan'->>'smv', '')::float, nullif(s."sourceMetadata"->'ieBulletin'->>'smv', '')::float, 8) smv
    from "ProductionEntry" e join "Style" s on s.id = e."styleId" join "Order" o on o.id = s."orderId" join "Buyer" y on y.id = o."buyerId" where e."entryDate" >= $1::date group by 1, 2, 3, 4, 5, 6, 7, s.id, o.id, y.id having sum(e.qty) > 0 order by 1, 2, 3, 4, 7`, [from]);

  const checks: any[] = [], sections: any[] = [], needles: any[] = [], qa = new Set<string>();
  const garment = (e: Made, checkType: string, checkedQty: number, rate: number, more: any = {}) => {
    if (checkedQty < 5 || checked.has(`${e.day}|${checkType}`)) return; const defectiveQty = Math.round(checkedQty * rate), defects = defectsOf(NAMES, Math.round(defectiveQty * 1.15), e.styleId, e.day, checkType, e.hour, e.color);
    checks.push({ id: f.id('q'), checkDate: e.day, checkType, styleId: e.styleId, color: e.color, lineId: e.lineId, lineName: e.lineName, hour: e.hour, checkedQty, defectiveQty, totalDefects: sum(defects), defects, result: checkType === 'AUDIT' ? (rate > 0.05 ? 'FAIL' : 'PASS') : null, ...by, ...more });
  };
  const section = (e: Made, stage: Stage, checkedQty: number, rate: number, more: any = {}) => {
    if (checkedQty < 5 || staged.has(`${e.day}|${stage}`)) return; const s = STAGES[stage], defectiveQty = Math.round(checkedQty * rate), defects = defectsOf(s.defects, Math.round(defectiveQty * 1.1), e.styleId, e.day, stage, e.hour, more.hour), row = { stage, checkedQty, defectiveQty, defects, ...(stage === 'FABRIC' ? { result: rate > 0.045 ? 'HOLD' : 'PASS' } : {}) };
    sections.push({ id: f.id('s'), checkDate: e.day, styleId: e.styleId, color: e.color, ...(s.line ? { lineId: e.lineId, lineName: e.lineName } : {}), ...row, totalDefects: sum(defects), result: resultOf(row), hour: e.hour, ...by, ...more });
  };
  const seen = new Set<string>(), once = (...k: unknown[]) => { const key = k.join('|'); return !seen.has(key) && !!seen.add(key); };
  for (const e of made) {
    const rate = (from: number, to: number, k: string) => between(from, to, e.lineId, e.styleId, k) * between(0.7, 1.3, e.day, e.lineId || e.styleId, e.hour, k), all = e.qty + e.bad, table = (n: number, name = 'Table') => `${name} ${1 + Math.floor(part(e.styleId, name) * n)}`;
    if (e.process === 'SEW' && e.lineId) {
      garment(e, 'END_LINE', all, rate(0.012, 0.042, 'end')); garment(e, 'IN_LINE', Math.min(all, e.hour ? 20 : 120), rate(0.02, 0.06, 'in'));
      if (!once(e.day, e.lineId, 'line')) continue;
      for (const [hour, stage] of [[3, 'LINE_AUDIT'], [7, 'LINE_AUDIT']] as const) if (!e.hour || hour === 3) section(e, stage, 80, rate(0.004, 0.05, `audit${hour}`), { hour, lotQty: Math.max(80, all) });
      section(e, 'CUT_FEEDBACK', 100, rate(0.004, 0.026, 'cut'), { hour: null, rectifiedQty: 0 });
      if (part(e.day, e.lineId, 'early') < 0.35) section(e, 'SEW_EARLY', 80, rate(0.005, 0.055, 'early'), { hour: 1, lotQty: Math.max(80, all) });
      if (part(e.day, e.lineId, 'buyer') < 0.12) section(e, 'BUYER_IN_LINE', 80, rate(0.008, 0.04, 'buyer'), { hour: null });
      if (!needled.has(`${e.day}|N`) && part(e.day, e.lineId, 'needle') < 0.75) needles.push({ id: f.id('n'), logDate: e.day, lineId: e.lineId, lineName: e.lineName, machines: Math.round(between(20, 40, e.lineId)), changed: 1 + Math.floor(part(e.day, e.lineId, 'c') * 5), broken: part(e.day, e.lineId, 'b') > 0.65 ? 1 : 0, missing: 0, machine: pick(['Overlock', 'Flatlock', 'Plain'], e.day, e.lineId), needleSize: pick(['9', '11', '14'], e.lineId), ...by });
    } else if (e.process === 'CUT') section(e, 'CUT_PANEL', Math.min(all, 900), rate(0.006, 0.03, 'panel'), { place: table(6) });
    else if (e.process === 'PRINT_RECEIVE' || e.process === 'EMB_RECEIVE') { const k = e.process.startsWith('P') ? 'PRINT' : 'EMB', place = table(8, k === 'PRINT' ? 'Table' : 'Machine'); section(e, k as Stage, all, rate(0.006, 0.03, k), { place }); section(e, `${k}_IN_LINE` as Stage, Math.min(all, 100), rate(0.01, 0.045, `${k}i`), { place }); section(e, `${k}_AUDIT` as Stage, Math.min(all, 80), rate(0.005, 0.055, `${k}a`), { place, lotQty: all }); }
    else if (e.process === 'FINISH' && once(e.day, e.styleId, 'fin')) {
      section(e, 'FINISHING', Math.min(all, 1500), rate(0.006, 0.032, 'fin'), { place: table(5) }); if (part(e.day, e.styleId, 'fe') < 0.4) section(e, 'FIN_EARLY', Math.min(all, 80), rate(0.005, 0.05, 'fe'), { lotQty: all });
      section(e, 'PACKING', Math.min(all, 200), rate(0.002, 0.014, 'pack'), { place: table(5) }); if (part(e.day, e.styleId, 'pre') < 0.6) section(e, 'PRE_FINAL', Math.min(all, 125), rate(0.004, 0.05, 'pre'), { lotQty: all });
    } else if (e.process === 'SHIP' && once(e.styleId, 'ship') && !qa.has(e.styleId)) garment(e, 'AUDIT', Math.min(all, 200), rate(0.005, 0.045, 'final'), { lotQty: all });
  }
  // Fabric before cutting
  for (const e of made) if (e.process === 'CUT' && once(e.day, e.styleId, 'fabric')) section(e, 'FABRIC', Math.round(Math.max(20, e.qty * 0.02)), rate01(e), { points: round(between(8, 24, e.styleId, e.day), 0.1), lotQty: 6 + Math.floor(part(e.styleId, 'roll') * 20) });
  await f.add('QualityCheck', checks); await f.add('SectionCheck', sections); await f.add('NeedleLog', needles);

  // Per line and day: what it made of which job
  const ofLine = new Map(lines.map((l) => [l.id, l])), codes = new Map((await f.rows(`select l.id, l.code, o.code floor, s."factoryId" from "Line" l join "Floor" o on o.id = l."floorId" join "Section" s on s.id = o."sectionId"`)).map((l) => [l.id, l])), days = new Map<string, Made[]>();
  for (const e of made) if (e.process === 'SEW' && e.lineId && ofLine.has(e.lineId)) { const k = `${e.day}|${e.lineId}`; days.set(k, [...(days.get(k) || []), e]); }
  const perf: any[] = [], targets: any[] = [], present: any[] = [], npt: any[] = [], qco: any[] = [], last = new Map<string, string>(), run = new Map<string, number>(), stopTypes = ['Input shortage', 'Machine breakdown', 'Quality problem', 'Style changeover', 'Trims shortage', 'Colour change', 'Absent operator'];
  for (const [k, list] of [...days].sort((a, b) => a[0].localeCompare(b[0]))) {
    const [day, id] = k.split('|'), line = ofLine.get(id)!, code = codes.get(id)!, at = { factoryCode: line.factory, floorCode: code.floor, lineCode: code.code }, key = `${day}|${line.factory}|${code.code.replace(/[AB]$/, '')}`;
    const byStyle = new Map<string, number>(); for (const e of list) byStyle.set(e.styleId, (byStyle.get(e.styleId) || 0) + e.qty);
    const main = list.find((e) => e.styleId === [...byStyle].sort((a, b) => b[1] - a[1])[0][0])!, output = list.reduce((n, e) => n + e.qty, 0), minutes = list.reduce((n, e) => n + e.qty * e.smv, 0), hours = line.hours, had = last.get(id); last.set(id, main.styleId);
    const smv = round(minutes / output, 0.01), eff = Math.min(92, Math.max(38, line.eff * 100 * between(0.88, 1.1, id, day))), people = Math.max(8, Math.min(75, Math.round(minutes / (eff / 100) / (hours * 60)))), spent = people * hours * 60, real = round((minutes / spent) * 100, 0.1), aim = 68, perHour = Math.round((people * 60 * aim) / 100 / smv), daily = perHour * hours, days = had === main.styleId ? (run.get(id) || 0) + 1 : 1; run.set(id, days);
    if (!mis.has(key)) { let left = output; const hourlyOutput = Array.from({ length: hours }, (_, h) => { const q = h === hours - 1 ? left : Math.min(left, Math.round((output / hours) * between(0.8, 1.2, id, day, h))); left -= q; return q; });
      perf.push({ id: f.id('m'), date: day, ...at, jobNo: main.jobNo, styleNo: main.styleNo, smv, employee: people, operator: Math.round(people * 0.72), helper: Math.round(people * 0.18), finishing: Math.round(people * 0.1), normalWorkers: people, normalHours: 8, overtimeHours: hours - 8, spentMinutes: spent, targetEfficiencyPct: aim, targetPerHour: perHour, dailyTarget: daily, hourlyOutput, totalOutput: output, efficiencyPct: real, performancePct: Math.round((output / daily) * 100), targetProducedMinutes: Math.round(daily * smv), achievedProducedMinutes: Math.round(minutes), productivity: round(output / (people * 0.72), 0.1), sourceFileName: null }); }
    if (!target.has(key)) targets.push({ id: f.id('t'), date: day, ...at, jobNo: main.jobNo, styleNo: main.styleNo, styleId: main.styleId, targetType: 'NORMAL', sourceMode: 'AUTO', smv, effectiveSmv: smv, shortFactor: 1, wipQty: Math.round(output * between(1.1, 2.1, id, day, 'wip')), manpower: people, plannedHours: hours, targetEfficiency: aim, targetPerHour: perHour, finalTarget: daily, actualOutput: output, status: 'RELEASED', revision: 1, createdByName: PEOPLE[1], releasedByName: PEOPLE[1], releasedAt: `${day}T02:30:00Z` });
    if (!stops.has(`${day}|N`) && part(id, day, 'npt') > 0.62) { const type = pick(stopTypes, id, day), stopMinutes = 5 + Math.round(part(id, day, 'min') * 35), many = Math.max(1, Math.round(people * between(0.1, 1, id, day, 'many'))), total = stopMinutes * many;
      npt.push({ id: f.id('p'), date: day, ...at, recordKind: 'NPT', nptType: type, totalMinutes: total, lostMoney: Math.round(total * 1.8), responsiblePerson: pick(PEOPLE, id), ieName: pick(PEOPLE, id, 'ie'), machineType: type === 'Machine breakdown' ? pick(['Overlock', 'Flatlock', 'Plain'], id, day) : null, waitingMinutes: Math.min(5, stopMinutes), repairMinutes: type === 'Machine breakdown' ? stopMinutes - Math.min(5, stopMinutes) : null, stopMinutes, peopleAffected: many, hour: 1 + Math.floor(part(id, day, 'h') * 8), styleId: main.styleId, createdByName: 'IE' }); }
    if (had && had !== main.styleId && !change.has(`${day}|N`)) { const standard = smv < 8 ? 90 : smv < 14 ? 120 : 150, actual = Math.round(standard * between(0.75, 1.6, id, day, 'qco')), end = 540 + actual;
      qco.push({ id: f.id('c'), date: day, ...at, buyer: main.buyer, jobNo: main.jobNo, styleNo: main.styleNo, styleId: main.styleId, smv, machineQty: Math.round(people * 0.7), standardMinutes: standard, actualMinutes: actual, lossMinutes: Math.max(0, actual - standard), achievementPct: Math.round((standard / actual) * 100), actualStartTime: '09:00', firstGoodOutputTime: `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`, failureReason: actual > standard ? pick(['Late trims', 'Machine setting', 'Input late', 'Operator learning'], id, day) : null, responsibleDeptPerson: pick(PEOPLE, id, 'q'), createdByName: 'IE' }); }
  }
  await f.add('MisPerformanceRecord', perf); await f.add('IeTargetEntry', targets); await f.add('IeNptRecord', npt); await f.add('IeQcoRecord', qco);
  for (const t of await f.rows(`select date, "factoryCode", "floorCode", "lineCode", "jobNo", "styleNo", manpower, "plannedHours", "finalTarget" from "IeTargetEntry" t where date >= $1::date and manpower > 0 and not exists (select 1 from "IeActualAssignment" a where a.date = t.date and a."lineCode" = t."lineCode")`, [from])) {
    const total = Math.max(1, Math.round(t.manpower * between(0.9, 1, t.lineCode, t.date))), helper = Math.round(total * 0.18), finishing = Math.round(total * 0.1);
    present.push({ id: f.id('a'), date: t.date, factoryCode: t.factoryCode, floorCode: t.floorCode, lineCode: t.lineCode, jobNo: t.jobNo, styleNo: t.styleNo, operatorPresent: total - helper - finishing, helperPresent: helper, finishingPresent: finishing, totalPresent: total, assignedManpower: t.manpower, actualTarget: t.finalTarget, workedHours: t.plannedHours, updatedByName: 'IE' });
  }
  await f.add('IeActualAssignment', present);

  // People of every department, and the machines that stopped
  const DEPARTMENTS: [string, number, number][] = [['Sewing', 2150, 1480], ['Cutting', 260, 180], ['Finishing', 480, 310], ['Quality', 210, 140], ['Printing', 150, 0], ['Embroidery', 90, 0], ['Knitting', 165, 0], ['Dyeing', 240, 0], ['Stores', 110, 40], ['IE and planning', 48, 22], ['Maintenance', 64, 36], ['Office', 170, 60]], attendance: any[] = [], hrHas = new Set((await f.rows(`select distinct day::text d from "HrAttendance"`)).map((r) => r.d));
  for (let day = from; day <= f.today; day = addDays(day, 1)) if (!hrHas.has(day) && !isSunday(day)) for (const [department, nfl, ncl] of DEPARTMENTS) for (const [factoryCode, base] of [['NFL', nfl], ['NCL', ncl]] as const) {
    if (!base) continue; const joined = Math.floor(part(day, department, factoryCode, 'j') * base * 0.004 + 0.3), quit = Math.floor(part(day, department, factoryCode, 'q') * base * 0.004 + 0.2), onRoll = base + Math.round(between(-4, 4, day.slice(0, 7), department)), present = Math.round(onRoll * between(0.91, 0.975, day, department, factoryCode)), leave = Math.round((onRoll - present) * 0.45);
    attendance.push({ id: f.id('h'), day, factoryCode, department, onRoll, present, leave, late: Math.round(present * between(0.005, 0.03, day, department, 'l')), otHours: /Sewing|Cutting|Finishing|Knitting|Dyeing/.test(department) ? Math.round(present * between(0.6, 1.8, day, department, 'o')) : 0, joined, quit, updatedById: f.admin.id, updatedByName: 'HR' });
  }
  await f.add('HrAttendance', attendance);
  const machines = await f.rows(`select m.id, m."machineType", m."totalQty" from "MaintenanceMachine" m where m.active`), stopped: any[] = [], use: any[] = [], broke = new Set((await f.rows(`select distinct "reportedAt"::date::text d from "MachineBreakdown"`)).map((r) => r.d)), sewing = [...codes.values()].filter((l) => ofLine.has(l.id));
  for (let day = from; day <= f.today; day = addDays(day, 1)) if (!isSunday(day)) for (const m of machines) {
    const broken = Math.round(m.totalQty * between(0.004, 0.022, day, m.id)), rent = 0, used = Math.round(m.totalQty * between(0.72, 0.86, day, m.id, 'u'));
    if (m.totalQty > 0) use.push({ id: f.id('u'), machineId: m.id, date: day, factoryTotalQty: m.totalQty, breakdownQty: broken, rentQty: rent, utilizedQty: used, unusedQty: m.totalQty - used - broken, workingQty: m.totalQty - broken });
    if (broke.has(day) || part(day, m.id, 'stop') > 0.3) continue;
    const line = pick(sewing, day, m.id), wait = 6 + Math.round(part(day, m.id, 'w') * 25), repair = 12 + Math.round(part(day, m.id, 'r') * 55), min = Math.round(between(150, 660, day, m.id)), t = (add: number) => new Date(Date.parse(`${day}T02:00:00Z`) + (min + add) * 60e3).toISOString(), open = day === f.today;
    stopped.push({ id: f.id('b'), machineId: m.id, machineNo: `${m.machineType.slice(0, 2).toUpperCase()}-${100 + Math.floor(part(day, m.id, 'no') * 80)}`, floor: line.floor, lineCode: line.code, problem: pick(['Thread breaks', 'Needle breaks', 'Skipped stitch', 'Oil leak', 'Motor or power', 'Noise or jam', 'Tension or feed'], day, m.id), reportedAt: open ? `${day}T03:00:00Z` : t(0), reportedById: f.admin.id, reportedByName: pick(PEOPLE, m.id), mechanic: pick(PEOPLE, m.id, day), startedAt: open ? `${day}T03:10:00Z` : t(wait), fixedAt: open ? null : t(wait + repair), work: open ? null : 'Set and tested', stopMinutes: open ? null : wait + repair, people: 1 });
  }
  await f.add('MaintenanceDailyMachine', use); await f.add('MachineBreakdown', stopped);
}
const rate01 = (e: Made) => between(0.005, 0.05, e.styleId, e.day, 'f');
