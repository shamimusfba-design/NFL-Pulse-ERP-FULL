/** The Sample page of Merchandising: rows as the server gives them (apps/api/src/merch/sample-tracking.controller.ts), its filter and the figures of its charts. */
import type { BarItem } from '../components/ui/BarList';
import type { Cell, TrackTask } from './tracking';

export type Span = { s: string; e: string };
export type Answer = { status: 'ACCEPTED' | 'RETURNED'; at: string; by: string | null; note?: string };
export type TnaState = '' | 'TO_APPROVE' | 'RETURNED' | 'WITH_SECTIONS' | 'ACCEPTED';
export type SampleLine = {
  id: string; from: 'ERP' | 'REPORT'; sheetId: string | null; sheetNo: string | null; sampleStyleId: string | null; styleId: string | null; styleKey: string; jobNo: string | null; buyer: string; brand: string; styleNo: string; styleName: string | null; kind: string; group: string; round: number; coll: string | null; finish: string | null; month: string;
  colours: { color: string; qty: number; sewn?: number; sent?: number; status?: string }[]; qty: number; sewn: number; sent: number; merchandiser: string | null; mine: boolean; received: string | null; due: string | null; sentAt: string | null; sentRef: string | null; result: string | null; comments: string | null; returnReason: string | null; next: string; fabric: string[][] | null; instructions: string | null;
  status: string; ended: boolean; delayed: boolean; delayReason: string | null; note: string | null; place: string | null; labDip: string | null; trims: string | null; yarn: string | null; start: 'OFFER' | 'DEVELOPMENT' | null; hit: 'ORDERED' | 'DROPPED' | 'OPEN' | null;
  tna: Record<string, Span | undefined> | null; missing: number; tnaState: TnaState; answers: Record<string, Answer | undefined>; cells: Cell[]; hold: number;
};
export type StyleLine = { key: string; buyer: string; brand: string; styleNo: string; styleName: string | null; sampleStyleId: string | null; image: string | null; ownImage: boolean; artwork: number; files: number; start: SampleLine['start']; decision: string | null; hit: SampleLine['hit']; jobs: string[]; merchandiser: string | null; stage: string | null };
type Used = { dev: number; sms: number; other: number };
export type QuotaRow = { id: string; name: string; team: string; dev: number | null; sms: number | null; other: number | null; used: Record<string, Used>; people: Record<string, ({ name: string } & Used)[]> };
export type Lead = Record<string, Record<string, number>>;
export type SampleData = {
  today: string; all: boolean; sections: string[]; can: { plan: boolean; merch: boolean; picture: boolean; answer: string[] }; status: string[]; stages: string[]; tasks: TrackTask[]; rows: SampleLine[]; styles: StyleLine[]; quota: { months: string[]; lines: QuotaRow[] };
  lead: { groups: string[]; sections: string[]; first: Lead; table: Lead; changed: { by: string | null; at: string } | null };
};

export type SampleFilter = { q: string; buyer: string; brand: string; merchandiser: string; kind: string; status: string; start: string; hit: string; labDip: string; trims: string; yarn: string; /** the figure on top that is chosen */ now: string };
export const NO_SAMPLE_FILTER: SampleFilter = { q: '', buyer: '', brand: '', merchandiser: '', kind: '', status: '', start: '', hit: '', labDip: '', trims: '', yarn: '', now: 'open' };
export const sampleFiltered = (f: SampleFilter) => (Object.keys(f) as (keyof SampleFilter)[]).some((k) => f[k] !== NO_SAMPLE_FILTER[k]);

/** What stands for "still to do" in the filters of lab dip, trims and yarn. */
export const TODO = 'TO_DO', NONE = 'NONE';
const FINE: Record<Material, string[]> = { labDip: ['APPROVED', 'NOT_NEEDED'], trims: ['ORDERED', 'PARTLY_IN_HOUSE', 'IN_HOUSE', 'NOT_NEEDED'], yarn: ['SENT_TO_PURCHASE', 'APPROVED', 'IN_HOUSE', 'NOT_NEEDED'] };
export type Material = 'labDip' | 'trims' | 'yarn';
export const MATERIALS: [Material, string][] = [['labDip', 'Lab dip'], ['trims', 'Trims order'], ['yarn', 'Yarn requisition']];
export const isFine = (r: SampleLine, m: Material) => FINE[m].includes(r[m] || '');
export const soonDay = (today: string, days: number) => new Date(Date.parse(today) + days * 864e5).toISOString().slice(0, 10);
export const NOW: Record<string, (r: SampleLine, today: string) => boolean> = { open: (r) => !r.ended, soon: (r, t) => !r.ended && !!r.due && r.due >= t && r.due <= soonDay(t, 7), late: (r) => r.delayed, done: (r) => r.ended };
const has = (r: SampleLine, k: keyof SampleFilter, v: string) => {
  if (k === 'labDip' || k === 'trims' || k === 'yarn') return v === TODO ? !isFine(r, k) : v === NONE ? !r[k] : r[k] === v;
  if (k === 'start' && v === NONE) return !r.start;
  return (r[k as keyof SampleLine] ?? '') === v;
};
/** The rows a filter leaves. `without`: a chart is added up without its own choice, so that its other parts stay. */
export function cutSamples(rows: SampleLine[], f: SampleFilter, today: string, without: (keyof SampleFilter)[] = []): SampleLine[] {
  const on = (Object.keys(f) as (keyof SampleFilter)[]).filter((k) => f[k] && !without.includes(k)), q = f.q.trim().toLowerCase();
  return rows.filter((r) => on.every((k) => (k === 'q' ? [r.styleNo, r.styleName, r.buyer, r.brand, r.merchandiser, r.sheetNo, r.jobNo, ...r.colours.map((c) => c.color)].some((v) => v?.toLowerCase().includes(q)) : k === 'now' ? NOW[f.now]?.(r, today) ?? true : has(r, k, f[k]))));
}
const n = (v: number) => v.toLocaleString('en-US'), samples = (v: number) => `${n(v)} ${v === 1 ? 'sample' : 'samples'}`;
/** One bar for every value of a field: in time and delayed. */
export function barsBy(rows: SampleLine[], of: (r: SampleLine) => string | null, order?: string[]): BarItem[] {
  const by = new Map<string, [all: number, late: number, qty: number]>(); for (const r of rows) { const k = of(r); if (!k) continue; const x = by.get(k) || [0, 0, 0]; by.set(k, [x[0] + 1, x[1] + (r.delayed ? 1 : 0), x[2] + r.qty]); }
  return [...by].sort((a, b) => (order ? order.indexOf(a[0]) - order.indexOf(b[0]) : b[1][0] - a[1][0])).map(([name, [all, late, qty]]) => ({ id: name, name, parts: [[all - late, 'blue'], [late, 'red']], value: samples(all), sub: `${n(qty)} pcs`, note: late ? `${n(late)} delayed` : undefined }));
}
/** Lab dip, trims and yarn: done, under way, and still to do. */
export const materialBars = (rows: SampleLine[]): BarItem[] => MATERIALS.map(([k, name]) => { const fine = rows.filter((r) => isFine(r, k)).length, none = rows.filter((r) => !r[k]).length, run = rows.filter((r) => !isFine(r, k) && r[k] && r[k] !== 'NOT_STARTED').length, left = rows.length - fine - run - none; return { id: k, name, parts: [[fine, 'green'], [run, 'blue'], [left, 'amber'], [none, 'grey']] as BarItem['parts'], value: `${n(fine)} of ${n(rows.length)}`, sub: none ? `${n(none)} no update` : '', note: left ? `${n(left)} pending` : undefined }; });
/** SMS hit rate by style: styles sampled as SMS, and how many of them became an order. */
export function hitRate(rows: SampleLine[]) {
  const by = new Map(rows.filter((r) => r.hit).map((r) => [r.styleKey, r.hit!])), all = [...by.values()], of = (h: string) => all.filter((x) => x === h).length;
  return { made: all.length, ordered: of('ORDERED'), dropped: of('DROPPED'), open: of('OPEN'), pct: all.length ? Math.round((of('ORDERED') / all.length) * 100) : null };
}
export type QuotaKind = keyof Used;
/** Samples of a month against the quota, by sub-brand or by merchandiser. A merchandiser's own number stands beside the room of the sub-brand, because the quota belongs to the sub-brand. */
export function quotaBars(lines: QuotaRow[], month: string, kind: QuotaKind, by: 'brand' | 'merchandiser', keep: { brand: string; merchandiser: string }): BarItem[] {
  const state = (l: QuotaRow) => { const used = l.used[month]?.[kind] || 0, q = l[kind], over = q === null ? 0 : Math.max(0, used - q); return { used, q, over, note: q === null ? undefined : over ? `${n(over)} over` : used === q ? 'Full' : undefined }; };
  if (by === 'brand') return lines.filter((l) => !keep.merchandiser || (l.people[month] || []).some((p) => p.name === keep.merchandiser)).map((l) => ({ l, ...state(l) })).filter((x) => x.used).sort((a, b) => b.over - a.over || b.used - a.used).map(({ l, used, q, over, note }) => ({ id: l.name, name: l.name, parts: [[used - over, 'green'], [over, 'red']] as BarItem['parts'], value: q === null ? n(used) : `${n(used)} of ${n(q)}`, sub: q === null ? 'no quota' : over ? '' : `${n(q - used)} left`, note }));
  return lines.filter((l) => !keep.brand || l.name === keep.brand).flatMap((l) => (l.people[month] || []).filter((p) => p[kind]).map((p) => ({ p, l, ...state(l) }))).sort((a, b) => b.over - a.over || b.p[kind] - a.p[kind]).map(({ p, l, used, q, over, note }, _i, all) => ({ id: p.name, name: all.some((x) => x.l !== l && x.p.name === p.name) ? `${p.name}, ${l.name}` : p.name, parts: [[p[kind], over ? 'red' : 'green']] as BarItem['parts'], value: `${n(p[kind])} ${p[kind] === 1 ? 'style' : 'styles'}`, sub: q === null ? 'no quota' : `${n(used)} of ${n(q)}`, note }));
}
export const SHOW_START: Record<string, string> = { OFFER: 'Offer', DEVELOPMENT: 'Development' }, SHOW_HIT: Record<string, string> = { ORDERED: 'Order confirmed', OPEN: 'No order yet', DROPPED: 'Dropped' };
/** Tone of a present status. */
export const statusTone = (r: { status: string; delayed: boolean }): 'balance' | 'done' | 'info' | 'mid' | 'quiet' => (r.delayed || ['Returned by Planning', 'Dropped'].includes(r.status) ? 'balance' : ['Delivered', 'Approved', 'In stock', 'Sewing ok'].includes(r.status) ? 'done' : ['To order', 'T&A pending', 'Pattern due', 'Fabric due', 'Trims due', 'Comments due'].includes(r.status) ? 'mid' : ['Cancelled', 'Revised'].includes(r.status) ? 'quiet' : 'info');
