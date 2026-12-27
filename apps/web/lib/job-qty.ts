type Po = { poNumber: string; destination?: string | null; ccd?: string | null; qty: number; breakdowns?: { color: string; size: string; qty: number }[] };
export type PoLine = { po: string; destination: string; ccd: string | null; color: string; at: Record<string, number>; qty: number; /** the total of a PO with several colours */ sub?: boolean };
/** Every PO by colour and size. A PO entered without colours is one line; pieces without a colour stand on a line of their own, so that the lines always make the PO quantity. */
export function byPo(pos: Po[]): PoLine[] {
  return pos.flatMap((p) => {
    const head = { po: p.poNumber, destination: p.destination || '', ccd: p.ccd || null }, by = new Map<string, PoLine>(), all: PoLine = { ...head, color: '', at: {}, qty: p.qty, sub: true };
    for (const b of p.breakdowns || []) { if (!b.qty) continue; const r = by.get(b.color) || { ...head, color: b.color, at: {}, qty: 0 }; by.set(b.color, r); r.at[b.size] = (r.at[b.size] || 0) + b.qty; r.qty += b.qty; all.at[b.size] = (all.at[b.size] || 0) + b.qty; }
    const lines = [...by.values()], rest = p.qty - lines.reduce((a, r) => a + r.qty, 0); if (rest > 0 || !lines.length) lines.push({ ...head, color: '', at: {}, qty: rest });
    return lines.length > 1 ? [...lines, all] : lines;
  });
}
