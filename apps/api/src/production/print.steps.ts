import type { Prisma, PrintProgram } from '@prisma/client';
import { group } from './places';
import { complete, isInHouse, isOutside, PrintState, printState } from './print.rules';

export type PrintDb = Pick<Prisma.TransactionClient, 'printProgram' | 'printRun' | 'productionEntry'>;
export const partKey = (r: { styleId: string; color: string }) => `${r.styleId}|${r.color}`;
type Goods = { came: number; back: number; reject: number };
const none: Goods = { came: 0, back: 0, reject: 0 };

/** Garments that cutting gave to the own print house and to suppliers, and garments that came back, by job and colour. */
export async function goodsOf(db: Pick<PrintDb, 'productionEntry'>, styleIds?: string[]) {
  const rows = await db.productionEntry.groupBy({ by: ['styleId', 'color', 'process', 'party'], where: { process: { in: ['PRINT_SEND', 'PRINT_RECEIVE'] }, ...(styleIds ? { styleId: { in: styleIds } } : {}) }, _sum: { qty: true, rejectQty: true } }), own = new Map<string, Goods>(), out = new Map<string, Goods>();
  for (const r of rows) { const m = isInHouse(r.party) ? own : out, k = partKey(r), h = m.get(k) || { ...none }; if (r.process === 'PRINT_SEND') h.came += r._sum.qty || 0; else { h.back += r._sum.qty || 0; h.reject += r._sum.rejectQty || 0; } m.set(k, h); }
  return { own, out };
}
/** Every printed part with its panels. A part that a supplier prints has them from the challans, the others from the print production. */
export async function partFigures(db: PrintDb, styleIds?: string[]) {
  const programs = await db.printProgram.findMany({ where: styleIds ? { styleId: { in: styleIds } } : {}, orderBy: [{ color: 'asc' }, { part: 'asc' }] }); if (!programs.length) return [];
  const [goods, sums] = await Promise.all([goodsOf(db, styleIds), db.printRun.groupBy({ by: ['programId'], ...(styleIds ? { where: { programId: { in: programs.map((p) => p.id) } } } : {}), _sum: { qty: true, rejectQty: true }, _max: { runDate: true } })]), made = new Map(sums.map((s) => [s.programId, s]));
  return programs.map((p: PrintProgram) => {
    const outside = isOutside(p), g = (outside ? goods.out : goods.own).get(partKey(p)) || none, s = made.get(p.id), n = p.perGarment;
    return { ...p, panels: p.qty * n, came: g.came * n, back: g.back, printed: outside ? g.back * n : s?._sum.qty || 0, reject: outside ? g.reject * n : s?._sum.rejectQty || 0, last: s?._max.runDate || null };
  });
}
/** Garments the own print house can still hand over, by job and colour: every part that it prints is ready, less what went back. A colour without such a part is not in the list. */
export async function readyToHand(db: PrintDb, styleIds: string[]) {
  const parts = (await partFigures(db, styleIds)).filter((p) => !isOutside(p));
  return new Map([...group(parts, partKey)].map(([k, l]) => [k, complete(l) - l[0].back]));
}

export type PrintStep = 'WASH_FAILED' | 'APPROVAL' | 'WASH' | 'READY' | 'RUN' | 'OK';
const ORDER: PrintStep[] = ['WASH_FAILED', 'APPROVAL', 'WASH', 'READY', 'RUN', 'OK'], stepOf = (s: PrintState): PrintStep => (s === 'DONE' ? 'OK' : s === 'PANELS' ? 'READY' : s);
/** The print step of every job that has a printed part: the part that is furthest behind decides. Jobs without one are not in the map. */
export async function printSteps(db: PrintDb, styleIds?: string[]) {
  const m = new Map<string, PrintStep>();
  for (const p of await partFigures(db, styleIds)) { const step = stepOf(printState({ ...p, bulkOk: p.bulkOk ? 'yes' : null, buyerOk: p.buyerOk ? 'yes' : null })), had = m.get(p.styleId); if (!had || ORDER.indexOf(step) < ORDER.indexOf(had)) m.set(p.styleId, step); }
  return m;
}
