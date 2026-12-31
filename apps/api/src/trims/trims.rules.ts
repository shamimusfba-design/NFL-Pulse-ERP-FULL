/** Rules the server checks on every Trims Store save. The screens follow the same rules; the server does not rely on them. */
export const TRIMS_ROLES = ['TRIMS_STORE', 'TRIMS_HEAD'];
/** Who may open a closed job again. */
export const REOPEN_ROLES = ['TRIMS_HEAD'];
export const KINDS = ['CHANGE', 'IMPORT', 'RESTORE'] as const;
export type Kind = (typeof KINDS)[number];
export const MOVEMENT_TYPES = ['RECEIVE', 'ISSUE', 'DELIVERED', 'RETURN', 'LINE_RETURN', 'CANCEL', 'TRANSFER', 'COUNT', 'DAMAGE', 'LOAN', 'LOAN_RETURN', 'REVERSAL'] as const;
/** Lines that a REVERSAL can take back. */
export const REVERSIBLE = ['RECEIVE', 'LINE_RETURN', 'RETURN', 'TRANSFER'];

/** Ledger lines that change the issued quantity. The others change the received quantity. */
const ISSUE_SIDE = ['ISSUE', 'DELIVERED', 'LINE_RETURN', 'CANCEL'];
/** Lines that change neither: goods lent and borrowed. */
const LOAN_SIDE = ['LOAN', 'LOAN_RETURN'];
/** What a closed job may still see: its rest goes to other jobs, and lent goods come back or go back. */
const AFTER_CLOSING = ['TRANSFER', 'LOAN_RETURN'];

export interface ItemStock { id: string; itemName: string; receivedQty: number; deliveredQty: number; loanQty?: number; qualityStatus: string; failRemarks?: string | null }
export interface JobStock { id: string; jobNo: string; closed?: boolean; items: ItemStock[] }
export interface MovementLine { type: string; jobId?: string; itemId?: string; itemName: string; qty: number; day: string; ref: string; note?: string; reversesId?: string; /** type of the line that a REVERSAL takes back */ reversed?: string }
export interface GatePassRef { no: string; lines: { itemId: string; qty: number }[] }

export interface LoanLine { id: string; day: string; fromJobId: string; fromItemId: string; toJobId: string; toItemId: string; qty: number; returnedQty: number; settledDay?: string | null }

const round = (n: number) => Math.round(n * 1000) / 1000;
const same = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** Today in Dhaka (UTC+6, no daylight saving). */
export const factoryToday = (now = Date.now()) => new Date(now + 6 * 3600_000).toISOString().slice(0, 10);

export function checkMovement(m: MovementLine, today: string): string | null {
  if (!m.jobId || !m.itemId) return `${m.itemName}: the job or item is missing`;
  if (m.day > today) return 'Date cannot be in the future';
  if (m.type === 'RECEIVE' && !m.ref.trim()) return `${m.itemName}: the challan number is missing`;
  if ((m.type === 'REVERSAL') !== Boolean(m.reversesId)) return `${m.itemName}: the entry to cancel is missing`;
  if (m.type === 'REVERSAL' && !m.note?.trim()) return `${m.itemName}: a cancelled entry needs its reason`;
  const wrong = m.qty === 0 || (['RECEIVE', 'LINE_RETURN', 'CANCEL'].includes(m.type) && m.qty < 0) || (['ISSUE', 'RETURN', 'DAMAGE'].includes(m.type) && m.qty > 0);
  if (m.type === 'DAMAGE' && !m.note?.trim()) return `${m.itemName}: a damage needs its reason`;
  return wrong ? `${m.itemName}: wrong quantity` : null;
}

/** A reversal takes back exactly one line of the ledger, once. */
export function checkReversal(m: MovementLine, was: { type: string; jobId: string | null; itemId: string | null; qty: number } | undefined, again: boolean): string | null {
  if (!was || was.jobId !== m.jobId || was.itemId !== m.itemId || !REVERSIBLE.includes(was.type)) return `${m.itemName}: this entry cannot be cancelled`;
  if (again) return `${m.itemName}: this entry is already cancelled`;
  return same(was.qty, -m.qty) ? null : `${m.itemName}: the cancelled quantity is wrong`;
}

/**
 * Compares a job with what is saved. Stock may change only by the ledger lines sent with it, so the ledger always
 * explains the shelf. A workbook import may raise received quantities without a ledger line, never the issued ones.
 */
export function checkJob(kind: Kind, old: JobStock | null, next: JobStock, moves: MovementLine[], /** settled now, by item: + received for good, - given for good */ settled: Map<string, number> = new Map()): string | null {
  const at = `Job ${next.jobNo}`;
  if (new Set(next.items.map((i) => i.id)).size !== next.items.length) return `${at}: an item is listed twice`;
  for (const it of next.items) if (it.receivedQty < 0 || it.deliveredQty < 0 || round(it.deliveredQty - it.receivedQty - (it.loanQty ?? 0)) > 0) return `${at} ${it.itemName}: more issued than received`;
  if (kind === 'RESTORE') return null;
  if (old?.closed && next.closed && (moves.some((m) => !AFTER_CLOSING.includes(m.reversed ?? m.type)) || kind === 'IMPORT' && next.items.some((it) => !same(it.receivedQty, old.items.find((x) => x.id === it.id)?.receivedQty ?? 0)))) return `${at} is closed`;

  const before = new Map((old?.items ?? []).map((i) => [i.id, i]));
  const ids = new Set(next.items.map((i) => i.id));
  for (const gone of before.values()) if (!ids.has(gone.id) && (kind === 'IMPORT' ? gone.deliveredQty > 0 : gone.receivedQty > 0 || !!gone.loanQty)) return `${at} ${gone.itemName}: received goods cannot be removed`;
  for (const it of next.items) {
    const was = before.get(it.id);
    if (it.qualityStatus === 'FAIL' && !it.failRemarks?.trim() && (was?.qualityStatus !== 'FAIL' || was.failRemarks?.trim())) return `${at} ${it.itemName}: a fail needs its reason`;
    const received = round(it.receivedQty - (was?.receivedQty ?? 0)), issued = round(it.deliveredQty - (was?.deliveredQty ?? 0));
    const mine = moves.filter((m) => m.itemId === it.id);
    const sum = (list: MovementLine[]) => round(list.reduce((s, m) => s + m.qty, 0));
    const isIssue = (m: MovementLine) => ISSUE_SIDE.includes(m.reversed ?? m.type), isLoan = (m: MovementLine) => LOAN_SIDE.includes(m.type), isOut = (m: MovementLine) => m.type === 'TRANSFER' && m.qty < 0;
    // Goods given to another job leave the received quantity (surplus) or count as issued (left over from the line).
    const given = -sum(mine.filter(isOut)), issuedMore = round(issued + sum(mine.filter(isIssue)));
    if (issuedMore < -0.005 || round(issuedMore - given) > 0.005) return `${at} ${it.itemName}: issued quantity does not match the ledger`;
    const done = settled.get(it.id) ?? 0;
    if (!same(round((it.loanQty ?? 0) - (was?.loanQty ?? 0)), sum(mine.filter(isLoan)) - done)) return `${at} ${it.itemName}: the loan does not match the ledger`;
    if (kind === 'CHANGE' && !same(received, sum(mine.filter((m) => !isIssue(m) && !isOut(m) && !isLoan(m))) - (given - issuedMore) + done)) return `${at} ${it.itemName}: stock does not match the ledger`;
    if (mine.some((m) => m.type === 'ISSUE' || (m.type === 'LOAN' && m.qty < 0) || (m.type === 'DELIVERED' && m.qty < 0)) && was?.qualityStatus === 'FAIL') return `${at} ${it.itemName}: failed goods cannot be issued`;
  }
  const lost = moves.find((m) => !ids.has(m.itemId!));
  return lost ? `${at} ${lost.itemName}: item not found` : null;
}

/** A loan as it was and as it is sent: it is written once, and after that only returned or settled. */
export function checkLoan(old: LoanLine | null, l: LoanLine, closed: (jobId: string) => boolean): string | null {
  if (!old) return l.fromJobId === l.toJobId ? 'A loan goes to another job' : !same(l.returnedQty, 0) || l.settledDay ? 'A new loan is open' : closed(l.fromJobId) || closed(l.toJobId) ? 'A closed job neither lends nor borrows' : null;
  if (old.settledDay || same(old.returnedQty, old.qty)) return 'This loan is already finished';
  if ((['fromJobId', 'fromItemId', 'toJobId', 'toItemId', 'day'] as const).some((k) => old[k] !== l[k]) || !same(old.qty, l.qty)) return 'A loan cannot be changed';
  return l.returnedQty < old.returnedQty - 0.005 || l.returnedQty > l.qty + 0.005 ? 'More returned than borrowed' : null;
}
export const loanLeft = (l: LoanLine) => (l.settledDay ? 0 : round(l.qty - l.returnedQty));

/** The items of a job must hold exactly what the open loans say. */
export function checkLoanSums(job: JobStock, loans: LoanLine[]): string | null {
  const total = new Map<string, number>(), add = (id: string, qty: number) => total.set(id, round((total.get(id) ?? 0) + qty));
  for (const l of loans) { if (l.toJobId === job.id) add(l.toItemId, loanLeft(l)); if (l.fromJobId === job.id) add(l.fromItemId, -loanLeft(l)); }
  const wrong = job.items.find((it) => !same(it.loanQty ?? 0, total.get(it.id) ?? 0)), ids = new Set(job.items.map((it) => it.id));
  if (wrong) return `Job ${job.jobNo} ${wrong.itemName}: the stock does not match its loans`;
  return [...total].some(([id, qty]) => qty !== 0 && !ids.has(id)) ? `Job ${job.jobNo}: a borrowed item is missing` : null;
}

/** New gate passes must say the same as the issue lines of the ledger, and cancelled ones the same as the lines that undo them. */
export function checkGatePasses(passes: GatePassRef[], moves: MovementLine[], cancelled: GatePassRef[] = []): string | null {
  const agrees = (list: GatePassRef[], type: string, sign: 1 | -1) => {
    const total = new Map<string, number>();
    const add = (ref: string, itemId: string | undefined, qty: number) => { const key = `${ref}|${itemId}`; total.set(key, (total.get(key) ?? 0) + qty); };
    for (const m of moves) if (m.type === type) add(m.ref, m.itemId, m.qty);
    for (const p of list) for (const l of p.lines) add(p.no, l.itemId, sign * l.qty);
    return [...total.values()].every((v) => same(v, 0));
  };
  if (!agrees(passes, 'ISSUE', 1)) return 'The gate pass does not match the issued quantity';
  return agrees(cancelled, 'CANCEL', -1) ? null : 'The cancelled gate pass does not match the ledger';
}

/** A line of the merchandiser's trims list. requiredQty already holds the extra percentage. */
export interface ChecklistLine { id: string; name: string; spec: string | null; colour?: string | null; size?: string | null; supplier?: string | null; imported?: boolean; unit: string; perPc: number; wastePct: number; requiredQty: number; /** the garments the item goes on */ orderQty: number }
export interface StoreItem { id: string; itemName: string; baseName: string | null; colour: string | null; size: string | null; unit: string; category: string; receivedQty: number; rackNo: string; shelfNo: string; locationConfirmed: boolean; supplierName?: string; imported?: boolean; checklistLineId: string | null }

/** The store counts in these units. */
export function storeUnit(unit: string): string {
  const u = unit.trim().toUpperCase();
  if (u.startsWith('CONE')) return 'CONES';
  if (u === 'M' || u.startsWith('MTR') || u.startsWith('METER')) return 'METER';
  if (u.startsWith('YD') || u.startsWith('YARD')) return 'YARDS';
  return ['CM', 'GROSS', 'ROLL', 'KG'].includes(u) ? u : 'PCS';
}

const plain = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Puts the merchandiser's list on the items of the store job. An item the store entered under the same name becomes the
 * merchandiser's; stock and shelf stay. `alive` holds the list lines that still exist: an item of a removed line goes
 * too, unless goods have come in for it.
 */
export function mergeChecklist<T extends StoreItem>(items: T[], lines: ChecklistLine[], alive: Set<string>) {
  const linked = new Map(items.flatMap((it) => (it.checklistLineId && alive.has(it.checklistLineId) ? [[it.checklistLineId, it] as const] : [])));
  const free = items.filter((it) => !it.checklistLineId || !alive.has(it.checklistLineId));
  const taken = new Set<T>();
  const has = (name: string, v: string) => plain(name).includes(plain(v));
  const itemNameOf = (l: ChecklistLine) => {
    let name = l.name.trim();
    for (const v of [l.colour, l.spec]) if (v?.trim() && !has(name, v)) name += ` - ${v.trim()}`;
    return l.size?.trim() && !has(name, l.size) ? `${name} (${l.size.trim()})` : name;
  };
  const find = (name: string) => free.find((it) => !taken.has(it) && plain(it.itemName) === plain(name));
  const matched = new Map<string, T>();
  for (const l of lines) { const it = linked.get(l.id) ?? find(itemNameOf(l)); if (it) { taken.add(it); matched.set(l.id, it); } }
  for (const l of lines) if (!matched.has(l.id)) { const it = find(l.name); if (it) { taken.add(it); matched.set(l.id, it); } }
  const fromList = lines.map((l) => {
    const old = matched.get(l.id), itemName = itemNameOf(l), unit = storeUnit(l.unit);
    const sameGoods = old && (old.locationConfirmed || old.receivedQty > 0 || old.itemName === itemName);
    return {
      old,
      item: {
        id: old?.id ?? `C-${l.id}`, itemName, baseName: l.name.trim(), colour: l.colour?.trim() || null, size: l.size?.trim() || null, unit, category: old && plain(old.baseName ?? old.itemName) === plain(l.name) ? old.category : '',
        consumption: l.perPc, ...(l.supplier?.trim() && !old?.supplierName ? { supplierName: l.supplier.trim() } : {}), consumptionUnit: unit === 'CONES' ? 'cone/order' : 'pc/garment', consumptionSource: 'MERCHANDISER',
        requiredQty: l.perPc > 0 ? round((l.orderQty * l.perPc) / (unit === 'GROSS' ? 144 : 1)) : l.requiredQty, wastagePct: l.wastePct, totalOrderQty: l.requiredQty,
        perPiece: l.perPc > 0 && !['CONES', 'ROLL'].includes(unit) ? l.perPc : null, pieces: l.orderQty > 0 ? Math.round(l.orderQty) : null,
        imported: Boolean(l.imported || old?.imported), // the store may have marked it by hand
        rackNo: sameGoods ? old.rackNo : '', shelfNo: sameGoods ? old.shelfNo : '', checklistLineId: l.id,
      },
    };
  });
  const others = items.filter((it) => !taken.has(it)).flatMap((it) => {
    if (!it.checklistLineId || alive.has(it.checklistLineId)) return [it];
    return it.receivedQty > 0 ? [{ ...it, checklistLineId: null }] : [];
  });
  return { fromList, others };
}

/** Items received in full, for the figures merchandising and Job 360 show. */
export const inHouse = (it: { receivedQty: number; totalOrderQty: number }) => it.receivedQty > 0 && it.receivedQty >= it.totalOrderQty;
