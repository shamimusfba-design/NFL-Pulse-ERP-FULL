import { BadRequestException } from '@nestjs/common';
import { firstJob } from '../factory-files/cells';
import { SHIP_KIND } from '../planning-records/ship-plan';
import type { PrismaService } from '../prisma.service';
import { Ask, askBuyer, buyersIn, groupsOf, How, Limit, limitOf, Line, lineFinder, monthQuota, SampleGroup, typesOf } from './quota.rules';

type Db = Pick<PrismaService, '$queryRaw' | 'quotaLine' | 'quotaAlias' | 'quotaMonth' | 'quotaTarget' | 'sampleOrderSheet' | 'sampleScheduleLine' | 'user'>;
export const thisMonth = () => new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 7);
export const addMonths = (m: string, n: number) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
/** A collection is ordered over several months: samples of the same collection number further back belong to an older one. */
const COLL_MONTHS = 8;

export type JobRow = { styleId: string; jobNo: string; buyer: string; styleNo: string; qty: number; merchandiser: string; ccd: string; month: string; line: Line | null; how: How; accepted: boolean; group: string; note: any };
export type SampleRow = { id: string; sheet: string; buyer: string; styleNo: string; merchandiser: string; types: string[]; groups: SampleGroup[]; coll: string; month: string; day: string; line: Line | null; how: How; accepted: boolean; text: string; note: any };
export type MonthRow = { month: string; name: string; line: Line | null; projected: number; confirmed: number; typed: boolean };

/** The job number that a pick is kept under: "ONL 50011" of the ERP and 50011 of the reports are one job. */
export const jobKeyOf = (jobNo: string) => firstJob(jobNo) || jobNo;
const collOf = (v?: string | null) => String(v || '').match(/\d+/)?.[0] || '';

/** Lines, orders and samples of the ERP, every one with its sub-brand. */
export async function loadQuota(db: Db) {
  const [found, aliases, months, targets, jobs, sheets, plan] = await Promise.all([
    db.quotaLine.findMany({ orderBy: [{ position: 'asc' }, { name: 'asc' }] }), db.quotaAlias.findMany(), db.quotaMonth.findMany({ orderBy: { month: 'asc' } }), db.quotaTarget.findMany(),
    db.$queryRaw<any[]>`
      SELECT s.id "styleId", o."jobNo", b.name buyer, s."styleNo", s.quantity qty, coalesce(u.name, s."sourceMetadata"->'merchandisingFollowUp'->>'merchandiser', '') merchandiser,
        s."sourceMetadata"->'factoryFiles'->>'brand' brand, s."sourceMetadata"->'factoryFiles'->>'group' "group", left(s."sourceMetadata"->'planning'->>'cargoClosingDate', 10) closing, m.status, m.data->'quota' note,
        (SELECT json_agg(json_build_object('d', left(coalesce(p.ccd, p."shipmentDate")::text, 10), 'q', p."totalQty", 'own', p."referenceType" <> 'IMPORTED_TNA')) FROM "PurchaseOrder" p WHERE p."styleId" = s.id) pos
      FROM "Style" s JOIN "Order" o ON o.id = s."orderId" JOIN "Buyer" b ON b.id = o."buyerId" LEFT JOIN "User" u ON u.id = o."merchandiserId" LEFT JOIN "MerchStep" m ON m."styleId" = s.id AND m.step = 'FABRIC_SHEET'
      WHERE NOT EXISTS (SELECT 1 FROM "PlanningRecord" r WHERE r."styleId" = s.id AND r.kind = ${SHIP_KIND} AND r.data->>'cancelled' = 'true')`,
    db.sampleOrderSheet.findMany({ where: { status: { not: 'RETURNED' } }, select: { id: true, sheetNo: true, buyerName: true, subBrand: true, styleNo: true, sampleType: true, coll: true, status: true, merchandiserId: true, createdById: true, createdAt: true, quotaNote: true } }),
    db.sampleScheduleLine.findMany({ select: { id: true, month: true, buyer: true, brand: true, merchandiser: true, styleNo: true, types: true, coll: true, receivedOn: true } }),
  ]);
  const lines: Line[] = found.map((l) => ({ ...l, buyers: l.buyers.length ? l.buyers : buyersIn(l.name).length ? buyersIn(l.name) : [askBuyer(l.name)] })), active = lines.filter((l) => l.active), users = new Map(sheets.length ? (await db.user.findMany({ select: { id: true, name: true } })).map((u) => [u.id, u.name]) : []);
  const askJob = (j: any): Ask => ({ job: jobKeyOf(j.jobNo), buyer: askBuyer(j.buyer), texts: [j.group, j.brand], merchandiser: j.merchandiser, told: !!j.group });
  const askPlan = (x: { buyer: string; brand: string | null; merchandiser: string | null }): Ask => ({ buyer: askBuyer(x.buyer), texts: [x.buyer], merchandiser: x.merchandiser, told: true });
  const find = lineFinder(lines, new Map(aliases.map((a) => [a.key, a.lineId])), [jobs.map(askJob), plan.map(askPlan)]);

  const bulk: JobRow[] = jobs.flatMap((j) => {
    const { line, how } = find(askJob(j)), base = { styleId: j.styleId, jobNo: j.jobNo, buyer: j.buyer, styleNo: j.styleNo, merchandiser: j.merchandiser, line, how, accepted: !j.status || j.status === 'DONE', group: j.group || j.brand || '', note: j.note || null };
    // An order is of the month the buyer asked for; an extension does not move it to the next month's quota. Several POs may leave in several months.
    const by = new Map<string, { qty: number; ccd: string }>(); for (const p of (j.pos || []) as { d: string | null; q: number; own: boolean }[]) { const d = (p.own && p.d) || j.closing || p.d; if (!d || !p.q) continue; const m = by.get(d.slice(0, 7)); by.set(d.slice(0, 7), { qty: (m?.qty || 0) + p.q, ccd: m && m.ccd < d ? m.ccd : d }); }
    if (!by.size) return j.closing ? [{ ...base, qty: j.qty, ccd: j.closing, month: j.closing.slice(0, 7) }] : [{ ...base, qty: j.qty, ccd: '', month: '' }];
    return [...by].map(([month, x]) => ({ ...base, month, ccd: x.ccd, qty: by.size === 1 ? j.qty : x.qty }));
  });
  const samples: SampleRow[] = [
    ...sheets.map((s) => { const buyer = askBuyer(s.buyerName), merchandiser = users.get(s.merchandiserId || s.createdById) || '', types = typesOf(s.sampleType), day = s.createdAt.toISOString().slice(0, 10); return { id: s.id, sheet: s.sheetNo, buyer: s.buyerName, styleNo: s.styleNo, merchandiser, types, groups: groupsOf(types), coll: collOf(s.coll), month: day.slice(0, 7), day, ...find({ buyer, texts: [s.subBrand, s.buyerName], merchandiser }), accepted: s.status !== 'TNA_PENDING', text: s.subBrand || s.buyerName, note: s.quotaNote }; }),
    ...plan.map((s) => { const day = s.receivedOn?.toISOString().slice(0, 10) || '', groups = groupsOf(s.types); return { id: s.id, sheet: '', buyer: askBuyer(s.buyer), styleNo: s.styleNo, merchandiser: s.merchandiser || '', types: s.types, groups, coll: collOf(s.coll), month: day.slice(0, 7) || s.month, day, ...find(askPlan(s)), accepted: true, text: s.buyer, note: null }; }),
  ];
  const byId = new Map(active.map((l) => [l.id, l])), summary: MonthRow[] = months.map((m) => ({ month: m.month, name: m.name, line: m.lineId ? byId.get(m.lineId) || null : find({ buyer: askBuyer(m.name), texts: [m.name] }).line, projected: m.projected || 0, confirmed: m.confirmed || 0, typed: !!m.lineId }));
  const target = new Map(targets.map((t) => [t.month, t.target]));
  return { lines, active, bulk, samples, summary, target, find, quotaOf: (l: Line, month: string) => monthQuota(l, active, target.get(month)) };
}
export type Quota = Awaited<ReturnType<typeof loadQuota>>;

/** Orders of one line in one month. A projection that was typed on the page stands in the place of the summary's. */
export function bulkCell(q: Quota, line: Line, month: string) {
  const jobs = q.bulk.filter((j) => j.month === month && j.line?.id === line.id), rows = q.summary.filter((s) => s.month === month && s.line?.id === line.id), typed = rows.find((s) => s.typed), sum = (l: { qty: number }[]) => l.reduce((a, x) => a + x.qty, 0), from = rows.filter((s) => !s.typed);
  const ordered = sum(jobs), projected = typed ? typed.projected : from.reduce((a, x) => a + x.projected, 0);
  return { quota: q.quotaOf(line, month), ordered, accepted: sum(jobs.filter((j) => j.accepted)), jobs: new Set(jobs.map((j) => j.styleId)).size, projected, typed: !!typed, confirmed: from.reduce((a, x) => a + x.confirmed, 0) };
}

/** Styles of a line that count on a quota. Offer/Development and Others by the month they came in, SMS by the collection. */
export function sampleStyles(q: Quota, line: Line, group: SampleGroup, month: string, coll = '', only: (s: SampleRow) => boolean = () => true) {
  const from = addMonths(month, 1 - COLL_MONTHS), out = new Set<string>();
  for (const s of q.samples) if (s.line?.id === line.id && s.groups.includes(group) && only(s) && (group === 'sms' && coll ? s.coll === coll && s.month >= from && s.month <= month : s.month === month && (group !== 'sms' || !s.coll))) out.add(s.styleNo.trim().toLowerCase());
  return out;
}
/** Collections of a line that were sampled in the month, each with all its styles so far. */
export function collections(q: Quota, line: Line, month: string) {
  return [...new Set(q.samples.filter((s) => s.month === month && s.line?.id === line.id && s.groups.includes('sms')).map((s) => s.coll))].map((coll) => ({ coll, used: sampleStyles(q, line, 'sms', month, coll).size })).sort((x, y) => y.used - x.used);
}
export const GROUP_NAME: Record<SampleGroup, string> = { dev: 'Offer / Development', sms: 'SMS', other: 'Others' };
const quotaFor = (l: Line, g: SampleGroup) => (g === 'dev' ? l.devQuota : g === 'sms' ? l.smsQuota : l.otherQuota);

export type SampleCheck = { lineId: string | null; line: string | null; /** the buyer has sub-brands and nothing says which one this is */ pick: boolean; limits: (Limit & { group: SampleGroup; name: string; coll: string })[]; over: boolean };
/** One sample against the quota of its sub-brand. waiting: samples that Planning has not approved yet count too, as when a merchandiser orders. */
export function checkSample(q: Quota, line: Line | null, buyer: string, x: { styleNo: string; types: string[]; coll?: string | null; month: string; id?: string }, waiting: boolean): SampleCheck {
  if (!line) return { lineId: null, line: null, pick: q.active.some((l) => l.buyers.includes(askBuyer(buyer))), limits: [], over: false };
  const coll = collOf(x.coll), limits = groupsOf(x.types).map((group) => { const have = sampleStyles(q, line, group, x.month, group === 'sms' ? coll : '', (s) => s.id !== x.id && (waiting || s.accepted)); return { group, name: GROUP_NAME[group], coll: group === 'sms' ? coll : '', ...limitOf(have.size, quotaFor(line, group), have.has(x.styleNo.trim().toLowerCase()) ? 0 : 1) }; });
  return { lineId: line.id, line: line.name, pick: false, limits, over: limits.some((l) => l.over) };
}
/** Sub-brand of a sample that is not saved yet. */
export const lineOfSample = (q: Quota, x: { buyerName: string; subBrand?: string | null; merchandiser?: string }) => q.find({ buyer: askBuyer(x.buyerName), texts: [x.subBrand, x.buyerName], merchandiser: x.merchandiser }).line;

export type JobCheck = { lineId: string | null; line: string | null; pick: boolean; months: (Limit & { month: string; projected: number })[]; over: boolean };
/** A job against the month quota of its sub-brand: what Planning has accepted so far, and this job. */
export function checkJob(q: Quota, styleId: string): JobCheck | null {
  const rows = q.bulk.filter((j) => j.styleId === styleId); if (!rows.length || !q.active.length) return null;
  const line = rows[0].line; if (!line) return { lineId: null, line: null, pick: q.active.some((l) => l.buyers.includes(askBuyer(rows[0].buyer))), months: [], over: false };
  const months = rows.filter((r) => r.month).map((r) => { const c = bulkCell(q, line, r.month); return { month: r.month, projected: c.projected, ...limitOf(c.accepted - (r.accepted ? r.qty : 0), c.quota, r.qty) }; });
  return { lineId: line.id, line: line.name, pick: false, months, over: months.some((m) => m.over) };
}

/** Planning may go over a quota, but never without looking: it says why, and the reason stays with the approval. */
export function passQuota(check: { pick: boolean; over: boolean; line: string | null } | null, reason: string | undefined, by: { name?: string }) {
  if (check?.pick) throw new BadRequestException('Choose the sub-brand first, so that its quota can be checked');
  const why = String(reason || '').trim(); if (!check?.over) return null;
  if (!why) throw new BadRequestException(`${check.line} is over its quota. Write the reason to approve it`);
  return { ...check, reason: why.slice(0, 300), by: by.name || null, at: new Date().toISOString() };
}

/** The merchandisers of each sub-brand, by the jobs and samples they have there from this month on. A name on one odd job is not the merchandiser of the line. */
export function peopleOf(q: { bulk: JobRow[]; samples: SampleRow[] }, from: string) {
  const people = new Map<string, Map<string, number>>(); for (const x of [...q.bulk, ...q.samples]) if (x.line && x.merchandiser && x.month >= from) { const p = people.get(x.line.id) || new Map(); p.set(x.merchandiser, (p.get(x.merchandiser) || 0) + 1); people.set(x.line.id, p); }
  return (id: string) => { const p = [...(people.get(id) || [])].sort((x, y) => y[1] - x[1]), top = p[0]?.[1] || 0; return p.filter((x) => x[1] >= top * 0.15).map((x) => x[0]); };
}
