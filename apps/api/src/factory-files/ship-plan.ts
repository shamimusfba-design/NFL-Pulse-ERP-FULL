import { Prisma } from '@prisma/client';
import { toJson } from '../merch/merch.common';
import { addDays, day, firstJob, int, jobName, num, openBook, text } from './cells';

/** The "Weekly & Monthly Shipment Schedule & Follow up Sheet" of a sewing floor: every purchase order that still has to leave, with its pieces and its day. */
export type Ready = 'SHIP' | 'INSPECTION' | /** the sheet of this floor says who is ready, and this one is not */ 'NO' | /** the sheet does not say */ null;
export type ShipRow = { key: string; style: string; po: string; qty: number; /** null: the sheet does not say */ sewn: number | null; shipped: number; ready: Ready; ccd: string; country: string };
export type ShipPlan = { floor: string; date: string; rows: ShipRow[] };
/** What a purchase order keeps of the sheet, in sourceMetadata.schedule. */
export type Schedule = { floor: string; date: string; at: string; sewn: number | null; shipped: number; ready: Ready };
export const SHIP_PLAN = 'SHIP_PLAN';
export const scheduleOf = (meta: unknown): Schedule | null => (meta as any)?.schedule || null;

/** A year typed wrong, usually around New Year: the day belongs within half a year or so of the report. */
const near = (d: string, date: string) => { if (!d || !date) return d; const off = (Date.parse(d) - Date.parse(date)) / 864e5, y = Number(d.slice(0, 4)); return off < -330 ? (off > -400 ? `${y + 1}${d.slice(4)}` : d) : off > 330 ? `${y - 1}${d.slice(4)}` : d; };
/** Reads the workbook of one floor, or null when it is another file. */
export function readShipPlan(buffer: Buffer): ShipPlan | null {
  const book = openBook(buffer), sheets: ShipPlan[] = [];
  for (const name of book.names) {
    const rows = book.rows(name), at = rows.slice(0, 10).findIndex((r) => r.some((c) => /^job no/i.test(text(c))) && r.some((c) => /^po no/i.test(text(c))) && r.some((c) => /plan qty/i.test(text(c)))); if (at < 0) continue;
    const top = rows.slice(0, at).flat().map(text), floor = top.map((t) => t.match(/^sewing\s*-?\s*0*(\d+)$/i)?.[1]).find(Boolean), date = top.filter((t) => /date/i.test(t)).map(day).find(Boolean); if (!floor || !date) continue;
    const head = rows[at].map(text), col = (re: RegExp) => head.findIndex((h) => re.test(h)), plan = col(/plan qty/i), c = { job: col(/^job no/i), style: col(/^style/i), po: col(/^po no/i), qty: head[plan + 1] ? plan : plan + 1 /* one heading over the job's and the PO's pieces */, country: col(/^country/i), sewn: col(/^sewing qty/i), left: col(/^ship bal/i), over: col(/^ship qty bal/i), ccd: col(/^(ex-?\s?factory|cargo closing) date/i), status: col(/^present status/i), note: col(/^remarks/i) };
    const out: ShipRow[] = []; let job = '', style = '', state = '';
    for (const r of rows.slice(at + 1)) {
      const t = (i: number) => (i < 0 ? '' : text(r[i])); if (r.slice(0, 4).some((v: unknown) => /total|\bttl\b/i.test(text(v)))) { job = ''; continue; }
      if (t(c.job)) { job = firstJob(r[c.job]); style = t(c.style); state = ''; } else if (t(c.style)) style = t(c.style);
      const qty = int(r[c.qty]); state = [t(c.status), t(c.note)].find((x) => /ready for|sew|cut|size set/i.test(x)) || state; if (!job || !qty) continue;
      const left = t(c.left), over = t(c.over), po = t(c.po), shipped = left ? qty - int(r[c.left]) : over ? qty + Math.round(num(r[c.over])) : 0;
      out.push({ key: job, style, po: /\d{3}/.test(po) ? po : '', qty, sewn: c.sewn >= 0 ? int(r[c.sewn]) : /sew(ing)? ok/i.test(state) ? qty : /cut|size set/i.test(state) ? 0 : null, shipped: Math.min(qty, Math.max(0, shipped)), ready: /ready for ship/i.test(state) ? 'SHIP' : /ready for insp/i.test(state) ? 'INSPECTION' : null, ccd: near(day(r[c.ccd]), date), country: /^[a-z]/i.test(t(c.country)) ? t(c.country) : '' });
    }
    if (out.length) sheets.push({ floor: `Sewing ${floor}`, date, rows: out });
  }
  if (!sheets.length) return null;
  // A workbook keeps the sheets of past weeks. What had not left goes on into the newer sheet, so of an older one only the days to come still count.
  const date = sheets.map((s) => s.date).sort().pop()!, { floor } = sheets.find((s) => s.date === date)!, by = new Map<string, { s: ShipPlan; r: ShipRow }>();
  for (const s of sheets) if (s.floor === floor && s.date >= addDays(date, -31)) for (const r of s.rows) {
    if (s.date < date && !(r.ccd >= date)) continue;
    const k = `${r.key}|${r.po || r.ccd}`, had = by.get(k); if (!had) { by.set(k, { s, r: { ...r } }); continue; }
    if (had.s !== s || (r.po && had.r.qty === r.qty)) continue; // the same order in two sheets
    const x = had.r; x.qty += r.qty; x.shipped += r.shipped; x.sewn = x.sewn === null || r.sewn === null ? null : x.sewn + r.sewn;
  }
  const rows = [...by.values()].map((x) => x.r); if (rows.some((r) => r.ready)) for (const r of rows) r.ready ??= 'NO';
  return { floor, date, rows };
}

/** Rows that an import or the demo made, not a person. */
const MADE = /^(ff_|dm_|ws_)/, isMade = (p: { id: string; sourceMetadata: unknown }) => MADE.test(p.id) || (p.sourceMetadata as any)?.demoData === true;
export type PlanResult = { orders: number; jobs: number; pcs: number; missing: string[] };
/**
 * Puts the schedules of all floors on the purchase orders of their jobs. The orders of the sheet stand with their own number, pieces and day; what the job has
 * beyond them stays in one row without a number. Orders that people entered keep their row, and cartons that people entered keep their place.
 */
export async function applyShipPlans(tx: Prisma.TransactionClient): Promise<Map<string, PlanResult>> {
  const files = await tx.factoryFile.findMany({ where: { kind: SHIP_PLAN }, orderBy: { part: 'asc' } }), done = new Map<string, PlanResult>(); if (!files.length) return done;
  const styles = new Map<string, { id: string; quantity: number }>(); for (const o of await tx.order.findMany({ select: { jobNo: true, styles: { select: { id: true, quantity: true }, orderBy: { id: 'asc' }, take: 1 } } })) { const k = firstJob(o.jobNo); if (k && o.styles[0] && !styles.has(k)) styles.set(k, o.styles[0]); }
  const want = new Map<string, Map<string, ShipRow & { schedule: Schedule }>>();
  for (const f of files) {
    const rows = f.data as unknown as ShipRow[], known = rows.filter((r) => styles.has(r.key));
    done.set(f.part, { orders: known.length, jobs: new Set(known.map((r) => r.key)).size, pcs: known.reduce((n, r) => n + r.qty, 0), missing: [...new Set(rows.filter((r) => !styles.has(r.key)).map((r) => jobName(r.key)))] });
    for (const r of known) {
      const id = styles.get(r.key)!.id, own = want.get(id) || new Map(), no = r.po || `REF-${r.ccd || 'NO-DATE'}`, had = own.get(no); want.set(id, own);
      if (!had || (r.sewn || 0) > (had.sewn || 0)) own.set(no, { ...r, schedule: { floor: f.part, date: f.reportDate, at: f.uploadedAt.toISOString(), sewn: r.sewn, shipped: r.shipped, ready: r.ready } }); // two floors sew one order: the sheet of the floor that has sewn more
    }
  }
  const before = await tx.purchaseOrder.findMany({ where: { OR: [{ styleId: { in: [...want.keys()] } }, { id: { startsWith: 'ws_' } }, { sourceMetadata: { path: ['schedule', 'floor'], string_starts_with: 'Sewing' } }] }, include: { cartonMoves: { select: { id: true } } } }), size = new Map([...styles.values()].map((s) => [s.id, s.quantity]));
  const gone: string[] = [], bare: string[] = [], empty: string[] = [], add: Prisma.PurchaseOrderCreateManyInput[] = [], change: { id: string; data: Prisma.PurchaseOrderUncheckedUpdateInput }[] = [];
  for (const id of new Set([...want.keys(), ...before.map((p) => p.styleId)])) {
    const list = want.get(id) || new Map<string, ShipRow & { schedule: Schedule }>(), rows = before.filter((p) => p.styleId === id), used = new Set<string>(); let rest = size.get(id) || 0;
    for (const [no, r] of list) {
      const had = rows.find((p) => p.poNumber === no), at = r.ccd ? new Date(`${r.ccd}T00:00:00.000Z`) : null, data = { totalQty: r.qty, ccd: at, shipmentDate: at, destination: r.country || had?.destination || null, sourceMetadata: toJson({ ...((had?.sourceMetadata as object) || {}), schedule: r.schedule }) }; rest -= r.qty;
      if (!had) { add.push({ id: `ws_${id}_${no.replace(/\W+/g, '-')}`, styleId: id, poNumber: no, ...data }); continue; }
      used.add(had.id); change.push({ id: had.id, data }); if (had.totalQty !== r.qty) { empty.push(had.id); if (isMade(had)) bare.push(had.id); }
    }
    const others = rows.filter((p) => !used.has(p.id)), typed = others.filter((p) => !isMade(p) || p.cartonMoves.some((m) => !m.id.startsWith('dm_'))); rest -= typed.reduce((n, p) => n + p.totalQty, 0);
    for (const p of typed) if (scheduleOf(p.sourceMetadata)) { const { schedule: _, ...meta } = p.sourceMetadata as any; change.push({ id: p.id, data: { sourceMetadata: toJson(meta) } }); }
    const made = others.filter((p) => !typed.includes(p)).sort((a, b) => Number(b.id.startsWith('ff_')) - Number(a.id.startsWith('ff_')) || a.id.localeCompare(b.id)), keep = rest > 0 ? made[0] : undefined;
    for (const p of made) { empty.push(p.id); bare.push(p.id); if (p !== keep) gone.push(p.id); }
    if (keep) { const { schedule: _, ...meta } = (keep.sourceMetadata as any) || {}; change.push({ id: keep.id, data: { poNumber: 'IMPORT-MASTER', totalQty: rest, sourceMetadata: toJson(meta) } }); }
  }
  await tx.cartonMove.deleteMany({ where: { purchaseOrderId: { in: empty }, id: { startsWith: 'dm_' } } }); await tx.purchaseOrderBreakdown.deleteMany({ where: { purchaseOrderId: { in: bare } } }); await tx.purchaseOrder.deleteMany({ where: { id: { in: gone } } });
  for (const c of change) await tx.purchaseOrder.update({ where: { id: c.id }, data: c.data });
  await tx.purchaseOrder.createMany({ data: add }); return done;
}
