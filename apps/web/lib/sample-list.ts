/** The Sample page of Merchandising: rows as the server gives them (apps/api/src/merch/sample-tracking.controller.ts), its filter and the figures of its charts. */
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
const n = (v: number) => v.toLocaleString('en-US');
/** SMS hit rate by style: styles sampled as SMS, and how many of them became an order. */
export function hitRate(rows: SampleLine[]) {
  const by = new Map(rows.filter((r) => r.hit).map((r) => [r.styleKey, r.hit!])), all = [...by.values()], of = (h: string) => all.filter((x) => x === h).length;
  return { made: all.length, ordered: of('ORDERED'), dropped: of('DROPPED'), open: of('OPEN'), pct: all.length ? Math.round((of('ORDERED') / all.length) * 100) : null };
}
export type QuotaKind = keyof Used;
export const QUOTA_KINDS: [QuotaKind, string][] = [['dev', 'Dev quota'], ['sms', 'SMS quota'], ['other', 'Other quota']];
/** Sub-brands that ordered more samples in the month than their quota, the furthest first. */
export const overQuota = (lines: QuotaRow[], month: string) => lines.flatMap((l) => QUOTA_KINDS.map(([k]) => ({ name: l.name, kind: k, over: l[k] === null ? 0 : (l.used[month]?.[k] || 0) - l[k]! }))).filter((x) => x.over > 0).sort((a, b) => b.over - a.over);
export type By = 'buyer' | 'brand' | 'merchandiser' | 'kind';
export type QuotaCell = { used: number; /** null: no quota to hold it against */ quota: number | null; over: number; about: string } | null;
export type SumRow = { key: string; open: number; soon: number; late: number; done: number; pcs: number; hit: ReturnType<typeof hitRate>; quota: Record<QuotaKind, QuotaCell>; /** of the open samples: finished, and how many say anything at all */ materials: Record<Material, { fine: number; told: number }> };
/**
 * The summary table of the dashboard: a line per buyer, sub-brand, merchandiser or sample type.
 * A quota belongs to a sub-brand. A buyer adds up its sub-brands; a merchandiser shows the own samples, red when the sub-brand they were made for is over.
 */
export function summaryOf(rows: SampleLine[], by: By, today: string, lines: QuotaRow[], month: string, brandBuyer: Map<string, string>): SumRow[] {
  const groups = new Map<string, SampleLine[]>(); for (const r of rows) { const k = r[by]; if (k) groups.set(k, [...(groups.get(k) || []), r]); }
  const cell = (key: string, k: QuotaKind): QuotaCell => {
    const own = by === 'kind' ? [] : lines.map((l) => ({ l, used: by === 'merchandiser' ? (l.people[month] || []).find((p) => p.name === key)?.[k] || 0 : by === 'brand' ? (l.name === key ? l.used[month]?.[k] || 0 : 0) : brandBuyer.get(l.name) === key ? l.used[month]?.[k] || 0 : 0, all: l.used[month]?.[k] || 0 })).filter((x) => (by === 'brand' ? x.l.name === key : by === 'buyer' ? brandBuyer.get(x.l.name) === key : x.used));
    if (!own.length) return null;
    const held = own.filter((x) => x.l[k] !== null);
    return { used: own.reduce((t, x) => t + x.used, 0), quota: by === 'merchandiser' || !held.length ? null : held.reduce((t, x) => t + x.l[k]!, 0), over: held.reduce((t, x) => t + Math.max(0, x.all - x.l[k]!), 0), about: own.map((x) => `${x.l.name}: ${n(x.all)}${x.l[k] === null ? ', no quota' : ` of ${n(x.l[k]!)}`}`).join('\n') };
  };
  return [...groups].map(([key, l]) => { const open = l.filter((r) => !r.ended), at = (m: Material) => ({ fine: open.filter((r) => isFine(r, m)).length, told: open.filter((r) => r[m]).length }); return { key, open: open.length, soon: l.filter((r) => NOW.soon(r, today)).length, late: l.filter((r) => r.delayed).length, done: l.length - open.length, pcs: open.reduce((t, r) => t + r.qty, 0), hit: hitRate(l), quota: { dev: cell(key, 'dev'), sms: cell(key, 'sms'), other: cell(key, 'other') }, materials: { labDip: at('labDip'), trims: at('trims'), yarn: at('yarn') } }; }).sort((a, b) => b.open - a.open || a.key.localeCompare(b.key));
}
export const SHOW_START: Record<string, string> = { OFFER: 'Offer', DEVELOPMENT: 'Development' }, SHOW_HIT: Record<string, string> = { ORDERED: 'Order confirmed', OPEN: 'No order yet', DROPPED: 'Dropped' };
/** Tone of a present status. */
export const statusTone = (r: { status: string; delayed: boolean }): 'balance' | 'done' | 'info' | 'mid' | 'quiet' => (r.delayed || ['Returned by Planning', 'Dropped'].includes(r.status) ? 'balance' : ['Delivered', 'Approved', 'In stock', 'Sewing ok'].includes(r.status) ? 'done' : ['To order', 'T&A pending', 'Pattern due', 'Fabric due', 'Trims due', 'Comments due'].includes(r.status) ? 'mid' : ['Cancelled', 'Revised'].includes(r.status) ? 'quiet' : 'info');
