/** Production lots: parts of one style that are made and shipped together. */
type About = { styleId: string; jobNo: string; buyer: string; styleNo: string; item: string; qty: number; pos: number; ccd: string | null; merchandiser: string | null; /** this user may divide it */ mine: boolean };
export type LotStatus = 'DRAFT' | 'APPROVED' | 'RELEASED' | 'CLOSED' | 'CANCELLED';
export type Lot = About & { id: string; code: string; name: string | null; status: LotStatus; lotQty: number; shipDate: string | null; notes: string | null; createdAt: string; createdBy: string | null; approvedBy: string | null; refs: string[]; matrix: { sizes: string[]; colors: { color: string; colorCode?: string | null; sizes: Record<string, number>; totalQty: number }[]; totalQty: number } };
export type LotJob = About & { /** pcs already in a lot */ inLots: number };
export type LotData = { lots: Lot[]; jobs: LotJob[] };
export type Ref = { id: string; reference: string; market: string | null; shipmentDate: string | null; remainingQty: number; breakdown: { color: string; colorCode?: string | null; size: string; qty: number; remainingQty: number }[] };

/** What a lot may become next. */
export const NEXT: Record<LotStatus, [status: LotStatus, label: string][]> = { DRAFT: [['APPROVED', 'Approve'], ['CANCELLED', 'Cancel lot']], APPROVED: [['RELEASED', 'Release'], ['DRAFT', 'Back to draft'], ['CANCELLED', 'Cancel lot']], RELEASED: [['CLOSED', 'Close']], CLOSED: [], CANCELLED: [] };
const key = (po: string, color: string, size: string) => `${po}|${color}|${size}`;
/** Rows of the entry table: one per PO and colour that still has pieces. */
export function lotRows(refs: Ref[], picked: string[]) {
  const on = refs.filter((r) => picked.includes(r.id)), sizes = [...new Set(on.flatMap((r) => r.breakdown.map((b) => b.size)))];
  const rows = on.flatMap((r) => [...new Set(r.breakdown.map((b) => b.color))].map((color) => ({ po: r.id, reference: r.reference, color, left: Object.fromEntries(r.breakdown.filter((b) => b.color === color).map((b) => [b.size, b.remainingQty])) as Record<string, number> }))).filter((r) => Object.values(r.left).some((v) => v > 0));
  return { sizes, rows };
}
export type LotRow = ReturnType<typeof lotRows>['rows'][number];
/** Typed pieces; a cell nobody touched takes everything that is left. */
export const cellOf = (typed: Record<string, string>, r: LotRow, size: string) => typed[key(r.po, r.color, size)] ?? String(r.left[size] || '');
export const typeCell = (typed: Record<string, string>, r: LotRow, size: string, v: string) => ({ ...typed, [key(r.po, r.color, size)]: v });
export function allocations(rows: LotRow[], typed: Record<string, string>) {
  const list: { purchaseOrderId: string; color: string; size: string; qty: number }[] = []; let problem = '';
  for (const r of rows) for (const size of Object.keys(r.left)) { const v = cellOf(typed, r, size), qty = Number(v) || 0; if (!Number.isInteger(qty) || qty < 0) problem ||= `${r.color} ${size}: write whole pieces`; else if (qty > r.left[size]) problem ||= `${r.color} ${size}: only ${r.left[size]} left`; else if (qty) list.push({ purchaseOrderId: r.po, color: r.color, size, qty }); }
  return { list, problem, total: list.reduce((a, x) => a + x.qty, 0) };
}
