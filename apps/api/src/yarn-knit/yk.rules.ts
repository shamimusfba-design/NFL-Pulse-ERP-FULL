import { LIMIT } from '../settings/limits';
/**
 * Yarn store, knitting and knitting quality business rules (pure functions, no database).
 * Covered by yk.rules.spec.ts.
 */
export const DAY = 864e5;
export const r2 = (x: number) => Math.round(x * 100) / 100;
export const n = (v: unknown) => { const x = parseFloat(String(v ?? '')); return Number.isFinite(x) ? x : 0; };
export const ymd = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (iso: string, k: number) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return ymd(d); };
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

// ---------- roles ----------
export const R = {
  REQ: ['MERCH_SAMPLE', 'MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD', 'YARN_STORE', 'YARN_MANAGEMENT'],
  MERCH: ['MERCH_SAMPLE', 'MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'],
  STORE: ['YARN_STORE'],
  PURCHASE: ['PROCUREMENT'],
  MINIMUM: ['PROCUREMENT', 'YARN_MANAGEMENT', 'YARN_STORE'],
  CENTRAL: ['PLANNING'],
  PLANNER: ['KNIT_PLANNER'],
  REPORTER: ['KNIT_REPORTER', 'KNITTING'],
  INCHARGE: ['KNIT_INCHARGE'],
  QUALITY: ['KNIT_QUALITY', 'QUALITY'],
};

// ---------- buyer / job / yarn codes ----------
export function buyerCode(b: string) {
  const t = String(b || '').toUpperCase().replace(/[\s-]+/g, '');
  if (/^BSNMT|NAMEIT/.test(t)) return 'BS-NMT'; if (/^BSONS|SONS/.test(t)) return 'BS-ONS'; if (/^BSONL|ONLY/.test(t)) return 'BS-ONL';
  if (/OVS/.test(t)) return 'OVS'; if (/^UTG|^UT$/.test(t)) return 'UT'; if (/GBX/.test(t)) return 'GBX'; if (/LEWIN/.test(t)) return 'TML'; if (/NEWLOOK/.test(t)) return 'NL';
  return t.slice(0, 6) || 'JOB';
}
export const jobCode = (buyer: string, job: string) => (/^[A-Z]/.test(String(job || '')) ? String(job).trim() : `${buyerCode(buyer)} ${String(job).trim()}`);
export function parseCount(code: string) {
  const t = String(code || '').toUpperCase().trim();
  const cnt = (t.match(/^(\d+D|\d+\/\d+|\d+S)/) || [''])[0];
  const shade = /\bC$/.test(t) ? 'Colour' : /\bW$/.test(t) ? 'White' : '';
  const composition = /^\d+D/.test(t) ? 'Spandex' : /BCI/.test(t) ? 'BCI cotton' : /ORG/.test(t) ? 'Organic cotton' : /CVC/.test(t) ? 'CVC' : /\bPC\b/.test(t) ? 'PC' : /GM/.test(t) ? 'Grey melange' : /VIS/.test(t) ? 'Viscose' : /SLUB/.test(t) ? 'Slub cotton' : 'Cotton';
  return { cnt, composition, shade };
}

// ---------- stock status ----------
/**
 * Three stocks are kept apart (owner, 27 December 2026): the minimum in the store, the minimum on order, both kept with or without orders, and the yarn of the orders, bought by one requisition per order.
 * stock without rejected yarn · need = yarn that the open knitting lines still take from the store · pipeJob / pipeBase = on order for the requisition of an order / for the minimum · coming = still to come by the requisitions of the orders that these lines knit, ordered or not · early = received for an order that has no knitting program yet.
 */
export type CountState = { stock: number; moq: number; /** minimum on order; without one the same as in the store */ pipeMin?: number; pipeJob: number; pipeBase: number; overdueJob: number; overdueBase: number; need: number; coming?: number; early?: number };
export function countStatus(c: CountState) {
  const stock = Math.max(0, c.stock), reserved = r2(Math.min(c.need, stock)), free = r2(c.stock - reserved), pipeMin = c.pipeMin ?? c.moq;
  // Is the yarn there for the jobs? A late delivery does not count.
  const jobShort = r2(Math.max(0, c.need - reserved - (c.pipeJob - c.overdueJob)));
  // Yarn of orders in the store: what their programs take and is not still coming by their own requisition.
  const ordersYarn = Math.min(stock, Math.max(0, c.need - (c.coming || 0)) + (c.early || 0)), baseStock = r2(stock - ordersYarn);
  // A late delivery is still on order: buying it again would bring it twice.
  const storeGap = r2(Math.max(0, c.moq - baseStock)), pipeGap = r2(Math.max(0, pipeMin - c.pipeBase)), baseShort = r2(Math.max(0, storeGap + pipeMin - c.pipeBase));
  const status = jobShort > 0 || storeGap > c.pipeBase ? 'PIPELINE_LOW' : c.need > reserved || storeGap > 0 ? 'BELOW_MOQ_COVERED' : c.moq ? 'OK' : 'NO_MOQ';
  return { reserved, free, jobShort, baseStock, storeGap, pipeMin: r2(pipeMin), pipeGap, baseShort, urgent: r2(jobShort + baseShort), below: storeGap > 0, status };
}
/** Kg of a requisition that nobody has ordered yet, by count. A purchase order for the whole quantity closes it, also when another count was bought. */
export function notOrdered(lines: { countCode: string; kg: number }[], po: { countCode: string; orderedKg: number; status?: string }[]) {
  const L = po.filter((p) => p.status !== 'CANCELLED'), got = new Map<string, number>(), all = lines.reduce((a, l) => a + l.kg, 0); for (const p of L) got.set(p.countCode, (got.get(p.countCode) || 0) + p.orderedKg);
  const out = new Map<string, number>(); if (L.reduce((a, p) => a + p.orderedKg, 0) >= all - 0.01) return out;
  for (const l of lines) { const have = Math.min(got.get(l.countCode) || 0, l.kg), left = r2(l.kg - have); got.set(l.countCode, (got.get(l.countCode) || 0) - have); if (left > 0) out.set(l.countCode, r2((out.get(l.countCode) || 0) + left)); }
  return out;
}
/** Yarn count of a knitting line. A program from the sheet has only text such as "30/1 Combed BCI": it gets a count only when that text leaves one choice. */
export function countOf(codes: string[], countType?: string | null, text?: string | null): string | null {
  if (countType) return countType;
  const t = String(text || '').toUpperCase().trim(); if (!t) return null;
  const same = codes.find((c) => c.toUpperCase() === t); if (same) return same;
  const m = t.match(/(\d+)\s*(?:D\b|S\b|'S|\/1)/); if (!m) return null;
  const denier = /\d+\s*D\b/.test(m[0]), base = codes.filter((c) => c.toUpperCase().startsWith(denier ? `${m[1]}D` : `${m[1]}/1`));
  const tag = ['ORG', 'BCI', 'CVC', 'SLUB'].find((x) => t.includes(x)) || (/MEL|\bGM\b/.test(t) ? 'GM' : /VIS/.test(t) ? 'VIS' : /\bPC\b/.test(t) ? 'PC' : ''), hits = tag ? base.filter((c) => c.toUpperCase().includes(tag)) : base;
  return hits.length === 1 ? hits[0] : null;
}
/** Yarn a line still takes from the store: what is already knitted or already issued is not needed again. */
export const yarnNeed = (orderKg: number, openingKg: number, knittedKg: number, issuedKg: number) => r2(Math.max(0, orderKg - openingKg - Math.max(knittedKg, issuedKg)));
/** Yarn above 110% of the line's knitting quantity cannot be knitted for it. */
export function lineIssueCheck(orderKg: number, openingKg: number, issuedKg: number, kg: number) {
  const left = Math.max(0, orderKg - openingKg - issuedKg);
  return kg > left + (orderKg - openingKg) * 0.1 + 1 ? `This program needs ${r2(left)} kg more; more than 10% over is not possible` : null;
}
export function idleClass(idleDays: number | null, slow = 90, dead = 180) {
  if (idleDays == null) return 'NO_DATE';
  return idleDays > dead ? 'DEAD' : idleDays > slow ? 'SLOW' : 'ACTIVE';
}

// ---------- requisition / purchase ----------
export function requisitionState(status: string, lines: Array<{ orderedKg: number; receivedKg: number; status?: string }>) {
  if (['PENDING_STORE', 'RETURNED', 'CANCELLED'].includes(status)) return status;
  const L = lines.filter((l) => l.status !== 'CANCELLED');
  if (!L.length) return 'WITH_PURCHASE';
  const k = L.reduce((a, l) => a + l.orderedKg, 0), rc = L.reduce((a, l) => a + Math.min(l.receivedKg, l.orderedKg), 0);
  return rc >= k - 0.01 ? 'RECEIVED' : rc > 0 ? 'PARTLY_RECEIVED' : 'ORDERED';
}
/** A receipt may be up to 5% over the open balance of the purchase line. */
export function receiveCheck(orderedKg: number, receivedKg: number, kg: number) {
  if (!(kg > 0)) return 'Received kg must be above 0';
  const bal = orderedKg - receivedKg;
  if (bal <= 0) return 'This purchase line is already fully received';
  if (kg > bal * 1.05 + 0.5) return `More than 5% over the PO balance (${r2(bal)} kg)`;
  return null;
}
export function issueCheck(lotBalance: number, qcStatus: string, kg: number) {
  if (!(kg > 0)) return 'Kg must be above 0';
  if (qcStatus !== 'PASSED') return `This lot is on QC ${qcStatus}; it cannot be issued`;
  if (kg > lotBalance + 1e-9) return `Only ${r2(lotBalance)} kg left in this lot`;
  return null;
}

// ---------- knitting quantity ----------
export function finalKgCheck(finalKg: number, finishKg: number) {
  if (!(finalKg > 0)) return 'Enter the final knitting kg';
  if (finalKg < finishKg) return 'Knitting kg cannot be less than finish fabric kg';
  if (finalKg > finishKg * 1.5) return 'More than 50% over finish fabric; check the quantity';
  return null;
}
export function productionCheck(orderKg: number, knittedSoFar: number, deliveredSoFar: number, knit: number, deliver: number) {
  if (knit < 0 || deliver < 0) return 'Kg cannot be negative';
  if (!(knit > 0 || deliver > 0)) return 'Enter knitted or delivered kg';
  const bal = Math.max(0, orderKg - knittedSoFar);
  if (knit > bal * (1 + LIMIT.knitOver / 100) + 1) return `More than ${LIMIT.knitOver}% over the balance (${r2(bal)} kg)`;
  if (deliver > knittedSoFar + knit - deliveredSoFar + 1e-9) return `Only ${r2(knittedSoFar + knit - deliveredSoFar)} kg is knitted and not yet delivered`;
  return null;
}

/** Rejected fabric is part of the knitted kg and does not go to the greige store. */
export function sheetRowCheck(orderKg: number, sofar: { knitted: number; delivered: number; rejected: number }, row: { knitted: number; delivered: number; rejected: number }) {
  const err = productionCheck(orderKg, sofar.knitted, sofar.delivered, row.knitted, row.delivered); if (err) return err;
  if (row.rejected < 0) return 'Kg cannot be negative';
  if (row.rejected > row.knitted + 1e-9) return 'Rejected kg cannot be more than knitted kg';
  const ready = r2(sofar.knitted + row.knitted - sofar.rejected - row.rejected - sofar.delivered);
  return row.delivered > ready + 1e-9 ? `Only ${Math.max(0, ready)} kg is knitted, not rejected and not yet delivered` : null;
}

// ---------- machine queue schedule ----------
export type QItem = { id: string; balKg: number; notBefore?: string | null };
export type Slot = { machineId: string; s: number; e: number; start: string; finish: string; days: number; position: string; kg: number };
/** Share of a full day that a machine runs: two shifts, one on Sunday. */
export const dayShare = (iso: string) => (new Date(iso + 'T00:00:00Z').getUTCDay() === 0 ? 0.5 : 1);
/** Day offset at which `work` full days are done, when the work starts at day offset `s`. */
export function runUntil(s: number, work: number, today: string) {
  const weeks = Math.floor(work / 6.5); let t = s + weeks * 7, left = work - weeks * 6.5;
  while (left > 1e-9) { const d = Math.floor(t + 1e-9), share = dayShare(addDays(today, d)), room = (d + 1 - t) * share; if (left <= room + 1e-9) return t + left / share; left -= room; t = d + 1; }
  return t;
}
/** Jobs run one after another on each machine. s/e are day offsets from `today` (fractional). */
export function schedule(machines: Array<{ id: string; capKgDay: number }>, queues: Record<string, QItem[]>, today: string) {
  const out: Record<string, Slot> = {};
  for (const m of machines) {
    let t = 0;
    (queues[m.id] || []).forEach((q, i) => {
      const nb = q.notBefore ? Math.max(0, (Date.parse(q.notBefore) - Date.parse(today)) / DAY) : 0;
      const s = Math.max(t, nb), e = runUntil(s, Math.max(0, q.balKg) / Math.max(1, m.capKgDay), today);
      out[q.id] = { machineId: m.id, s, e, start: addDays(today, Math.floor(s + 1e-9)), finish: addDays(today, Math.floor(Math.max(s, e - 1e-6) + 1e-9)), days: e - s, position: i === 0 ? 'RUN' : String(i + 1), kg: q.balKg };
      t = e;
    });
  }
  return out;
}
/** Moves a line to a machine. With a date it goes before the first job starting on/after that date (or at the end, waiting until the date). */
export function moveInQueue(queues: Record<string, QItem[]>, sched: Record<string, Slot>, id: string, toMachine: string, opt: { date?: string; position?: number; today: string }) {
  let item: QItem | undefined;
  const q: Record<string, QItem[]> = {};
  for (const [m, L] of Object.entries(queues)) q[m] = L.filter((x) => { if (x.id === id) { item = x; return false; } return true; });
  if (!item) throw new Error('Line is not on any machine');
  const it: QItem = { ...item };
  const target = (q[toMachine] = q[toMachine] || []);
  let idx = target.length;
  if (opt.position != null) idx = Math.max(0, Math.min(target.length, opt.position));
  else if (opt.date) {
    const d = (Date.parse(opt.date) - Date.parse(opt.today)) / DAY;
    const f = target.findIndex((x) => sched[x.id] && sched[x.id].s >= d - 1e-6);
    idx = f < 0 ? target.length : f;
    const endOfQueue = target.length ? Math.max(...target.map((x) => (sched[x.id] ? sched[x.id].e : 0))) : 0;
    it.notBefore = idx === target.length && d > endOfQueue ? opt.date : null;
  }
  target.splice(idx, 0, it);
  return q;
}
export function dayLoad(sched: Record<string, Slot>, caps: Record<string, number>, date: string, today: string) {
  const d = (Date.parse(date) - Date.parse(today)) / DAY;
  return Object.entries(sched).map(([id, s]) => ({ id, machineId: s.machineId, kg: r2(Math.max(0, Math.min(s.e, d + 1) - Math.max(s.s, d)) * (caps[s.machineId] || 0) * dayShare(date)) })).filter((x) => x.kg > 0);
}
export const sameDia = (a: string, b: string) => { const f = (d: string) => { const m = String(d || '').match(/(\d+)\D+(\d+)/); return m ? m[1] + '-' + m[2] : ''; }; return f(a) !== '' && f(a) === f(b); };

// ---------- quality ----------
export const DEFECTS = ['No defect', 'Hole', 'Needle line', 'Lycra out / drop', 'Oil spot', 'Thick & thin / slub', 'Barre / patta', 'Dia variation', 'GSM variation', 'Contamination / fly', 'Drop stitch', 'Yarn mixing'];
export function inspectionCheck(inspected: number, defectKg: number, rejected: number, defect: string, decision: string) {
  if (!(inspected > 0)) return 'Enter inspected kg';
  if (defectKg < 0 || rejected < 0) return 'Kg cannot be negative';
  if (defectKg > inspected || rejected > inspected) return 'Defect or rejected kg cannot be more than inspected kg';
  if (defect !== 'No defect' && !(defectKg > 0)) return 'Enter the defect kg';
  if (!['PASS', 'HOLD', 'REJECT'].includes(decision)) return 'Decision must be PASS, HOLD or REJECT';
  return null;
}
export function qualitySummary(rows: Array<{ inspectedKg: number; defectKg: number; rejectedKg: number; decision: string; defect: string }>) {
  const t = rows.reduce((a, r) => ({ i: a.i + r.inspectedKg, r: a.r + r.rejectedKg, h: a.h + (r.decision === 'HOLD' ? r.inspectedKg : 0), d: a.d + r.defectKg }), { i: 0, r: 0, h: 0, d: 0 });
  const byDefect: Record<string, number> = {};
  rows.filter((r) => r.defect !== 'No defect').forEach((r) => { byDefect[r.defect] = r2((byDefect[r.defect] || 0) + r.defectKg); });
  const top = Object.entries(byDefect).sort((a, b) => b[1] - a[1])[0] || null;
  return { inspectedKg: r2(t.i), rejectedKg: r2(t.r), holdKg: r2(t.h), defectKg: r2(t.d), passedPct: t.i ? r2(((t.i - t.r - t.h) / t.i) * 100) : 0, rejectionPct: t.i ? r2((t.r / t.i) * 100) : 0, inspections: rows.length, topDefect: top ? { defect: top[0], kg: top[1] } : null, byDefect };
}
