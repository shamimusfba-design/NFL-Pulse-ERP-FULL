import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Actor, Tx } from '../merch/merch.common';

type Row = Record<string, any>;
type Item = { table: string; key: string; before: Row | null; after: Row | null };
type Fk = { child: string; cols: string[]; parent: string; refs: string[] };
/** What a kind of import needs beside its rows. `used`: rows that somebody has worked on in a way no foreign key shows. `skip`: tables that `after` puts right itself. */
export type UndoRules = { skip?: string[]; used?: (tx: Tx, items: Item[], since: Date) => Promise<Item[]>; after?: (tx: Tx, a: Actor, items: Item[], since: Date) => Promise<void> };

const KEEP_ROWS = 10; // so many imports of one kind can be taken back; older ones stay in the list without their rows
const q = (name: string) => Prisma.raw(`"${name.replace(/"/g, '')}"`), list = (names: string[]) => Prisma.join(names.map(q));
const same = (a: Row | null, b: Row | null) => { const t = (x: Row | null) => x && JSON.stringify({ ...x, updatedAt: null }); return t(a) === t(b); };
const val = (row: Row, cols: string[]) => (cols.some((c) => row[c] === null || row[c] === undefined) ? null : JSON.stringify(cols.map((c) => row[c])));

/** Call first in the transaction of an import, after the checks: from here to the end every row it writes can be taken back. */
export async function track(tx: Tx, a: Actor, kind: string, file: string, part = '') {
  const run = await tx.importRun.create({ data: { kind, part, file: String(file).slice(0, 200), createdById: a.id, createdByName: a.name || null } });
  await tx.$executeRaw`DELETE FROM "ImportChange" WHERE "runId" IN (SELECT id FROM "ImportRun" WHERE kind = ${kind} AND part = ${part} ORDER BY at DESC, id DESC OFFSET ${KEEP_ROWS})`;
  await tx.$executeRaw`SELECT set_config('app.import_run', ${run.id}, true)`;
  return run.id;
}

const keysOf = async (tx: Tx) => new Map((await tx.$queryRaw<{ t: string; cols: string[] }[]>`
  SELECT c.relname::text t, array_agg(a.attname::text ORDER BY k.n) cols FROM pg_constraint x JOIN pg_class c ON c.oid = x.conrelid CROSS JOIN LATERAL unnest(x.conkey) WITH ORDINALITY k(col, n) JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.col
  WHERE x.contype = 'p' AND x.connamespace = current_schema()::regnamespace GROUP BY 1`).map((r) => [r.t, r.cols]));
const linksOf = (tx: Tx) => tx.$queryRaw<Fk[]>`
  SELECT c.relname::text child, p.relname::text parent, array_agg(ca.attname::text ORDER BY k.n) cols, array_agg(pa.attname::text ORDER BY k.n) refs FROM pg_constraint x JOIN pg_class c ON c.oid = x.conrelid JOIN pg_class p ON p.oid = x.confrelid
  CROSS JOIN LATERAL unnest(x.conkey, x.confkey) WITH ORDINALITY k(col, ref, n) JOIN pg_attribute ca ON ca.attrelid = c.oid AND ca.attnum = k.col JOIN pg_attribute pa ON pa.attrelid = p.oid AND pa.attnum = k.ref
  WHERE x.contype = 'f' AND x.connamespace = current_schema()::regnamespace GROUP BY x.oid, 1, 2`;
/** The rows of a table whose columns have the values of these rows. */
const match = async (tx: Tx, table: string, cols: string[], as: string, asCols: string[], rows: Row[]) => (rows.length ? (await tx.$queryRaw<{ v: Row }[]>`
  SELECT to_jsonb(t) v FROM ${q(table)} t WHERE (${Prisma.join(cols.map((c) => Prisma.sql`t.${q(c)}`))}) IN (SELECT ${list(asCols)} FROM jsonb_populate_recordset(NULL::${q(as)}, ${JSON.stringify(rows)}::jsonb))`).map((r) => r.v) : []);

/** What a person calls the row. */
function nameOf(r: Row, jobs: Map<string, string>) { const v = jobs.get(r.styleId) || r.jobNo || r.jobCode || r.lotNo || r.poNumber || r.styleNo || r.machineType || r.department || r.operation || r.code || r.name || r.data?.j || jobs.get(r.knitLineId) || jobs.get(r.lotId); return v ? String(v) : ''; }

/**
 * Takes one import back. A row that somebody changed or worked on since stays as it is, with what belongs to it, and is named.
 * Nothing is lost: the record of the import stays with its rows, the reason and the names.
 */
export async function takeBack(tx: Tx, a: Actor, id: string, reason: string, rules: UndoRules = {}) {
  await tx.$queryRaw`SELECT 1 FROM "ImportRun" WHERE id = ${id} FOR UPDATE`;
  const run = await tx.importRun.findUnique({ where: { id } }); if (!run) throw new NotFoundException('Import not found');
  if (run.takenBackAt) throw new BadRequestException('This import is already taken back');
  if (await tx.importRun.findFirst({ where: { kind: run.kind, part: run.part, takenBackAt: null, id: { not: id }, OR: [{ at: { gt: run.at } }, { at: run.at, id: { gt: id } }] } })) throw new BadRequestException('There is a newer import of this report. Take that one back first');
  const log = await tx.importChange.findMany({ where: { runId: id }, orderBy: { id: 'asc' } }); if (!log.length) throw new BadRequestException('This import changed nothing, or it is too old to take back');
  const keys = await keysOf(tx), links = await linksOf(tx), all = new Map<string, Item>();
  for (const c of log) { const row = (c.after || c.before) as Row, key = `${c.tableName} ${val(row, keys.get(c.tableName)!)}`, had = all.get(key); if (had) had.after = c.after as Row; else all.set(key, { table: c.tableName, key, before: c.before as Row, after: c.after as Row }); }
  const items = [...all.values()].filter((i) => !same(i.before, i.after)), mine = items.filter((i) => !rules.skip?.includes(i.table)), by = (f: (i: Item) => boolean) => { const m = new Map<string, Item[]>(); for (const i of mine) if (f(i)) m.set(i.table, [...(m.get(i.table) || []), i]); return m; };
  const added = by((i) => !i.before), kept = new Set<Item>(rules.used ? await rules.used(tx, mine, run.at) : []);

  // Changed since, or there again.
  for (const [table, own] of by(() => true)) { const pk = keys.get(table)!, now = new Map((await match(tx, table, pk, table, pk, own.map((i) => i.after || i.before!))).map((r) => [`${table} ${val(r, pk)}`, r])); for (const i of own) if (!same(now.get(i.key) || null, i.after)) kept.add(i); }
  for (const l of links) {
    const keyCols = keys.get(l.child)!, parents = new Map((added.get(l.parent) || []).map((i) => [val(i.after!, l.refs), i]));
    // A new row that something from outside the import hangs on.
    for (const r of await match(tx, l.child, l.cols, l.parent, l.refs, [...parents.values()].map((i) => i.after!))) if (!all.has(`${l.child} ${val(r, keyCols)}`)) { const p = parents.get(val(r, l.cols)); if (p) kept.add(p); }
    // An old row can come back only while the row it belongs to is there.
    const old = mine.filter((i) => i.table === l.child && i.before && val(i.before, l.cols)); if (!old.length) continue;
    const there = new Set([...(await matchValues(tx, l, old.map((i) => i.before!))), ...mine.filter((i) => i.table === l.parent && i.before && !i.after).map((i) => val(i.before!, l.refs))]); for (const i of old) if (!there.has(val(i.before!, l.cols))) kept.add(i);
  }
  // What belongs to a row that stays, stays; then everything a staying row stands on.
  const children = (i: Item) => links.filter((l) => l.parent === i.table).flatMap((l) => (added.get(l.child) || []).filter((c) => val(c.after!, l.cols) === val(i.after!, l.refs)));
  for (const i of kept) if (!i.before && i.after) for (const c of children(i)) kept.add(c);
  const stands = [...kept]; for (const i of stands) if (i.after) for (const l of links) if (l.child === i.table) for (const p of added.get(l.parent) || []) if (!kept.has(p) && val(p.after!, l.refs) === val(i.after, l.cols)) { kept.add(p); stands.push(p); }

  const back = mine.filter((i) => !kept.has(i)), rows = (f: (i: Item) => boolean, table: string) => back.filter((i) => i.table === table && f(i)), tables = inOrder([...new Set(back.map((i) => i.table))], links);
  const gone = (i: Item) => !!i.before && !i.after, isNew = (i: Item) => !i.before, changed = (i: Item) => !!i.before && !!i.after;
  const waits = new Set(back.filter((i) => changed(i) && links.some((l) => l.child === i.table && back.some((p) => gone(p) && p.table === l.parent && val(p.before!, l.refs) === val(i.before!, l.cols)))));
  const put = async (table: string, own: Item[]) => {
    if (!own.length) return; const pk = keys.get(table)!, cols = Object.keys(own[0].before!).filter((c) => !pk.includes(c)); if (!cols.length) return;
    await tx.$executeRaw`UPDATE ${q(table)} t SET ${Prisma.join(cols.map((c) => Prisma.sql`${q(c)} = x.${q(c)}`))} FROM jsonb_populate_recordset(NULL::${q(table)}, ${JSON.stringify(own.map((i) => i.before))}::jsonb) x WHERE ${Prisma.join(pk.map((c) => Prisma.sql`t.${q(c)} = x.${q(c)}`), ' AND ')}`;
  };
  for (const t of tables) await put(t, rows((i) => changed(i) && !waits.has(i), t));
  for (const t of [...tables].reverse()) { const own = rows(isNew, t), pk = keys.get(t)!; if (own.length) await tx.$executeRaw`DELETE FROM ${q(t)} t WHERE (${Prisma.join(pk.map((c) => Prisma.sql`t.${q(c)}`))}) IN (SELECT ${list(pk)} FROM jsonb_populate_recordset(NULL::${q(t)}, ${JSON.stringify(own.map((i) => i.after))}::jsonb))`; }
  for (const t of tables) { const own = rows(gone, t); if (own.length) await tx.$executeRaw`INSERT INTO ${q(t)} SELECT * FROM jsonb_populate_recordset(NULL::${q(t)}, ${JSON.stringify(own.map((i) => i.before))}::jsonb)`; }
  for (const t of tables) await put(t, rows((i) => waits.has(i), t));
  await rules.after?.(tx, a, items, run.at);

  const stay = [...kept].map((i) => (i.after || i.before)!), ids = stay.map((r) => r.styleId).filter(Boolean), knit = stay.map((r) => r.knitLineId).filter(Boolean), lots = stay.map((r) => r.lotId).filter(Boolean);
  const jobs = new Map([...(ids.length ? await tx.style.findMany({ where: { id: { in: ids } }, select: { id: true, order: { select: { jobNo: true } } } }) : []).map((s): [string, string] => [s.id, s.order.jobNo]), ...(knit.length ? await tx.knitLine.findMany({ where: { id: { in: knit } }, select: { id: true, jobCode: true } }) : []).map((l): [string, string] => [l.id, l.jobCode]), ...(lots.length ? await tx.yarnLot.findMany({ where: { id: { in: lots } }, select: { id: true, lotNo: true } }) : []).map((l): [string, string] => [l.id, l.lotNo])]);
  const names = [...new Set(stay.map((r) => nameOf(r, jobs)).filter(Boolean))].sort(); if (kept.size && !names.length) names.push(`${kept.size} rows`);
  const saved = await tx.importRun.update({ where: { id }, data: { takenBackAt: new Date(), takenBackBy: a.name || null, reason, back: back.length, kept: names } });
  await tx.auditLog.create({ data: { userId: a.id, action: 'IMPORT_TAKEN_BACK', entityType: 'IMPORT', entityId: id, before: { file: run.file }, after: { reason, back: back.length, kept: names.slice(0, 50) } } });
  return { back: back.length, kept: names, file: saved.file, items };
}
/** The values these rows point to that are there. */
async function matchValues(tx: Tx, l: Fk, rows: Row[]) { return (await tx.$queryRaw<{ v: Row }[]>`SELECT DISTINCT to_jsonb(x) v FROM (SELECT ${Prisma.join(l.cols.map((c, n) => Prisma.sql`c.${q(c)} AS ${q(l.refs[n])}`))} FROM jsonb_populate_recordset(NULL::${q(l.child)}, ${JSON.stringify(rows)}::jsonb) c JOIN ${q(l.parent)} p ON ${Prisma.join(l.cols.map((c, n) => Prisma.sql`c.${q(c)} = p.${q(l.refs[n])}`), ' AND ')}) x`).map((r) => val(r.v, l.refs)); }
/** Parents before their children. */
function inOrder(tables: string[], links: Fk[]) {
  const out: string[] = [], open = new Set<string>(), visit = (t: string) => { if (out.includes(t) || open.has(t)) return; open.add(t); for (const l of links) if (l.child === t && l.parent !== t && tables.includes(l.parent)) visit(l.parent); out.push(t); };
  tables.forEach(visit); return out;
}
