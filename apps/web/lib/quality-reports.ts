/** Quality reports of every section, from the checks that the QC people enter on the floor. DHU = defects ÷ checked; OQL is the same of the audits; defective % = defective ÷ checked. */
import { displayJobNo } from './display';
import type { Filterable } from './quality';
import { Chart, Col, date, JOB, Kpi, per, plain, ratio, Report, roll, Row, share, slotsOf, sortBy, Span, sum, text } from './report-center';

export type Kind = 'KNIT' | 'FABRIC' | 'CUT_PANEL' | 'PRINT' | 'EMB' | 'CUT_FEEDBACK' | 'IN_LINE' | 'BUYER_IN_LINE' | 'END_LINE' | 'LINE_AUDIT' | 'FINISHING' | 'PRE_FINAL' | 'FINAL' | 'PRINT_IN_LINE' | 'PRINT_AUDIT' | 'EMB_IN_LINE' | 'EMB_AUDIT' | 'SEW_EARLY' | 'FIN_EARLY' | 'PACKING';
export type CenterRow = Filterable & {
  date: string; kind: Kind; styleId: string | null; jobNo: string; buyer: string; styleNo: string; orderQty: number | null; place: string | null; checks: number; checked: number; defective: number; total: number; defects: Record<string, number>;
  lot: number; passed: number; failed: number; held: number; rectified: number; pointsKg: number; hours: Record<string, [number, number]>;
};
export type NeedleRow = Filterable & { id: string; date: string; line: string; machines: number | null; changed: number; broken: number; missing: number; machine: string | null; size: string | null; remarks: string | null; by: string | null };
export type QualityCenter = { today: string; from: string; to: string; limits: { dhu: number; oql: number }; stitching: string[]; /** the defect list of the cutting, print and embroidery end line */ sheets: Partial<Record<Kind, string[]>>; rows: CenterRow[]; needles: NeedleRow[] };
export const KIND_NAME: Record<Kind, string> = {
  KNIT: 'Knitting', FABRIC: 'Fabric inspection', CUT_PANEL: 'Cutting', PRINT_IN_LINE: 'Print in line', PRINT: 'Print', PRINT_AUDIT: 'Print audit', EMB_IN_LINE: 'Embroidery in line', EMB: 'Embroidery', EMB_AUDIT: 'Embroidery audit', CUT_FEEDBACK: 'Cutting faults found in sewing', SEW_EARLY: 'Sewing early audit', IN_LINE: 'In line', BUYER_IN_LINE: 'In line by buyer', END_LINE: 'End line', LINE_AUDIT: 'Line audit', FIN_EARLY: 'Finishing early audit', FINISHING: 'Finishing', PACKING: 'Packing', PRE_FINAL: 'Pre-final', FINAL: 'Final inspection',
};
export const KINDS = Object.keys(KIND_NAME) as Kind[];
/** The factory's defect list in its order, for the garment reports. Defects outside it follow by quantity. */
const GARMENT: Kind[] = ['IN_LINE', 'BUYER_IN_LINE', 'END_LINE', 'LINE_AUDIT', 'FINISHING', 'PRE_FINAL', 'FINAL', 'SEW_EARLY', 'FIN_EARLY'], KG: Kind[] = ['KNIT', 'FABRIC'], AUDITS: Kind[] = ['LINE_AUDIT', 'PRE_FINAL', 'FINAL', 'PRINT_AUDIT', 'EMB_AUDIT', 'SEW_EARLY', 'FIN_EARLY'];
export const isGarment = (k: Kind) => GARMENT.includes(k);
const isKg = (k: Kind) => KG.includes(k), isAudit = (k: Kind) => AUDITS.includes(k);

export type QualityId = 'summary' | Kind | 'audit' | 'final-rate' | 'defects' | 'jobs' | 'needles' | 'kpi';
export const QUALITY_REPORTS: { group: string; items: [QualityId, string][] }[] = [
  { group: 'Overview', items: [['summary', 'Quality Summary'], ['kpi', 'Floor Quality KPI'], ['jobs', 'Job Quality'], ['defects', 'Defect Analysis']] },
  { group: 'Fabric', items: [['KNIT', 'Knitting Inspection'], ['FABRIC', 'Fabric Inspection']] },
  { group: 'Cutting, print and embroidery', items: [['CUT_PANEL', 'Cutting End Line Inspection'], ['PRINT_IN_LINE', 'Print In Line Inspection'], ['PRINT', 'Print End Line Inspection'], ['PRINT_AUDIT', 'Print Audit'], ['EMB_IN_LINE', 'Embroidery In Line Inspection'], ['EMB', 'Embroidery End Line Inspection'], ['EMB_AUDIT', 'Embroidery Audit'], ['CUT_FEEDBACK', 'Cutting Faults Found in Sewing']] },
  { group: 'Sewing', items: [['SEW_EARLY', 'Sewing Early Audit'], ['IN_LINE', 'In Line Inspection'], ['BUYER_IN_LINE', 'In Line Inspection by Buyer'], ['END_LINE', 'End Line Inspection'], ['audit', 'Line Audit (OQL)'], ['LINE_AUDIT', 'Line Audit Defects'], ['needles', 'Broken Needle']] },
  { group: 'Finishing and inspection', items: [['FIN_EARLY', 'Finishing Early Audit'], ['FINISHING', 'Finishing Check'], ['PACKING', 'Packing Check'], ['PRE_FINAL', 'Pre-final Inspection'], ['FINAL', 'Final Inspection'], ['final-rate', 'Final Inspection Performance']] },
];
const add = <T,>(l: T[], f: (r: T) => number) => l.reduce((a, r) => a + f(r), 0);
const of = (l: CenterRow[], ...k: Kind[]) => l.filter((r) => k.includes(r.kind));
const dhu = (l: CenterRow[]) => ratio(add(l, (r) => r.total), add(l, (r) => r.checked)), bad = (l: CenterRow[]) => ratio(add(l, (r) => r.defective), add(l, (r) => r.checked)), passRate = (l: CenterRow[]) => ratio(add(l, (r) => r.passed), add(l, (r) => r.passed + r.failed + r.held));
/** The figure by which a section is judged. */
export const rateOf = (k: Kind, l: CenterRow[]) => (isKg(k) ? bad(l) : dhu(l));
export const rateName = (k: Kind) => (isKg(k) ? 'Defect %' : isAudit(k) ? 'OQL %' : 'DHU %');
const head = (r: CenterRow) => ({ buyer: r.buyer, job: r.jobNo ? displayJobNo(r.jobNo, r.buyer) : '', jobNo: r.jobNo, floor: r.floor || '', line: r.lineName || '', color: r.color || '', place: r.place || '' });
const base = (r: CenterRow) => ({ checks: r.checks, checked: r.checked, defective: r.defective, defects: r.total, lot: r.lot, passed: r.passed, failed: r.failed, held: r.held, results: r.passed + r.failed + r.held });
export const mainDefects = (l: CenterRow[]) => [...tally(l)].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([d]) => d).join(', ');
export const tally = (l: CenterRow[]) => { const m = new Map<string, number>(); for (const r of l) for (const [d, q] of Object.entries(r.defects)) m.set(d, (m.get(d) || 0) + q); return m; };
/** Which defects were found at which stage: one row for each defect, the most found first. Knitting counts kg and stays out. */
export function defectStages(l: CenterRow[]): { stages: Kind[]; rows: { defect: string; total: number; at: Partial<Record<Kind, number>> }[]; totals: Partial<Record<Kind, number>> } {
  const stages = KINDS.filter((k) => k !== 'KNIT' && of(l, k).length), by = new Map(stages.map((k) => [k, tally(of(l, k))])), names = new Set([...by.values()].flatMap((m) => [...m.keys()])), rate = (f: (k: Kind) => number) => Object.fromEntries(stages.map((k) => [k, f(k)]));
  const rows = [...names].map((defect) => { const at = rate((k) => by.get(k)!.get(defect) || 0); return { defect, at, total: Object.values(at).reduce((a, b) => a + b, 0) }; }).filter((r) => r.total).sort((a, b) => b.total - a.total || a.defect.localeCompare(b.defect));
  return { stages, rows, totals: rate((k) => rows.reduce((a, r) => a + (r.at as Record<string, number>)[k], 0)) };
}
const kpi = (label: string, tone: Kpi['tone'], f: (l: CenterRow[]) => number | null, now: CenterRow[], was: CenterRow[], x: Partial<Kpi> = {}): Kpi => ({ label, tone, value: f(now), prev: was.length ? f(was) : null, ...x });
const pct = { unit: '%', dec: 1, better: 'down' as const };
const bySlot = (l: CenterRow[], span: Span, f: (l: CenterRow[]) => number | null) => { const slots = slotsOf(span); return slots.keys.map((k) => ({ name: slots.name(k), v: f(l.filter((r) => r.date.startsWith(k))) })).filter((x) => x.v !== null).map((x) => ({ ...x, v: Math.round(x.v! * 100) / 100 })); };
const byGroup = (l: CenterRow[], name: (r: CenterRow) => string, f: (l: CenterRow[]) => number | null, top = 10) => [...new Set(l.map(name))].filter(Boolean).map((g) => ({ name: g, v: f(l.filter((r) => name(r) === g)) })).filter((x) => x.v !== null).sort((a, b) => b.v! - a.v!).slice(0, top).map((x) => ({ ...x, v: Math.round(x.v! * 100) / 100 }));
/** One day has no trend: its hours are shown, and without hours nothing. */
function trend(l: CenterRow[], span: Span, f: (l: CenterRow[]) => number | null, name: string): Chart {
  if (span.from !== span.to) return { title: `${name} by ${slotsOf(span).word}`, line: true, data: bySlot(l, span, f), series: [['v', name, 'RED']] };
  const h = new Map<number, [number, number]>(); for (const r of l) for (const [k, [c, d]] of Object.entries(r.hours)) { const x = h.get(Number(k)) || [0, 0]; h.set(Number(k), [x[0] + c, x[1] + d]); }
  return { title: 'DHU % by hour', data: [...h].sort((a, b) => a[0] - b[0]).map(([k, [c, d]]) => ({ name: `${k}`, v: Math.round((ratio(d, c) || 0) * 100) / 100 })), series: [['v', 'DHU %', 'RED']] };
}
const DEFECT_CHART = (l: CenterRow[]): Chart => ({ title: 'Defects found most', data: [...tally(l)].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, v]) => ({ name, v })), series: [['v', 'Defects', 'RED']] });

export type Input = { data: QualityCenter; now: CenterRow[]; was: CenterRow[]; needles: NeedleRow[]; needlesWas: NeedleRow[]; span: Span; /** every defect column, also empty ones: for paper and Excel */ full?: boolean };
export function qualityReport(id: QualityId, x: Input): Report {
  if (id === 'summary') return summary(x); if (id === 'audit') return audit(x); if (id === 'final-rate') return finalRate(x); if (id === 'defects') return defects(x); if (id === 'jobs') return jobs(x); if (id === 'needles') return needles(x); if (id === 'kpi') return floorKpi(x);
  return sheet(id, x);
}

function summary({ data, now, was, span }: Input): Report {
  const { dhu: D, oql: O } = data.limits, end = (l: CenterRow[]) => of(l, 'END_LINE'), rows: Row[] = KINDS.filter((k) => of(now, k).length).map((k) => {
    const l = of(now, k), p = of(was, k); return { id: k, section: KIND_NAME[k], unit: isKg(k) ? 'kg' : 'pcs', measure: rateName(k), rate: rateOf(k, l), before: rateOf(k, p), limit: isKg(k) ? null : isAudit(k) ? O : D, jobs: new Set(l.map((r) => r.jobNo)).size, main: mainDefects(l), ...l.map(base).reduce((a, b) => Object.fromEntries(Object.entries(b).map(([c, v]) => [c, (a as any)[c] + v])) as typeof b), ...(l.some((r) => r.passed + r.failed + r.held) ? {} : { passed: null, failed: null }) };
  });
  return {
    kpis: [kpi('End line DHU', 'balance', (l) => dhu(end(l)), now, was, pct), kpi('In line DHU', 'mid', (l) => dhu(of(l, 'IN_LINE')), now, was, pct), kpi('Line audit OQL', 'balance', (l) => dhu(of(l, 'LINE_AUDIT')), now, was, pct), kpi('Cutting DHU', 'mid', (l) => dhu(of(l, 'CUT_PANEL')), now, was, pct), kpi('Print DHU', 'mid', (l) => dhu(of(l, 'PRINT')), now, was, pct), kpi('Embroidery DHU', 'mid', (l) => dhu(of(l, 'EMB')), now, was, pct), kpi('Pre-final OQL', 'mid', (l) => bad(of(l, 'PRE_FINAL')), now, was, pct), kpi('Final inspection pass', 'done', (l) => passRate(of(l, 'FINAL')), now, was, { ...pct, better: 'up' })],
    charts: [trend(end(now), span, dhu, 'End line DHU %'), { title: 'Rate by section (%)', data: rows.map((r) => ({ name: r.section, v: Math.round(Number(r.rate || 0) * 100) / 100, limit: r.limit })), series: [['v', 'Rate', 'BLUE'], ['limit', 'Limit', 'AMBER']] }],
    columns: [text('section', 'Section', 210), sum('jobs', 'Jobs'), sum('checks', 'Checks'), sum('checked', 'Checked'), text('unit', 'Unit', 60), sum('defective', 'Defective'), sum('defects', 'Defects'), text('measure', 'Measure', 90), { ...plain('rate', 'Result', 1), pct: true, maxOf: 'limit' }, { ...plain('limit', 'Limit', 1), pct: true }, { ...plain('before', 'Period before', 1), pct: true }, sum('passed', 'Passed'), sum('failed', 'Failed'), text('main', 'Main defects', 300)], rows, total: false,
  };
}

/** The factory's inspection sheet: every defect in its own column, and for garments the stitching and the other defects apart. */
function sheet(kind: Kind, { data, now, was, span, full }: Input): Report {
  const l = of(now, kind), p = of(was, kind), kg = isKg(kind), garment = isGarment(kind), daily = span.from === span.to, line = l.some((r) => r.lineId) || ['IN_LINE', 'END_LINE', 'LINE_AUDIT', 'BUYER_IN_LINE', 'CUT_FEEDBACK'].includes(kind), stitch = new Set(data.stitching), limit = isAudit(kind) ? data.limits.oql : data.limits.dhu;
  const found = tally(l), own = data.sheets[kind], first = new Set(garment ? data.stitching : own || []), names = [...[...first].filter((d) => full || found.has(d)), ...[...found].filter(([d]) => !first.has(d)).sort((a, b) => b[1] - a[1]).map(([d]) => d)];
  const rows = roll(l, (r) => [r.floor, r.lineId, r.styleId || r.jobNo, (r.color || '').toLowerCase(), r.place].join('|'), (r) => ({ ...head(r), style: r.styleNo }), (r) => ({ ...base(r), stitch: add(Object.entries(r.defects).filter(([d]) => stitch.has(d)), ([, q]) => q), others: add(Object.entries(r.defects).filter(([d]) => !stitch.has(d)), ([, q]) => q), good: r.checked - r.defective, rectified: r.rectified, alter: r.total - r.rectified, pointsKg: r.pointsKg, ...Object.fromEntries(Object.entries(r.defects).map(([d, q]) => [`d:${d}`, q])) })).sort(line ? sortBy('floor', 'line', 'buyer', 'job') : own ? sortBy('place', 'buyer', 'job', 'color') : sortBy('buyer', 'job', 'color'));
  const u = kg ? 'kg' : 'pcs', dec = kg ? 1 : 0, main = (x: CenterRow[]) => rateOf(kind, x), name = rateName(kind);
  const where = text('place', kind.startsWith('PRINT') ? 'Table or machine' : kg || kind.startsWith('EMB') ? 'Machine' : 'Table', 110), columns: Col[] = [
    ...(line ? [text('floor', 'Floor', 120), text('line', 'Line', 70)] : own ? [where] : []), ...JOB, text('color', 'Colour', 120), ...(!line && !own ? [where] : []),
    ...(l.some((r) => r.lot) ? [sum('lot', kg ? 'Rolls' : 'Lot (pcs)')] : []), sum('checked', `Checked (${u})`, dec), sum('good', `OK (${u})`, dec), sum('defective', `Defective (${u})`, dec),
    ...names.map((d): Col => ({ ...sum(`d:${d}`, d), narrow: true })), ...(kind === 'KNIT' ? [] : [sum('defects', 'Total defects')]),
    ...(garment ? [sum('stitch', 'Stitching'), sum('others', 'Others'), share('sdhu', 'Stitching DHU', 'stitch', 'checked'), share('odhu', 'Others DHU', 'others', 'checked')] : []), ...(kg ? [] : [share('dhu', 'DHU %', 'defects', 'checked', isAudit(kind) ? {} : { max: data.limits.dhu })]), share('bad', 'Defective %', 'defective', 'checked', isAudit(kind) ? { max: limit } : {}),
    ...(kind === 'CUT_FEEDBACK' ? [sum('rectified', 'Alter rectified'), sum('alter', 'Alter balance')] : []), ...(kind === 'FABRIC' ? [per('points', 'Points / 100 sq yd', 'pointsKg', 'checked', 1)] : []), ...(l.some((r) => r.passed + r.failed + r.held) ? [sum('passed', 'Pass'), sum('failed', 'Fail'), ...(kg ? [sum('held', 'Hold')] : [])] : []),
  ];
  return {
    kpis: [kpi(name.replace(' %', ''), 'balance', main, l, p, pct), kpi('Checked', 'plan', (x) => add(x, (r) => r.checked), l, p, { unit: u }), kpi('Defective', 'mid', (x) => add(x, (r) => r.defective), l, p, { unit: u, better: 'down', dec }), ...(garment ? [kpi('Stitching DHU', 'mid', (x) => ratio(add(x, (r) => add(Object.entries(r.defects).filter(([d]) => stitch.has(d)), ([, q]) => q)), add(x, (r) => r.checked)), l, p, pct), kpi('Others DHU', 'mid', (x) => ratio(add(x, (r) => add(Object.entries(r.defects).filter(([d]) => !stitch.has(d)), ([, q]) => q)), add(x, (r) => r.checked)), l, p, pct)] : []), l.some((r) => r.passed + r.failed + r.held) ? kpi('Pass rate', 'done', passRate, l, p, { ...pct, better: 'up' }) : kpi('Jobs', 'done', (x) => new Set(x.map((r) => r.jobNo)).size, l, p)],
    charts: [...(daily && !l.some((r) => Object.keys(r.hours).length) ? [{ title: `${name} by ${line ? 'line' : own ? 'table or machine' : 'job'}`, data: byGroup(l, line ? (r) => r.lineName || '' : own ? (r) => r.place || '' : (r) => displayJobNo(r.jobNo, r.buyer), main), series: [['v', name, 'RED']] } as Chart] : [trend(l, span, main, name)]), DEFECT_CHART(l)], columns, rows, total: true,
  };
}

function audit({ data, now, was, span }: Input): Report {
  const l = of(now, 'LINE_AUDIT'), p = of(was, 'LINE_AUDIT');
  const rows = roll(l, (r) => [r.floor, r.lineId, r.styleId].join('|'), head, (r) => {
    const h = Object.keys(r.hours).map(Number).sort((a, b) => a - b), first = r.hours[h[0]], last = h.length > 1 ? r.hours[h[h.length - 1]] : undefined;
    return { ...base(r), hours: h.length, firstC: first?.[0] || 0, firstD: first?.[1] || 0, lastC: last?.[0] || 0, lastD: last?.[1] || 0 };
  }).sort(sortBy('floor', 'line', 'buyer', 'job'));
  return {
    kpis: [kpi('OQL', 'balance', dhu, l, p, pct), kpi('Defective', 'mid', bad, l, p, pct), kpi('Lots', 'plan', (x) => add(x, (r) => r.checks), l, p), kpi('Failed lots', 'balance', (x) => add(x, (r) => r.failed), l, p, { better: 'down' }), kpi('Lots passed', 'done', passRate, l, p, { ...pct, better: 'up' })],
    charts: [span.from === span.to ? { title: 'OQL % by line', data: byGroup(l, (r) => r.lineName || '', dhu), series: [['v', 'OQL %', 'RED']] } : trend(l, span, dhu, 'OQL %'), DEFECT_CHART(l)],
    columns: [text('floor', 'Floor', 120), text('line', 'Line', 70), ...JOB, sum('checks', 'Lots'), sum('lot', 'Lot (pcs)'), sum('checked', 'Inspected (pcs)'), sum('defective', 'Defective (pcs)'), sum('defects', 'Defects'), share('oql', 'OQL %', 'defects', 'checked', { max: data.limits.oql }), share('badp', 'Defective %', 'defective', 'checked'), sum('passed', 'Pass'), sum('failed', 'Fail'), share('failp', 'Fail %', 'failed', 'results'), share('first', 'First hour DHU', 'firstD', 'firstC'), share('last', 'Last hour DHU', 'lastD', 'lastC')], rows, total: true,
  };
}

function finalRate({ data, now, was, span }: Input): Report {
  const l = of(now, 'FINAL'), p = of(was, 'FINAL');
  const rows = roll(l, (r) => [r.floor, r.buyer].join('|'), (r) => ({ floor: r.floor || 'Not one floor', buyer: r.buyer, jobs: r.jobNo ? displayJobNo(r.jobNo, r.buyer) : '' }), base).sort(sortBy('floor', 'buyer'));
  return {
    kpis: [kpi('Inspections', 'plan', (x) => add(x, (r) => r.checks), l, p), kpi('Passed', 'done', (x) => add(x, (r) => r.passed), l, p, { better: 'up' }), kpi('Failed', 'balance', (x) => add(x, (r) => r.failed), l, p, { better: 'down' }), kpi('Pass rate', 'done', passRate, l, p, { ...pct, better: 'up' }), kpi('OQL', 'mid', dhu, l, p, pct)],
    charts: [{ title: 'Pass rate by buyer (%)', data: byGroup(l, (r) => r.buyer, passRate, 12), series: [['v', 'Pass rate', 'GREEN']] }, span.from === span.to ? DEFECT_CHART(l) : trend(l, span, dhu, 'OQL %')],
    columns: [text('floor', 'Floor', 140), text('buyer', 'Buyer', 140), sum('checks', 'Inspected'), sum('passed', 'Pass'), share('passp', 'Pass %', 'passed', 'results'), sum('failed', 'Fail'), share('failp', 'Fail %', 'failed', 'results'), sum('checked', 'Checked (pcs)'), sum('defective', 'Defective (pcs)'), sum('defects', 'Defects'), share('oql', 'OQL %', 'defects', 'checked', { max: data.limits.oql }), text('jobs', 'Jobs', 320)], rows, total: true,
  };
}

function defects({ data, now, was }: Input): Report {
  const l = of(now, ...GARMENT), p = of(was, ...GARMENT), stitch = new Set(data.stitching), all = add(l, (r) => r.total), checked = add(l, (r) => r.checked), m = tally(l), before = tally(p); let run = 0;
  const kinds = GARMENT.filter((k) => of(l, k).length), by = new Map(kinds.map((k) => [k, tally(of(l, k))]));
  const rows: Row[] = [...m].sort((a, b) => b[1] - a[1]).map(([d, q]) => { run += q; return { id: d, defect: d, type: stitch.has(d) ? 'Stitching' : 'Others', qty: q, part: ratio(q, all), dhu: ratio(q, checked), run: ratio(run, all), before: before.get(d) || 0, ...Object.fromEntries(kinds.map((k) => [k, by.get(k)!.get(d) || 0])) }; });
  const type = (s: boolean) => (x: CenterRow[]) => add([...tally(x)].filter(([d]) => stitch.has(d) === s), ([, q]) => q);
  return {
    kpis: [kpi('Defects', 'balance', (x) => add(x, (r) => r.total), l, p, { better: 'down' }), kpi('Stitching', 'mid', type(true), l, p, { better: 'down' }), kpi('Others', 'mid', type(false), l, p, { better: 'down' }), kpi('Checked', 'plan', (x) => add(x, (r) => r.checked), l, p, { unit: 'pcs' })],
    charts: [DEFECT_CHART(l), { title: 'Defects added up (%)', line: true, data: rows.slice(0, 12).map((r) => ({ name: r.defect, v: Math.round(Number(r.run) * 10) / 10 })), series: [['v', 'Share so far', 'BLUE']] }],
    columns: [text('defect', 'Defect', 200), text('type', 'Type', 90), sum('qty', 'Quantity'), { ...plain('part', 'Share %', 1), pct: true }, { ...plain('run', 'Added up %', 1), pct: true }, plain('dhu', 'DHU', 2), sum('before', 'Period before'), ...kinds.map((k) => sum(k, KIND_NAME[k]))], rows, total: true,
  };
}

function jobs({ data, now, was }: Input): Report {
  const { dhu: D, oql: O } = data.limits, used = KINDS.filter((k) => of(now, k).length);
  const rows = [...new Set(now.map((r) => r.styleId || r.jobNo))].filter(Boolean).map((id): Row => {
    const l = now.filter((r) => (r.styleId || r.jobNo) === id), f = l.find((r) => r.styleNo) || l[0], last = of(l, 'FINAL').sort((a, b) => b.date.localeCompare(a.date))[0];
    return { ...head(f), id, style: f.styleNo, qty: f.orderQty, ccd: f.ccd, main: mainDefects(l.filter((r) => !isKg(r.kind))), result: last ? (last.failed ? 'Fail' : 'Pass') : '', ...Object.fromEntries(used.map((k) => [k, rateOf(k, of(l, k))])) };
  }).sort(sortBy('ccd', 'job'));
  const garment = (x: CenterRow[]) => dhu(of(x, 'IN_LINE', 'END_LINE'));
  return {
    kpis: [kpi('Jobs checked', 'plan', (x) => new Set(x.map((r) => r.jobNo)).size, now, was), kpi('Sewing DHU', 'balance', garment, now, was, pct), kpi('Jobs over the limit', 'balance', (x) => [...new Set(x.map((r) => r.jobNo))].filter((j) => (garment(x.filter((r) => r.jobNo === j)) ?? 0) >= D).length, now, was, { better: 'down' }), kpi('Final inspections failed', 'mid', (x) => add(of(x, 'FINAL'), (r) => r.failed), now, was, { better: 'down' })],
    charts: [{ title: 'Sewing DHU by job (%)', data: byGroup(now.filter((r) => r.jobNo), (r) => displayJobNo(r.jobNo, r.buyer), garment), series: [['v', 'DHU %', 'RED']] }, { title: 'Sewing DHU by buyer (%)', data: byGroup(now, (r) => r.buyer, garment), series: [['v', 'DHU %', 'RED']] }],
    columns: [...JOB, text('style', 'Style', 130), plain('qty', 'Order (pcs)'), date('ccd', 'CCD'), ...used.map((k): Col => ({ ...plain(k, `${KIND_NAME[k]} ${rateName(k)}`, 1), pct: true, ...(isKg(k) ? {} : { max: isAudit(k) ? O : D }) })), text('result', 'Final result', 95), text('main', 'Main defects', 280)], rows, total: false,
  };
}

function needles({ needles: l, needlesWas: p, span }: Input): Report {
  const slots = slotsOf(span), k = (label: string, tone: Kpi['tone'], f: (r: NeedleRow) => number): Kpi => ({ label, tone, value: add(l, f), prev: p.length ? add(p, f) : null, better: 'down' }), all = (r: NeedleRow) => r.changed + r.broken + r.missing;
  const lines = [...new Set(l.map((r) => r.line))].map((name) => ({ name, changed: add(l.filter((r) => r.line === name), (r) => r.changed), broken: add(l.filter((r) => r.line === name), (r) => r.broken + r.missing) })).sort((a, b) => b.broken - a.broken || b.changed - a.changed).slice(0, 12);
  return {
    kpis: [k('Needles changed', 'plan', (r) => r.changed), k('Broken, pieces found', 'mid', (r) => r.broken), k('Broken, piece missing', 'balance', (r) => r.missing)],
    charts: [{ title: 'Needles by line', data: lines, series: [['changed', 'Changed', 'BLUE'], ['broken', 'Broken', 'RED']] }, ...(span.from === span.to ? [] : [{ title: `Broken needles by ${slots.word}`, line: true, data: slots.keys.map((d) => ({ name: slots.name(d), v: add(l.filter((r) => r.date.startsWith(d)), (r) => r.broken + r.missing) })), series: [['v', 'Broken', 'RED']] } as Chart])],
    columns: [date(), text('floor', 'Floor', 130), text('line', 'Line', 70), sum('machines', 'Machines'), sum('changed', 'Needles changed'), share('cp', 'Changed %', 'changed', 'machines'), sum('broken', 'Broken, pieces found'), share('bp', 'Broken %', 'broken', 'machines'), sum('missing', 'Broken, piece missing'), share('mp', 'Missing %', 'missing', 'machines'), text('machine', 'Machine', 110), text('size', 'Needle size', 90), text('remarks', 'Remarks', 260), text('by', 'Entered by', 120)],
    rows: [...l].filter((r) => all(r)).map((r) => ({ id: r.id, date: r.date, floor: r.floor || '', line: r.line, machines: r.machines, changed: r.changed, broken: r.broken, missing: r.missing, machine: r.machine, size: r.size, remarks: r.remarks, by: r.by })).sort(sortBy('date', 'floor', 'line')), total: true,
  };
}

/** The factory's monthly KPI sheet: one row per measure, one column per floor. */
function floorKpi({ data, now, was, needles: nd }: Input): Report {
  const { dhu: D, oql: O } = data.limits, floors = [...new Set(now.flatMap((r) => (r.floor ? [r.floor] : [])))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const M: [string, string, number | null, (l: CenterRow[], floor: string | null) => number | null][] = [
    ['Cutting faults found in sewing', 'DHU', D, (l) => dhu(of(l, 'CUT_FEEDBACK'))], ['In line', 'DHU', D, (l) => dhu(of(l, 'IN_LINE'))], ['In line by buyer', 'DHU', D, (l) => dhu(of(l, 'BUYER_IN_LINE'))], ['End line', 'DHU', D, (l) => dhu(of(l, 'END_LINE'))],
    ['Line audit: lots passed', '%', null, (l) => passRate(of(l, 'LINE_AUDIT'))], ['Line audit', 'OQL %', O, (l) => dhu(of(l, 'LINE_AUDIT'))], ['Pre-final', 'DHU', D, (l) => dhu(of(l, 'PRE_FINAL'))], ['Final inspection', 'DHU', D, (l) => dhu(of(l, 'FINAL'))],
    ['Final inspections', 'Number', null, (l) => add(of(l, 'FINAL'), (r) => r.checks) || null], ['Final inspections passed', '%', null, (l) => passRate(of(l, 'FINAL'))], ['Broken needles', 'Number', null, (_l, f) => add(nd.filter((r) => !f || r.floor === f), (r) => r.broken + r.missing) || null],
  ];
  const rows = M.map(([name, unit, limit, f]): Row => ({ id: name, name, unit, limit, before: name === 'Broken needles' ? null : f(was, null), all: f(now, null), ...Object.fromEntries(floors.map((x) => [`f:${x}`, f(now.filter((r) => r.floor === x), x)])) })).filter((r) => r.all !== null || r.before !== null);
  return {
    kpis: [kpi('End line DHU', 'balance', (l) => dhu(of(l, 'END_LINE')), now, was, pct), kpi('Line audit OQL', 'balance', (l) => dhu(of(l, 'LINE_AUDIT')), now, was, pct), kpi('Pre-final DHU', 'mid', (l) => dhu(of(l, 'PRE_FINAL')), now, was, pct), kpi('Final inspection pass', 'done', (l) => passRate(of(l, 'FINAL')), now, was, { ...pct, better: 'up' })],
    charts: [{ title: 'End line DHU by floor (%)', data: byGroup(of(now, 'END_LINE'), (r) => r.floor || '', dhu), series: [['v', 'DHU %', 'RED']] }, { title: 'Line audit OQL by floor (%)', data: byGroup(of(now, 'LINE_AUDIT'), (r) => r.floor || '', dhu), series: [['v', 'OQL %', 'RED']] }],
    columns: [text('name', 'KPI', 230), text('unit', 'Unit', 80), plain('limit', 'Limit', 1), ...floors.map((f) => ({ ...plain(`f:${f}`, f, 1), loose: true, width: 130, maxOf: 'limit' })), { ...plain('all', 'Factory', 1), loose: true, width: 110, maxOf: 'limit' }, { ...plain('before', 'Period before', 1), loose: true, width: 110 }], rows, total: false,
  };
}
