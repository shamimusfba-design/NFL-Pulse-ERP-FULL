import { toJson } from '../merch/merch.common';

/**
 * One order, one chain: Planning's release and the knitting plan open the lines of the greige store, dyeing and the
 * finished fabric store, and what one desk delivers is waiting at the next. Lines are only added at the end, because
 * the desks' records point to a line by its position.
 */
const n = (v: unknown) => Number(v) || 0;
const r1 = (v: number) => Math.round(v * 10) / 10;
const ymd = (d?: Date | string | null) => (d ? new Date(d).toISOString().slice(0, 10) : undefined);
const same = (a: unknown, b: unknown) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

export type FabricOut = { colour: string; part?: string | null; fabric: string; gsm?: string | null; finishKg: number };
export type FinishLine = { c: string; f: string; gsm?: string; rb: number; rl: number; rs: number };
/** Release lines → one line per colour and main fabric; the ribs of a colour go with its first main fabric, as in the factory's report. */
export function finishLines(lines: FabricOut[]): FinishLine[] {
  const out: FinishLine[] = [];
  const isRib = (l: FabricOut) => /rib/i.test(`${l.part || ''} ${l.fabric}`);
  for (const colour of [...new Set(lines.map((l) => l.colour))]) {
    const own = lines.filter((l) => l.colour === colour), main = own.filter((l) => !isRib(l)), ribs = own.filter(isRib), rib = r1(ribs.reduce((a, l) => a + n(l.finishKg), 0));
    const made: FinishLine[] = [];
    for (const l of main) {
      const hit = made.find((x) => same(x.f, l.fabric) && same(x.gsm, l.gsm));
      if (hit) hit.rb = r1(hit.rb + n(l.finishKg)); else made.push({ c: colour, f: l.fabric, gsm: l.gsm || undefined, rb: r1(n(l.finishKg)), rl: 0, rs: 0 });
    }
    if (rib && made.length) made[0].rl = rib; else if (rib) made.push({ c: colour, f: ribs[0].fabric, gsm: ribs[0].gsm || undefined, rb: 0, rl: rib, rs: 0 });
    out.push(...made);
  }
  return out;
}

async function addLines(tx: any, desk: 'GREIGE' | 'FINISHED', kind: string, rows: object[]) {
  // One writer at a time: two orders released together must not get the same position.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`store-lines:${desk}:${kind}`}))`;
  const last = await tx.storeLine.aggregate({ where: { desk, kind }, _max: { sourceRow: true } }), from = (last._max.sourceRow ?? -1) + 1;
  await tx.storeLine.createMany({ data: rows.map((data, k) => ({ desk, kind, sourceRow: from + k, data: toJson(data) })) });
  return from;
}

/** Released order → the colours wait in dyeing for a plan and in the finished fabric store as "to come". */
export async function openFinishLines(tx: any, o: { knitJobId: string; job: string; buyer: string; style?: string | null; merchandiser?: string | null; ship?: Date | null; dye?: { s?: string; e?: string } | null; lines: FabricOut[] }) {
  const ship = ymd(o.ship), m = (o.dye?.e || ship || new Date().toISOString()).slice(0, 7);
  const rows = finishLines(o.lines).map((l) => ({ ...l, b: o.buyer, j: o.job, st: o.style || undefined, mr: o.merchandiser || undefined, m, sl: '1', tps: o.dye?.s, tpe: o.dye?.e, ship, ol: o.knitJobId }));
  if (!rows.length) return;
  await addLines(tx, 'FINISHED', 'F', rows);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('dyeing-lines:ORDER'))`;
  const last = await tx.dyeingLine.aggregate({ where: { source: 'ORDER' }, _max: { sourceRow: true } }), from = (last._max.sourceRow ?? -1) + 1;
  await tx.dyeingLine.createMany({ data: rows.map((d, k) => ({ source: 'ORDER', sourceRow: from + k, month: m, slot: d.sl, buyer: d.b, jobNo: d.j, colour: d.c, data: toJson(d) })) });
}

type KnitLine = { id: string; jobId?: string | null; buyer: string; jobCode: string; colour: string; fabric: string; gsm?: string | null; dia?: string | null; orderKg: unknown; finalKg?: unknown; finishKg?: unknown; mode: string; taClose?: Date | null; shipDate?: Date | null; merchandiser?: string | null; yarnCount?: string | null; brand?: string | null; yarnLot?: string | null; outside?: { factory: string } | null };
/** What the greige store shows of a knitting line; read again on every visit, so a later change in knitting is seen here too. */
export const greigeOf = (l: KnitLine) => ({ gq: n(l.finalKg) || n(l.orderKg), fq: n(l.finishKg) || undefined, gsm: l.gsm || undefined, dia: l.dia || undefined, kc: l.mode === 'IN_HOUSE' ? 'NFL' : l.outside?.factory || undefined, yb: l.brand || undefined, yl: l.yarnLot || undefined, ke: ymd(l.taClose), ship: ymd(l.shipDate) });
export async function openGreigeLines(tx: any, lines: KnitLine[]) {
  return addLines(tx, 'GREIGE', 'G', lines.map((l) => ({ b: l.buyer, j: l.jobCode, c: l.colour, ft: l.fabric, sl: '1', m: (ymd(l.taClose) || new Date().toISOString()).slice(0, 7), mr: undefined, kl: l.id, ol: l.jobId || undefined, ...greigeOf(l) })));
}

async function writeSlice(tx: any, desk: 'GREIGE' | 'FINISHED', slice: string, change: (data: any) => any, empty: unknown, actor: { id: string; name?: string | null }, summary: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`slice:${desk}:${slice}`}))`;
  const cur = await tx.storeSlice.findUnique({ where: { desk_slice: { desk, slice } } }), data = toJson(change(cur ? cur.data : empty));
  if (!cur) await tx.storeSlice.create({ data: { desk, slice, data, version: 1, updatedById: actor.id } });
  else await tx.storeSlice.update({ where: { desk_slice: { desk, slice } }, data: { data, version: { increment: 1 }, updatedById: actor.id } });
  await tx.storeChange.create({ data: { desk, slice, summary, actorId: actor.id, actorName: actor.name || null } });
}

/** Knitted fabric delivered in the knitting report → a challan waiting in the greige store. */
export async function postKnitChallan(tx: any, l: KnitLine, p: { id: string; kg: number; date: string }, actor: { id: string; name?: string | null }) {
  if (!(p.kg > 0)) return;
  const lines: any[] = (await tx.storeLine.findMany({ where: { desk: 'GREIGE', kind: 'G' }, orderBy: { sourceRow: 'asc' }, select: { data: true } })).map((x: any) => x.data);
  let i = lines.findIndex((x) => x.kl === l.id);
  if (i < 0) {
    // A program line from the factory's sheet: the store already knows it when job, colour and fabric point to one line.
    const no = (v: string) => String(v || '').replace(/^[A-Za-z\- ]+/, '').trim();
    const hits = lines.map((x, k) => ({ x, k })).filter(({ x }) => !x.kl && same(no(x.j), no(l.jobCode)) && same(x.c, l.colour) && same(x.ft, l.fabric));
    i = hits.length === 1 ? hits[0].k : await openGreigeLines(tx, [l]);
  }
  await writeSlice(tx, 'GREIGE', 'kseq', (v) => n(v) + 1, 0, actor, 'kseq');
  const seq = n((await tx.storeSlice.findUnique({ where: { desk_slice: { desk: 'GREIGE', slice: 'kseq' } } }))?.data);
  await writeSlice(tx, 'GREIGE', 'kdel', (v) => [...v, { id: `p${p.id}`, i, ch: `KD-${String(seq).padStart(4, '0')}`, src: l.mode === 'IN_HOUSE' ? 'NFL' : l.outside?.factory || 'Subcontract', kg: p.kg, rolls: 0, d: p.date, by: 'Knitting', st: 'Pending' }], [], actor, 'Challan from the knitting report');
}

/** The dyeing line of a greige line: the same order, or the only line with that job and colour. Fabric decides between several. */
export function dyeingLineFor(g: any, lines: { id: string; data: any }[]) {
  const job = lines.filter(({ data: x }) => (g.ol ? x.ol === g.ol : !x.ol && same(x.j, g.j) && same(x.b, g.b)) && same(x.c, g.c));
  if (job.length < 2) return job[0] || null;
  const fabric = job.filter(({ data: x }) => same(x.f, g.ft));
  return fabric.length === 1 ? fabric[0] : g.ol ? job[0] : null;
}

export type GreigeEvent = { line: any; t: 'grcv' | 'giss' | 'gsub'; kg: number; d: string; ch: string; f?: string };
/** Greige received or given out by the store → the same quantity in the dyeing line's own record, so dyeing does not type it again. */
export async function postToDyeing(tx: any, events: GreigeEvent[], actor: { id: string; name?: string | null }) {
  if (!events.length) return;
  const lines = await tx.dyeingLine.findMany({ where: { jobNo: { in: [...new Set(events.map((e) => String(e.line.j)))] } }, select: { id: true, data: true } });
  const add = events.map((e) => ({ hit: dyeingLineFor(e.line, lines), e })).filter((x) => x.hit);
  if (!add.length) return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('slice:DYEING:ent'))`;
  const cur = await tx.dyeingStateSlice.findUnique({ where: { slice: 'ent' } }), ent: Record<string, any[]> = { ...((cur?.data as any) || {}) };
  for (const { hit, e } of add) ent[hit!.id] = [...(ent[hit!.id] || []), { t: e.t, d: e.d, q: e.kg, f: e.f || '', by: 'Greige Store', ch: e.ch }];
  if (cur) await tx.dyeingStateSlice.update({ where: { slice: 'ent' }, data: { data: toJson(ent), version: { increment: 1 }, updatedById: actor.id } });
  else await tx.dyeingStateSlice.create({ data: { slice: 'ent', data: toJson(ent), version: 1, updatedById: actor.id } });
  await tx.dyeingChange.create({ data: { slice: 'ent', summary: `From the greige store: ${events.map((e) => e.ch).join(', ')}`.slice(0, 250), actorId: actor.id, actorName: actor.name || null } });
}
