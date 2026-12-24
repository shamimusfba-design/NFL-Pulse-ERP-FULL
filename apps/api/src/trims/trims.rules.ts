/** Rules the server checks on every Trims Store save. The screens follow the same rules; the server does not rely on them. */
export const TRIMS_ROLES = ['TRIMS_STORE'];
export const KINDS = ['CHANGE', 'IMPORT', 'RESTORE'] as const;
export type Kind = (typeof KINDS)[number];
export const MOVEMENT_TYPES = ['RECEIVE', 'ISSUE', 'RETURN', 'TRANSFER', 'COUNT'] as const;

export interface ItemStock { id: string; itemName: string; receivedQty: number; deliveredQty: number; qualityStatus: string }
export interface JobStock { id: string; jobNo: string; items: ItemStock[] }
export interface MovementLine { type: string; jobId?: string; itemId?: string; itemName: string; qty: number; day: string; ref: string }
export interface GatePassLine { itemId: string; qty: number }

const round = (n: number) => Math.round(n * 1000) / 1000;
const same = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** Today in Dhaka (UTC+6, no daylight saving). */
export const factoryToday = (now = Date.now()) => new Date(now + 6 * 3600_000).toISOString().slice(0, 10);

export function checkMovement(m: MovementLine, today: string): string | null {
  if (!m.jobId || !m.itemId) return `${m.itemName}: the job or item is missing`;
  if (m.day > today) return 'Date cannot be in the future';
  const wrong = m.qty === 0 || (m.type === 'RECEIVE' && m.qty < 0) || (['ISSUE', 'RETURN'].includes(m.type) && m.qty > 0);
  return wrong ? `${m.itemName}: wrong quantity` : null;
}

/**
 * Compares a job with what is saved. Stock may change only by the ledger lines sent with it, so the ledger always
 * explains the shelf. A workbook import may raise received quantities without a ledger line, never the issued ones.
 */
export function checkJob(kind: Kind, old: JobStock | null, next: JobStock, moves: MovementLine[]): string | null {
  const at = `Job ${next.jobNo}`;
  if (new Set(next.items.map((i) => i.id)).size !== next.items.length) return `${at}: an item is listed twice`;
  for (const it of next.items) if (it.receivedQty < 0 || it.deliveredQty < 0 || round(it.deliveredQty - it.receivedQty) > 0) return `${at} ${it.itemName}: more issued than received`;
  if (kind === 'RESTORE') return null;

  const before = new Map((old?.items ?? []).map((i) => [i.id, i]));
  const ids = new Set(next.items.map((i) => i.id));
  for (const gone of before.values()) if (!ids.has(gone.id) && (kind === 'IMPORT' ? gone.deliveredQty > 0 : gone.receivedQty > 0)) return `${at} ${gone.itemName}: received goods cannot be removed`;
  for (const it of next.items) {
    const was = before.get(it.id);
    const received = round(it.receivedQty - (was?.receivedQty ?? 0)), issued = round(it.deliveredQty - (was?.deliveredQty ?? 0));
    const mine = moves.filter((m) => m.itemId === it.id);
    const sum = (list: MovementLine[]) => round(list.reduce((s, m) => s + m.qty, 0));
    const ledgerIssued = -sum(mine.filter((m) => m.type === 'ISSUE')), ledgerReceived = sum(mine.filter((m) => m.type !== 'ISSUE'));
    if (!same(issued, ledgerIssued)) return `${at} ${it.itemName}: issued quantity does not match the ledger`;
    if (kind === 'CHANGE' && !same(received, ledgerReceived)) return `${at} ${it.itemName}: stock does not match the ledger`;
    if (issued > 0 && was?.qualityStatus === 'FAIL') return `${at} ${it.itemName}: failed goods cannot be issued`;
  }
  const lost = moves.find((m) => !ids.has(m.itemId!));
  return lost ? `${at} ${lost.itemName}: item not found` : null;
}

/** A gate pass and the issue lines of the ledger must say the same. */
export function checkGatePasses(passes: { no: string; lines: GatePassLine[] }[], moves: MovementLine[]): string | null {
  const key = (ref: string, itemId?: string) => `${ref}|${itemId}`;
  const total = new Map<string, number>();
  for (const m of moves) if (m.type === 'ISSUE') total.set(key(m.ref, m.itemId), (total.get(key(m.ref, m.itemId)) ?? 0) + m.qty);
  for (const p of passes) for (const l of p.lines) total.set(key(p.no, l.itemId), (total.get(key(p.no, l.itemId)) ?? 0) + l.qty);
  return [...total.values()].every((v) => same(v, 0)) ? null : 'The gate pass does not match the issued quantity';
}
