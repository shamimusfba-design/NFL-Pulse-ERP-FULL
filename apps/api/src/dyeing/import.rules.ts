import { canon } from '../stores/stores.rules';

/**
 * A new Finish Fabric Plan & Execution report over the lines that are there, pure rules.
 * Work orders, batches and entries point to a line by its id, so a line that is in both keeps its id.
 */
export type OldLine = { id: string; source: string; data: any };
export type Merge = { add: any[]; update: { id: string; data: any }[]; same: string[]; gone: string[] };
const t = (v: unknown) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
/** What the ERP knows about a line and the report does not. */
const OWN = ['ol', 'ship'];
const bare = (x: any) => { const y = { ...x }; for (const k of OWN) delete y[k]; return canon(y); };
/** From exact to loose: a line may get another slot, GSM or fabric name from one report to the next. */
const KEYS: ((x: any) => string)[] = [
  bare, // two lines may differ only in their quantities: the unchanged one keeps its own id
  (x) => [x.b, x.j, x.c || x.it, x.f, x.gsm, x.dia, x.m, x.sl, x.rt].map(t).join('|'), (x) => [x.b, x.j, x.c || x.it, x.f, x.gsm, x.dia, x.m, x.sl].map(t).join('|'),
  (x) => [x.b, x.j, x.c || x.it, x.f, x.gsm].map(t).join('|'), (x) => [x.b, x.j, x.c || x.it, x.f].map(t).join('|'),
];
export function mergeReport(old: OldLine[], rows: any[]): Merge {
  const months = new Set(rows.map((r) => String(r.m))), free = new Map(old.filter((o) => o.source === 'ORDER' || months.has(String(o.data.m))).map((o) => [o.id, o])), hit = new Map<number, OldLine>();
  for (const key of KEYS) {
    const by = new Map<string, OldLine[]>();
    for (const o of free.values()) by.set(key(o.data), [...(by.get(key(o.data)) || []), o]);
    rows.forEach((r, i) => { if (hit.has(i)) return; const o = by.get(key(r))?.shift(); if (o) { hit.set(i, o); free.delete(o.id); } });
  }
  const out: Merge = { add: [], update: [], same: [], gone: [...free.values()].filter((o) => o.source !== 'ORDER').map((o) => o.id) };
  rows.forEach((r, i) => {
    const o = hit.get(i); if (!o) { out.add.push(r); return; }
    const data = { ...r }; for (const k of OWN) if (o.data[k] !== undefined) data[k] = o.data[k];
    if (canon(data) === canon(o.data)) out.same.push(o.id); else out.update.push({ id: o.id, data });
  });
  return out;
}
/** Quantities up to the day of the report are in its figures; counting the entries as well would count them twice. */
export function splitEntries<T extends { d: string }>(ent: Record<string, T[]>, inReport: (lineId: string) => boolean, date: string) {
  const stay: Record<string, T[]> = {}, covered: Record<string, T[]> = {};
  for (const [id, l] of Object.entries(ent)) for (const e of l) { const to = inReport(id) && e.d <= date ? covered : stay; (to[id] ||= []).push(e); }
  return { stay, covered };
}
