import { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma.service';
import { Places, sewingPlaces } from '../production/places';
import { LIVE_USER } from './live.cover';
import { COLLECTIONS, Collection, describe, dhakaDay, Doc, Entry, Hand, hourOf, inErp, JobRef, jobKey, jobNumber, LineDay, lineDayOf, LiveKind, matchJob, samePlace, SEWING_KINDS, StyleRef, takeColours, unitName, Waiting } from './live.rules';
import type { LiveSource } from './live.source';

const ID = 'NFL', DAY = 86400_000, MIN = 60_000, day = (s: string) => new Date(`${s}T00:00:00.000Z`), ymd = (d: Date) => d.toISOString().slice(0, 10), addDay = (s: string, n: number) => ymd(new Date(+day(s) + n * DAY));
/** The field that tells when a record was written. A stoppage has none: its start and its end are asked for. */
const CHANGED: Record<Collection, string[]> = { production_entries: ['timestamp'], quality_entries: ['timestamp'], daily_setups: ['snapshotTimestamp'], factory_alerts: ['startTimeMillis', 'endTimeMillis'] };
/** Clocks of phones differ a little, so the last minutes are asked for again. */
const OVERLAP = 3 * MIN;
/** The whole factory shares 50,000 free readings a day with NFL Live itself. Old days are read only within this share. */
const OLD_DAYS = 12_000;
export const LIVE_LIMITS = { OLD_DAYS };
/** In `cursors`: up to where the records were taken that NFL Live sends itself. */
export const SENT = 'sent';
const KIND_OF_ROW = { sew: 'OUTPUT', stop: 'STOP', plan: 'PLAN' } as const;

/** Reads what is new in NFL Live and brings the ERP rows of the touched lines and days up to date. */
export class LiveSync {
  constructor(private prisma: PrismaService, private source: LiveSource, private from: string) {}

  async run(now = Date.now()) {
    const today = dhakaDay(now), f = await this.prisma.liveFeed.upsert({ where: { id: ID }, create: { id: ID }, update: { lastRunAt: new Date(now) } });
    const cursors = { ...(f.cursors as Record<string, number>) }, read = { ...(f.readDays as Record<string, number>) }, touched = new Set<string>(); let reads = f.readsOn === today ? f.reads : 0;
    const note = (l: string[]) => l.forEach((t) => touched.add(t)), save = (more: Prisma.LiveFeedUpdateInput = {}) => this.prisma.liveFeed.update({ where: { id: ID }, data: { cursors, readDays: read, reads, readsOn: today, ...more } });
    try {
      for (const c of COLLECTIONS) for (const field of CHANGED[c]) {
        const key = `${c}.${field}`, since = cursors[key]; if (!since) { cursors[key] = now - 10 * MIN; continue; }
        const docs = await this.source.changed(c, field, since - OVERLAP); reads += Math.max(1, docs.length); note(await this.store(c, docs));
        // A phone with a wrong date must not push the mark into the future.
        cursors[key] = Math.min(now, Math.max(since, ...docs.map((d) => Number(d.data[field]) || 0)));
      }
      // Phones without a net send late and a record can be deleted: a day is read in full once more after 2 o'clock of the next day.
      const settled = (d: string) => Date.parse(`${addDay(d, 1)}T14:00:00+06:00`), due: string[] = [];
      for (let d = today; d >= this.from; d = addDay(d, -1)) if (!read[d] || (now >= settled(d) && read[d] < settled(d))) due.push(d);
      for (const [i, d] of due.entries()) { if (i && reads >= OLD_DAYS) break; const r = await this.day(d); reads += r.reads; note(r.touched); read[d] = now; await this.apply(touched); touched.clear(); await save(); }
      note(await this.unwritten());
      await this.apply(touched); await this.retry(); await save({ lastOkAt: new Date(now), lastError: null });
      return { reads, left: due.filter((d) => read[d] !== now).length };
    } catch (e: any) { await this.apply(touched).catch(() => undefined); await this.prisma.liveFeed.update({ where: { id: ID }, data: { lastError: String(e?.message || e).slice(0, 300), reads, readsOn: today } }); throw e; }
  }

  /**
   * Records that NFL Live has sent itself, for a site without a server (demo-site/feed.ts). `mark` is the time of the newest one, to go on from there;
   * `between` runs when they are kept and not yet written.
   */
  async take(sent: { collection: Collection; doc: Doc }[], mark: number, jobs: Record<string, string> = {}, between: () => Promise<unknown> = async () => undefined) {
    const f = await this.prisma.liveFeed.upsert({ where: { id: ID }, create: { id: ID }, update: {} }), touched = new Set<string>(), at = new Date();
    for (const c of COLLECTIONS) for (const t of await this.store(c, sent.filter((x) => x.collection === c).map((x) => x.doc))) touched.add(t);
    if (Object.keys(jobs).length) await this.prisma.liveFeed.update({ where: { id: ID }, data: { jobs: { ...(f.jobs as object), ...jobs } } });
    await between(); for (const t of await this.unwritten()) touched.add(t);
    await this.apply(touched); const late = await this.retry();
    await this.prisma.liveFeed.update({ where: { id: ID }, data: { cursors: { ...(f.cursors as object), [SENT]: mark }, lastRunAt: at, lastOkAt: at, lastError: null } });
    return touched.size + late;
  }
  /** Records that were kept but never written, because something broke in between. */
  private async unwritten() { return (await this.prisma.liveEntry.findMany({ where: { state: 'NEW' }, distinct: ['workDate', 'unit'], select: { workDate: true, unit: true } })).map((e) => `${ymd(e.workDate)}#${e.unit}`); }

  /** A job that was not in the ERP when it was sewn: once it is there, or chosen by hand, its days are written again. Gives how many. */
  async retry(): Promise<number> {
    const waiting = await this.prisma.liveEntry.findMany({ where: { state: 'NO_JOB', jobText: { not: null } }, select: { workDate: true, unit: true, jobText: true } }); if (!waiting.length) return 0;
    const styles = (await this.prisma.style.findMany({ select: { id: true, styleNo: true, order: { select: { jobNo: true } } } })).map((s): StyleRef => ({ id: s.id, styleNo: s.styleNo, jobNo: s.order.jobNo })), chosen = ((await this.prisma.liveFeed.findUnique({ where: { id: ID } }))?.jobs as Record<string, string>) || {};
    const known = new Set([...new Set(waiting.map((w) => w.jobText!))].filter((t) => { const [jobNo, styleNo] = t.split('|'); return matchJob({ jobNo, styleNo: styleNo || '' }, styles, chosen); }));
    const days = new Set(waiting.filter((w) => known.has(w.jobText!)).map((w) => `${ymd(w.workDate)}#${w.unit}`)); await this.apply(days); return days.size;
  }

  /** One day in full. What is no longer there leaves the ERP too. */
  private async day(d: string) {
    let reads = 0; const touched: string[] = [];
    for (const c of COLLECTIONS) {
      const from = Date.parse(`${d}T00:00:00+06:00`), docs = c === 'factory_alerts' ? await this.source.between(c, 'startTimeMillis', from, from + DAY) : await this.source.between(c, 'date', d, addDay(d, 1)); reads += Math.max(1, docs.length);
      touched.push(...(await this.store(c, docs)));
      const gone = await this.prisma.liveEntry.findMany({ where: { collection: c, workDate: day(d), id: { notIn: docs.map((x) => `${c}/${x.id}`) } }, select: { id: true, unit: true } });
      if (gone.length) { await this.prisma.liveEntry.deleteMany({ where: { id: { in: gone.map((g) => g.id) } } }); touched.push(...gone.map((g) => `${d}#${g.unit}`)); }
    }
    return { reads, touched };
  }

  /** Keeps the records and names the lines and days that changed. A record that is as before touches nothing. */
  private async store(collection: Collection, docs: Doc[]): Promise<string[]> {
    const touched: string[] = [], old = new Map((await this.prisma.liveEntry.findMany({ where: { id: { in: docs.map((d) => `${collection}/${d.id}`) } } })).map((e) => [e.id, e]));
    for (const d of docs) {
      const id = `${collection}/${d.id}`, was = old.get(id), what = describe(collection, d);
      if (was && (!what || ymd(was.workDate) !== what.workDate || was.unit !== what.unit)) touched.push(`${ymd(was.workDate)}#${was.unit}`);
      if (!what) { if (was) await this.prisma.liveEntry.delete({ where: { id } }); continue; }
      if (was && same(was.data, d.data)) continue;
      const data = { collection, workDate: day(what.workDate), unit: what.unit, kind: what.kind, data: d.data as Prisma.InputJsonValue, state: 'NEW' };
      await this.prisma.liveEntry.upsert({ where: { id }, create: { id, ...data }, update: data }); touched.push(`${what.workDate}#${what.unit}`);
    }
    return touched;
  }

  /** Writes the ERP rows of these lines and days again from the kept records. Doing it twice changes nothing. */
  async apply(touched: Iterable<string>) {
    const list = [...touched]; if (!list.length) return;
    const places = await sewingPlaces(this.prisma), at = (unit: string) => { const p = places.find('NFL', unit); return p?.key ? places.by.get(p.key)! : null; }, groups = new Map<string, { date: string; unit: string }>();
    for (const t of list) { const [date, unit] = [t.slice(0, 10), t.slice(11)]; groups.set(`${date}#${at(unit)?.key || unit}`, { date, unit }); }
    const styles = (await this.prisma.style.findMany({ select: { id: true, styleNo: true, order: { select: { jobNo: true } } } })).map((s): StyleRef => ({ id: s.id, styleNo: s.styleNo, jobNo: s.order.jobNo })), byNumber = new Map<string, StyleRef[]>();
    for (const s of styles) { const k = jobNumber(s.jobNo), l = byNumber.get(k); if (l) l.push(s); else byNumber.set(k, [s]); }
    const feed = await this.prisma.liveFeed.findUnique({ where: { id: ID } }), chosen = (feed?.jobs as Record<string, string>) || {}, first = { ...((feed?.sections as Record<string, string>) || {}) };
    const match = (j: JobRef) => matchJob(j, byNumber.get(jobNumber(j.jobNo)) || [], chosen);
    for (const { date, unit } of [...groups.values()].sort((a, b) => a.date.localeCompare(b.date))) for (const kind of await this.lineDay(date, unit, at(unit), at, match)) if (!first[kind] || date < first[kind]) first[kind] = date;
    await this.prisma.liveFeed.upsert({ where: { id: ID }, create: { id: ID, sections: first }, update: { sections: first } });
  }

  private async lineDay(date: string, unit: string, line: Place | null, at: (unit: string) => Place | null, match: (j: JobRef) => string | null): Promise<LiveKind[]> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`live|${date}|${line?.key || unit}`}))`;
      const on = day(date), rows = (await tx.liveEntry.findMany({ where: { workDate: on, ...(line ? {} : { unit }) }, orderBy: { id: 'asc' } })).filter((r) => (line ? at(r.unit)?.key === line.key : true));
      const entries = rows.filter((r) => r.kind !== 'OTHER').map((r): Entry => ({ id: r.id, unit: r.unit, kind: r.kind as LiveKind, data: r.data as Record<string, any> })), d = lineDayOf(date, entries);
      const state = new Map(rows.map((r) => [r.id, r.kind === 'OTHER' ? 'KEPT' : 'USED'])), job = new Map<string, [string | null, string | null]>(), used = new Set<LiveKind>();
      const find = (src: string, j: JobRef) => { const id = match(j); job.set(src, [j.jobNo ? jobKey(j) : job.get(src)?.[0] ?? null, id]); if (!id) state.set(src, 'NO_JOB'); return id; };
      if (line) await this.sewing(tx, date, line, d, find, state, used); else if (rows.some((r) => ['OUTPUT', 'PLAN', 'STOP', 'IN_LINE', 'END_LINE', 'LINE_AUDIT'].includes(r.kind))) for (const r of rows) if (state.get(r.id) === 'USED') state.set(r.id, 'NO_LINE');
      await this.checks(tx, date, unit, line, d, find, state, used);
      for (const r of rows) { const s = state.get(r.id)!, [text, styleId] = job.get(r.id) || [null, null]; if (r.state !== s || r.jobText !== text || r.styleId !== styleId) await tx.liveEntry.update({ where: { id: r.id }, data: { state: s, jobText: text, styleId } }); }
      return [...used];
    }, { timeout: 30_000 });
  }

  private async sewing(tx: Prisma.TransactionClient, date: string, line: Place, d: LineDay, find: Find, state: Map<string, string>, used: Set<LiveKind>) {
    const on = day(date), lineId = { in: line.ids }, by = (name: string) => ({ createdById: LIVE_USER, createdByName: name ? `${name} · NFL Live` : 'NFL Live' }), here = { date: on, factoryCode: line.factory, lineCode: line.line }, hand = (src: string) => state.set(src, 'HAND');
    // Hourly output. An hour that was typed in the ERP too counts once, as typed there; the other hours come from NFL Live.
    await tx.productionEntry.deleteMany({ where: { entryDate: on, process: 'SEW', lineId, createdById: LIVE_USER } });
    if (d.sew.length) {
      const typed = await typedOutput(tx, on, line.ids);
      const sew = d.sew.sort((a, b) => (a.hour || 99) - (b.hour || 99)).flatMap((r) => { const styleId = find(r.src, r.job); if (inErp(typed, r.hour, styleId)) { hand(r.src); return []; } return styleId ? [{ ...r, styleId }] : []; }), colours = await this.waiting(tx, line, [...new Set(sew.map((r) => r.styleId))], on), rows: Prisma.ProductionEntryCreateManyInput[] = [];
      for (const r of sew) { const c = colours.get(r.styleId)!, own = r.color && c.order.find((o) => o.color.toLowerCase() === r.color.toLowerCase())?.color; (own ? [{ color: own, qty: r.qty }] : takeColours(r.qty, c.onLine, c.order)).forEach((x, i) => rows.push({ id: `live:${r.src}:${i}`, entryDate: on, process: 'SEW', styleId: r.styleId, color: x.color, qty: x.qty, lineId: line.ids[0], lineName: line.line, hour: r.hour, ...by(r.by) })); }
      if (rows.length) { await tx.productionEntry.createMany({ data: rows }); used.add(KIND_OF_ROW.sew); }
    }
    // Stoppages: the same hour is the same stoppage; without an hour, the same reason. A file that was read in holds all stoppages of the day.
    await tx.ieNptRecord.deleteMany({ where: { ...here, id: { startsWith: 'live:' } } });
    const stood = d.stops.length ? await tx.ieNptRecord.findMany({ where: { ...here, recordKind: 'NPT', voidedAt: null }, select: { hour: true, nptType: true, sourceFileName: true } }) : [];
    const stops = d.stops.filter((r) => { const twice = stood.some((h) => h.sourceFileName || (h.hour && r.hour ? h.hour === r.hour : h.nptType?.toLowerCase() === r.type.toLowerCase())); if (twice) hand(r.src); return !twice; });
    if (stops.length) {
      await tx.ieNptRecord.createMany({ data: stops.map((r) => ({ id: `live:${r.src}`, ...here, recordKind: 'NPT', nptType: r.type, stopMinutes: r.minutes, peopleAffected: r.people, totalMinutes: r.minutes * r.people, hour: r.hour, styleId: r.job.jobNo ? find(r.src, r.job) : null, machineType: r.machine || null, remarks: r.remarks || null, createdByName: by(r.by).createdByName })) });
      stops.forEach((r) => state.set(r.src, 'USED')); used.add(KIND_OF_ROW.stop); // the line stood, whatever the job was
    }
    // People and target: a day plan given in the ERP counts for that line and day.
    await tx.ieTargetEntry.deleteMany({ where: { ...here, id: { startsWith: 'live:' } } });
    const floorCode = (await tx.line.findUnique({ where: { id: line.ids[0] }, select: { floor: { select: { code: true } } } }))?.floor.code || line.floor;
    if (await tx.ieTargetEntry.findFirst({ where: { ...here, status: { in: ['RELEASED', 'CLOSED'] } }, select: { id: true } })) d.targets.forEach((t) => hand(t.src));
    else for (const [i, t] of d.targets.entries()) {
      const styleId = find(t.src, t.job); used.add(KIND_OF_ROW.plan); // a target counts for the line also when the ERP does not know the job
      await tx.ieTargetEntry.create({ data: { id: `live:${t.src}:${i}`, ...here, floorCode, jobNo: t.job.jobNo, styleNo: t.job.styleNo || null, styleId, sourceMode: 'NFL_LIVE', smv: t.smv, effectiveSmv: t.smv, manpower: t.people, plannedHours: t.hours, targetEfficiency: t.efficiency, targetPerHour: t.perHour, finalTarget: t.target, status: 'RELEASED', createdByName: 'NFL Live', releasedByName: 'NFL Live', releasedAt: new Date(), createdAt: new Date(+on + i) } });
    }
    const where = { date_factoryCode_lineCode_jobNo: { ...here, jobNo: '' } }, old = await tx.ieActualAssignment.findUnique({ where }), ours = !old || old.updatedByName === 'NFL Live';
    if (ours && d.people) {
      const p = d.people, total = p.operators + p.helpers + p.finishing, data = { floorCode, operatorPresent: p.operators, helperPresent: p.helpers, finishingPresent: p.finishing, totalPresent: total, assignedManpower: total, overtimePeople: p.late, workedHours: null, updatedByName: 'NFL Live', raw: { secondShift: p.secondShift } };
      if (total) await tx.ieActualAssignment.upsert({ where, create: { ...here, jobNo: '', ...data }, update: data });
    } else if (ours && old) await tx.ieActualAssignment.delete({ where });
  }

  private async checks(tx: Prisma.TransactionClient, date: string, unit: string, line: Place | null, d: LineDay, find: Find, state: Map<string, string>, used: Set<LiveKind>) {
    const on = day(date), own = { checkDate: on, createdById: LIVE_USER }, place = unitName(unit), lineId = line ? { in: line.ids } : null;
    if (line) { await tx.qualityCheck.deleteMany({ where: { ...own, lineId: lineId! } }); await tx.sectionCheck.deleteMany({ where: { ...own, lineId: lineId! } }); } else await tx.sectionCheck.deleteMany({ where: { ...own, id: { startsWith: 'live:' }, lineId: null, place } });
    const notOurs = { checkDate: on, voidedAt: null, createdById: { not: LIVE_USER } }, pick = { hour: true, styleId: true } as const;
    const byLine = line && d.checks.length ? (await tx.qualityCheck.findMany({ where: { ...notOurs, lineId: lineId! }, select: { ...pick, checkType: true } })).map((c) => ({ ...c, kind: c.checkType })) : [];
    const byStage = d.checks.length ? await tx.sectionCheck.findMany({ where: { ...notOurs, stage: { in: d.checks.map((c) => c.kind) } }, select: { ...pick, stage: true, lineId: true, place: true } }) : [];
    /** Typed in the ERP for this line or table. A check without a table there can be any table, so it stands for its own job only. */
    const typed = (kind: string, styleId: string | null): Hand[] => [...byLine.filter((c) => c.kind === kind), ...byStage.filter((c) => c.stage === kind && (line ? (c.lineId ? line.ids.includes(c.lineId) : c.styleId === styleId) : c.place ? samePlace(c.place, place) : c.styleId === styleId))];
    const colours = new Map<string, string[]>();
    for (const c of d.checks) {
      if (state.get(c.src) === 'NO_LINE') continue; const styleId = find(c.src, c.job); if (inErp(typed(c.kind, styleId), c.hour, styleId)) { state.set(c.src, 'HAND'); continue; }
      if (!styleId) continue;
      if (!colours.has(styleId)) colours.set(styleId, (await tx.styleBreakdown.findMany({ where: { styleId }, select: { color: true }, distinct: ['color'] })).map((x) => x.color));
      const all = colours.get(styleId)!, color = all.find((x) => x.toLowerCase() === c.color.toLowerCase()) || c.color || (all.length === 1 ? all[0] : null);
      const row = { id: `live:${c.src}`, checkDate: on, styleId, color, lineId: line?.ids[0] || null, lineName: line?.line || null, hour: c.hour, checkedQty: c.checked, defectiveQty: c.defective, totalDefects: c.total, defects: c.defects, remarks: c.remarks || null, createdById: LIVE_USER, createdByName: c.by ? `${c.by} · NFL Live` : 'NFL Live' };
      if (c.kind === 'IN_LINE' || c.kind === 'END_LINE') await tx.qualityCheck.create({ data: { ...row, checkType: c.kind } }); else await tx.sectionCheck.create({ data: { ...row, stage: c.kind, place: c.place, lotQty: c.lot, result: c.result } });
      used.add(c.kind);
    }
  }

  /** Colours of the jobs: what this line got and has not sewn, first in first out, and what is left of the order. */
  private async waiting(tx: Prisma.TransactionClient, line: Place, styleIds: string[], on: Date) {
    const [flow, breakdown] = await Promise.all([
      tx.productionEntry.findMany({ where: { styleId: { in: styleIds }, process: { in: ['INPUT', 'SEW'] }, entryDate: { lte: on } }, orderBy: [{ entryDate: 'asc' }, { createdAt: 'asc' }], select: { styleId: true, color: true, process: true, qty: true, rejectQty: true, lineId: true } }),
      tx.styleBreakdown.groupBy({ by: ['styleId', 'color'], where: { styleId: { in: styleIds } }, _sum: { qty: true }, orderBy: { color: 'asc' } }),
    ]);
    return new Map(styleIds.map((id) => {
      const onLine = new Map<string, number>(), order = new Map(breakdown.filter((b) => b.styleId === id).map((b) => [b.color, b._sum.qty || 0]));
      for (const r of flow) if (r.styleId === id) { const q = r.qty + r.rejectQty; if (line.ids.includes(r.lineId || '')) onLine.set(r.color, (onLine.get(r.color) || 0) + (r.process === 'INPUT' ? q : -q)); if (r.process === 'SEW') order.set(r.color, (order.get(r.color) || 0) - q); }
      const list = (m: Map<string, number>): Waiting[] => [...m].map(([color, left]) => ({ color, left })); return [id, { onLine: list(onLine), order: list(order) }] as const;
    }));
  }
}
/** Output typed in the ERP for a line and day. A reversed entry is gone; a row with only rejects says nothing about the output. */
async function typedOutput(tx: Prisma.TransactionClient, on: Date, lineIds: string[]): Promise<Hand[]> {
  return (await tx.productionEntry.groupBy({ by: ['hour', 'styleId'], where: { entryDate: on, process: 'SEW', lineId: { in: lineIds }, createdById: { not: LIVE_USER } }, _sum: { qty: true } })).filter((r) => (r._sum.qty || 0) > 0);
}

export type Touched = { date: string | Date; kinds: LiveKind[]; /** a line of the ERP by id or by its key; without one, every line and table of that day */ lineId?: string | null; key?: string };
/**
 * After something was typed, reversed or cancelled in the ERP: the entries of NFL Live for the same lines and days are counted anew at once,
 * so a figure that is in both places never counts twice and an hour does not stay empty when the ERP entry goes.
 */
export async function recount(db: PrismaService, touched: Touched[]) {
  if (!touched.length) return;
  try {
    const list = touched.map((t) => ({ ...t, date: typeof t.date === 'string' ? t.date.slice(0, 10) : ymd(t.date) }));
    const kept = await db.liveEntry.findMany({ where: { workDate: { in: [...new Set(list.map((t) => t.date))].map(day) }, kind: { in: [...new Set(list.flatMap((t) => t.kinds))] } }, select: { id: true, workDate: true, unit: true, kind: true } }); if (!kept.length) return;
    const places = await sewingPlaces(db), wanted = list.map((t) => ({ ...t, key: t.key || (t.lineId ? places.byId.get(t.lineId)?.key || t.lineId : null) }));
    const hit = kept.filter((e) => { const key = places.find('NFL', e.unit)?.key; return wanted.some((t) => t.date === ymd(e.workDate) && t.kinds.includes(e.kind as LiveKind) && (!t.key || t.key === key)); }); if (!hit.length) return;
    await db.liveEntry.updateMany({ where: { id: { in: hit.map((e) => e.id) } }, data: { state: 'NEW' } }); // the next reading finishes it if this fails
    await new LiveSync(db, null as any, '').apply(new Set(hit.map((e) => `${ymd(e.workDate)}#${e.unit}`)));
  } catch (e: any) { console.error('NFL Live:', e.message); } // the ERP entry itself is saved
}

/** ERP line → the first day it was entered in NFL Live. */
export async function liveLines(db: Pick<PrismaService, 'liveEntry'>, places: Places): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const e of await db.liveEntry.groupBy({ by: ['unit'], where: { kind: { in: SEWING_KINDS } }, _min: { workDate: true } })) {
    const key = places.find('NFL', e.unit)?.key, on = ymd(e._min.workDate!); if (key && !(out.get(key)! <= on)) out.set(key, on);
  }
  return out;
}

/** Pieces of NFL Live that count again when this output of the ERP is reversed. */
export async function comesBack(tx: Prisma.TransactionClient, r: { id: string; entryDate: Date; lineId: string | null; hour: number | null; styleId: string }): Promise<number> {
  const covered = await tx.liveEntry.findMany({ where: { workDate: r.entryDate, kind: 'OUTPUT', state: 'HAND', styleId: r.styleId } }); if (!covered.length || !r.lineId) return 0;
  const places = await sewingPlaces(tx), line = places.byId.get(r.lineId); if (!line) return 0;
  const others = (await tx.productionEntry.groupBy({ by: ['hour', 'styleId'], where: { entryDate: r.entryDate, process: 'SEW', lineId: { in: line.ids }, createdById: { not: LIVE_USER }, id: { not: r.id } }, _sum: { qty: true } })).filter((x) => (x._sum.qty || 0) > 0);
  return covered.reduce((s, e) => { const d = e.data as any, hour = hourOf(e.unit, d.hourSlot); return places.find('NFL', e.unit)?.key === line.key && inErp([r], hour, e.styleId) && !inErp(others, hour, e.styleId) ? s + Math.max(0, Math.round(Number(d.outputQty ?? d.outputPcs) || 0)) : s; }, 0);
}
type Place = { key: string; line: string; floor: string; factory: string; ids: string[] };
type Find = (src: string, j: JobRef) => string | null;
/** Two records are the same when every field is, in whatever order the database gives them. */
function same(a: any, b: any): boolean {
  if (a === b) return true; if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const x = Object.keys(a), y = Object.keys(b); return x.length === y.length && x.every((k) => k in b && same(a[k], b[k]));
}
