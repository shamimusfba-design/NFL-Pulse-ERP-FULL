// Yarn, knitting, dyeing, laboratories, fabric stores and reuse stock.
import { type Ctx, date, day, pick, rnd } from './common';
import { KNITTERS, MILLS, SPINNERS } from './names';

const COUNTS = ['30/1 BCI C', '26/1 BCI C', '34/1 ORG C', '40/1 BCI W', '20D', '30/1 CVC C'];
const FABRICS = ['S/J', '1x1 Rib', 'L/Terry', 'CVC Fleece'];
const month = (n: number) => day(n).slice(0, 7);

export async function yarnAndKnitting({ jobs, api }: Ctx) {
  await api('POST', '/yarn/import', {
    asOf: day(-1), counts: COUNTS.map((code, i) => ({ code, moqKg: 3000 + i * 1000 })),
    lots: COUNTS.flatMap((countCode, i) => [0, 1, 2].map((k) => ({ yarnDesc: `${countCode} combed`, countCode, supplier: pick(SPINNERS, i + k), lotNo: `L-${100 + i * 3 + k}`, closingKg: 900 + Math.round(rnd(i, k) * 3200), receivedAt: day(-20 - k * 85), location: `Y-${i + 1}${k + 1}` }))),
  });
  for (const [i, countCode] of COUNTS.entries()) {
    const job = jobs[i], req = await api('POST', '/yarn/requisitions', { job: job.jobNo, buyer: job.buyer, style: job.styleNo, basis: i % 2 ? 'PROJECTED' : 'CONFIRMED', requiredDate: day(12 + i), lines: [{ countCode, kg: 2000 + i * 500 }] });
    if (i === 5) continue; // one waits for the supply chain
    const [line] = await api('POST', '/yarn/purchase-orders', { requisitionId: req.id, supplier: pick(SPINNERS, i), poNo: `YP-${501 + i}`, piNo: `PI-${701 + i}`, lcNo: `LC-${801 + i}`, lcDate: day(-15), eta: day(i * 3 - 4), lines: [{ countCode, kg: 2000 + i * 500 }] });
    if (i < 3) await api('POST', '/yarn/receipts', { purchaseLineId: line.id, date: day(-i), yarnDesc: `${countCode} combed`, lotNo: `N-${i + 1}`, kg: 800 + i * 300, qcStatus: i === 2 ? 'PENDING' : 'PASSED', challanNo: `YC-${i + 1}`, bags: 20 });
  }
  // On order for the minimum stock, without a requisition of an order.
  for (const [i, countCode] of COUNTS.entries()) if (i % 3) await api('POST', '/yarn/purchase-orders', { supplier: pick(SPINNERS, i + 2), poNo: `YM-${601 + i}`, eta: day(10 + i * 4), lines: [{ countCode, kg: 2500 + i * 900 }] });
  const lots = (await api('GET', '/yarn/lots?withStock=1')).filter((l: any) => l.qcStatus === 'PASSED');
  for (let i = 0; i < 10; i++) await api('POST', '/yarn/issues', { lotId: lots[i].id, jobCode: jobs[i].jobNo, party: i % 3 ? 'NFL' : pick(KNITTERS, i), programNo: `KP-${i + 1}`, date: day(-(i % 6)), kg: 150 + i * 20 });

  const machines = Array.from({ length: 16 }, (_, i) => ({ id: `M-${String(i + 1).padStart(2, '0')}`, dia: `${30 + (i % 4) * 2}"24G`, capKgDay: 260 + (i % 5) * 40 }));
  await api('POST', '/knitting/import', {
    machines, program: jobs.slice(0, 40).map((job, i) => ({ mc: machines[i % 16].id, buyer: job.buyer, job: job.jobNo, ta: day(i - 4), count: pick(COUNTS, i), brand: pick(SPINNERS, i), lot: `L-${100 + (i % 18)}`, fabric: pick(FABRICS, i), gsm: String(150 + (i % 4) * 30), colour: job.colors[0].color, order: 900 + (i % 7) * 350, prod: i < 16 ? 300 + (i % 5) * 60 : 0, pos: i < 16 ? 'RUN' : String(1 + Math.floor(i / 16)), prog: `KP-${i + 1}`, progRcv: day(-12) })),
  });
  const lines = await api('GET', '/knitting/lines');
  for (const [i, line] of lines.slice(0, 14).entries()) {
    for (let d = 0; d < 4; d++) await api('POST', '/knitting/production', { lineId: line.id, date: day(-d), machineId: machines[i % 16].id, knittedKg: 60 + (i % 4) * 10, deliveredKg: 50 });
    await api('POST', '/knitting/quality/inspections', { lineId: line.id, date: day(-(i % 4)), inspectedKg: 180, rolls: 8, defect: pick(['Hole', 'Needle line', 'Oil line', 'Drop stitch'], i), defectKg: 2 + (i % 5), rejectedKg: i % 5 === 0 ? 4 : 0, decision: i % 6 === 0 ? 'HOLD' : 'PASS', remarks: '' });
  }
  for (const [i, job] of jobs.slice(40, 44).entries()) await api('POST', '/knitting/jobs', { jobCode: job.jobNo, buyer: job.buyer, style: job.styleNo, merchandiser: job.merch, shipDate: day(job.ship), taClose: day(job.ship - 30), lines: job.colors.map((c) => ({ colour: c.color, part: 'Body', fabric: pick(FABRICS, i), dia: '32"24G', countType: COUNTS[0], finishKg: 800 + i * 150 })) });
}

export async function dyeingAndStores({ prisma, jobs, api }: Ctx) {
  const rows = [-1, 0, 1].flatMap((m) => jobs.flatMap((job, i) => job.colors.map((c, k) => ({ job, c, m, i, k })))).filter((r) => (r.i + r.m + 1) % 3 === 0);
  const dye: any[] = [], greige: any[] = [], store: any[] = [];
  for (const [n, { job, c, m, i, k }] of rows.entries()) {
    const start = m * 28 + (i % 12) - 8, end = start + 14, fabric = pick(FABRICS, i), gsm = String(150 + (i % 4) * 30), dia = `${64 + (i % 4) * 2}"`;
    const body = 300 + Math.round(rnd(i, k, m + 2) * 1400), rib = Math.round(body * 0.12), total = body + rib, inside = i % 3 !== 0, mill = inside ? 'NFL' : pick(MILLS, i);
    const dyed = end < 6 ? 1.04 : start < 0 ? 0.45 : 0, sent = end < 0 ? 0.99 : dyed ? 0.3 : 0, kg = (x: number, f: number) => Math.round(x * f), slot = pick(['1st', '2nd', '3rd', '4th'], i);
    const knit = { ks: day(start - 14), ke: day(start - 3) }, plan = { tps: day(start), tpe: day(end) };
    const out = sent ? { as: day(start + 2), ae: day(Math.min(-1, end + (i % 4) - 1)), ch: String(2001 + n), vb: kg(body, sent), vl: kg(rib, sent), vt: kg(body, sent) + kg(rib, sent) } : {};
    dye.push({ m: month(m * 28), b: job.buyer, j: job.jobNo, st: job.styleNo, gsm, dia, c: c.color, f: fabric, rb: body, rl: rib, rt: total, ...knit, df: mill, ...(dyed ? { bn: `B-${3001 + n}`, dd: day(Math.min(0, start + 3)), db: kg(body, dyed), dl: kg(rib, dyed), dt: kg(body, dyed) + kg(rib, dyed) } : {}), ...plan, ...out, br: job.buyer, mr: job.merch, sl: slot });
    const need = Math.round(total * 1.12), got = start < 4 ? Math.round(need * (start < 0 ? 1.01 : 0.6)) : 0;
    greige.push({ m: month(m * 28), b: job.buyer, j: job.jobNo, c: c.color, ft: fabric, gsm, dia, yb: pick(SPINNERS, i), yl: String(100 + (i % 18)), fq: total, gq: need, ...(got ? { rq: got, rd: day(Math.min(0, start - 2)), rc: String(4001 + n) } : {}), ...(dyed ? { iq: Math.round(got * 0.92), id: day(Math.min(0, start)), ic: String(5001 + n) } : {}), kc: inside ? 'NFL' : pick(KNITTERS, i), ...knit, ds: plan.tps, de: plan.tpe, sl: slot, sdf: mill });
    if (dyed) store.push({ m: month(m * 28), b: job.buyer, j: job.jobNo, st: job.styleNo, c: c.color, f: fabric, gsm, dia, rb: body, rl: rib, ...(sent ? { vb: kg(body, sent), vl: kg(rib, sent), ch: String(2001 + n), ae: (out as any).ae } : {}), df: mill, tpe: plan.tpe, sl: slot, mr: job.merch });
  }
  await prisma.dyeingLine.createMany({ data: dye.map((d, sourceRow) => ({ source: 'DEMO', sourceRow, month: d.m, slot: d.sl, buyer: d.b, jobNo: d.j, colour: d.c, data: d })) });
  const old = Array.from({ length: 24 }, (_, i) => ({ b: jobs[i].buyer, j: `${jobs[i].jobNo.split(' ')[0]} ${880001 + i}`, c: jobs[i].colors[0].color, f: pick(FABRICS, i), gsm: 150 + (i % 4) * 30, dia: `${64 + (i % 4) * 2}"`, kg: 40 + Math.round(rnd(i, 77) * 400) }));
  const advance = old.map((o, i) => ({ t: pick(['Advance', 'Useable excess', 'Not useable'], i), b: o.b, j: o.j, c: o.c, ft: o.f, gsm: String(o.gsm), dia: o.dia, q: o.kg, rd: day(-60 - i), kc: 'NFL' }));
  const leftover = old.map((o, i) => ({ src: 'Demo stock', b: o.b, j: o.j, st: jobs[i].styleNo, f: o.f, comp: '100% Cotton', gsm: String(o.gsm), dia: o.dia, c: o.c, body: o.kg, loc: 'F.ST', rack: `${1 + (i % 9)}.${1 + (i % 4)}`, ex: o.kg }));
  // Orders released above already opened lines in the stores: the sample rows go after them.
  const used = await prisma.storeLine.groupBy({ by: ['desk', 'kind'], _max: { sourceRow: true } });
  const lines = (desk: string, kind: string, list: any[]) => { const from = (used.find((u: any) => u.desk === desk && u.kind === kind)?._max.sourceRow ?? -1) + 1; return list.map((data, k) => ({ desk, kind, sourceRow: from + k, data })); };
  await prisma.storeLine.createMany({ data: [...lines('GREIGE', 'G', greige), ...lines('GREIGE', 'A', advance), ...lines('FINISHED', 'F', store), ...lines('FINISHED', 'R', leftover)] });
  const { fabType, fabConstruction } = require('../../apps/api/src/reuse/reuse.rules');
  await prisma.reuseStock.createMany({ data: old.map((o, i) => ({ store: i % 2 ? 'FINISHED' : 'GREIGE', source: i % 2 ? 'LEFT_AFTER_CUTTING' : 'LEFT_AFTER_DYEING', buyer: o.b, jobNo: o.j, fabric: o.f, fabricType: fabType(o.f), construction: fabConstruction(o.f), composition: '100% Cotton', gsm: o.gsm, dia: o.dia, colour: o.c, kg: o.kg, location: 'F.ST' })) });

  // Desk records go through the API, so they follow its rules: lab dip before loading, tests before delivery.
  const saved = (await api('GET', '/dyeing/bootstrap')).lines as any[];
  const seen = new Set<string>(), one = saved.filter((l) => { const key = `${l.j}|${l.c}`; return !seen.has(key) && seen.add(key); });
  const key = (l: any) => `${l.j}|${l.c}`, open = one.filter((l) => l.df === 'NFL' && !l.dd).slice(0, 12), dyed = one.filter((l) => l.dd).slice(0, 26);
  const put = (slices: Record<string, unknown>) => api('PUT', '/dyeing/state', { slices: Object.fromEntries(Object.entries(slices).map(([k, data]) => [k, { version: 0, data }])) });
  const shade = (i: number) => ({ pt: `${11 + (i % 8)}-${1000 + i * 37} TCX`, ld: `LD-${2201 + i}`, op: pick(['A', 'B', 'C'], i), ds: day(-16 - (i % 6)), ...(i % 4 === 0 || i % 4 === 2 ? { da: day(-10 - (i % 5)) } : {}) });
  const passed = { t: { Shrinkage: 'Pass', GSM: 'Pass', 'Wash fastness': 'Pass', 'Rubbing fastness': 'Pass', 'Perspiration fastness': 'Pass', pH: 'Pass', 'Yarn composition': 'Pass' }, v: { Shrinkage: { got: 'L -4%, W -3%', need: '±5%' }, 'Wash fastness': { got: '4-5', need: '4' }, 'Rubbing fastness': { got: '4-5', need: '4' }, 'Perspiration fastness': { got: '4', need: '3-4' }, pH: { got: '6.4', need: '4.0-7.5' }, 'Yarn composition': { got: '100% Cotton', need: '100% Cotton' } } };
  await put({ labdip: Object.fromEntries([...one.slice(0, 60).map((l, i) => [key(l), { st: pick(['Approved', 'Submitted', 'Approved', 'Rejected'], i), rd: 1 + (i % 3), ...shade(i) }]), ...open.map((l, i) => [key(l), { st: 'Approved', rd: 1, ...shade(i), da: day(-9) }])]) });
  await put({ wos: open.map((l, i) => ({ no: `DWO-26-${String(i + 1).padStart(4, '0')}`, name: `Program ${i + 1}`, job: `${l.b} ${l.j}`, route: 'In-house', fac: 'NFL', proc: ['fin'], rows: [l.id], kg: l.rt, st: 'Awaiting approval' })), rowWo: Object.fromEntries(open.map((l, i) => [l.id, `DWO-26-${String(i + 1).padStart(4, '0')}`])), woSeq: open.length });
  await put({ batches: open.slice(0, 9).map((l, i) => ({ id: `b${i + 1}`, m: pick(['MC-05', 'MC-06', 'MC-07', 'MC-08'], i), d: day(i % 4), kg: 400, parts: [{ i: l.id, kg: 400 }], shade: pick(['Dark', 'Light', 'Medium'], i), c: l.c })) });
  // Results are kept for every batch. Some colours have a second batch that the lab has not seen yet.
  const lot = (l: any) => `${key(l)}|${l.bn}`, second = one.filter((l) => l.df === 'NFL' && l.dd && l.dt < l.rt * 0.6 && l.rt > 400).slice(0, 5);
  await put({
    tests: Object.fromEntries([...second.map((l) => [lot(l), { b: l.bn, res: 'Pass', t: { GSM: 'Pass', Shrinkage: 'Pass' }, d: day(-3) }]), ...dyed.map((l, i) => [lot(l), i % 9 === 0 ? { b: l.bn, res: 'Fail', find: 'Shrinkage over the limit', t: { GSM: 'Pass', Shrinkage: 'Fail' }, v: { Shrinkage: { got: 'L -8%, W -4%', need: '±5%' } }, d: day(-(i % 8)) } : { b: l.bn, res: 'Pass', ...passed, d: day(-(i % 8)) }])]),
    fqc: Object.fromEntries([...second.map((l) => [lot(l), { b: l.bn, res: 'Pass', rl: 9, d: day(-2) }]), ...dyed.slice(0, 20).map((l, i) => [lot(l), i % 8 === 3 ? { b: l.bn, res: 'Hold', find: 'Shade difference between rolls', rl: 12, d: day(-(i % 5)) } : { b: l.bn, res: 'Pass', rl: 10 + (i % 8), d: day(-(i % 5)) }])]),
    rft: dyed.slice(0, 18).map((l, i) => ({ d: day(-(i % 10)), i: l.id, b: l.bn, c: l.c, res: i % 6 === 5 ? 'NRFT' : 'RFT', ...(i % 6 === 5 ? { rs: 'Shade' } : {}) })),
  });
  const more = second.flatMap((l, i) => { const lrib = Math.round(l.rl * 0.3), body = Math.round(l.rb * 0.3), at = { lineId: l.id, b: `B-${4001 + i}` }; return [{ ...at, t: 'dye', q: body + lrib, body, lrib, sj: 0 }, ...(i % 2 ? [] : [{ ...at, t: 'offer', q: body }])]; });
  if (more.length) await api('POST', '/dyeing/entries', { date: day(-1), ref: 'sample-second-batches', rows: more });
}
