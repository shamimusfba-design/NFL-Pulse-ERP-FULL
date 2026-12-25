/** The production report: what every process made, per buyer, and per day for a week or a month, per month for a year. */
import { Chart, Kpi, ratio, Report, roll, share, slotsOf, sortBy, Span, sum, text } from './report-center';

export const PRODUCTION_REPORTS: { group: string; items: [string, string][] }[] = [{ group: 'Production', items: [['buyers', 'Production by Buyer']] }];
const STEPS: [string, string][] = [['CUT', 'Cutting'], ['PRINT_SEND', 'Print send'], ['PRINT_RECEIVE', 'Print receive'], ['EMB_SEND', 'Embroidery send'], ['EMB_RECEIVE', 'Embroidery receive'], ['INPUT', 'Sewing input'], ['SEW', 'Sewing output'], ['FINISH', 'Finishing'], ['PACK', 'Packing'], ['SHIP', 'Shipment']];
/** Processes that count rejected pieces. */
const REJECTS = ['PRINT_RECEIVE', 'EMB_RECEIVE', 'SEW', 'FINISH'];
export type ProductionRow = { id: string; date: string; buyer: string; merchandiser: string | null; reject: number } & Record<string, any>;
const add = (l: ProductionRow[], k: string) => l.reduce((a, r) => a + (r[k] || 0), 0), good = (l: ProductionRow[]) => REJECTS.reduce((a, k) => a + add(l, k), 0);
export function productionReport(now: ProductionRow[], was: ProductionRow[], span: Span): Report {
  const k = (label: string, tone: Kpi['tone'], key: string): Kpi => ({ label, tone, unit: 'pcs', value: add(now, key), prev: was.length ? add(was, key) : null, better: 'up' }), rejected = (l: ProductionRow[]) => ratio(add(l, 'reject'), good(l) + add(l, 'reject'));
  const slots = slotsOf(span), byDay: Chart = { title: `By ${slots.word} (pcs)`, line: true, data: slots.keys.map((d) => [d, now.filter((r) => slots.of(r.date) === d)] as const).filter(([, l]) => l.length).map(([d, l]) => ({ name: slots.name(d), CUT: add(l, 'CUT'), SEW: add(l, 'SEW'), SHIP: add(l, 'SHIP') })), series: [['CUT', 'Cut', 'BLUE'], ['SEW', 'Sewn', 'AMBER'], ['SHIP', 'Shipped', 'GREEN']] };
  const rows = roll(now, (r) => r.buyer, (r) => ({ buyer: r.buyer }), (r) => ({ ...Object.fromEntries(STEPS.map(([s]) => [s, r[s] || 0])), reject: r.reject || 0, all: REJECTS.reduce((a, s) => a + (r[s] || 0), 0) + (r.reject || 0) })).sort(sortBy('buyer'));
  return {
    kpis: [k('Cut', 'plan', 'CUT'), k('Input', 'plan', 'INPUT'), k('Sewn', 'done', 'SEW'), k('Packed', 'done', 'PACK'), k('Shipped', 'done', 'SHIP'), { label: 'Reject', tone: 'balance', unit: '%', dec: 1, value: rejected(now), prev: was.length ? rejected(was) : null, better: 'down' }],
    charts: [...(span.from === span.to ? [] : [byDay]), { title: 'By buyer (pcs)', data: rows.slice().sort((a, b) => Number(b.SEW) - Number(a.SEW)).slice(0, 10).map((r) => ({ name: r.buyer, SEW: r.SEW, SHIP: r.SHIP })), series: [['SEW', 'Sewn', 'AMBER'], ['SHIP', 'Shipped', 'GREEN']] }],
    columns: [text('buyer', 'Buyer', 150), ...STEPS.map(([s, name]) => ({ ...sum(s, name), width: 120 })), sum('reject', 'Reject'), share('rp', 'Reject %', 'reject', 'all')], rows, total: true,
  };
}
