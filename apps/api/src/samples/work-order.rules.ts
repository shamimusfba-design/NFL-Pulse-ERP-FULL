/** The fields of the factory's paper "Sample Fabric & Sample Garment Order Sheet" that have no column of their own, and its fabric lines (pure rules). */
const text = (v: unknown, max: number) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const FIELDS = { orderReceived: 10, buyerOrderNo: 60, season: 40, item: 80, bodyType: 80, finish: 30, place: 120, trims: 600 } as const;
export type Details = Partial<Record<keyof typeof FIELDS, string>>;
export const FINISHES = ['Solid', 'Print', 'Emb.', 'Print + Emb.'];
export function cleanDetails(raw: unknown): Details | null {
  const r = (raw || {}) as Record<string, unknown>, out: Details = {};
  for (const k of Object.keys(FIELDS) as (keyof Details)[]) { const v = text(r[k], FIELDS[k]); if (v && (k !== 'orderReceived' || /^\d{4}-\d{2}-\d{2}$/.test(v)) && (k !== 'finish' || FINISHES.includes(v))) out[k] = v; }
  return Object.keys(out).length ? out : null;
}
/** Part, fabric, kg to knit, kg to dye, GSM, composition, finish or special process, unit. The first four are the lines saved before the work order. Tapes are ordered in yards. */
export const FABRIC_UNITS = ['kg', 'yds', 'pcs'];
export function cleanFabric(rows: unknown): string[][] | undefined {
  if (!Array.isArray(rows)) return undefined;
  return rows.slice(0, 40).map((r) => { const v = (Array.isArray(r) ? r : []).slice(0, 8).map((x, i) => text(x, i === 1 || i > 4 ? 120 : 40)); while (v.length < 4) v.push(''); return v; }).filter((r) => r.slice(1).some(Boolean));
}
const num = (v: unknown) => { const n = Number(String(v ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) ? n : 0; };
export const fabricKg = (rows: string[][] | null | undefined) => Math.round((rows || []).filter((r) => (r[7] || 'kg') === 'kg').reduce((t, r) => t + (num(r[3]) || num(r[2])), 0) * 100) / 100;
/** What has no kg: "Back tape 12 yds". */
export const fabricPieces = (rows: string[][] | null | undefined) => (rows || []).filter((r) => r[7] && r[7] !== 'kg' && num(r[3] || r[2])).map((r) => `${r[0] || r[1]} ${num(r[3] || r[2])} ${r[7]}`).join(', ');
