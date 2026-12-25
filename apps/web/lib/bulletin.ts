/** The factory's operation bulletin as a form: the same rows and the same formulas as its Excel file. */
import { isMachine, Operation, Rule, standardFor } from './ie';

export type Line = { id: string; operation: string; machineType: string; smv: string; manpower: string; code: string; note: string };
export type Head = { jobNo: string; styleNo: string; buyer: string; garment: string; itemGroup: string; subItem: string; fabric: string; orderQty: number | null; line: string; efficiency: string; changeover: string; preparedBy: string; date: string; hours: string; remarks: string };
export type Sheet = { table: Line[]; manual: Line[]; /** typed bundle time; empty: 0.04 a process */ bundle: string };

export const TYPES = ['O/L', 'SND', 'F/L', 'BTH', 'BTA', 'BTK', 'IR', 'QI', 'H/W'];
/** Machines that the summary always names, in the order of the form. */
const ALWAYS = ['SND', 'O/L', 'BTH', 'BTA', 'F/L', 'BTK'];
export const ITEMS = ['T-shirt', 'Polo', 'Tank top', 'Shirt', 'Sweatshirt', 'Hoodie / Jacket', 'Cardigan', 'Pant', 'Shorts', 'Legging', 'Skirt', 'Dress', 'Bodysuit', 'Sunsuit / Romper', 'Night suit', 'Set', 'Hat / Bib', 'Other'];
export const COMPANY = (line: string) => (/^ncl\b/i.test(line.trim()) ? 'Northern Clothing Limited' : 'Northern Fashion Limited');
/** An SMV of the data bank is cut by this much in a bulletin: the factory's files use SMV x 0.945. */
export const CUT = 5.5;

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; };
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const r4 = (v: number) => Math.round(v * 10000) / 10000;
const isBundle = (o: { operation: string; machineType?: string }) => /^\W*bundle/i.test(o.operation) && !o.machineType?.trim();
/** Hand work after sewing stands in the first table but takes no part in the pitch time. */
const isHand = (t: string) => /^h ?\/? ?w$/i.test(t.trim());
let seq = 0;
export const newLine = (l: Partial<Line> = {}): Line => ({ id: `l${++seq}`, operation: '', machineType: '', smv: '', manpower: '', code: '', note: '', ...l });
const toLine = (o: Operation) => newLine({ operation: o.operation, machineType: o.machineType === 'Manual' ? '' : o.machineType, smv: o.smv ? String(o.smv) : '', manpower: o.manpower ? String(o.manpower) : '', ...(!o.code && /^estimated/i.test(o.note || '') ? { code: 'Est', note: o.note!.replace(/^estimated,? ?/i, '') } : { code: (o.code || '').replace(/^H(?=\d)/, ''), note: o.note || '' }) });

export const autoBundle = (table: Line[]) => r3(table.filter((l) => l.operation.trim() && !isHand(l.machineType)).length * 0.04);
export function toSheet(operations: Operation[]): Sheet {
  const bundle = r3(operations.filter(isBundle).reduce((a, o) => a + o.smv, 0)), rest = operations.filter((o) => !isBundle(o)), table = rest.filter((o) => o.machineType !== 'Manual').map(toLine);
  return { table, manual: rest.filter((o) => o.machineType === 'Manual').map(toLine), bundle: bundle && Math.abs(bundle - autoBundle(table)) > 0.006 ? String(bundle) : '' };
}
export function toOperations(s: Sheet): Operation[] {
  const row = (l: Line, manual: boolean): Operation => ({ operation: l.operation.trim(), machineType: manual ? 'Manual' : l.machineType.trim(), smv: n(l.smv), manpower: n(l.manpower), code: /^est/i.test(l.code.trim()) ? undefined : l.code.trim() ? `${manual && /^\d/.test(l.code.trim()) ? 'H' : ''}${l.code.trim()}` : undefined, note: [/^est/i.test(l.code.trim()) && 'Estimated', l.note.trim()].filter(Boolean).join(', ') || undefined });
  const full = (l: Line) => l.operation.trim() && n(l.smv), table = s.table.filter(full), bundle = n(s.bundle) || autoBundle(s.table);
  return [...table.map((l) => row(l, false)), ...(table.length ? [{ operation: 'Bundle handling time', machineType: '', smv: bundle, manpower: 0 }] : []), ...s.manual.filter(full).map((l) => row(l, true))];
}

/** Every figure that the form works out by itself. */
export function figures(s: Sheet, efficiency: number, hours = 8) {
  const table = s.table.filter((l) => l.operation.trim()), manual = s.manual.filter((l) => l.operation.trim()), add = (l: Line[], k: 'smv' | 'manpower') => l.reduce((a, x) => a + n(x[k]), 0);
  const bundle = n(s.bundle) || autoBundle(s.table), sewing = table.filter((l) => !l.machineType.trim() || isMachine(l.machineType)), counted = table.filter((l) => !isHand(l.machineType)).length;
  // Pitch time: sewing minutes over the processes up to the quality check, as in the file.
  const pitch = counted ? add(sewing, 'smv') / counted : 0, over = (v: string) => (pitch && n(v) ? n(v) / pitch : null);
  const needed = new Map(table.filter((l) => !isHand(l.machineType) && !/^q ?i$/i.test(l.machineType.trim())).map((l) => [l.id, over(l.smv)])), hand = new Map(manual.map((l) => [l.id, over(l.smv)]));
  const all = (m: Map<string, number | null>) => [...m.values()].reduce((a: number, v) => a + (v || 0), 0), calculated = all(needed), required = all(hand);
  const types = new Map<string, number>(); for (const l of table) if (isMachine(l.machineType)) { const t = l.machineType.trim().toUpperCase(); types.set(t, (types.get(t) || 0) + n(l.manpower)); }
  const machines = [...types].map(([type, qty]) => ({ type, qty: Math.max(1, Math.ceil(qty)) })), machineQty = machines.reduce((a, m) => a + m.qty, 0), folders = table.filter((l) => /folde/i.test(l.note));
  const sizes = [...new Set(folders.flatMap((l) => l.note.match(/\d+(?:\.\d+)?(?= ?(?:mm|cm))/gi)?.map((x) => String(Number(x))) || []))];
  const tableSmv = r4(add(table, 'smv') + (table.length ? bundle : 0)), manualSmv = r4(add(manual, 'smv')), smv = r4(tableSmv + manualSmv), operators = add(table, 'manpower'), helpers = add(manual, 'manpower'), people = operators + helpers;
  const perHour = smv && people && efficiency ? (people * 60 * efficiency) / 100 / smv : 0, loss = (have: number, need: number) => (need && have ? have / need - 1 : null);
  // Line balance: what the operators of each process can pass on in an hour, against the hourly target.
  const flow = [...table, ...manual].filter((l) => n(l.smv) && n(l.manpower)).map((l) => ({ name: l.operation, pcs: Math.floor((n(l.manpower) * 60) / n(l.smv) + 1e-9), people: n(l.manpower), needed: Math.ceil((perHour * n(l.smv)) / 60 - 1e-9) })).sort((a, b) => a.pcs - b.pcs);
  const sewers = add(table.filter((l) => isMachine(l.machineType)), 'manpower');
  return {
    bundle, pitch, ucl: pitch / 0.85, lcl: 2 * pitch - pitch / 0.85, needed, hand, calculated, required, tableSmv, manualSmv, smv, operators, helpers, people, perHour: Math.round(perHour), dayTarget: Math.floor(Math.round(perHour) * hours), machines, machineQty,
    summary: [...ALWAYS.map((type) => ({ type, qty: machines.find((m) => m.type === type)?.qty || 0 })), ...machines.filter((m) => !ALWAYS.includes(m.type))], folders: { qty: folders.length, size: sizes.length ? `${sizes.join(', ')} MM` : '' },
    loss: { operator: loss(machineQty, calculated), helper: loss(helpers, required), total: loss(helpers + machineQty, required + calculated) },
    flow: { slowest: flow[0] || null, /** a gap under 5% is taken up by the pace of the line */ below: flow.filter((x) => x.pcs < perHour * 0.95) },
    /** how the ERP keeps the people: on machines, manual, and iron, inspection and packing */
    split: { operator: Math.round(sewers), helper: Math.round(helpers), finishing: Math.round(operators - sewers) },
    points: table.filter((l) => n(l.smv)).map((l) => ({ name: l.operation, smv: n(l.smv) })),
  };
}
export type Figures = ReturnType<typeof figures>;
export const pcsPerHour = (smv: unknown) => (n(smv) ? Math.round(60 / n(smv)) : null);
export const changeoverOf = (h: Head, smv: number, rules: Rule[]) => n(h.changeover) || standardFor(smv, rules) || null;

/** What still keeps the bulletin from being released. */
export function missing(h: Head, s: Sheet, f: Figures, model = false): string[] {
  const out: string[] = [], all = [...s.table, ...s.manual].filter((l) => l.operation.trim());
  if (!h.buyer.trim()) out.push('Buyer'); if (!h.jobNo.trim() && !model) out.push('Job'); if (!h.styleNo.trim()) out.push('Style');
  if (!s.table.some((l) => l.operation.trim())) out.push('Processes'); const bare = all.filter((l) => !n(l.smv)).length; if (bare) out.push(`SMV of ${bare} process${bare > 1 ? 'es' : ''}`);
  if (s.table.some((l) => l.operation.trim() && !l.machineType.trim())) out.push('Type of M/C'); if (!f.split.operator) out.push('Operators'); if (!n(h.efficiency)) out.push('Target efficiency');
  return out;
}

// ---------- start from an earlier bulletin ----------
export type LibraryRow = { id: string; jobNo: string; styleNo: string; variant: string; buyer: string; itemGroup: string; subItem: string; garment: string; title: string; /** a model bulletin of the CM chart, with the number of its garment there */ standard?: string | null; wear?: 'CHILD' | 'ADULT'; smv: number; manpower: number; processes: number; updatedByName: string | null; updatedAt: string };
export type LibraryFilter = { buyer: string; itemGroup: string; subItem: string; q: string };
export function findBulletins(rows: LibraryRow[], f: LibraryFilter) {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean), text = (r: LibraryRow) => `${r.jobNo} ${r.styleNo} ${r.variant} ${r.garment} ${r.title} ${r.itemGroup} ${r.subItem} ${r.buyer}`.toLowerCase();
  const pass = (r: LibraryRow, upTo: number) => (!f.buyer || r.buyer === f.buyer) && (upTo < 1 || !f.itemGroup || r.itemGroup === f.itemGroup) && (upTo < 2 || !f.subItem || r.subItem === f.subItem) && words.every((w) => text(r).includes(w));
  const count = (l: string[]) => [...l.filter(Boolean).reduce((m, v) => m.set(v, (m.get(v) || 0) + 1), new Map<string, number>())].sort((a, b) => a[0].localeCompare(b[0]));
  return { rows: rows.filter((r) => pass(r, 2)), buyers: count(rows.map((r) => r.buyer)), items: count(rows.filter((r) => pass(r, 0)).map((r) => r.itemGroup)), subItems: count(rows.filter((r) => pass(r, 1)).map((r) => r.subItem)) };
}
/** What a job asks for: its item and sub item come from the description of the order. */
export type Want = { itemGroup: string; subItem: string; buyer?: string; wear?: string; garment?: string; jobNo?: string; styleNo?: string };
const jobBase = (v?: string) => (v || '').replace(/\D.*$/, '');
const wordsOf = (v: string) => new Set(v.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !/^(with|and|the|for|w)$/.test(w)));
/** Bulletins of this item, the best first. `same`: the sub item is the same too. Then count the nearest sub item, men's or children's wear, the words of the description, a model bulletin, the buyer and the newest. The first lot of a repeat goes before the others; the job's own bulletin is left out. */
export function suitable(rows: LibraryRow[], w: Want): { row: LibraryRow; same: boolean }[] {
  if (!w.itemGroup) return [];
  const parts = wordsOf(w.subItem), words = wordsOf(w.garment || ''), share = (a: Set<string>, b: Set<string>) => (a.size ? [...a].filter((x) => b.has(x)).length / a.size : 0);
  const score = (r: LibraryRow) => (r.subItem === w.subItem ? 100 : share(parts, wordsOf(r.subItem)) * 40) + (w.wear && r.wear === w.wear ? 12 : 0) + share(words, wordsOf(`${r.garment} ${r.title}`)) * 8 + (typeof r.standard === 'string' ? 5 : 0) + (w.buyer && r.buyer === w.buyer ? 3 : 0) + (jobBase(w.jobNo) && jobBase(r.jobNo) === jobBase(w.jobNo) ? 30 : 0);
  return rows.filter((r) => r.itemGroup === w.itemGroup && !(w.jobNo && r.jobNo === w.jobNo && r.styleNo === w.styleNo)).map((row) => ({ row, same: row.subItem === w.subItem, at: score(row) })).sort((a, b) => b.at - a.at || b.row.updatedAt.localeCompare(a.row.updatedAt)).map(({ row, same }) => ({ row, same }));
}
/** The bulletin that the ERP proposes by itself: only when item and sub item are both the same. An item that the words do not tell is not proposed. */
export const suggestion = (rows: LibraryRow[], w: Want) => { const best = w.itemGroup !== 'Other' && suitable(rows, w)[0]; return best && best.same ? best.row : null; };
/** What changed against the bulletin that was copied: added, left out, other SMV. */
export function difference(before: Operation[], now: Operation[]) {
  const key = (o: Operation) => `${o.machineType === 'Manual' ? 'M' : 'T'}|${o.operation.trim().toLowerCase()}`, a = new Map(before.filter((o) => !isBundle(o)).map((o) => [key(o), o])), b = new Map(now.filter((o) => !isBundle(o)).map((o) => [key(o), o]));
  return { added: [...b].filter(([k]) => !a.has(k)).map(([, o]) => o.operation), removed: [...a].filter(([k]) => !b.has(k)).map(([, o]) => o.operation), changed: [...b].filter(([k, o]) => a.has(k) && Math.abs(a.get(k)!.smv - o.smv) > 0.0005).map(([, o]) => o.operation) };
}
