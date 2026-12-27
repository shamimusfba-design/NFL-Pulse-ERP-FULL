// Samples, planning, trims store, HR.
import { DELIVERY } from '../../apps/api/src/work-orders/sheet';
import { type Ctx, date, day, type Job, pick, rnd } from './common';
import { addMonths } from '../../apps/api/src/quota/quota.data';
import { PEOPLE, TRIMS_SUPPLIERS } from './names';

export async function samples({ prisma, jobs, api, admin }: Ctx) {
  const buyers = await prisma.buyer.findMany({ orderBy: { code: 'asc' } });
  // One sub-brand for every buyer, two for the first. Its quota follows the made-up orders, so some months are full and one is over.
  const months = [0, 1, 2].map((n) => addMonths(day().slice(0, 7), n)), base = 60_000;
  await prisma.quotaLine.createMany({ data: [...buyers, buyers[0]].map((b, i) => ({ team: `Team ${1 + (i % 3)}`, leader: PEOPLE[i % 3], name: i < buyers.length ? `${b.name} Main` : `${b.name} Kids`, buyers: [b.name], monthQty: base + (i % 4) * 15_000, devQuota: 12 + (i % 3) * 4, smsQuota: 20, otherQuota: 25, position: i + 1 })) });
  const lines0 = await prisma.quotaLine.findMany({ orderBy: { position: 'asc' } });
  await prisma.quotaMonth.createMany({ data: lines0.flatMap((l, i) => months.slice(1).map((month, k) => ({ month, name: `#${l.id}`, lineId: l.id, projected: 10_000 + ((i + k) % 4) * 5_000 }))) });
  await prisma.quotaTarget.create({ data: { month: months[0], target: lines0.reduce((n, l) => n + (l.monthQty || 0), 0) } });
  const colors = [{ color: 'Black', qty: 4 }, { color: 'Navy', qty: 4 }], fabric = [['Body', 'S/J', '2', '2']];
  for (let i = 0; i < 15; i++) {
    const depth = i % 6, post = (id: string, what: string, body: unknown) => api('POST', `/merch/samples/${id}/${what}`, body);
    let d = await api('POST', '/merch/samples', { buyerId: buyers[i % buyers.length].id, subBrand: `${buyers[i % buyers.length].name} Main`, styleNo: `DV-${6001 + i}`, styleName: pick(['Kids tee', 'Ladies top', 'Mens polo', 'Pyjama set'], i), season: 'SS27', rounds: ['Proto', 'SMS'], techPackDate: day(-20), requiredDate: day(10 + i) });
    if (depth < 1) continue;
    await post(d.id, 'design', { date: day(-18), designer: pick(PEOPLE, i) });
    if (depth < 2) continue;
    const round = async (kind: string, ago: number, send: boolean) => {
      d = await post(d.id, 'orders', { kind, colors, fabric, requiredDate: day(5) });
      if (!send) return;
      await api('POST', `/merch/sample/sheets/${d.sheets.at(-1).id}/tna`, { activities: { Sewing: { s: day(-ago - 2), e: day(-ago) } }, plannedDelivery: day(2) });
      await post(d.id, 'send', { date: day(-ago), qty: 4, reference: `AWB-${i + 1}` });
    };
    await round('Proto', 10, depth > 2);
    if (depth < 4) continue;
    await post(d.id, 'result', { result: 'APPROVED', date: day(-7), comments: 'Fit is good' });
    await round('SMS', 3, depth > 4);
  }
  const STAGE = ['Fabric due', 'Need cut', 'Sewing running', 'Sewing ok', 'Approved', 'Print / Emb out'];
  const { scheduleLines } = require('../../apps/api/src/samples/schedule.rules');
  const { lines, errors } = scheduleLines(jobs.flatMap((job, i) => job.colors.map((c, k) => {
    const done = i % 6 >= 3, qty = 24 + (i % 5) * 12, due = (i % 20) - 8, at = i % 6;
    const last = Math.min(0, due), track = at === 0 ? {} : { fabric: day(last - 9), ...(at === 1 ? {} : { cut: day(last - 7) }), ...(at === 5 ? { printOut: day(-(i % 9)), printTo: 'Demo Print House' } : at > 1 && i % 3 ? { printOut: day(last - 6), printIn: day(last - 4), printTo: 'Demo Print House' } : {}), ...(at > 1 && at < 5 ? { sewStart: day(last - 2) } : {}) };
    return { category: pick(['SMS', 'PP', 'OTHERS'], i), buyer: job.buyer, merchandiser: job.merch, styleNo: job.styleNo, types: [pick(['SMS', 'PP', 'Size set'], i)], color: c.color, qty, receivedOn: day(due - 20), dyeClose: day(due - 8), sewStart: day(due - 4), sewClose: day(due - 1), dueOn: day(due), sewnQty: done ? qty : 0, sewnOn: done ? day(Math.min(0, due - 1)) : null, deliveredQty: i % 6 === 4 ? qty : 0, deliveredOn: i % 6 === 4 ? day(Math.min(0, due)) : null, stage: STAGE[i % 6], coll: pick(['1st', '2nd', '3rd'], i), finish: pick(['Solid', 'Print', 'Emb.'], i), place: 'Sample room', track, delayReason: due < 0 && !done ? 'Fabric Delay' : null, note: k ? null : 'Demo line' };
  })));
  if (errors.length) throw new Error(errors[0]);
  await prisma.sampleScheduleLine.createMany({ data: lines.map((l: any) => ({ ...l, month: day().slice(0, 7), updatedById: admin.id })) });
}

/** Gives the jobs their place in the order workflow, from CAD to PP meeting. */
export async function workflow({ prisma, admin, jobs, api }: Ctx) {
  const STEPS = ['ORDER', 'CAD', 'IE', 'PP_SAMPLE', 'THREAD', 'FABRIC_SHEET', 'TNA', 'FILE_HANDOVER', 'PRE_PRODUCTION', 'SIZE_SET', 'PP_MEETING'];
  await prisma.merchStep.deleteMany({ where: { styleId: { in: jobs.map((j) => j.styleId) } } });
  await prisma.merchStep.createMany({ data: jobs.flatMap((job, i) => {
    const done = job.progress > 0.4 ? STEPS.length : 2 + (i % 9), next = STEPS[done];
    return STEPS.map((step, n) => ({ styleId: job.styleId, step, status: n < done ? 'DONE' : step === next || (step === 'TNA' && next === 'FABRIC_SHEET') ? (step === 'FABRIC_SHEET' && i % 2 ? 'SENT' : 'READY') : 'WAIT', doneAt: n < done ? date(-20 + n) : null, doneById: n < done ? admin.id : null, data: step === 'PP_MEETING' ? { ...(n < done ? { date: day(-6), time: '11:00' } : { planned: { date: day(3 + (i % 5)), time: '11:00' } }) } : step === 'CAD' ? { parts: [{ part: 'Body', fabric: 'S/J', gsm: 160, comp: '100% Cotton', consKgDz: 2.1 }] } : step === 'IE' ? { smv: job.smv, operations: 18, machines: 26 } : step === 'FABRIC_SHEET' ? { lossPct: 8, colorCodes: Object.fromEntries(job.colors.map((c, k) => [c.color, `C-${k + 1}`])) } : {} }));
  }) });
  // The open steps are on somebody's list: the T&A is made by merchandising, and half of them are already with Planning.
  const { createSectionTasks } = require('../../apps/api/src/planning');
  const { openTask } = require('../../apps/api/src/merch/merch.common'), { APPROVAL_TITLE, STEP_TASK_ROLE, STEP_TASK_TITLE } = require('../../apps/api/src/merch/merch.rules');
  for (const [i, job] of jobs.entries()) {
    const style = await prisma.style.findUnique({ where: { id: job.styleId }, include: { order: true, merchSteps: true } });
    // An approved T&A tells every section what is coming
    if (style!.merchSteps.some((x: any) => x.step === 'TNA' && x.status === 'DONE')) await createSectionTasks(prisma, style!.order, style, (style!.sourceMetadata as any)?.planning || {});
    for (const { step, status } of style!.merchSteps) {
      if (status === 'READY') await openTask(prisma, style, STEP_TASK_TITLE[step], STEP_TASK_ROLE[step]);
      if (status === 'SENT') await openTask(prisma, style, APPROVAL_TITLE[step], 'PLANNING');
      if (step === 'TNA' && status === 'READY' && i % 2) {
        await api('POST', `/merch/bulk/jobs/${job.styleId}/tna/generate`, {});
        if (style!.merchSteps.some((x: any) => x.step === 'FABRIC_SHEET' && x.status === 'DONE')) await api('POST', `/merch/bulk/jobs/${job.styleId}/tna/send`, {});
      }
    }
  }
  await prisma.labDip.createMany({ data: jobs.flatMap((job, i) => job.colors.map((c) => ({ styleId: job.styleId, color: c.color, status: job.progress > 0.4 || i % 3 ? 'APPROVED' : 'SUBMITTED', rounds: 1 + (i % 2) }))), skipDuplicates: true });
  for (const [i, job] of jobs.slice(0, 30).entries()) await prisma.trimsChecklist.create({ data: { styleId: job.styleId, status: 'READY', lines: { create: ['Main label', 'Care label', 'Sewing thread', 'Poly bag'].map((name, sortNo) => ({ sortNo, name, unit: name === 'Sewing thread' ? 'm' : 'pcs', perPc: name === 'Sewing thread' ? 120 : 1, wastePct: 3, requiredQty: job.qty * (name === 'Sewing thread' ? 123.6 : 1.03), orderStatus: (i + sortNo) % 5 ? 'ORDERED' : 'NOT_ORDERED', receivedQty: (i + sortNo) % 5 > 2 ? job.qty * (name === 'Sewing thread' ? 123.6 : 1.03) : 0 })) } } });
  // Jobs that get a new ship date from the factory, and one that the buyer cancelled
  const slow = jobs.filter((j) => j.progress > 0.1 && j.progress < 0.7), REASONS = ['Fabric delay', 'Print / embroidery delay', 'Buyer request', 'Trims delay'];
  for (const [i, job] of slow.slice(0, 7).entries()) await api('POST', '/planning/ship-date', { styleId: job.styleId, date: day(Math.max(2, job.ship) + 5 + i), reason: pick(REASONS, i), note: i % 2 ? '' : 'Agreed with the buyer' });
  const gone = jobs.filter((j) => j.progress < 0.02).at(-1);
  if (gone) await api('POST', '/planning/ship-date', { styleId: gone.styleId, cancelled: true, reason: 'Buyer cancelled' });
  for (const [i, job] of jobs.slice(0, 12).entries()) {
    await api('POST', '/planning/fabric-trims-followup', { styleId: job.styleId, fabricRequiredKg: 4000, fabricReceivedKg: 1000 + i * 250 });
    if (i < 6) await api('POST', '/planning/sample-planning', { styleId: job.styleId, sampleType: 'PP', sampleQty: 6, targetDispatchDate: day(i * 2 - 3), remarks: '' });
    if (i < 4) await api('POST', '/planning/shipment-meetings', { styleId: job.styleId, meetingDate: day(-i), bottleneck: pick(['Print receive is late', 'Fabric short by 5%'], i), decision: 'Second shift for two days', revisedCommitmentDate: day(job.ship), actionItems: [{ owner: pick(PEOPLE, i), department: 'Planning', action: 'Follow up every day', dueDate: day(2) }] });
  }
}

export async function trims({ jobs, api }: Ctx) {
  const buyers = [...new Set(jobs.map((j) => j.buyer))];
  const SHELVES = [['LABEL', 'Main Label', 'Care Label'], ['THREAD', 'Sewing Thread'], ['ELASTIC', 'Elastic'], ['HANGTAG', 'Hang Tag'], ['POLY', 'Poly']];
  const racks = Array.from({ length: 24 }, (_, i) => ({ rackId: `RACK-${String(Math.floor(i / 2) + 9).padStart(2, '0')}${i % 2 ? 'B' : 'A'}`, side: i % 2 ? 'B' : 'A', dedicatedBuyer: buyers[Math.floor(i / 2) % buyers.length], zone: `Zone ${1 + (i % 4)}`, shelves: SHELVES.map(([assignedCategory, ...plannedItems], n) => ({ shelfNo: n + 1, assignedCategory, plannedItems })) }));
  const ITEMS = [['Main Label', 'LABEL', 'PCS', 1], ['Care Label', 'LABEL', 'PCS', 1], ['Sewing Thread', 'THREAD', 'CONES', 0.03], ['Elastic', 'ELASTIC', 'METER', 0.6], ['Hang Tag', 'HANGTAG', 'PCS', 1], ['Poly', 'POLY', 'PCS', 1]] as const;
  const moves: any[] = [], gatePasses: any[] = [];
  const list = jobs.slice(0, 36).map((job, i) => {
    const id = `demo-job-${i + 1}`, own = racks.filter((r) => r.dedicatedBuyer === job.buyer), passLines: any[] = [];
    const items = ITEMS.map(([itemName, category, unit, per], n) => {
      const total = Math.ceil(job.qty * per * 1.03), share = i % 9 === 0 ? 0 : i % 2 && (i + n) % 4 === 0 ? 0.5 : 1, received = Math.floor(total * share), issued = i % 3 === 1 ? Math.floor(received * 0.6) : 0;
      const rack = own[i % own.length], shelf = SHELVES.findIndex(([c]) => c === category) + 1, item = { id: `${id}-${n + 1}`, itemName };
      const base = { jobId: id, itemId: item.id, jobNo: job.jobNo, buyer: job.buyer, itemName, unit };
      if (received) moves.push({ ...base, id: `demo-r-${i}-${n}`, at: `${day(-(i % 12) - 1)}T05:00:00.000Z`, day: day(-(i % 12) - 1), type: 'RECEIVE', qty: received, ref: `TC-${100 + i}`, party: pick(TRIMS_SUPPLIERS, n), by: 'Trims Store User' });
      if (issued) { passLines.push({ itemId: item.id, itemName, qty: issued, unit, location: `${rack.rackId} / ${shelf}` }); moves.push({ ...base, id: `demo-i-${i}-${n}`, at: `${day(-(i % 5))}T06:00:00.000Z`, day: day(-(i % 5)), type: 'ISSUE', qty: -issued, ref: `GP-${2001 + i}`, party: job.line?.name ?? 'A1', by: 'Trims Store User' }); }
      return { ...item, category, unit, consumption: per, consumptionUnit: `${unit}/PC`, consumptionSource: 'DEMO', requiredQty: Math.ceil(job.qty * per), wastagePct: 3, totalOrderQty: total, receivedQty: received, deliveredQty: issued, rackNo: rack.rackId, shelfNo: String(shelf), locationConfirmed: received > 0, qualityStatus: !received ? 'PENDING' : i % 2 && (i + n) % 17 === 5 && !issued ? 'FAIL' : 'PASS', supplierName: pick(TRIMS_SUPPLIERS, n), lastUpdated: day(-(i % 5)) };
    });
    if (passLines.length) gatePasses.push({ no: `GP-${2001 + i}`, jobNo: job.jobNo, buyer: job.buyer, styleNo: job.styleNo, sewingLine: job.line?.name ?? 'A1', receivedBy: pick(PEOPLE, i), issuedAt: `${day(-(i % 5))}T06:00:00.000Z`, lines: passLines });
    return { id, jobNo: job.jobNo, buyer: job.buyer, styleNo: job.styleNo, itemDescription: 'Demo garment', orderQty: job.qty, merchandiser: job.merch, shipmentDate: day(job.ship), ccd: day(job.ship), tnaSlot: pick(['1st', '2nd', '3rd'], i), sewingLine: job.line?.name ?? '', requestDate: day(-25), checklistStatus: i % 9 === 0 ? 'PENDING_REVIEW' : 'ACCEPTED', items };
  });
  await api('POST', '/trims/changes', { base: 0, clientRef: 'demo-sample-1', kind: 'RESTORE', jobs: list, deletedJobIds: [], racks, gatePasses, movements: moves });
}

export async function hr({ prisma, admin }: Ctx) {
  const who = { updatedById: admin.id, updatedByName: admin.name };
  const DEPARTMENTS = [['Sewing', 1850], ['Cutting', 210], ['Finishing', 420], ['Knitting', 130], ['Dyeing', 160], ['Quality', 190], ['Office', 140]] as const;
  await prisma.hrAttendance.createMany({ data: Array.from({ length: 14 }, (_, d) => d).filter((d) => date(-d).getUTCDay() !== 5).flatMap((d) => DEPARTMENTS.map(([department, onRoll], i) => { const present = Math.round(onRoll * (0.92 + rnd(d, i) * 0.05)); return { day: date(-d), factoryCode: 'NFL', department, onRoll, present, leave: Math.round((onRoll - present) * 0.4), ...who }; })) });
  await prisma.complianceRecord.createMany({ data: [['Fire licence', 40], ['Factory licence', 210], ['Boiler certificate', -5], ['Environment clearance', 120], ['Building safety certificate', 300]].map(([name, end], i) => ({ factoryCode: 'NFL', name: String(name), authority: 'Sample authority', referenceNo: `DEMO-${i + 1}`, issuedOn: date(Number(end) - 365), expiresOn: date(Number(end)), responsible: pick(PEOPLE, i), ...who })) });
}

/** Work order sheets to suppliers, filled by the ERP itself. The prices are made up. */
export async function workOrders({ jobs, api }: Ctx) {
  const NAME: Record<string, string> = { PRINTING: 'Chest print, water based, 3 colours', EMBROIDERY: 'Chest logo, 6 x 4 cm' }; // what merchandising types
  const make = async (kind: string, own: Job[], supplier: string, price: number, more: any = {}, keep: (l: any, i: number) => boolean = () => true) => {
    if (!own.length) return;
    const p = await api('GET', `/work-orders/prefill?kind=${kind}&styles=${own.map((j) => j.styleId).join(',')}`), lines = p.lines.filter(keep).map((l: any, i: number) => ({ ...l, qty: l.qty || 40 + i * 15, item: l.item || NAME[kind] || '', part: l.part || (NAME[kind] ? 'Front' : ''), count: l.count || (kind === 'YARN_DYEING' ? '30/1 combed' : ''), price })); if (!lines.length) return;
    const { id } = await api('POST', '/work-orders', { kind, supplier, address: 'Sample Industrial Area, Gazipur', contact: 'Demo Karim', payment: 'LC', delivery: DELIVERY, currency: 'BDT', per: 'dz', issueDate: day(-3), closeDate: day(12), lines, ...more });
    return api('POST', `/work-orders/${id}/issue`);
  };
  await make('TRIMS', jobs.slice(0, 2), pick(TRIMS_SUPPLIERS, 1), 0.0006, { currency: 'USD' }, (l) => /thread/i.test(l.item));
  await make('TRIMS', jobs.slice(2, 3), pick(TRIMS_SUPPLIERS, 0), 0.8, {}, (l) => /label|tag/i.test(l.item));
  await make('PRINTING', jobs.slice(2, 4), 'Sample Print House', 0.95, { currency: 'USD' }); await make('EMBROIDERY', jobs.slice(3, 4), 'Sample Embroidery', 1.1, { currency: 'USD' });
  await make('DYEING', jobs.slice(4, 6), 'Sample Dyeing One', 135); await make('KNITTING', jobs.slice(6, 8), 'Sample Knitting One', 18); await make('YARN_DYEING', jobs.slice(8, 9), 'Sample Dyeing Two', 1.35, { currency: 'USD' });
}
