import { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma.service';
import { sewingPlaces } from '../production/places';
import { LIVE_USER } from './live.cover';
import { COLLECTIONS, Collection, describe, dhakaDay, Doc, Entry, JobRef, jobKey, jobNumber, LineDay, lineDayOf, LiveKind, matchJob, StyleRef, takeColours, unitName, Waiting } from './live.rules';
import type { LiveSource } from './live.source';

const ID = 'NFL', DAY = 86400_000, MIN = 60_000, day = (s: string) => new Date(`${s}T00:00:00.000Z`), ymd = (d: Date) => d.toISOString().slice(0, 10), addDay = (s: string, n: number) => ymd(new Date(+day(s) + n * DAY));
/** The field that tells when a record was written. A stoppage has none: its start and its end are asked for. */
const CHANGED: Record<Collection, string[]> = { production_entries: ['timestamp'], quality_entries: ['timestamp'], daily_setups: ['snapshotTimestamp'], factory_alerts: ['startTimeMillis', 'endTimeMillis'] };
/** Clocks of phones differ a little, so the last minutes are asked for again. */
const OVERLAP = 3 * MIN;
/** The whole factory shares 50,000 free readings a day with NFL Live itself. Old days are read only within this share. */
const OLD_DAYS = 12_000;
export const LIVE_LIMITS = { OLD_DAYS };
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
      // Work that was moved back to the ERP: what is typed there replaces what came from NFL Live for the same line and day.
      if ((f.off as string[]).length) note((await this.prisma.liveEntry.findMany({ where: { workDate: { gte: day(addDay(today, -1)) }, kind: { in: f.off as string[] } }, distinct: ['workDate', 'unit'], select: { workDate: true, unit: true } })).map((e) => `${ymd(e.workDate)}#${e.unit}`));
      await this.apply(touched); await this.retry(); await save({ lastOkAt: new Date(now), lastError: null });
      return { reads, left: due.filter((d) => read[d] !== now).length };
    } catch (e: any) { await this.apply(touched).catch(() => undefined); await this.prisma.liveFeed.update({ where: { id: ID }, data: { lastError: String(e?.message || e).slice(0, 300), reads, readsOn: today } }); throw e; }
  }

  /** A job that was not in the ERP when it was sewn: once it is there, or chosen by hand, its days are written again. */
  async retry() {
    const waiting = await this.prisma.liveEntry.findMany({ where: { state: 'NO_JOB', jobText: { not: null } }, select: { workDate: true, unit: true, jobText: true } }); if (!waiting.length) return;
    const styles = (await this.prisma.style.findMany({ select: { id: true, styleNo: true, order: { select: { jobNo: true } } } })).map((s): StyleRef => ({ id: s.id, styleNo: s.styleNo, jobNo: s.order.jobNo })), chosen = ((await this.prisma.liveFeed.findUnique({ where: { id: ID } }))?.jobs as Record<string, string>) || {};
    const known = new Set([...new Set(waiting.map((w) => w.jobText!))].filter((t) => { const [jobNo, styleNo] = t.split('|'); return matchJob({ jobNo, styleNo: styleNo || '' }, styles, chosen); }));
    await this.apply(new Set(waiting.filter((w) => known.has(w.jobText!)).map((w) => `${ymd(w.workDate)}#${w.unit}`)));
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
    // Hourly output. A line and day that was typed in the ERP keeps what was typed, so nothing counts twice.
    await tx.productionEntry.deleteMany({ where: { entryDate: on, process: 'SEW', lineId, createdById: LIVE_USER } });
    if (await tx.productionEntry.findFirst({ where: { entryDate: on, process: 'SEW', lineId, createdById: { not: LIVE_USER } }, select: { id: true } })) d.sew.forEach((r) => hand(r.src));
    else {
      const sew = d.sew.sort((a, b) => (a.hour || 99) - (b.hour || 99)).flatMap((r) => { const styleId = find(r.src, r.job); return styleId ? [{ ...r, styleId }] : []; }), colours = await this.waiting(tx, line, [...new Set(sew.map((r) => r.styleId))], on), rows: Prisma.ProductionEntryCreateManyInput[] = [];
      for (const r of sew) { const c = colours.get(r.styleId)!, own = r.color && c.order.find((o) => o.color.toLowerCase() === r.color.toLowerCase())?.color; (own ? [{ color: own, qty: r.qty }] : takeColours(r.qty, c.onLine, c.order)).forEach((x, i) => rows.push({ id: `live:${r.src}:${i}`, entryDate: on, process: 'SEW', styleId: r.styleId, color: x.color, qty: x.qty, lineId: line.ids[0], lineName: line.line, hour: r.hour, ...by(r.by) })); }
      if (rows.length) { await tx.productionEntry.createMany({ data: rows }); used.add(KIND_OF_ROW.sew); }
    }
    // Stoppages
    await tx.ieNptRecord.deleteMany({ where: { ...here, id: { startsWith: 'live:' } } });
    if (await tx.ieNptRecord.findFirst({ where: { ...here, recordKind: 'NPT', voidedAt: null }, select: { id: true } })) d.stops.forEach((r) => hand(r.src));
    else if (d.stops.length) {
      await tx.ieNptRecord.createMany({ data: d.stops.map((r) => ({ id: `live:${r.src}`, ...here, recordKind: 'NPT', nptType: r.type, stopMinutes: r.minutes, peopleAffected: r.people, totalMinutes: r.minutes * r.people, hour: r.hour, styleId: r.job.jobNo ? find(r.src, r.job) : null, machineType: r.machine || null, remarks: r.remarks || null, createdByName: by(r.by).createdByName })) });
      d.stops.forEach((r) => state.set(r.src, 'USED')); used.add(KIND_OF_ROW.stop); // the line stood, whatever the job was
    }
    // People and target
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
    const notOurs = { checkDate: on, voidedAt: null, createdById: { not: LIVE_USER } }, typed = new Set(line ? [...(await tx.qualityCheck.findMany({ where: { ...notOurs, lineId: lineId! }, select: { checkType: true } })).map((c) => c.checkType), ...(await tx.sectionCheck.findMany({ where: { ...notOurs, lineId: lineId! }, select: { stage: true } })).map((c) => c.stage)] : (await tx.sectionCheck.findMany({ where: { ...notOurs, place: { equals: place, mode: 'insensitive' } }, select: { stage: true } })).map((c) => c.stage));
    const colours = new Map<string, string[]>();
    for (const c of d.checks) {
      if (state.get(c.src) === 'NO_LINE') continue; if (typed.has(c.kind)) { state.set(c.src, 'HAND'); continue; }
      const styleId = find(c.src, c.job); if (!styleId) continue;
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
type Place = { key: string; line: string; floor: string; factory: string; ids: string[] };
type Find = (src: string, j: JobRef) => string | null;
/** Two records are the same when every field is, in whatever order the database gives them. */
function same(a: any, b: any): boolean {
  if (a === b) return true; if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const x = Object.keys(a), y = Object.keys(b); return x.length === y.length && x.every((k) => k in b && same(a[k], b[k]));
}
