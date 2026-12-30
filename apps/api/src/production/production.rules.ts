/**
 * Floor production rules (no database), so they can be unit-tested.
 *
 * Every balance is the sum of the ledger rows of one style + colour. An entry is accepted only if no balance goes below zero:
 * pieces cannot be sent, sewn, packed or shipped before the earlier step has produced them.
 */
export const PROCESSES = ['CUT', 'PRINT_SEND', 'PRINT_RECEIVE', 'EMB_SEND', 'EMB_RECEIVE', 'INPUT', 'SEW', 'FINISH', 'PACK', 'SHIP'] as const;
export type Process = (typeof PROCESSES)[number];

export const PROCESS_LABEL: Record<Process, string> = {
  CUT: 'Cutting', PRINT_SEND: 'Print send', PRINT_RECEIVE: 'Print receive', EMB_SEND: 'Embroidery send', EMB_RECEIVE: 'Embroidery receive',
  INPUT: 'Sewing input', SEW: 'Sewing output', FINISH: 'Finishing', PACK: 'Packing', SHIP: 'Shipment',
};

/** Roles that may write each process. ADMIN may write all. The entries make the present status of a job, so a section writes only its own:
 *  input is Cutting's, and what comes back from print or embroidery is that section's. Only the sending has two: Cutting hands over, and Printing or Embroidery sends to an outside house. */
export const PROCESS_ROLES: Record<Process, string[]> = {
  CUT: ['CUTTING'], INPUT: ['CUTTING'], PRINT_SEND: ['CUTTING', 'PRINTING'], PRINT_RECEIVE: ['PRINTING'],
  EMB_SEND: ['CUTTING', 'EMBROIDERY'], EMB_RECEIVE: ['EMBROIDERY'], SEW: ['SEWING'], FINISH: ['FINISHING'], PACK: ['FINISHING'], SHIP: ['SHIPMENT'],
};
/** Roles that may correct an entry: the section that made it. What an import or the administrator made belongs to the first section of the process. */
export const correctRoles = (process: Process, makerRoles: string[]) => { const own = PROCESS_ROLES[process].filter((r) => makerRoles.includes(r)); return own.length ? own : PROCESS_ROLES[process].slice(0, 1); };

export type Totals = Record<Process, { good: number; reject: number }>;
export type Needs = { print: boolean; emb: boolean };

export const emptyTotals = () => Object.fromEntries(PROCESSES.map((p) => [p, { good: 0, reject: 0 }])) as Totals;

export function addRow(t: Totals, row: { process: string; qty: number; rejectQty?: number | null }) {
  const cell = t[row.process as Process];
  if (cell) { cell.good += Number(row.qty || 0); cell.reject += Number(row.rejectQty || 0); }
  return t;
}

export function balances(t: Totals, needs: Needs = { print: false, emb: false }) {
  const out = (p: Process) => t[p].good + t[p].reject;
  const atPrint = t.PRINT_SEND.good - out('PRINT_RECEIVE');
  const atEmb = t.EMB_SEND.good - out('EMB_RECEIVE');
  // Cut panels in the cutting section: everything cut, minus what is outside, rejected outside, or already given to sewing.
  const inCutting = t.CUT.good - (t.PRINT_SEND.good - t.PRINT_RECEIVE.good) - (t.EMB_SEND.good - t.EMB_RECEIVE.good) - t.INPUT.good;
  // A style that needs print / embroidery is ready for input only for the pieces that came back good.
  let ready = inCutting;
  if (needs.print) ready = Math.min(ready, t.PRINT_RECEIVE.good - t.INPUT.good);
  if (needs.emb) ready = Math.min(ready, t.EMB_RECEIVE.good - t.INPUT.good);
  return {
    atPrint, atEmb, inCutting, readyForInput: ready,
    sewingWip: t.INPUT.good - out('SEW'),
    // Sewing output is what came good after ironing, quality check and poly. Good pieces of an old finishing entry are a part of it, only its rejects are gone.
    packingWip: t.SEW.good - t.FINISH.reject - out('PACK'),
    packedStock: t.PACK.good - t.SHIP.good,
  };
}
export type Balances = ReturnType<typeof balances>;

/** Balance that each process takes its pieces from, and how to say it when it is short. */
const SOURCE: Record<Process, { key: keyof Balances; text: string } | null> = {
  CUT: null,
  PRINT_SEND: { key: 'inCutting', text: 'in cutting' }, PRINT_RECEIVE: { key: 'atPrint', text: 'at the printer' },
  EMB_SEND: { key: 'inCutting', text: 'in cutting' }, EMB_RECEIVE: { key: 'atEmb', text: 'at embroidery' },
  INPUT: { key: 'readyForInput', text: 'ready for input' }, SEW: { key: 'sewingWip', text: 'on the sewing floor' },
  FINISH: { key: 'packingWip', text: 'sewn and waiting for packing' }, PACK: { key: 'packingWip', text: 'sewn and waiting for packing' },
  SHIP: { key: 'packedStock', text: 'packed' },
};
/** Pieces the user can still enter for a process; null = no limit in the ledger (cutting). */
export function available(p: Process, b: Balances) { const s = SOURCE[p]; return s ? Math.max(0, b[s.key]) : null; }

/** Steps where pieces are inspected on the way out, so a reject can be entered. */
const REJECTS: Process[] = ['PRINT_RECEIVE', 'EMB_RECEIVE', 'SEW', 'FINISH', 'PACK'];

/** Error text when the entry is not possible, or null. `before` = totals without the entry. */
export function checkEntry(before: Totals, needs: Needs, e: { process: Process; qty: number; rejectQty?: number }) {
  if (e.rejectQty && !REJECTS.includes(e.process)) return `${PROCESS_LABEL[e.process]}: rejects are entered at print receive, embroidery receive, sewing output or packing`;
  const src = SOURCE[e.process];
  if (!src) return null;
  const take = e.qty + (e.rejectQty || 0);
  const have = available(e.process, balances(before, needs))!;
  return take > have ? `${PROCESS_LABEL[e.process]}: only ${have.toLocaleString('en-US')} pcs ${src.text}, entry is ${take.toLocaleString('en-US')} pcs` : null;
}

// ---------- pieces outside, by supplier ----------
/** What a supplier holds of one job and colour: sent, minus good and rejected pieces that came back. Spelling and spaces of the name do not matter. */
export const partyKey = (v: string | null | undefined) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export type Holder = { party: string; qty: number };
export function holders(rows: { process: string; party: string | null; qty: number; rejectQty: number }[], kind: 'PRINT' | 'EMB') {
  const m = new Map<string, Holder>();
  for (const r of rows) {
    if (!r.process.startsWith(`${kind}_`)) continue;
    const k = partyKey(r.party), h = m.get(k) || { party: r.party || '', qty: 0 };
    h.qty += r.process.endsWith('SEND') ? r.qty : -(r.qty + r.rejectQty); m.set(k, h);
  }
  return m;
}
/** A supplier cannot return more than it holds. */
export function checkReceive(held: Map<string, Holder>, process: Process, party: string, take: number) {
  const have = Math.max(0, held.get(partyKey(party))?.qty || 0);
  if (take <= have) return null;
  const others = [...held.values()].filter((h) => h.qty > 0 && partyKey(h.party) !== partyKey(party)).map((h) => `${h.party} ${h.qty.toLocaleString('en-US')}`);
  return `${PROCESS_LABEL[process]}: ${party} has ${have.toLocaleString('en-US')} pcs, entry is ${take.toLocaleString('en-US')} pcs${others.length ? ` (at ${others.join(', ')})` : ''}`;
}

/** A reversal is refused when later steps have already used the pieces. */
export function checkReversal(before: Totals, needs: Needs, row: { process: Process; qty: number; rejectQty: number }) {
  const after = JSON.parse(JSON.stringify(before)) as Totals;
  const now = balances(before, needs);
  addRow(after, { process: row.process, qty: -row.qty, rejectQty: -row.rejectQty });
  const next = balances(after, needs);
  const short = (Object.keys(next) as Array<keyof Balances>).find((k) => next[k] < 0 && next[k] < now[k]);
  return short ? 'Later steps already used these pieces. Reverse the later entry first.' : null;
}

export const PROCESS_WITH_SIZES: Process[] = ['CUT', 'INPUT', 'PACK', 'SHIP'];

/** Percentages from summed rows: sum first, then divide. No checked pieces → null ("—"), never 0 or 100. */
export function dhu(rows: Array<{ checkedQty: number; totalDefects: number }>) {
  const checked = rows.reduce((s, r) => s + r.checkedQty, 0);
  return checked ? Math.round((rows.reduce((s, r) => s + r.totalDefects, 0) / checked) * 1000) / 10 : null;
}
/** OQL of the audits, by the factory's own formula: total defects × 100 ÷ sample size (OQL Goal 2026-2027: 5 in 125 = 4.0). */
export const oql = dhu;
export function defectivePct(rows: Array<{ checkedQty: number; defectiveQty: number }>) {
  const checked = rows.reduce((s, r) => s + r.checkedQty, 0);
  return checked ? Math.round((rows.reduce((s, r) => s + r.defectiveQty, 0) / checked) * 1000) / 10 : null;
}

export function needsOf(style: { printEmbType?: string | null; sourceMetadata?: any }): Needs {
  const type = String(style.printEmbType || '').toLowerCase();
  const sd = style.sourceMetadata?.sectionData || {};
  const both = type.includes('both');
  return {
    print: both || type.includes('print') || (!type && sd.printing?.applicable === true && Number(sd.printing?.requiredQty) > 0),
    emb: both || type.includes('emb') || (!type && sd.embroidery?.applicable === true && Number(sd.embroidery?.requiredQty) > 0),
  };
}

/** A real calendar date written YYYY-MM-DD; 2026-13-01 and 2026-02-30 are not. */
export const isDay = (s?: string): s is string => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(Date.parse(s!)) && new Date(s!).toISOString().slice(0, 10) === s;
