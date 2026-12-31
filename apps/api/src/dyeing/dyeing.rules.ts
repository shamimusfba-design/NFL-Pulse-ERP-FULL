import { canon } from '../stores/stores.rules';
import { LIMIT } from '../settings/limits';
import { batchNo, gateOf, isLeft, Lot, lotsOf, madeOf, needOf, NO_BATCH, partsNeeded, partTotal, PARTS } from './lots';
/**
 * Dyeing & Finishing desk — pure rules (no database) so they can be unit-tested.
 *
 * The desk keeps its working records in slices (entries, work orders, lab dips, tests, machine board …).
 * The browser sends only the slices that changed; checkSlice() compares old and new data and refuses changes the
 * user's role may not make, deliveries that have not passed the quality gates, and batches that break the machine rules.
 *
 * Agreed process (owner, 28–29 Oct 2026):
 *  - Fabric order sheet approved → colour lines wait for a dyeing plan (in-house NFL or subcontract).
 *  - In-house lines go to machine loading. A batch may be loaded only when the colour's lab dip / shade is approved
 *    (approved at SMS stage in merchandising, or by the dyeing lab).
 *  - Delivery to the finished fabric store needs the testing lab pass AND the final inspection pass of that batch,
 *    or a conditional release written by the merchandiser / management.
 */

export const MACHINES: Array<{ id: string; cap: number; brand: string }> = [
  ['MC-01', 45, 'FONGS'], ['MC-02', 50, 'DILMENLER'], ['MC-03', 175, 'DILMENLER'], ['MC-04', 525, 'DILMENLER'], ['MC-05', 700, 'DILMENLER'],
  ['MC-06', 1050, 'DILMENLER'], ['MC-07', 1400, 'DILMENLER'], ['MC-08', 1200, 'DILMENLER'], ['MC-09', 75, 'THIES'], ['MC-10', 450, 'DILMENLER'],
  ['MC-11', 150, 'DILMENLER'], ['SM-01', 10, 'DILMENLER'], ['SM-02', 15, 'DILMENLER'], ['SM-03', 15, 'DILMENLER'], ['SM-04', 15, 'DILMENLER'],
  ['SM-05', 25, 'DILMENLER'], ['SM-06', 25, 'DILMENLER'], ['SM-07', 25, 'DILMENLER'], ['SM-08', 50, 'DILMENLER'], ['SM-09', 50, 'DILMENLER'],
].map(([id, cap, brand]) => ({ id: String(id), cap: Number(cap), brand: String(brand) })); // source: DYEING PROFILE.xlsx

/** Desk roles shown in the page ("Logged in as") and the ERP role codes that hold them. */
export const UI_ROLES: Record<string, string[]> = {
  'Dyeing Planner': ['DYEING_PLANNER'],
  'Greige Store': ['GREIGE_STORE'],
  'Dyeing Production': ['DYEING'],
  'Planning & Control': ['PLANNING'],
  'Dyeing Lab': ['DYEING_LAB'],
  'Testing Lab': ['LAB'],
  'Finishing QC': ['FABRIC_FINISHING'],
  Merchandiser: ['MERCH_SAMPLE', 'MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'],
  Management: ['MANAGEMENT'],
};
export function uiRolesOf(codes: string[]): string[] {
  if (codes.includes('ADMIN')) return Object.keys(UI_ROLES);
  return Object.entries(UI_ROLES).filter(([, c]) => c.some((x) => codes.includes(x))).map(([k]) => k);
}

export const SLICES = ['ent', 'hold', 'plan', 'edit', 'wos', 'woSeq', 'rowWo', 'labdip', 'tests', 'fqc', 'cond', 'rft', 'batches', 'bcSeq', 'shadeOv', 'set', 'mc', 'rev', 'rep'] as const;
export type Slice = (typeof SLICES)[number];
export const EMPTY: Record<Slice, unknown> = { ent: {}, hold: {}, plan: {}, edit: {}, wos: [], woSeq: 0, rowWo: {}, labdip: {}, tests: {}, fqc: {}, cond: {}, rft: [], batches: [], bcSeq: 0, shadeOv: {}, set: {}, mc: [], rev: {}, rep: {} };

/** Who may change each slice. Entries, work orders and the board have finer checks below. */
const SLICE_ROLES: Record<Slice, string[]> = {
  ent: [], wos: [], batches: ['Dyeing Planner'], bcSeq: ['Dyeing Planner'],
  hold: ['Dyeing Planner', 'Dyeing Production', 'Finishing QC', 'Testing Lab'],
  plan: ['Dyeing Planner'], edit: ['Dyeing Planner'], woSeq: ['Dyeing Planner'], rowWo: ['Dyeing Planner'], shadeOv: ['Dyeing Planner'], set: ['Dyeing Planner'],
  mc: ['Dyeing Planner', 'Management'], rev: ['the server'], rep: ['the server'], // reversed entries and the last report: written by desk.controller.ts only
  labdip: ['Dyeing Lab', 'Merchandiser'], tests: ['Testing Lab'], fqc: ['Finishing QC'], cond: ['Merchandiser', 'Management'], rft: ['Dyeing Lab', 'Testing Lab'],
};

export const ENTRY_TYPES: Record<string, string> = {
  grcv: 'Greige Store', giss: 'Greige Store', gsub: 'Greige Store', gheat: 'Greige Store', rheat: 'Greige Store',
  dye: 'Dyeing Production', drcv: 'Dyeing Production', psend: 'Dyeing Production', prcv: 'Dyeing Production', offer: 'Dyeing Production', dlv: 'Dyeing Production',
};
const LABDIP = ['Not recorded', 'Submitted', 'Approved', 'Rejected'];
const RESULTS = ['Pass', 'Fail', 'Retest', 'Hold'];
const PROCS = ['heat', 'aop', 'peach', 'brush', 'shear', 'singe', 'fin'];

export type Ctx = {
  ui: string[];                                  // desk roles of the user
  lineKey: (lineId: string) => string | null;    // job|colour for a line id, null when the line does not exist
  state: Record<string, any>;                    // full state AFTER this save (for gates)
  sms: Record<string, string>;                   // lab dips approved in merchandising (job|colour → Approved)
  line?: (lineId: string) => any;                // report line with the corrections of the planner
  today?: string;                                // factory day; entries after it are refused
};

const has = (c: Ctx, roles: string[]) => roles.some((r) => c.ui.includes(r));
const same = (a: unknown, b: unknown) => canon(a) === canon(b); // key order free: PostgreSQL JSONB does not keep key order
const isDay = (d: unknown) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
const n0 = (v: unknown) => Number(v) || 0;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
const changedKeys = (o: any, n: any) => [...new Set([...Object.keys(o || {}), ...Object.keys(n || {})])].filter((k) => !same(o?.[k], n?.[k]));

export function labdipApproved(key: string, state: Record<string, any>, sms: Record<string, string>) {
  return state.labdip?.[key]?.st === 'Approved' || (!state.labdip?.[key]?.st && sms[key] === 'Approved');
}
// ---------- quantities of one line ----------
export type Entry = { id?: string; t: string; d: string; q: number; f?: string; k?: string; b?: string; bid?: string; ch?: string; by?: string; nm?: string; at?: string; ref?: string; body?: number; lrib?: number; sj?: number };
export type Figures = { required: number; greige: number; sub: number; back: number; dyed: number; offered: number; delivered: number; process: Record<string, { sent: number; back: number }> };
/** Report line + entries. The report gives the opening figures; the entries of the ERP come on top. */
export function figuresOf(line: any, entries: Entry[] = []): Figures {
  const inHouse = line.df === 'NFL', f: Figures = { required: n0(line.rb) + n0(line.rl) + n0(line.rs) || n0(line.rt), greige: n0(line.gb) + n0(line.gl) + n0(line.gs), sub: n0(line.sq), back: inHouse ? 0 : n0(line.dt), dyed: n0(line.dt), offered: 0, delivered: n0(line.vt), process: {} };
  for (const k of PROCS) if (Array.isArray(line[k])) f.process[k] = { sent: n0(line[k][3]), back: n0(line[k][6]) };
  for (const e of entries) {
    const q = n0(e.q), p = e.k ? (f.process[e.k] ||= { sent: 0, back: 0 }) : null;
    if (e.t === 'grcv') f.greige += q; else if (e.t === 'gsub') f.sub += q; else if (e.t === 'dye') f.dyed += q; else if (e.t === 'drcv') { f.dyed += q; f.back += q; }
    else if (e.t === 'offer') f.offered += q; else if (e.t === 'dlv') { f.delivered += q; f.offered = Math.max(0, f.offered - q); } else if (e.t === 'psend' && p) p.sent += q; else if (e.t === 'prcv' && p) p.back += q;
  }
  return f;
}
const kgText = (v: number) => `${Math.round(Math.max(0, v)).toLocaleString('en-US')} kg`;
/** Most that may be dyed for a line: half as much again as the order needs, or the greige it has when that is more. */
export const dyeLimit = (f: Figures) => Math.max((f.required * LIMIT.dyeMost) / 100, f.greige * 1.05) + 5;
/** A quantity that cannot be right. Weights change in the process, so there is a margin. */
export function checkQuantity(f: Figures, e: Entry): string | null {
  const q = n0(e.q);
  if ((e.t === 'dye' || e.t === 'drcv') && f.required && f.dyed + q > dyeLimit(f)) return `${kgText(f.dyed)} of ${kgText(f.required)} is dyed; ${kgText(q)} more is too much`;
  if (e.t === 'drcv' && f.back + q > f.sub * 1.1 + 5) return f.sub > 0 ? `Only ${kgText(f.sub - f.back)} is still at the factory` : 'No greige was sent to a subcontract factory';
  if (e.t === 'offer' && f.delivered + f.offered + q > f.dyed * 1.1 + 5) return `Only ${kgText(f.dyed - f.delivered - f.offered)} is dyed and not offered yet`;
  if (e.t === 'dlv' && f.delivered + q > f.dyed * 1.1 + 5) return `Only ${kgText(f.dyed - f.delivered)} is dyed and not delivered yet`;
  const p = f.process[e.k || ''] || { sent: 0, back: 0 };
  if (e.t === 'psend' && p.sent + q > f.dyed * 1.1 + 5) return `Only ${kgText(f.dyed - p.sent)} is dyed and not sent to this process yet`;
  if (e.t === 'prcv' && p.back + q > p.sent * 1.1 + 5) return p.sent > 0 ? `Only ${kgText(p.sent - p.back)} is still at the process` : 'Nothing was sent to this process';
  return null;
}
/** Machines of the board: the list kept by the planner, or the factory's profile until there is one. */
export const machinesOf = (state: Record<string, any>): { id: string; cap: number; brand: string; off?: boolean }[] => (state.mc?.length ? state.mc : MACHINES);
/** The day of the figures: the report, or the last entry when that is newer. */
export function asOfDay(report: string, ent: Record<string, Entry[]>, today: string) {
  let last = report;
  for (const l of Object.values(ent || {})) for (const e of l) if (e.d > last && e.d <= today) last = e.d;
  return last;
}

/** The batch that an offer or a delivery is for. When only one is there nobody has to choose it. */
export function pickLot(lots: Lot[], e: { t: string; b?: string }): { lot?: Lot; error?: string } {
  const name = (l: Lot) => l.b || 'no batch no.', open = lots.filter(isLeft);
  if (e.b) { const b = batchNo(e.b), lot = lots.find((l) => l.b === b); return lot ? { lot } : { error: `Batch ${b || 'without no.'} is not dyed for this colour` }; }
  if (lots.length < 2 || open.length === 1) return { lot: open[0] || lots[0] };
  return { error: `Choose the batch: ${(open.length ? open : lots).map(name).join(', ')}` };
}
/** Adds the batch to an offer or a delivery that did not name it. */
export const withLot = <E extends Entry>(e: E, lot?: Lot): E => (lot && (e.t === 'offer' || e.t === 'dlv') ? { ...e, b: lot.b || NO_BATCH } : e);

/** `before` are the entries of the line up to this one. */
export function checkEntry(e: any, lineId: string, c: Ctx, errs: string[], before: Entry[] = []) {
  const who = ENTRY_TYPES[e?.t];
  if (!who) return void errs.push(`Unknown entry type "${e?.t}"`);
  if (!has(c, [who, 'Dyeing Planner'])) return void errs.push(`${who} makes "${e.t}" entries`);
  if (!(num(e.q) > 0)) errs.push('Entry qty must be more than 0');
  if (!isDay(e.d)) errs.push('Entry date must be YYYY-MM-DD'); else if (c.today && e.d > c.today) errs.push('The date is in the future');
  if ((e.t === 'psend' || e.t === 'prcv') && !PROCS.includes(e.k)) errs.push('Choose the process');
  if ((e.t === 'gsub' || e.t === 'gheat' || e.t === 'psend') && !String(e.f || '').trim()) errs.push('Enter the factory');
  if (PARTS.some((p) => n0(e[p.id]) < 0) || (partTotal(e) && Math.abs(partTotal(e) - n0(e.q)) > 0.05)) errs.push('Body, rib and single jersey must add up to the quantity');
  if (e.t !== 'dlv' && e.t !== 'offer') return;
  const line = c.line?.(lineId) || {}, { lot, error } = pickLot(lotsOf(line, before, c.state.rev?.[lineId]), e), q = n0(e.q);
  if (error) return void errs.push(error);
  if (lot && c.line) {
    const at = lot.b ? ` of batch ${lot.b}` : '';
    if (e.t === 'offer' && lot.delivered + lot.offered + q > lot.dyed * 1.1 + 5) errs.push(`Only ${kgText(lot.dyed - lot.delivered - lot.offered)}${at} is dyed and not offered yet`);
    if (e.t === 'dlv' && lot.delivered + q > lot.dyed * 1.1 + 5) errs.push(`Only ${kgText(lot.dyed - lot.delivered)}${at} is dyed and not delivered yet`);
  }
  if (e.t === 'dlv') {
    const key = c.lineKey(lineId);
    if (key && !gateOf(key, lot || { b: '', d: '' }, c.state).ok) errs.push(`Delivery for ${key.replace('|', ' · ')}${lot?.b ? ` · ${lot.b}` : ''} needs testing lab pass and final inspection pass, or a conditional release`);
    if (c.line && partTotal(e) && partsNeeded(needOf(line)).length > 1) {
      const dyed = madeOf(line, before, 'd'), gone = madeOf(line, before, 'v');
      for (const p of PARTS) if (n0(e[p.id]) && gone[p.id] + n0(e[p.id]) > (dyed[p.id] + dyed.loose) * 1.1 + 5) errs.push(`Only ${kgText(dyed[p.id] + dyed.loose - gone[p.id])} ${p.name.toLowerCase()} is dyed and not delivered yet`);
    }
  }
}

/** The day decides which fabric a result covers. */
const checkDay = (r: any, c: Ctx, errs: string[]) => { if (!isDay(r.d)) errs.push('The result needs its date'); else if (c.today && r.d > c.today) errs.push('The date is in the future'); };
export function checkSlice(slice: Slice, oldData: any, newData: any, c: Ctx): string[] {
  const errs: string[] = [];
  if (!(SLICES as readonly string[]).includes(slice)) return [`Unknown slice ${slice}`];
  if (same(oldData, newData)) return errs;
  const need = SLICE_ROLES[slice];
  if (need.length && !has(c, need)) return [`${slice === 'cond' ? 'Conditional release' : slice} can be changed by ${need.join(' or ')} only`];

  if (slice === 'ent') {
    for (const id of changedKeys(oldData, newData)) {
      if (c.lineKey(id) == null) { errs.push(`Line ${id} does not exist`); continue; }
      const o: any[] = oldData?.[id] || [], n: any[] = newData?.[id] || [];
      if (o.some((e, i) => !same(e, n[i]))) { errs.push('A saved entry cannot be changed or removed; reverse it with a reason'); continue; }
      const line = c.line?.(id);
      n.slice(o.length).forEach((e, i) => { checkEntry(e, id, c, errs, n.slice(0, o.length + i)); const wrong = line && checkQuantity(figuresOf(line, n.slice(0, o.length + i)), e); if (wrong) errs.push(wrong); });
    }
  } else if (slice === 'wos') {
    const o = new Map<string, any>((oldData || []).map((w: any) => [w.no, w])), n = new Map<string, any>((newData || []).map((w: any) => [w.no, w]));
    for (const [no, w] of n) {
      const was = o.get(no);
      if (!was) {
        if (!has(c, ['Dyeing Planner'])) errs.push('Dyeing Planner creates work orders');
        if (!['In-house', 'Subcontract'].includes(w.route)) errs.push(`${no}: route must be In-house or Subcontract`);
        if (w.route === 'In-house' && w.fac !== 'NFL') errs.push(`${no}: in-house work order factory must be NFL`);
        if (w.route === 'Subcontract' && (!w.fac || w.fac === 'NFL')) errs.push(`${no}: choose the subcontract factory`);
        if (w.st === 'Approved' && !has(c, ['Planning & Control', 'Dyeing Planner'])) errs.push(`${no}: approval is by Planning & Control`);
      } else if (!same(was, w)) {
        if (was.st !== 'Approved' && was.st !== 'Cancelled' && w.st === 'Approved') { if (!has(c, ['Planning & Control', 'Dyeing Planner'])) errs.push(`${no}: approval is by Planning & Control`); }
        else if (w.st === 'Cancelled') { if (was.st === 'Cancelled') errs.push(`${no} is cancelled already`); else if (!has(c, was.st === 'Approved' ? ['Planning & Control'] : ['Dyeing Planner', 'Planning & Control'])) errs.push(`${no}: only ${was.st === 'Approved' ? '' : 'the Dyeing Planner or '}Planning & Control cancels`); else if (was.st === 'Approved' && (was.rows || []).some((id: string) => c.state.ent?.[id]?.length || (c.state.batches || []).some((b: any) => b.parts?.some((p: any) => p.i === id)))) errs.push(`Work on ${no} has started. Cancel its batches and entries first`); else if (!String(w.why || '').trim()) errs.push(`Write why ${no} is cancelled`); }
        else if (was.st === 'Cancelled') errs.push(`${no} is cancelled`);
        else if (was.st === 'Approved' && !same({ ...was, st: 0 }, { ...w, st: 0 })) errs.push(`${no} is approved and cannot be changed`);
        else if (!has(c, ['Dyeing Planner'])) errs.push(`${no}: only the Dyeing Planner edits work orders`);
      }
    }
    for (const no of o.keys()) if (!n.has(no)) errs.push(`${no} cannot be removed; cancel it with a reason`);
  } else if (slice === 'labdip') {
    for (const k of changedKeys(oldData, newData)) if (newData?.[k]?.st !== undefined && !LABDIP.includes(newData[k].st)) errs.push(`Lab dip status "${newData[k].st}" is not allowed`); else if ([newData?.[k]?.pt, newData?.[k]?.ld, newData?.[k]?.op].some((x) => String(x ?? '').length > 60)) errs.push('Pantone, lab dip no. and shade are 60 letters at most');
  } else if (slice === 'tests' || slice === 'fqc') {
    for (const k of changedKeys(oldData, newData)) {
      const t = newData?.[k];
      if (!t) continue;
      if (!RESULTS.includes(t.res)) errs.push(`Result "${t.res}" is not allowed`);
      checkDay(t, c, errs);
      if (Object.values((t.v || {}) as Record<string, any>).some((v) => [v?.got, v?.need].some((x) => String(x ?? '').length > 60))) errs.push('A test value is 60 letters at most');
      if (t.res !== 'Pass' && !String(t.find || '').trim()) errs.push('Write the findings for a fail, hold or retest');
    }
  } else if (slice === 'cond') {
    for (const k of changedKeys(oldData, newData)) if (newData?.[k]) { checkDay(newData[k], c, errs); if (!String(newData[k].n || '').trim()) errs.push('Write the reason for the conditional release'); }
  } else if (slice === 'rft') {
    const o: any[] = oldData || [], n: any[] = newData || [];
    if (n.length < o.length || o.some((x, i) => !same(x, n[i]))) errs.push('Bulk shade checks can only be added, not changed');
    for (const x of n.slice(o.length)) { if (!['RFT', 'NRFT'].includes(x?.res)) errs.push('Result must be RFT or NRFT'); if (x?.res === 'NRFT' && !x.rs) errs.push('Pick the NRFT reason'); }
  } else if (slice === 'batches') {
    const maxl = num(c.state.set?.maxl) > 0 ? num(c.state.set?.maxl) : 85;
    const oldById = new Map<string, any>((oldData || []).map((b: any) => [b.id, b]));
    const cards = new Set<string>(), machines = machinesOf(c.state), load = new Map<string, number>(), touched = new Set<string>();
    for (const b of newData || []) {
      const m = machines.find((x) => x.id === b.m), before = oldById.get(b.id);
      if (m?.off && (!before || before.m !== b.m || before.d !== b.d)) errs.push(`${b.m} is out of use`);
      if ((before?.dn || '') !== (b.dn || '')) errs.push('A batch is marked dyed on the batch itself');
      for (const p of b.parts || []) { if (!(num(p.kg) > 0)) errs.push('Every job in a batch needs a quantity'); load.set(p.i, (load.get(p.i) || 0) + n0(p.kg)); if (!before || !same(before.parts, b.parts)) touched.add(p.i); }
      if (!m) { errs.push(`Machine ${b.m} does not exist`); continue; }
      const kg = (b.parts || []).reduce((a: number, p: any) => a + (num(p.kg) || 0), 0);
      if (kg > m.cap * maxl / 100 + 0.5) errs.push(`${b.m}: ${Math.round(kg)} kg is over the safe load (${maxl}% of ${m.cap} kg)`);
      if (!isDay(b.d)) errs.push('Batch date must be YYYY-MM-DD');
      for (const p of b.parts || []) {
        const key = c.lineKey(p.i);
        if (key == null) { errs.push(`Batch on ${b.m}: line ${p.i} does not exist`); continue; }
        const was = oldById.get(b.id);
        const unchanged = was && same(was.parts, b.parts);
        if (!unchanged && !labdipApproved(key, c.state, c.sms)) errs.push(`${key.replace('|', ' · ')}: lab dip / shade not approved, cannot load`);
      }
      if (b.card) { if (cards.has(b.card)) errs.push(`Batch card ${b.card} is used twice`); cards.add(b.card); }
    }
    for (const i of touched) { const line = c.line?.(i), f = line && figuresOf(line); if (f?.required && load.get(i)! > dyeLimit(f)) errs.push(`${(c.lineKey(i) || '').replace('|', ' · ')}: ${kgText(load.get(i)!)} in batches is more than the order needs (${kgText(f.required)})`); }
    for (const was of oldData || []) {
      if (!was.conf) continue;
      const now = (newData || []).find((b: any) => b.id === was.id);
      if (!now || now.card !== was.card || now.m !== was.m || now.d !== was.d || !same(now.parts, was.parts)) errs.push(`Batch card ${was.card} is already issued and cannot be changed`);
    }
  } else if (slice === 'mc') {
    const seen = new Set<string>(), list: any[] = Array.isArray(newData) ? newData : [];
    if (!list.some((m) => !m.off)) errs.push('Keep at least one machine');
    for (const m of list) { const id = String(m.id || '').trim(); if (!id) errs.push('Every machine needs a number'); else if (seen.has(id)) errs.push(`${id} is there twice`); seen.add(id); if (!(num(m.cap) > 0)) errs.push(`${id}: enter the capacity in kg`); }
    for (const id of new Set((c.state.batches || []).map((b: any) => b.m as string))) if (!seen.has(id as string)) errs.push(`${id} has batches; mark it out of use`);
  } else if (slice === 'set') {
    const v = newData || {}; for (const [k, lo, hi, name] of [['maxl', 30, 100, 'Safe load'], ['cyc', 1, 6, 'Batches a day'], ['minf', 0, 100, 'Lowest load'], ['days', 1, 30, 'Days to plan'], ['win', 0, 60, 'T&A days together']] as [string, number, number, string][]) if (v[k] !== undefined && !(num(v[k]) >= lo && num(v[k]) <= hi)) errs.push(`${name} must be ${lo} to ${hi}`);
  } else if (slice === 'woSeq' || slice === 'bcSeq') {
    if (!(num(newData) >= num(oldData ?? 0))) errs.push(`${slice} cannot go back`);
  }
  return [...new Set(errs)];
}
