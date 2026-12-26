/** What has to be cut for one shipment date: the POs of that date added together, colour by size (owner, 26 December 2026). */
import type { SizeRow } from './order-entry';
import type { Delivery } from './po-sheet';

export type CutPo = { key: string; poNumber: string; qty: number; ccd: string; rows: SizeRow[]; deliveries?: Delivery[] };
export type CutStyle = { key: string; jobNo: string; buyer: string; styleNo: string; item: string; picture?: string; /** a style that is a top and bottom set and counts sets: the table is for the top and again for the bottom */ set?: boolean; bottom?: string; /** None, Print, Embroidery, Print + Embroidery */ print?: string; aop?: boolean; /** colour and size of the whole style */ rows: SizeRow[]; pos: CutPo[] };
/** A PO, or the part of it that ships on one day. */
export type ShipPart = { key: string; poNumber: string; qty: number; ccd: string; rows: SizeRow[] };
/** An all over print is written in the cloth or in the name of the item. */
export const isAop = (sheet: { fabrics?: { fabric?: string }[] } | undefined, item?: string | null) => /\baop\b/i.test([item, ...(sheet?.fabrics || []).map((f) => f.fabric)].join(' '));
const low = (v: string) => v.trim().toLowerCase(), day = (v?: string | null) => String(v || '').slice(0, 10), sum = (l: { qty: number }[]) => l.reduce((n, x) => n + x.qty, 0);

export function shipParts(s: CutStyle): ShipPart[] {
  return s.pos.flatMap((p): ShipPart[] => {
    const rows = p.rows.length ? p.rows : s.pos.length === 1 ? s.rows : [], list = p.deliveries || [], days = [...new Set(list.map((d) => day(d.ccd)))];
    // The destinations of a PO can close on different days. They are divided only when each has its own colour and size.
    if (days.length > 1 && days.every(Boolean) && sum(list) === p.qty && list.every((d) => d.cells?.length)) {
      const code = new Map(rows.map((r) => [low(r.color), r.colorCode]));
      return days.map((ccd) => { const own = list.filter((d) => day(d.ccd) === ccd); return { key: `${p.key}|${ccd}`, poNumber: p.poNumber, ccd, qty: sum(own), rows: own.flatMap((d) => d.cells!.map((c) => ({ ...c, colorCode: code.get(low(c.color)) }))) }; });
    }
    return [{ key: p.key, poNumber: p.poNumber, qty: p.qty, ccd: day(p.ccd), rows }];
  });
}
export function byDate(parts: ShipPart[]): { ccd: string; parts: ShipPart[]; qty: number }[] {
  return [...new Set(parts.map((p) => p.ccd))].sort((a, b) => (a || '9').localeCompare(b || '9')).map((ccd) => { const own = parts.filter((p) => p.ccd === ccd); return { ccd, parts: own, qty: sum(own) }; });
}
/** The pcs of every colour in the whole style: the extra % goes by them. */
export function colourPcs(s: CutStyle): Map<string, number> {
  const own = s.pos.every((p) => p.rows.length) && s.pos.length ? s.pos.flatMap((p) => p.rows) : s.rows, m = new Map<string, number>();
  for (const r of own) m.set(low(r.color), (m.get(low(r.color)) || 0) + r.qty); return m;
}
export type Cut = { sizes: string[]; rows: { color: string; code: string; qty: number[]; total: number }[]; totals: number[]; total: number; /** POs without colour and size */ missing: string[] };
export function cutOf(parts: ShipPart[]): Cut {
  const all = parts.flatMap((p) => p.rows).filter((r) => r.qty), sizes = [...new Set(all.map((r) => r.size))], colours = [...new Map(all.map((r) => [low(r.color), r])).values()].map((r) => all.find((x) => low(x.color) === low(r.color))!);
  const rows = colours.map((c) => { const own = all.filter((r) => low(r.color) === low(c.color)), qty = sizes.map((z) => sum(own.filter((r) => r.size === z))); return { color: c.color, code: own.find((r) => r.colorCode)?.colorCode || '', qty, total: qty.reduce((a, b) => a + b, 0) }; });
  return { sizes, rows, totals: sizes.map((_, i) => rows.reduce((n, r) => n + r.qty[i], 0)), total: rows.reduce((n, r) => n + r.total, 0), missing: [...new Set(parts.filter((p) => !p.rows.some((r) => r.qty)).map((p) => p.poNumber))] };
}
