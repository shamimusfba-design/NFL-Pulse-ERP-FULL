// Cutting to shipment, garment quality, sewing lines and IE records.
import { describe, itemOf } from '../../apps/api/src/planning-records/parts.rules';
import { classify } from '../../apps/api/src/ie/library.rules';
import { needsOf } from '../../apps/api/src/production/production.rules';
import { IN_HOUSE, targetPerHour } from '../../apps/api/src/production/print.rules';
import { GARMENT_DEFECTS, resultOf, type Stage, STAGES } from '../../apps/api/src/production/section.rules';
import { type Ctx, date, day, pick, rnd } from './common';
import { EMBROIDERER, PEOPLE, PRINTER } from './names';

const STEPS = ['CUT', 'PRINT_SEND', 'PRINT_RECEIVE', 'EMB_SEND', 'EMB_RECEIVE', 'INPUT', 'SEW', 'FINISH', 'PACK', 'SHIP'];

/** Days a job has been on its line, so that a big order does not give a line more pieces than it can sew. */
const daysOnLine = (job: Ctx['jobs'][number]) => Math.min(32, Math.max(10, Math.ceil((job.qty * Math.max(0, job.progress - 0.1)) / ((34 * 480 * 0.62) / (job.smv || 12)) / 0.85)));

const LINES = (factory: string) => ({ where: { active: true, floor: { section: { factory: { code: factory }, OR: [{ code: { startsWith: 'SEW' } }, { code: { startsWith: 'S-' } }] } } }, include: { floor: { include: { section: { include: { factory: true } } } } } });

/** One line for every job, every third one in the second factory. Jobs that are being sewn have a plan that runs today, the others start later. */
export async function linePlan({ prisma, jobs }: Ctx) {
  const order = [{ floor: { code: 'asc' as const } }, { code: 'asc' as const }], nfl = await prisma.line.findMany({ ...LINES('NFL'), orderBy: order }), ncl = await prisma.line.findMany({ ...LINES('NCL'), orderBy: order });
  for (const [i, job] of jobs.entries()) {
    const line = i % 3 === 2 ? ncl[(i - 2) / 3] : nfl[i - Math.floor(i / 3)], factory = line.floor.section.factory, style = await prisma.style.findUniqueOrThrow({ where: { id: job.styleId } }), meta = style.sourceMetadata as any;
    const running = job.progress > 0.2, span = daysOnLine(job), start = running ? -span - 1 : 4 + (i % 12), dailyTarget = running ? Math.round((job.qty * job.progress) / span * (0.95 + rnd(i, 4) * 0.2)) : Math.round(job.qty / 10);
    job.line = { id: line.id, name: line.name, floor: line.floor.code };
    const ganttPlan = { ...meta.ganttPlan, status: 'REVIEWED', factoryCode: factory.code, factoryName: factory.name, floorCode: line.floor.code, floorName: line.floor.name, lineId: line.id, lineCode: line.code, startDate: `${day(start)}T00:00:00.000Z`, finishDate: `${day(start + 16)}T00:00:00.000Z`, workingHours: 8, baseDailyTarget: dailyTarget, dailyTarget, splitPlan: [] };
    await prisma.style.update({ where: { id: job.styleId }, data: { sourceMetadata: { ...meta, ganttPlan } } });
  }
}

/** Of three print jobs two are printed inside the factory. */
const ownPrint = (i: number) => i % 3 !== 1;

export async function floor({ prisma, admin, jobs, api }: Ctx) {
  const by = { createdById: admin.id, createdByName: admin.name };
  const entries: any[] = [], cutToday: any[] = [];
  const fresh = jobs.filter((j) => j.progress < 0.1 && !j.print && !j.emb).slice(0, 6); for (const job of fresh) job.print = true; // work that the print house still has to start
  let challan = 1000;
  const poOf = new Map((await prisma.purchaseOrder.findMany({ where: { styleId: { in: jobs.map((j) => j.styleId) }, NOT: { poNumber: { startsWith: 'REF-' } } }, orderBy: { ccd: 'desc' } })).map((p) => [p.styleId, p.poNumber]));
  for (const [i, job] of jobs.entries()) {
    await prisma.style.update({ where: { id: job.styleId }, data: { printEmbType: job.print && job.emb ? 'Print + Embroidery' : job.print ? 'Print' : job.emb ? 'Embroidery' : 'None' } });
    // The words of the T&A report: every third job is already entered by part, some have only the mark of merchandising, the others wait for Planning to check.
    if (job.print || job.emb) {
      const { sourceMetadata, itemDescription } = await prisma.style.findUniqueOrThrow({ where: { id: job.styleId }, select: { sourceMetadata: true, itemDescription: true } }), first = job.colors[0].color, rows = [...(job.print ? [{ kind: 'PRINT' as const, part: 'Front', type: 'Rubber', clr: 2, colors: [first], note: '' }, { kind: 'PRINT' as const, part: 'Back', type: 'Puff', clr: 1, colors: [], note: '' }] : []), ...(job.emb ? [{ kind: 'EMB' as const, part: 'Chest', type: 'Flat', clr: 3, colors: [], note: 'logo' }] : [])], entered = i % 3 === 0, only = !entered && i % 4 === 1;
      const text = [job.print && `${first}-${job.colors[0].qty} pcs frt 2 clr rub 1 clr gltr back 1 clr puff print`, job.emb && 'chest 3 clr flat emb'].filter(Boolean).join(',, ');
      await prisma.style.update({ where: { id: job.styleId }, data: { printEmbDesc: only ? null : entered ? describe(rows) : text, sourceMetadata: { ...(sourceMetadata as object), ...(!only && { factoryFiles: { ...(job.print && { printPos: 'Fr,Bk' }), ...(job.emb && { embPos: 'Chest' }) } }), ...(entered && { garment: { item: itemOf(itemDescription) || 'T-shirt', rows, by: 'Planning', at: new Date().toISOString() } }) } } });
    }
    const needs = needsOf({ printEmbType: job.print && job.emb ? 'both' : job.print ? 'print' : job.emb ? 'emb' : 'none' });
    for (const { color, qty } of job.colors) {
      // Share of the order that has passed each step. Every step has at most what the step before it has.
      const share: Record<string, number> = {};
      let left = Math.max(0, job.progress + 0.08);
      for (const step of STEPS) {
        if ((step.startsWith('PRINT') && !needs.print) || (step.startsWith('EMB') && !needs.emb)) continue;
        share[step] = Math.max(0, left);
        left -= step === 'SHIP' ? 0 : 0.03 + rnd(i, step.length) * 0.05;
      }
      for (const [n, step] of STEPS.entries()) {
        const total = Math.floor(qty * Math.min(1, share[step] ?? 0));
        if (total < 50 || (step !== 'CUT' && fresh.includes(job) && color === job.colors[job.colors.length - 1].color)) continue;
        const last = step === 'CUT' && i % 4 ? -2 : 0, days = Array.from({ length: daysOnLine(job) }, (_, d) => last - d).filter((at) => at === 0 || date(at).getUTCDay() !== 0); // Sunday is closed
        const part = Math.floor(total / days.length);
        if (step === 'CUT' && last === 0) cutToday.push({ styleId: job.styleId, color, qty: Math.ceil((part * (1.04 + rnd(i, n) * 0.2)) / 50) * 50 });
        for (const at of days) {
          const reject = ['PRINT_RECEIVE', 'EMB_RECEIVE', 'SEW', 'FINISH'].includes(step) ? Math.floor(part * 0.004) : 0;
          const row = {
            entryDate: date(at), process: step, styleId: job.styleId, color, ...by,
            party: step.startsWith('PRINT') ? (ownPrint(i) ? IN_HOUSE : PRINTER) : step.startsWith('EMB') ? EMBROIDERER : null, challanNo: /SEND|RECEIVE|SHIP/.test(step) ? `CH-${challan++}` : null, ...(step === 'SHIP' ? { poNo: poOf.get(job.styleId), shipMode: pick(['SEA', 'SEA', 'SEA', 'AIR', 'SEA_AIR'], i) } : {}),
            ...(['INPUT', 'SEW'].includes(step) && job.line ? { lineId: job.line.id, lineName: job.line.name } : {}),
          };
          if (step === 'SEW' && at === 0) for (let hour = 1; hour <= 6; hour++) entries.push({ ...row, hour, qty: Math.floor((part - reject) / 6), rejectQty: hour === 6 ? reject : 0 });
          else entries.push({ ...row, qty: part - reject, rejectQty: reject });
        }
      }
    }
    const outside = job.print && !ownPrint(i); // the other print jobs are printed inside the factory
    if (outside || job.emb) await api('POST', '/planning/subcontract', { styleId: job.styleId, workOrderNo: `WO-${1001 + i}`, vendorName: outside ? PRINTER : EMBROIDERER, processType: outside ? 'PRINTING' : 'EMBROIDERY', orderQty: job.qty, sentDate: day(-8), expectedReturnDate: day((i % 9) - 2) });
  }
  await prisma.productionEntry.createMany({ data: entries });
  await printHouse({ prisma, admin, jobs, api }, entries);
  await quality({ prisma, admin, jobs, api });
  // Tables: today's plan is a little more than what is cut so far, the jobs after it follow from tomorrow
  const planner = { updatedById: admin.id, updatedByName: admin.name };
  await prisma.cuttingPlanLine.createMany({ data: cutToday.map((row, i) => ({ ...row, kind: 'CUT', planDate: date(0), tableCode: `T${(i % 6) + 1}`, ...planner })) });
  const toCut = jobs.filter((j) => j.progress < 0.5).slice(0, 14);
  await prisma.cuttingPlanLine.createMany({ data: toCut.flatMap((job, i) => ['RELAX', 'CUT'].map((kind) => ({ kind, planDate: date((i % 5) + (kind === 'CUT' ? 1 : 0)), tableCode: `T${(i % 6) + 1}`, styleId: job.styleId, color: job.colors[0].color, qty: Math.min(4000, job.colors[0].qty), fabricIn: kind === 'RELAX' && i % 5 < 2, ...planner }))) });
}

/** The own print house: one or two printed parts of a job, their approvals, and the panels of every day; today by the hour. */
async function printHouse({ prisma, admin, jobs }: Ctx, entries: any[]) {
  const programs: any[] = [], runs: any[] = [], by = { createdById: admin.id, createdByName: admin.name }, PLACES = ['M/C-1', 'M/C-2', 'M/C-3', 'Table', 'Manual'];
  for (const [i, job] of jobs.entries()) {
    if (!job.print || !ownPrint(i)) continue;
    for (const { color, qty } of job.colors) {
      const goods = (process: string, d?: number) => entries.filter((e) => e.styleId === job.styleId && e.color === color && e.process === process && (d === undefined || +e.entryDate === +date(d))).reduce((s, e) => s + e.qty + (e.rejectQty || 0), 0), sent = goods('PRINT_SEND'), back = goods('PRINT_RECEIVE');
      for (const [n, part] of (i % 2 ? ['Chest'] : ['Chest', 'Sleeve']).entries()) {
        const setup = { screens: 3 + (i % 4), strokes: 2, cycles: 1, bodySize: 1 + (i % 3), workers: 6 + (i % 3) * 2, sizeSets: 5 }, id = `demo-print-${programs.length + 1}`, place = PLACES[(i + n * 3) % PLACES.length], perGarment = n + 1, target = targetPerHour(setup)!;
        programs.push({ id, styleId: job.styleId, color, part, qty, perGarment, places: [place], ...setup, bulkOk: sent || i % 2 ? date(-20 - (i % 9)) : null, buyerOk: sent || i % 3 ? date(-24 - (i % 9)) : null, ...(sent || i % 2 ? { washOn: date(-22 - (i % 9)), washPassed: true, washes: 5 } : {}), updatedById: admin.id, updatedByName: admin.name });
        if (!sent) continue;
        const total = Math.floor((back + (sent - back) * (0.35 + rnd(i, n) * 0.4)) * perGarment), today = Math.min(Math.floor(total / 6), Math.round(target * (4.6 + rnd(i, n, 2) * 1.8))), days = Array.from({ length: 12 }, (_, d) => -1 - d).filter((d) => date(d).getUTCDay() !== 0), each = Math.floor((total - today) / days.length), row = { programId: id, place, workers: setup.workers, ...by };
        for (const [k, d] of days.entries()) { const made = k ? each : total - today - each * (days.length - 1), hours = Math.max(1, Math.round((made / target) * (0.92 + rnd(i, k) * 0.3) * 2) / 2); runs.push({ ...row, runDate: date(d), hours, target: Math.round(target * hours), qty: made }); }
        const hourQty = Math.floor(today / 6), share = Math.max(0.05, Math.round((hourQty / target) * (0.92 + rnd(i, n, 3) * 0.3) * 100) / 100); // several parts share the hour of one machine
        for (let hour = 1; hour <= 6; hour++) runs.push({ ...row, runDate: date(0), hour, hours: share, target: Math.round(target * share), qty: hourQty, rejectQty: hour === 5 ? Math.min(Math.floor(((sent - back) * perGarment) / 10), Math.ceil(today * 0.012)) : 0 });
      }
    }
  }
  await prisma.printProgram.createMany({ data: programs }); await prisma.printRun.createMany({ data: runs });
}

/** What the QC people of every section entered in the last weeks, on the jobs that are being made. */
async function quality({ prisma, admin, jobs }: Ctx) {
  const by = { createdById: admin.id, createdByName: admin.name }, checks: any[] = [], sections: any[] = [], needles: any[] = [];
  /** Few defect names are common and the rest are rare, as on a real floor. */
  const found = (names: string[], pieces: number, i: number, d: number) => { const all = [[i, pieces], [i + 2, Math.ceil(pieces / 2)], [d * 3 + i, Math.floor(pieces / 3)]] as const, m = new Map<string, number>(); for (const [n, qty] of all) if (qty > 0) { const name = pick(names, n); m.set(name, (m.get(name) || 0) + qty); } return [...m].map(([name, qty]) => ({ name, qty })); };
  const sum = (l: { qty: number }[]) => l.reduce((s, x) => s + x.qty, 0);
  for (const [i, job] of jobs.entries()) {
    if (job.progress <= 0.2) continue;
    const color = job.colors[i % job.colors.length].color, line = { lineId: job.line?.id, lineName: job.line?.name }, share = (d: number, k: number, base: number) => base * (0.4 + rnd(i, d, k) * 1.2);
    for (let d = 0; d < 45; d++) {
      if (d && date(-d).getUTCDay() === 0) continue; // Sunday is closed
      const own = { checkDate: date(-d), styleId: job.styleId, color, ...by };
      const garment = (checkType: string, checkedQty: number, rate: number, more = {}) => { const defectiveQty = Math.floor(checkedQty * rate), defects = found(GARMENT_DEFECTS, defectiveQty, i + (d % 3), d); checks.push({ ...own, ...line, checkType, checkedQty, defectiveQty, totalDefects: sum(defects), defects, result: checkType === 'AUDIT' ? (defectiveQty / checkedQty > 0.045 ? 'FAIL' : 'PASS') : null, ...more }); };
      const section = (stage: Stage, checkedQty: number, rate: number, more: any = {}) => { const s = STAGES[stage], defectiveQty = s.unit === 'kg' ? Math.round(checkedQty * rate * 10) / 10 : Math.floor(checkedQty * rate), defects = found(s.defects, Math.ceil(defectiveQty), i + (d % 4), d), row = { stage, checkedQty, defectiveQty, defects, ...(stage === 'FABRIC' ? { result: rate > 0.055 ? 'HOLD' : 'PASS' } : {}) }; sections.push({ ...own, ...(s.line ? line : {}), ...row, totalDefects: sum(defects), result: resultOf(row, 4.5), ...(stage === 'CUT_FEEDBACK' ? { rectifiedQty: Math.floor(sum(defects) * 0.7) } : {}), ...more }); };
      const hours = d ? [null] : [1, 2, 3, 4, 5, 6];
      for (const hour of hours) { garment('END_LINE', d ? 380 + Math.floor(rnd(i, d) * 160) : 60, share(d + (hour || 0), 1, 0.026), { hour }); if (!d || d % 2) garment('IN_LINE', d ? 90 : 20, share(d + (hour || 0), 2, 0.05), { hour }); }
      for (const hour of [1, 8].slice(0, d ? 2 : 1)) section('LINE_AUDIT', 80, share(d + hour, 3, 0.045), { hour, lotQty: 600 });
      section('CUT_FEEDBACK', 500, share(d, 4, 0.018)); // Cutting, print and embroidery have one report, their end line: by the hour today, one row a day before.
      const endLine = (stage: Stage, checked: number, k: number, base: number, place: string) => { for (const hour of hours) section(stage, d ? checked : Math.round(checked / 6), share(d + (hour || 0), k, base), { place, hour }); };
      if ((i + d) % 4 === 0) endLine('CUT_PANEL', 900, 5, 0.02, `Table ${(i % 6) + 1}`);
      if (job.print && (i + d) % 3 === 0) endLine('PRINT', 600, 6, 0.02, `Table ${(i % 4) + 1}`); if (job.emb && (i + d) % 3 === 0) endLine('EMB', 480, 7, 0.022, `Machine ${(i % 8) + 1}`);
      if ((i + d) % 5 === 0) section('BUYER_IN_LINE', 80, share(d, 8, 0.03)); if ((i + d) % 6 === 0) section('FABRIC', 180 + Math.floor(rnd(i, d, 9) * 400), share(d, 9, 0.03), { lotQty: 8 + (i % 9), points: Math.round(12 + rnd(i, d, 10) * 20) });
      if (job.progress > 0.35) { section('FINISHING', 300, share(d, 11, 0.024), { place: `Table ${(i % 5) + 1}` }); if ((i + d) % 3 === 0) section('PRE_FINAL', 200, share(d, 12, 0.028), { lotQty: 2000 }); if ((i + d) % 4 === 0) garment('AUDIT', 200, share(d, 13, 0.022), { lotQty: 3000 }); }
      if (job.line && rnd(i, d, 14) > 0.4) needles.push({ logDate: date(-d), ...line, machines: 28 + (i % 6), changed: 1 + Math.floor(rnd(i, d, 15) * 4), broken: rnd(i, d, 16) > 0.6 ? 1 : 0, missing: 0, machine: pick(['Overlock', 'Flatlock', 'Plain'], i + d), needleSize: pick(['9', '11', '14'], i), ...by });
    }
  }
  for (let at = 0; at < sections.length; at += 1000) await prisma.sectionCheck.createMany({ data: sections.slice(at, at + 1000) });
  for (let at = 0; at < checks.length; at += 1000) await prisma.qualityCheck.createMany({ data: checks.slice(at, at + 1000) });
  await prisma.needleLog.createMany({ data: needles });
}

export async function lines({ prisma, admin, jobs, api }: Ctx) {
  const perLine = new Map(jobs.filter((j) => j.line).map((j) => [j.line!.name, j]));
  const nfl = await prisma.line.findMany({ ...LINES('NFL'), orderBy: { code: 'asc' } }), used = new Set(jobs.map((j) => j.line?.id));
  // Of the second factory only the lines that have a job, which keeps the sample small.
  const ncl = (await prisma.line.findMany({ ...LINES('NCL'), orderBy: { code: 'asc' } })).filter((l) => used.has(l.id)), all = [...nfl, ...ncl];
  const perf: any[] = [], npt: any[] = [], qco: any[] = [], present: any[] = [], targets: any[] = [];
  const TYPES = ['Input shortage', 'Machine breakdown', 'Quality problem', 'Style changeover', 'Trims shortage'];
  for (const [i, line] of all.entries()) {
    const job = perLine.get(line.name) ?? jobs[i % jobs.length], smv = job.smv, people = 30 + (i % 10), onLine = perLine.has(line.name) ? daysOnLine(job) : 10, at = { factoryCode: line.floor.section.factory.code, floorCode: line.floor.code, lineCode: line.code };
    for (let d = 0; d > -30; d--) {
      if (d < 0 && date(d).getUTCDay() === 0) continue; // Sunday is the weekly holiday
      // Before this job the line sewed one that is finished and not in the ERP.
      const jobNo = d > -onLine ? job.jobNo : job.jobNo.replace('99', '98'), styleNo = d > -onLine ? job.styleNo : null;
      const eff = 52 + rnd(i, -d) * 24, minutes = people * 480, output = Math.round((minutes * eff) / 100 / smv), target = Math.round((minutes * 0.68) / smv);
      const hourly = Array.from({ length: 8 }, (_, h) => Math.round((output / 8) * (0.85 + rnd(i, -d, h) * 0.3)));
      perf.push({ ...at, date: date(d), jobNo, styleNo, smv, employee: people, operator: people - 8, helper: 6, finishing: 2, normalWorkers: people, normalHours: 8, overtimeHours: 0, spentMinutes: minutes, targetEfficiencyPct: 68, targetPerHour: Math.round(target / 8), dailyTarget: target, hourlyOutput: hourly, totalOutput: output, efficiencyPct: Math.round(eff * 10) / 10, performancePct: Math.round((output / target) * 100), targetProducedMinutes: target * smv, achievedProducedMinutes: output * smv, productivity: Math.round(output / (people - 8)) });
      if (rnd(i, -d, 5) > 0.75) { const stopMinutes = 5 + Math.round(rnd(i, -d, 6) * 35), totalMinutes = stopMinutes * people, type = pick(TYPES, i - d); npt.push({ ...at, date: date(d), styleId: d > -onLine && perLine.has(line.name) ? job.styleId : null, recordKind: 'NPT', nptType: type, hour: 1 + Math.floor(rnd(i, -d, 7) * 8), stopMinutes, peopleAffected: people, totalMinutes, lostMoney: totalMinutes * 4, responsiblePerson: pick(PEOPLE, i), ieName: pick(PEOPLE, i + 3), machineType: type === 'Machine breakdown' ? 'Overlock' : null, waitingMinutes: 5, repairMinutes: Math.max(0, stopMinutes - 5) }); }
      if (rnd(i, -d, 9) > 0.93) { const actual = 90 + Math.round(rnd(i, -d, 8) * 120), standard = 125; qco.push({ ...at, date: date(d), buyer: job.buyer, jobNo, styleNo, smv, machineQty: 28, standardMinutes: standard, actualMinutes: actual, lossMinutes: Math.max(0, actual - standard), achievementPct: Math.round((standard / actual) * 100), actualStartTime: '09:00', firstGoodOutputTime: `${9 + Math.floor(actual / 60)}:${String(actual % 60).padStart(2, '0')}`, failureReason: actual > standard ? 'Late trims' : null, responsibleDeptPerson: pick(PEOPLE, i) }); }
    }
    // The days with hourly output have their people and target too.
    for (let d = 0; d > -onLine; d--) {
      if (d < 0 && date(d).getUTCDay() === 0) continue;
      present.push({ ...at, date: date(d), jobNo: job.jobNo, styleNo: job.styleNo, operatorPresent: people - 9, helperPresent: 6, finishingPresent: 2, totalPresent: people - 1, assignedManpower: people, actualTarget: 900 });
      const perHour = Math.round((people * 60 * 0.68) / smv);
      targets.push({ ...at, date: date(d), jobNo: job.jobNo, styleNo: job.styleNo, styleId: job.styleId, smv, effectiveSmv: smv, wipQty: 1200, manpower: people, plannedHours: 8, targetEfficiency: 68, targetPerHour: perHour, finalTarget: perHour * 8, status: 'RELEASED', releasedAt: new Date(), releasedByName: pick(PEOPLE, 1), createdByName: pick(PEOPLE, 1) });
    }
  }
  await prisma.misPerformanceRecord.createMany({ data: perf, skipDuplicates: true });
  await prisma.ieNptRecord.createMany({ data: npt });
  await prisma.ieQcoRecord.createMany({ data: qco });
  await prisma.ieActualAssignment.createMany({ data: present, skipDuplicates: true });
  await prisma.ieTargetEntry.createMany({ data: targets });
  const OPS = [['Shoulder join', 'Overlock'], ['Neck rib join', 'Overlock'], ['Sleeve hem', 'Flatlock'], ['Bottom hem', 'Flatlock'], ['Label attach', 'Plain']];
  await prisma.ieSkillMatrix.createMany({ data: [...nfl.slice(0, 22), ...ncl.slice(0, 8)].flatMap((line, i) => OPS.slice(0, 2 + (i % 3)).map(([operation, machineType], k) => ({ employeeId: `D-${1001 + i}`, employeeName: `${pick(PEOPLE, i)} ${i + 1}`, factoryCode: line.floor.section.factory.code, floorCode: line.floor.code, lineCode: line.code, operation, machineType, skillLevel: 2 + ((i + k) % 4), proficiencyPct: 60 + ((i * 7 + k * 5) % 40) }))) });
  // SMV data bank with made-up minutes, and the operations of the bulletins that use it
  const BANK: [code: string, part: string, groupName: string, operation: string, machineType: string, smv: number, estimated?: boolean][] = [
    ['1.1', 'SEWING', 'Shoulder', 'Shoulder join', 'O/L', 0.4], ['1.2', 'SEWING', 'Shoulder', 'Shoulder tape attach', 'SND', 0.45], ['2.1', 'SEWING', 'Neck', 'Neck rib make', 'SND', 0.35], ['2.2', 'SEWING', 'Neck', 'Neck rib join', 'O/L', 0.5], ['2.3', 'SEWING', 'Neck', 'Neck top stitch', 'F/L', 0.4], ['3.1', 'SEWING', 'Sleeve', 'Sleeve hem', 'F/L', 0.55], ['3.2', 'SEWING', 'Sleeve', 'Sleeve join', 'O/L', 0.8], ['4.1', 'SEWING', 'Side seam', 'Side seam with care label', 'O/L', 0.9], ['5.1', 'SEWING', 'Bottom', 'Bottom hem', 'F/L', 0.5], ['6.1', 'SEWING', 'Label', 'Main label attach', 'SND', 0.3], ['7.1', 'SEWING', 'Pocket', 'Pocket attach', 'SND', 0.95, true], ['8.1', 'SEWING', 'Placket', 'Button hole, 3 points', 'BTH', 0.35], ['8.2', 'SEWING', 'Placket', 'Button attach, 3 points', 'BTA', 0.35],
    ['H1.1', 'HAND', 'Thread cut', 'Thread cut and check', 'Manual', 0.45], ['H1.2', 'HAND', 'Mark', 'Label position mark', 'Manual', 0.15], ['F1.1', 'FINISHING', 'Iron', 'Iron, T-shirt', 'IR', 0.6], ['F2.1', 'FINISHING', 'Inspection', 'Final check', 'QI', 0.55], ['F3.1', 'FINISHING', 'Folding', 'Fold and poly', 'H/W', 0.5, true],
  ];
  await prisma.ieOperation.createMany({ data: BANK.map(([code, part, groupName, operation, machineType, smv, estimated], i) => ({ code, part, groupName, operation, machineType, smv, estimated: !!estimated, fabric: i % 3 ? 'S/J 160' : 'Interlock 200', item: 'T-shirt', studiedOn: estimated ? null : date(-200 - i * 9), updatedByName: pick(PEOPLE, 1) })) });
  // Garments of the released bulletins: the codes that are left out, and the names that IE writes.
  const GARMENTS: [string, RegExp][] = [['SS T-shirt O-neck', /^(3\.3|7|8)/], ['SS T-shirt V Nk', /^(2\.3|7|8)/], ['SS Polo shirt', /^(2\.1|7)/], ['LS T-shirt O-neck', /^(7|8)/], ['Sweat shorts with pocket', /^(1|2|3|8)/]];
  for (const [i, style] of (await prisma.style.findMany({ where: { id: { in: jobs.map((j) => j.styleId) } }, select: { id: true, sourceMetadata: true, order: { select: { jobNo: true } } }, orderBy: { order: { jobNo: 'asc' } } })).entries()) {
    const job = jobs.find((j) => j.styleId === style.id)!; if (i % 6 === 5 || !job.smv) continue; // these wait for IE
    const [garment, without] = GARMENTS[i % GARMENTS.length], used = BANK.filter(([code]) => !without.test(code)).sort((x, y) => Number(x[1] === 'HAND') - Number(y[1] === 'HAND')), bundle = Math.round(used.filter((o) => o[1] !== 'HAND' && o[4] !== 'H/W').length * 4) / 100, scale = (job.smv - bundle) / used.reduce((t, o) => t + o[5], 0), each = job.people / job.smv;
    const operations = used.map(([code, , , operation, machineType, smv, estimated]) => ({ code, operation, machineType, smv: Math.round(smv * scale * 1000) / 1000, manpower: Math.max(1, Math.round(smv * scale * each)), note: estimated ? 'Estimated' : '' }));
    operations.splice(operations.findIndex((o) => o.machineType === 'Manual'), 0, { code: '', operation: 'Bundle handling time', machineType: '', smv: bundle, manpower: 0, note: '' });
    const people = (re: RegExp) => operations.filter((o) => re.test(o.machineType)).reduce((t, o) => t + o.manpower, 0), machineRequirements = [...new Set(operations.map((o) => o.machineType))].filter((t) => /^(O|S|F|B)/.test(t)).map((machineType) => ({ machineType, qty: operations.filter((o) => o.machineType === machineType).reduce((t, o) => t + o.manpower, 0) }));
    const sewing = people(/^(O|S|F|B)/), manpower = people(/./), perHour = Math.floor((manpower * 60 * 0.68) / job.smv), smv = Math.round(operations.reduce((t, o) => t + o.smv, 0) * 100) / 100, at = date(-30 - i).toISOString();
    const ieBulletin = { status: 'RELEASED', smv, operations, machineRequirements, machineQty: sewing, operator: sewing, helper: people(/^Manual/), finishingManpower: people(/^(IR|QI|H)/), manpower, achievableEfficiencyPct: 68, workingHours: 8, targetPerHour: perHour, dailyTarget: perHour * 8, revision: 1, releasedRevision: 1, releasedAt: at, bulletinDate: at, releasedByName: pick(PEOPLE, 1), preparedBy: pick(PEOPLE, i), garment, fabricDescription: i % 2 ? '100% cotton S/J 160 GSM' : '95% cotton 5% elastane S/J 180 GSM', source: 'IE' };
    await prisma.style.update({ where: { id: style.id }, data: { sourceMetadata: { ...(style.sourceMetadata as any), ieBulletin } } });
  }
  // Standard bulletins, one for each garment, to start a new bulletin from
  for (const [i, [garment, without]] of GARMENTS.entries()) {
    const operations = BANK.filter(([code]) => !without.test(code)).map(([code, , , operation, machineType, smv]) => ({ code, operation, machineType, smv, manpower: Math.max(1, Math.round(smv * 4)), note: '' })).sort((x, y) => Number(x.machineType === 'Manual') - Number(y.machineType === 'Manual')), people = (re: RegExp) => operations.filter((o) => re.test(o.machineType)).reduce((t, o) => t + o.manpower, 0);
    operations.splice(operations.findIndex((o) => o.machineType === 'Manual'), 0, { code: '', operation: 'Bundle handling time', machineType: '', smv: 0.5, manpower: 0, note: '' });
    const machines = [...new Set(operations.map((o) => o.machineType))].filter((t) => /^(O|S|F|B)/.test(t)).map((machineType) => ({ machineType, qty: operations.filter((o) => o.machineType === machineType).reduce((t, o) => t + o.manpower, 0) }));
    await prisma.ieBulletinDoc.create({ data: { jobNo: '', styleNo: `MODEL-${i + 1}`, variant: `Standard ${i + 1}`, standard: String(i + 1), buyer: '', ...classify(garment), garment, title: garment, smv: Math.round(operations.reduce((t, o) => t + o.smv, 0) * 100) / 100, manpower: people(/./), processes: operations.length, updatedByName: pick(PEOPLE, 1), data: { operations, machines, operator: people(/^(O|S|F|B)/), helper: people(/^Manual/), finishing: people(/^(IR|QI|H)/), machineQty: people(/^(O|S|F|B)/), efficiency: 80, hours: 8, changeover: null, fabric: '', line: '', preparedBy: '', remarks: '', date: null, orderQty: null } } });
  }
  // CM chart and cost sheets with invented prices
  const CHART: [string, number, number, number][] = [['SS T-shirt round neck', 7, 3.1, 0.4], ['SS T-shirt V-neck', 8.5, 3.8, 0.4], ['LS T-shirt round neck', 9, 4, 0.4], ['SS Polo shirt with placket', 14, 6.2, 0.6], ['LS Sweatshirt crew neck', 12, 5.2, 0.5], ['Shorts with pocket', 11, 4.9, 0.5], ['Legging basic', 6, 2.7, 0.3]];
  await prisma.costRateSet.create({ data: { id: 'CM_CHART', data: { date: '2026-11-30', bulkFrom: 12000, rows: CHART.map(([garment, smv, child, less], i) => ({ no: String(i + 1), garment, smv, child, childBulk: Math.round((child - less) * 100) / 100, adult: Math.round((child + 0.5) * 100) / 100, adultBulk: Math.round((child + 0.5 - less) * 100) / 100 })), extras: [{ name: 'LS', from: 0.3, to: 0.3 }, { name: 'Cut & Sew', from: 0.6, to: 1.2 }, { name: 'V-Neck or High Neck', from: 0.3, to: 0.3 }] } } });
  for (const [i, job] of jobs.entries()) if (job.smv && i % 3 && !(await prisma.costSheet.count({ where: { entityType: 'STYLE', entityId: job.styleId } }))) await api('PUT', `/merch/cost/sheets/STYLE/${job.styleId}`, { data: { rate: 115, fabs: [{ yarns: [{ n: '30/S Cotton', p: 3.4, pc: 100 }], knit: 25, dye: 85, cons: 2.1 + (i % 4) * 0.2, cw: 12, wp: 12 }], cm: Math.round(job.smv * (0.42 + (i % 5) * 0.03) * 100) / 100, st: 0.3, ct: 0.3, ex: 10, com: 3, profit: 2, buy: 5 }, submit: true });
  const IDEAS = [['Thread cone holder', 'Cones on the floor', 'Holder beside the machine'], ['Marked trolley places', 'Trolleys blocked the aisle', 'Painted places for trolleys'], ['Needle guard check card', 'Checked from memory', 'Card on every machine'], ['Bundle rack by size', 'Bundles mixed', 'Rack with size labels']];
  for (const [i, [title, beforeText, afterText]] of IDEAS.entries()) await api('POST', '/ie-ops/kaizen', { title, beforeText, afterText, category: 'Productivity', employeeName: pick(PEOPLE, i), department: 'Sewing', lineCode: 'A1', monthlySaving: 4000 + i * 2500, status: pick(['SUBMITTED', 'IMPLEMENTED', 'SUSTAINED'], i) });
  for (const [i, [type, qty]] of ([['Overlock', 620], ['Flatlock', 310], ['Plain', 540], ['Button hole', 24], ['Button stitch', 22], ['Bartack', 18]] as Array<[string, number]>).entries()) {
    const machine = await api('PUT', '/maintenance/types', { factory: 'NFL', name: type, total: qty, rent: i < 2 ? 10 : 0, broken: 1 + (i % 4) });
    await prisma.maintenanceDailyMachine.createMany({ data: [1, 2, 3, 4, 5, 6].map((d) => ({ machineId: machine.id, date: date(-d), factoryTotalQty: qty, breakdownQty: 1 + ((i + d) % 5) })) });
    // Breakdowns of the last days: the newest of each type is still open, one is waiting for the mechanic
    const by = { reportedById: admin.id, reportedByName: pick(PEOPLE, i) }, at = (d: number, minutes: number) => new Date(date(-d).getTime() + (4 * 60 + minutes) * 60e3);
    await prisma.machineBreakdown.createMany({ data: [1, 2, 3, 5].map((d, k) => { const line = nfl[(i * 5 + k) % nfl.length], wait = 8 + Math.round(rnd(i, d) * 30), repair = 15 + Math.round(rnd(i, d, 2) * 50), open = k === 0, waiting = open && i === 0; return { ...by, machineId: machine.id, machineNo: `${type.slice(0, 2).toUpperCase()}-${101 + i * 10 + k}`, floor: line.floor.name, lineCode: line.code, problem: pick(['Needle breaks', 'Thread cutter does not work', 'Oil leak', 'Loose tension'], i + k), reportedAt: at(d, 0), mechanic: waiting ? null : pick(PEOPLE, i + k + 2), startedAt: waiting ? null : at(d, wait), fixedAt: open ? null : at(d, wait + repair), work: open ? null : 'Set and tested', stopMinutes: open ? null : wait + repair }; }) });
  }
}
