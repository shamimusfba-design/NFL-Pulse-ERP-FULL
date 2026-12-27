/** Job 360, first page: the fabrics of a job, pure rules. */
export type KnitCloth = { part?: string | null; fabric: string; gsm?: string | null; dia?: string | null; yarn?: string | null; color: string; kg: number };
export type SheetCloth = { part: string; fabric?: string; composition?: string; gsm?: number; note?: string };
export type FabricRow = { part: string; fabric: string; composition: string; yarn: string; gsm: string; dia: string; colours: number; kg: number };

const text = (v: unknown) => String(v ?? '').trim(), same = (v: string) => v.toLowerCase().replace(/\s+/g, ' ');
/** One row per cloth, all its colours together. The knitting order names the cloth and its yarn, the buyer's sheet its composition; without a knitting order the sheet, the dyeing order or the CAD stands alone. */
export function fabricRows(knit: KnitCloth[], sheet: SheetCloth[], other: KnitCloth[] = []): FabricRow[] {
  const by = new Map<string, FabricRow & { of: Set<string> }>();
  for (const l of knit.length ? knit : sheet.length ? [] : other) {
    const r = { part: text(l.part), fabric: text(l.fabric), yarn: text(l.yarn), gsm: text(l.gsm), dia: text(l.dia) }, key = same(Object.values(r).join('|'));
    const row = by.get(key) || { ...r, composition: '', colours: 0, kg: 0, of: new Set<string>() }; by.set(key, row);
    row.kg += l.kg; row.of.add(same(text(l.color)));
  }
  const rows: FabricRow[] = [...by.values()].map(({ of, ...r }) => ({ ...r, colours: of.size, kg: Math.round(r.kg) })), left: FabricRow[] = [];
  for (const s of sheet) {
    // The composition belongs to the cloth of the same weight, or to the only one; what fits nowhere keeps its own row.
    const fit = rows.filter((r) => s.gsm && parseFloat(r.gsm) === s.gsm), to = fit.length === 1 ? fit[0] : rows.length === 1 && sheet.length === 1 ? rows[0] : null;
    if (to && !to.composition) { to.composition = text(s.composition); to.part ||= text(s.part); } else left.push({ part: text(s.part), fabric: text(s.fabric), composition: text(s.composition), yarn: '', gsm: text(s.gsm), dia: '', colours: 0, kg: 0 });
  }
  return [...rows, ...left];
}
