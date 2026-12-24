/** Fabric consumption, pure rules. The unit of the factory is kg of finished fabric per dozen garments. */
import { FabricPart, finishFabricKg, round, usesPart } from './merch/merch.rules';

export type Marker = { lengthM: number; widthIn: number; pcs: number };
export type CadPart = FabricPart & { part: string; fabric?: string; comp?: string; gsm?: number; dia?: string; /** without wastage */ netKgDz: number; wastePct: number; /** with wastage */ consKgDz: number; colors?: string[]; marker?: Marker };
export type Colour = { colour: string; qty: number };
const num = (v: unknown) => { const x = parseFloat(String(v ?? '')); return Number.isFinite(x) ? x : 0; }, text = (v: unknown, max: number) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
/** More than this is a typing mistake: a heavy hoodie needs about 12 kg a dozen. */
export const MAX_KG_DZ = 30, MAX_WASTE = 50;

/** Marker length (m) × fabric width (m) × GSM ÷ 1000 ÷ garments in the marker × 12. */
export const markerKgDz = (m: Marker, gsm: number) => round(((m.lengthM * m.widthIn * 0.0254 * gsm) / 1000 / m.pcs) * 12, 4);

/** Checks and works out the parts again, so a figure never depends on what the screen sent. */
export function cleanParts(rows: any[], colours: Colour[]): { parts: CadPart[]; error: string | null } {
  const parts: CadPart[] = [], fail = (error: string) => ({ parts, error }), known = new Map(colours.map((c) => [c.colour.toUpperCase(), c.colour]));
  if (!Array.isArray(rows) || !rows.length) return fail('Add the consumption of at least one part');
  for (const r of rows) {
    const part = text(r?.part, 60), gsm = num(r?.gsm), wastePct = num(r?.wastePct), m = r?.marker; if (!part) return fail('Every line needs a part, such as Body or Neck rib');
    if (wastePct < 0 || wastePct > MAX_WASTE) return fail(`${part}: wastage must be between 0 and ${MAX_WASTE}%`);
    if (gsm < 0 || gsm > 1000) return fail(`${part}: GSM is not right`);
    let marker: Marker | undefined, net = num(r.netKgDz) || num(r.consKgDz) / (1 + wastePct / 100);
    if (m && (num(m.lengthM) || num(m.widthIn) || num(m.pcs))) {
      marker = { lengthM: num(m.lengthM), widthIn: num(m.widthIn), pcs: Math.round(num(m.pcs)) };
      if (!(marker.lengthM > 0 && marker.widthIn > 0 && marker.pcs > 0 && gsm > 0)) return fail(`${part}: the marker needs length, width, garments and GSM`);
      net = markerKgDz(marker, gsm);
    }
    if (!(net > 0)) return fail(`${part}: the consumption must be above 0`);
    const consKgDz = round(net * (1 + wastePct / 100), 4); if (consKgDz > MAX_KG_DZ) return fail(`${part}: ${round(consKgDz, 2)} kg per dozen is too high. Check the unit`);
    const wanted: string[] = Array.isArray(r.colors) ? [...new Set<string>(r.colors.map((c: unknown) => text(c, 80)).filter(Boolean))] : [], bad = wanted.find((c) => !known.has(c.toUpperCase())); if (bad) return fail(`${part}: colour ${bad} is not in the order`);
    const own = wanted.map((c) => known.get(c.toUpperCase())!), dia = text(r.dia, 30), fabric = text(r.fabric, 120), comp = text(r.comp, 120);
    parts.push({ part, ...(fabric ? { fabric } : {}), ...(comp ? { comp } : {}), ...(gsm ? { gsm } : {}), ...(dia ? { dia } : {}), netKgDz: round(net, 4), wastePct, consKgDz, ...(own.length && own.length < colours.length ? { colors: own } : {}), ...(marker ? { marker } : {}) });
  }
  const bare = colours.find((c) => c.qty > 0 && !parts.some((p) => usesPart(p, c.colour))); if (bare) return fail(`No fabric is given for ${bare.colour}`);
  return { parts, error: null };
}
/** Kg per dozen of the whole garment, averaged over the colours of the order. */
export const kgPerDozen = (parts: FabricPart[], qty: number, colours: Colour[]) => (qty > 0 ? round((finishFabricKg(parts, 120000, colours) * 12) / 120000, 3) : 0);

/** The rows of the printed fabric order sheet: one per colour and part. */
export function sheetRows(styleId: string, parts: CadPart[], colours: Colour[], qty: number) {
  const total = colours.reduce((t, c) => t + c.qty, 0), list = total ? colours.map((c) => ({ colour: c.colour, qty: Math.round((c.qty * qty) / total) })) : [{ colour: 'All colours', qty }];
  return list.flatMap((c) => parts.filter((p) => usesPart(p, c.colour)).map((p) => ({ styleId, color: c.colour, orderQty: c.qty, fabricDescription: [p.fabric || p.part, p.comp].filter(Boolean).join(', '), fabricType: p.part, gsm: p.gsm, dia: p.dia || '', consumptionValue: p.netKgDz, consumptionBasis: 'KG_DOZ', wastagePct: p.wastePct, requiredKg: round((c.qty / 12) * p.consKgDz, 2), remarks: '' })));
}

export type CadState = 'TODO' | 'RECHECK' | 'DONE' | 'IMPORTED';
/** IMPORTED: the job came from an Excel of older jobs, so nobody was asked for its consumption. */
export const cadState = (step: string | null, recheck: boolean): CadState => (!step ? 'IMPORTED' : step !== 'DONE' ? 'TODO' : recheck ? 'RECHECK' : 'DONE');
