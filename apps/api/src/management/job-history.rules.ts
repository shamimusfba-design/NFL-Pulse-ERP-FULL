/** Job 360: the T&A against what happened, and every day of a job, pure rules. */
import { type Actuals, doneShare, type StepQty } from '../planning-records/actuals.rules';

type Step = { label: string; start?: string; end: string; on?: string };
/** Step of the T&A, its date fields, and the switch that turns it on. */
const STEPS: Record<string, Step> = {
  yarn: { label: 'Yarn in-house', end: 'yarnInhouseDate' }, yarnDyeing: { label: 'Yarn dyeing', start: 'yarnDyeingStart', end: 'yarnDyeingEnd', on: 'yarnDyeing' },
  knitting: { label: 'Knitting', start: 'knittingStart', end: 'knittingEnd', on: 'knitting' }, dyeing: { label: 'Dyeing', start: 'dyeingFinishingStart', end: 'dyeingFinishingEnd', on: 'dyeing' }, aop: { label: 'AOP / brush', start: 'aopStart', end: 'aopEnd', on: 'aop' },
  trims: { label: 'Trims in house', end: 'trimsInhouseDate' }, file: { label: 'File handover', end: 'fileHandoverDate' }, testCutting: { label: 'Size set', end: 'testCuttingDate' }, pp: { label: 'PP meeting', end: 'ppMeetingDate' },
  cutting: { label: 'Cutting', start: 'cuttingStart', end: 'cuttingEnd' }, printing: { label: 'Printing', start: 'printingStart', end: 'printingEnd', on: 'printing' }, stone: { label: 'Stone attach', start: 'stoneStart', end: 'stoneEnd' }, embroidery: { label: 'Embroidery', start: 'embroideryStart', end: 'embroideryEnd', on: 'embroidery' },
  sewing: { label: 'Sewing', start: 'sewingStartDate', end: 'sewingEnd' }, garmentWash: { label: 'Garment wash', start: 'garmentWashStart', end: 'garmentWashEnd', on: 'wash' }, finishing: { label: 'Finishing', start: 'finishingStart', end: 'finishingEnd' },
  preFinal: { label: 'Pre-final inspection', end: 'preFinalInspection' }, final: { label: 'Final inspection', end: 'finalInspection' }, exFactory: { label: 'Ex-factory', end: 'exFactoryDate' },
};
export type TaRow = { key: string; label: string; start: string | null; end: string | null; first: string | null; actualStart: string | null; actualEnd: string | null; done: boolean; /** finished part in %, null where no section counts it */ pct: number | null; late: number; reason: string | null; outside: string | null; /** ordered and finished up to today, where a section counts it */ qty: StepQty | null; /** what the section or its report says in its own words */ note: string | null };
const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const between = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400_000);

/** What the knitting and dyeing sheets of a job say: finished part in %, first and last day. */
export type FabricShare = { pct: number | null; start: string | null; end: string | null; qty?: StepQty };
/** Every step with a date or an entry: the plan, the first plan when it was moved, what happened, and the days late. A date typed in the T&A wins over the entries. */
export function taRows(planning: Record<string, any> | null | undefined, actuals: Actuals, today: string, shares: Record<string, number> = {}, fabric: Partial<Record<string, FabricShare>> = {}, pieces: Record<string, StepQty> = {}, notes: Record<string, string | null | undefined> = {}): TaRow[] {
  const p = planning || {};
  return Object.entries(STEPS).flatMap(([key, s]) => {
    const start = s.start ? day(p[s.start]) : null, end = day(p[s.end]), f = fabric[key], share = f?.pct ?? shares[key] ?? null, over = !!actuals[key]?.done || (!!f && (f.pct ?? 0) >= doneShare() * 100), a = { start: f?.start || undefined, finish: (over && f?.end) || undefined, ...actuals[key], done: over }, track = p.activityTracking?.[key] || {};
    if (s.on && p.applicableProcesses?.[s.on] === false) return [];
    if (!start && !end && !a.start && !a.finish) return [];
    const typed = day(track.actualFinish) || day(p.actualDates?.[s.end]), actualEnd = typed || a.finish || null, done = !!actualEnd || a.done, was = day(p.baselinePlan?.[s.end]), out = p.outsideProcesses?.[key];
    // A step that is done without a known day has no delay to show.
    const late = !end ? 0 : actualEnd ? between(end, actualEnd) : !done && end < today ? between(end, today) : 0;
    return [{ key, label: s.label, start, end, first: was && was !== end ? was : null, actualStart: day(track.actualStart) || a.start || null, actualEnd, done, pct: done ? 100 : share === null ? null : Math.min(99, share), late, reason: track.delayReason || null, outside: out?.outside ? out.vendor || 'Outside' : null, qty: f?.qty ?? pieces[key] ?? null, note: notes[key] || null }];
  });
}

/** Trims of a job: the store's own count, else what the trims list of the reports says ("ok", "Care label due."). */
export function trimsNote(store: { items: number; inHouse: number } | null, report: unknown): { done: boolean; text: string | null } {
  if (store?.items) return { done: store.inHouse >= store.items, text: store.inHouse >= store.items ? null : `${store.inHouse} of ${store.items} items in` };
  const t = String(report || '').trim(); if (!t) return { done: false, text: null };
  return /^ok\b\.?$/i.test(t) ? { done: true, text: null } : { done: false, text: t.charAt(0).toUpperCase() + t.slice(1).replace(/\.$/, '') };
}

export type Move = { date: string; process: string; qty: number; reject: number };
/** One row per day with the pieces of every process. */
export function dayRows(moves: Move[]) {
  const by = new Map<string, Record<string, number>>();
  for (const m of moves) { const r = by.get(m.date) || { reject: 0 }; by.set(m.date, r); r[m.process] = (r[m.process] || 0) + m.qty; r.reject += m.reject; }
  return [...by].filter(([, r]) => Object.values(r).some(Boolean)).sort((a, b) => a[0].localeCompare(b[0])).map(([date, r]) => ({ date, ...r }));
}

export type BatchCard = { card?: string; m?: string; d?: string; dn?: string; conf?: boolean; parts?: { i: string; kg: number }[] };
export type ShadeCheck = { b?: string; res?: string; rs?: string; a?: string; d?: string; n?: string };
export type BatchRow = { batch: string; colour: string; fabric: string; factory: string; machine: string; date: string | null; kg: number; dyed: boolean; checks: number; reprocess: number; reasons: string };
/** Every dyeing batch of a job: what is dyed, and the issued cards that are not dyed yet. One batch of two fabrics of a colour is one row. A shade check that is not right is one reprocess, also when it only got a topping. */
export function batchRows(lines: { id: string; colour: string; fabric: string; factory: string; lots: { b: string; dyed: number; d: string }[] }[], cards: BatchCard[], checks: ShadeCheck[], no: (b: unknown) => string): BatchRow[] {
  const card = new Map(cards.filter((c) => c.card).map((c) => [no(c.card), c])), out = new Map<string, BatchRow>();
  const put = (l: (typeof lines)[number], batch: string, kg: number, date: string, dyed: boolean) => {
    const k = `${batch}|${l.colour}|${dyed}`, r = out.get(k);
    if (r) { r.kg += kg; if (l.fabric && !r.fabric.includes(l.fabric)) r.fabric += `, ${l.fabric}`; if (date && (!r.date || date > r.date)) r.date = date; return; }
    const own = batch ? checks.filter((c) => no(c.b) === batch) : [], bad = own.filter((c) => c.res === 'NRFT');
    out.set(k, { batch, colour: l.colour, fabric: l.fabric, factory: l.factory, machine: card.get(batch)?.m || '', date: date || null, kg, dyed, checks: own.length, reprocess: bad.length, reasons: [...new Set(bad.map((c) => [c.a, c.rs].filter(Boolean).join(': ')))].filter(Boolean).join('; ') });
  };
  for (const l of lines) {
    const made = new Set(l.lots.filter((x) => x.dyed > 0.5).map((x) => x.b));
    for (const x of l.lots) if (x.dyed > 0.5) put(l, x.b, x.dyed, x.d, true);
    for (const c of cards) if (c.conf && !c.dn && !made.has(no(c.card))) for (const p of c.parts || []) if (p.i === l.id) put(l, no(c.card), Number(p.kg) || 0, c.d || '', false);
  }
  return [...out.values()].map((r) => ({ ...r, kg: Math.round(r.kg * 10) / 10 })).sort((a, b) => a.colour.localeCompare(b.colour) || (a.date || '').localeCompare(b.date || '') || a.batch.localeCompare(b.batch));
}

export type FabricUse = { colour: string; received: number; issued: number; returned: number; used: number; /** pieces cut from the weighed fabric, rejects included */ pcs: number; cut: number };
/** Kg of the finished fabric store and of the cutting tables beside each other, by colour. The two write a colour in their own way: case and spaces do not matter. */
export function fabricUse(store: { colour: string; received: number; issued: number; returned: number }[], cut: { colour: string; kg: number; weighed: number; pcs: number }[]): FabricUse[] {
  const by = new Map<string, FabricUse>(), at = (colour: string) => { const k = colour.trim().replace(/\s+/g, ' ').toUpperCase(); let r = by.get(k); if (!r) by.set(k, (r = { colour, received: 0, issued: 0, returned: 0, used: 0, pcs: 0, cut: 0 })); return r; };
  for (const x of cut) { const r = at(x.colour); r.used += x.kg; r.pcs += x.weighed; r.cut += x.pcs; }
  for (const x of store) { const r = at(x.colour); r.received += x.received; r.issued += x.issued; r.returned += x.returned; }
  const round = (v: number) => Math.round(v * 10) / 10;
  return [...by.values()].filter((r) => r.received || r.issued || r.used || r.cut).map((r) => ({ ...r, received: round(r.received), issued: round(r.issued), returned: round(r.returned), used: round(r.used) }));
}
