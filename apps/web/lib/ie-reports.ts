/** IE reports from the line output, the people of the lines, the stoppages and the changeovers. Efficiency = earned ÷ available minutes. */
import { displayJobNo } from './display';
import { counted, group, IeData, Change, Joined, newJobs, PeopleRow, Slice, Stop, totals } from './ie';
import { LIMIT } from './limits';
import { Chart, Col, date, JOB, Kpi, per, plain, ratio, Report, roll, Row, share, slotsOf, sortBy, Span, sum, text, workingDays } from './report-center';

export type IeId = 'daily' | 'floors' | 'lines' | 'hours' | 'jobs' | 'people' | 'npt-reason' | 'npt-line' | 'npt' | 'changes';
export const IE_REPORTS: { group: string; items: [IeId, string][] }[] = [
  { group: 'Performance', items: [['daily', 'Performance Trend'], ['floors', 'Floor Performance'], ['lines', 'Line Efficiency'], ['hours', 'Hourly Achievement'], ['jobs', 'Job Performance'], ['people', 'Manpower and Overtime']] },
  { group: 'Lost time', items: [['npt-reason', 'Lost Time by Reason'], ['npt-line', 'Lost Time by Line'], ['npt', 'NPT Data'], ['changes', 'Changeover Follow-up']] },
];
export type IeSet = { days: Joined<Slice>[]; stops: Joined<Stop>[]; changes: Joined<Change>[]; people: (PeopleRow & { line: string; floor: string })[] };
export type IeInput = { data: IeData; now: IeSet; was: IeSet; span: Span };
type S = Joined<Slice>;
const add = <T,>(l: T[], f: (r: T) => number) => l.reduce((a, r) => a + f(r), 0), job = (r: { jobNo: string; buyer: string }) => (r.jobNo ? displayJobNo(r.jobNo, r.buyer) : '');
const r2 = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100), lineDay = (r: { date: string; key: string }) => `${r.date}#${r.key}`;
const lost = (l: Stop[]) => add(counted(l), (s) => s.lost);

/** Sums of one line-day slice. Output without an SMV or people has no minutes, so it does not count in the efficiency. */
const base = (r: S) => { const known = r.earned !== null && !!r.available; return { output: r.output, target: r.hasTarget ? r.target : 0, due: r.hasTarget ? r.due : 0, made: r.hasTarget ? r.output : 0, earned: known ? r.earned! : 0, available: known ? r.available! : 0, sewn: known ? r.output : 0, ot: r.overtime / 60 }; };
/** People of a line are the same in every slice of its day, so they are counted once per line-day. */
const peopleSum = (rows: S[], key: (r: S) => string) => { const m = new Map<string, number>(), seen = new Set<string>(); for (const l of group(rows, lineDay).values()) { const k = key(l[0]), p = Math.max(0, ...l.map((r) => r.people || 0)); if (seen.has(`${k}|${lineDay(l[0])}`)) continue; seen.add(`${k}|${lineDay(l[0])}`); m.set(k, (m.get(k) || 0) + p); } return m; };
const count = (rows: S[], key: (r: S) => string, what: (r: S) => string) => { const m = new Map<string, Set<string>>(); for (const r of rows) if (r.output > 0) { const k = key(r), s = m.get(k) || new Set(); s.add(what(r)); m.set(k, s); } return m; };
const lostBy = <T extends Stop>(l: T[], key: (r: T) => string) => { const m = new Map<string, number>(); for (const s of counted(l)) m.set(key(s), (m.get(key(s)) || 0) + s.lost); return m; };

const EFF = share('eff', 'Efficiency %', 'earned', 'available'), ACH = (): Col => share('ach', 'Achievement %', 'made', 'due', { min: LIMIT.lineAmber }), SMV = per('smv', 'SMV', 'earned', 'sewn'), NPT = share('nptp', 'NPT %', 'lost', 'available');
const MEASURES = (): Col[] => [sum('target', 'Target (pcs)'), sum('due', 'Target due (pcs)'), sum('output', 'Output (pcs)'), ACH(), SMV, EFF, sum('ot', 'Overtime (hours)', 1), sum('lost', 'Lost (min)'), NPT];
function head({ now, was }: IeInput): Kpi[] {
  const a = totals(now.days), b = totals(was.days), had = was.days.length > 0, k = (label: string, tone: Kpi['tone'], v: number | null, p: number | null, x: Partial<Kpi> = {}): Kpi => ({ label, tone, value: v, prev: had ? p : null, better: 'up', ...x });
  return [k('Output', 'done', a.output, b.output, { unit: 'pcs' }), k('Achievement', 'plan', a.achievement, b.achievement, { unit: '%', dec: 1 }), k('Efficiency', 'done', a.efficiency, b.efficiency, { unit: '%', dec: 1 }), k('Average SMV', 'ink', a.smv, b.smv, { dec: 2, better: undefined }), k('Overtime', 'mid', a.overtime, b.overtime, { unit: 'hours', better: 'down' }), k('NPT', 'balance', ratio(lost(now.stops), a.available), ratio(lost(was.stops), b.available), { unit: '%', dec: 1, better: 'down' })];
}
const pick = (rows: S[], name: (r: S) => string, f: (t: ReturnType<typeof totals>) => number | null, top = 12) => [...group(rows.filter(name), name)].map(([g, l]) => ({ name: g, v: r2(f(totals(l))) })).filter((x) => x.v !== null).sort((a, b) => b.v! - a.v!).slice(0, top);
const effChart = (rows: S[], span: Span, slots = slotsOf(span)): Chart => span.from === span.to
  ? { title: 'Efficiency by line (%)', data: pick(rows, (r) => r.line, (t) => t.efficiency), series: [['v', 'Efficiency %', 'GREEN']] }
  : { title: `Efficiency by ${slots.word} (%)`, line: true, data: slots.keys.map((d) => ({ name: slots.name(d), v: totals(rows.filter((r) => slots.of(r.date) === d)).efficiency })).filter((x) => x.v !== null), series: [['v', 'Efficiency %', 'GREEN']] };
const outChart = (rows: S[], span: Span): Chart => { const daily = span.from === span.to, slots = slotsOf(span), by = [...group(rows, daily ? (r) => r.line : (r) => slots.of(r.date))].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })); return { title: `Target and output by ${daily ? 'line' : slots.word} (pcs)`, data: by.map(([k, l]) => ({ name: daily ? k : slots.name(k), target: add(l, (r) => (r.hasTarget ? r.target : 0)), output: add(l, (r) => r.output) })), series: [['target', 'Target', 'BLUE'], ['output', 'Output', 'GREEN']] }; };
const reasonChart = (stops: Stop[]): Chart => ({ title: 'Lost minutes by reason', data: [...lostBy(stops, (s) => s.type)].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, v]) => ({ name, v: Math.round(v) })), series: [['v', 'Lost minutes', 'RED']] });

export function ieReport(id: IeId, x: IeInput): Report {
  const { now, span } = x, l = now.days;
  /** The same measures per floor, line or job. */
  const by = (key: (r: S) => string, first: (r: S) => Record<string, string | null>, stopKey: (s: Joined<Stop>) => string) => {
    const people = peopleSum(l, key), days = count(l, key, (r) => r.date), lines = count(l, key, (r) => r.key), lineDays = count(l, key, lineDay), lostMin = lostBy(now.stops, stopKey);
    return roll(l, key, first, base).map((r) => ({ ...r, people: people.get(r.id) || 0, days: days.get(r.id)?.size || 0, lineCount: lines.get(r.id)?.size || 0, lineDays: lineDays.get(r.id)?.size || 0, lost: lostMin.get(r.id) || 0 }) as Row);
  };
  if (id === 'daily') {
    const slots = slotsOf(span), rows = by((r) => slots.of(r.date), (r) => slots.first(r.date), (s) => slots.of(s.date)).sort(sortBy('date')); let t = 0, o = 0;
    for (const r of rows) { t += Number(r.target); o += Number(r.output); r.upTarget = t; r.upOutput = o; r.upBalance = o - t; }
    // What the period ends with when the working days that are left go like the ones behind.
    const worked = new Set(l.filter((r) => r.output > 0).map((r) => r.date)).size, forecast = worked && x.data.today < span.to ? Math.round((o / worked) * (worked + Math.max(0, workingDays({ from: x.data.today, to: span.to }) - 1))) : null;
    return { kpis: [...head(x), ...(forecast ? [{ label: 'Forecast to the end', value: forecast, unit: 'pcs', tone: 'plan' as const }] : [])], charts: [outChart(l, span), effChart(l, span)], rows, total: true, columns: [slots.col, plain('lineCount', 'Lines'), plain('people', slots.long ? 'People days' : 'People'), sum('target', 'Target (pcs)'), sum('output', 'Output (pcs)'), ACH(), plain('upTarget', 'Target up to date'), plain('upOutput', 'Output up to date'), plain('upBalance', 'Over / short'), SMV, EFF, per('prod', 'Pcs per person', 'output', 'people', 1), sum('ot', 'Overtime (hours)', 1), per('otp', 'OT per person (hours)', 'ot', 'people', 1), sum('lost', 'Lost (min)'), NPT] };
  }
  if (id === 'floors') return { kpis: head(x), charts: [{ title: 'Efficiency by floor (%)', data: pick(l, (r) => r.floor, (t) => t.efficiency), series: [['v', 'Efficiency %', 'GREEN']] }, { title: 'Output by floor (pcs)', data: pick(l, (r) => r.floor, (t) => t.output), series: [['v', 'Output', 'BLUE']] }], total: true, rows: by((r) => r.floor, (r) => ({ floor: r.floor }), (s) => s.floor).sort(sortBy('floor')), columns: [text('floor', 'Floor', 150), sum('lineCount', 'Lines'), plain('days', 'Days'), sum('people', 'People days'), per('avg', 'Output of a line a day', 'output', 'lineDays', 0), ...MEASURES(), per('otp', 'OT per person (hours)', 'ot', 'people', 1)] };
  if (id === 'lines') return { kpis: head(x), charts: [effChart(l, span), { title: 'Achievement by line (%)', data: pick(l, (r) => r.line, (t) => t.achievement), series: [['v', 'Achievement %', 'BLUE']] }], total: true, rows: by((r) => r.key, (r) => ({ floor: r.floor, line: r.line, buyer: r.buyer, jobs: job(r) }), (s) => s.key).sort(sortBy('floor', 'line')), columns: [text('floor', 'Floor', 130), text('line', 'Line', 70), text('buyer', 'Buyer', 130), text('jobs', 'Jobs', 190), sum('people', 'People days'), ...MEASURES()] };
  if (id === 'jobs') return { kpis: head(x), charts: [{ title: 'Efficiency by job (%)', data: pick(l.filter((r) => r.jobNo), job, (t) => t.efficiency), series: [['v', 'Efficiency %', 'GREEN']] }, { title: 'Output by buyer (pcs)', data: pick(l, (r) => r.buyer, (t) => t.output), series: [['v', 'Output', 'BLUE']] }], total: true, rows: by((r) => r.styleId || r.jobNo || 'none', (r) => ({ buyer: r.buyer, job: job(r) || 'No job', jobNo: r.jobNo, style: r.styleNo, ccd: r.ccd, line: r.line }), (s) => s.styleId || s.jobNo || 'none').sort(sortBy('buyer', 'job')), columns: [...JOB, text('style', 'Style', 130), date('ccd', 'CCD'), text('line', 'Lines', 110), plain('days', 'Days'), ...MEASURES()] };
  if (id === 'hours') return hours(x);
  if (id === 'people') return manpower(x);
  if (id === 'changes') return changeover(x);
  return npt(id, x);
}

/** Output and target of the 1st, 2nd, 4th and 8th hour and of the hours after them, as in the factory's hourly sheet. */
function hours(x: IeInput): Report {
  const { data, now, span } = x, H = data.setting.normalHours, perHour = new Map(data.plans.map((p) => [`${p.date}#${p.key}#${p.styleId}`, p.perHour])), all = Array.from({ length: H }, (_, i) => i + 1), marks = [1, 2, 4, 8].filter((h) => h <= H);
  const rows = [...group(now.days.filter((r) => Object.keys(r.hours).length), lineDay).values()].flatMap((l) => {
    const goal = (h: number) => Math.max(0, ...l.filter((r) => r.hours[h]).map((r) => perHour.get(`${r.date}#${r.key}#${r.styleId}`) || 0)), made = (h: number) => add(l, (r) => r.hours[h] || 0), used = [...new Set(l.flatMap((r) => Object.keys(r.hours).map(Number)))], over = used.filter((h) => h > H);
    // An hour that ran without output still had a target: that of the hours around it.
    const usual = Math.max(0, ...used.map(goal)), last = Math.max(...used), t = (h: number) => (h <= last ? goal(h) || usual : 0);
    return [{ r: l[0], jobs: [...new Set(l.map(job))].filter(Boolean).join(', '), v: { ...Object.fromEntries(all.flatMap((h) => [[`h${h}`, made(h)], [`t${h}`, t(h)], [`c${h}`, t(h) ? made(h) : 0]])), hot: add(over, made), tot: add(over, t), cot: add(over, (h) => (t(h) ? made(h) : 0)), sum: add(used, made) } }];
  });
  const out = roll(rows, (r) => r.r.key, (r) => ({ floor: r.r.floor, line: r.r.line, buyer: r.r.buyer, jobs: r.jobs }), (r) => r.v as Record<string, number>).sort(sortBy('floor', 'line')), low = { min: LIMIT.lineAmber };
  return {
    kpis: head(x), total: true, rows: out, charts: [{ title: 'Output by hour (pcs)', data: [...all.map((h) => ({ name: String(h), target: add(out, (r) => Number(r[`t${h}`])), output: add(out, (r) => Number(r[`h${h}`])) })), { name: 'OT', target: add(out, (r) => Number(r.tot)), output: add(out, (r) => Number(r.hot)) }], series: [['target', 'Target', 'BLUE'], ['output', 'Output', 'GREEN']] }, effChart(now.days, span)],
    columns: [text('floor', 'Floor', 130), text('line', 'Line', 70), text('buyer', 'Buyer', 120), text('jobs', 'Jobs', 170), ...all.map((h) => ({ ...sum(`h${h}`, `Hour ${h}`), narrow: true })), sum('hot', 'Overtime'), sum('sum', 'Total'), ...marks.map((h) => share(`p${h}`, `Hour ${h} %`, `c${h}`, `t${h}`, low)), share('pot', 'Overtime %', 'cot', 'tot', low)],
  };
}

function manpower({ now, was, span }: IeInput): Report {
  const ot = new Map<string, number>(), out = new Map<string, number>(); for (const r of now.days) { ot.set(lineDay(r), (ot.get(lineDay(r)) || 0) + r.overtime / 60); out.set(lineDay(r), (out.get(lineDay(r)) || 0) + r.output); }
  const daily = span.from === span.to, slots = slotsOf(span), one = (p: (typeof now.people)[number]) => ({ operators: p.operators, helpers: p.helpers, finishing: p.finishing, counted: p.counted, worked: p.workedHours || 0, hoursOf: p.workedHours ? 1 : 0, dayCount: 1, ot: ot.get(lineDay(p)) || 0, output: out.get(lineDay(p)) || 0 });
  const rows = roll(now.people, daily ? (p) => p.key : (p) => slots.of(p.date) + p.floor, (p) => (daily ? { floor: p.floor, line: p.line } : { ...slots.first(p.date), floor: p.floor }), one).sort(daily ? sortBy('floor', 'line') : sortBy('date', 'floor'));
  const k = (label: string, tone: Kpi['tone'], f: (s: IeSet) => number, x: Partial<Kpi> = {}): Kpi => ({ label, tone, value: f(now), prev: was.people.length ? f(was) : null, ...x }), days = (s: IeSet) => Math.max(1, new Set(s.people.map((p) => p.date)).size);
  return {
    kpis: [k('People a day', 'plan', (s) => add(s.people, (p) => p.counted) / days(s)), k('Operators a day', 'plan', (s) => add(s.people, (p) => p.operators) / days(s)), k('Helpers a day', 'plan', (s) => add(s.people, (p) => p.helpers) / days(s)), k('Overtime', 'mid', (s) => add(s.days, (r) => r.overtime) / 60, { unit: 'hours', better: 'down' })],
    charts: [{ title: daily ? 'People by line' : slots.long ? 'People days by month' : 'People by day', stack: true, data: [...group(now.people, daily ? (p) => p.line : (p) => slots.of(p.date))].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })).map(([d, l]) => ({ name: daily ? d : slots.name(d), o: add(l, (p) => p.operators), h: add(l, (p) => p.helpers), f: add(l, (p) => p.finishing) })), series: [['o', 'Operators', 'BLUE'], ['h', 'Helpers', 'AMBER'], ['f', 'Finishing', 'GREEN']] }],
    columns: [...(daily ? [] : [slots.col]), text('floor', 'Floor', 150), ...(daily ? [text('line', 'Line', 80)] : [sum('dayCount', 'Lines')]), sum('operators', 'Operators'), sum('helpers', 'Helpers'), sum('finishing', 'Finishing'), sum('counted', 'Counted people'), per('hoursAvg', 'Hours worked', 'worked', 'hoursOf', 1), sum('ot', 'Overtime (hours)', 1), per('otp', 'OT per person (hours)', 'ot', 'counted', 1), sum('output', 'Output (pcs)'), per('prod', 'Pcs per person', 'output', 'counted', 1)], rows, total: true,
  };
}

function npt(id: 'npt-reason' | 'npt-line' | 'npt', x: IeInput): Report {
  const { now, was, span } = x, l = counted(now.stops), p = counted(was.stops), all = add(l, (s) => s.lost), available = totals(now.days).available, k = (label: string, tone: Kpi['tone'], v: number | null, prev: number | null, y: Partial<Kpi> = {}): Kpi => ({ label, tone, value: v, prev: p.length ? prev : null, better: 'down', ...y });
  const kpis = [k('Lost minutes', 'balance', all, add(p, (s) => s.lost), { unit: 'min' }), k('NPT', 'balance', ratio(all, available), ratio(add(p, (s) => s.lost), totals(was.days).available), { unit: '%', dec: 1 }), k('Stoppages', 'mid', l.length, p.length), k('Lines stopped', 'mid', new Set(l.map((s) => s.key)).size, new Set(p.map((s) => s.key)).size)], slots = slotsOf(span), days = slots.keys.filter((d) => l.some((s) => slots.of(s.date) === d));
  const charts: Chart[] = [reasonChart(l), span.from === span.to ? { title: 'Lost minutes by line', data: [...lostBy(l, (s) => s.line)].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name, v]) => ({ name, v })), series: [['v', 'Lost minutes', 'RED']] } : { title: `Lost minutes by ${slots.word}`, data: days.map((d) => ({ name: slots.name(d), v: add(l.filter((s) => slots.of(s.date) === d), (s) => s.lost) })), series: [['v', 'Lost minutes', 'RED']] }], byDays = days.length > 1 ? days.map((d): Col => ({ ...sum(`d:${d}`, slots.name(d)), width: slots.long ? 95 : 70, narrow: true })) : [];
  if (id === 'npt') return { kpis, charts, total: true, columns: [date(), text('floor', 'Floor', 130), text('line', 'Line', 70), text('type', 'Reason', 190), ...JOB, text('hour', 'Hour', 60), sum('minutes', 'Stopped (min)'), plain('people', 'People'), sum('lost', 'Lost (min)'), text('machine', 'Machine', 130), text('responsible', 'Responsible', 130), text('remarks', 'Remarks', 220), text('by', 'Entered by', 120)], rows: l.map((s): Row => ({ id: s.id, date: s.date, floor: s.floor, line: s.line, type: s.type, buyer: s.buyer, job: job(s), jobNo: s.jobNo, hour: s.hour ? String(s.hour) : '', minutes: s.minutes, people: s.people, lost: s.lost, machine: s.machine, responsible: s.responsible, remarks: s.remarks, by: s.by })).sort(sortBy('date', 'floor', 'line')) };
  const reason = id === 'npt-reason', have = new Map<string, number>(); for (const r of now.days) if (r.earned !== null && r.available) have.set(r.key, (have.get(r.key) || 0) + r.available);
  const rows = roll(l, reason ? (s) => s.type : (s) => s.key, (s) => (reason ? { type: s.type } : { floor: s.floor, line: s.line, type: s.type }), (s) => ({ times: 1, minutes: s.minutes || 0, lost: s.lost, [`d:${slots.of(s.date)}`]: s.lost })).map((r) => ({ ...r, part: ratio(Number(r.lost), all), available: reason ? null : have.get(r.id) || 0, ...(reason ? { nptp: ratio(Number(r.lost), available) } : {}) }) as Row).sort(sortBy('-lost'));
  return { kpis, charts, total: true, rows, columns: [...(reason ? [text('type', 'Reason', 220)] : [text('floor', 'Floor', 130), text('line', 'Line', 70)]), sum('times', 'Times'), sum('minutes', 'Stopped (min)'), sum('lost', 'Lost (min)'), { ...plain('part', 'Share %', 1), pct: true }, reason ? { ...plain('nptp', 'NPT %', 2), pct: true } : NPT, ...byDays, ...(reason ? [] : [text('type', 'Reasons', 320)])] };
}

function changeover({ now, was, span }: IeInput): Report {
  const slots = slotsOf(span), live = (l: Joined<Change>[]) => l.filter((c) => !c.voidedAt), l = live(now.changes), p = live(was.changes), timed = (x: Joined<Change>[]) => x.filter((c) => c.standard), had = p.length > 0;
  const k = (label: string, tone: Kpi['tone'], f: (x: Joined<Change>[]) => number | null, y: Partial<Kpi> = {}): Kpi => ({ label, tone, value: f(l), prev: had ? f(p) : null, ...y }), missing = newJobs(now.days).filter((r) => !l.some((c) => c.key === r.key && c.styleId === r.styleId && c.date === r.date)).length;
  return {
    kpis: [k('Changeovers', 'plan', (x) => x.length), k('Average time', 'mid', (x) => ratio(add(x, (c) => c.actual), x.length, 1), { unit: 'min', better: 'down' }), k('Within the standard', 'done', (x) => ratio(timed(x).filter((c) => c.actual <= c.standard!).length, timed(x).length), { unit: '%', better: 'up' }), k('Over the standard', 'balance', (x) => add(timed(x), (c) => Math.max(0, c.actual - c.standard!)), { unit: 'min', better: 'down' }), { label: 'Not entered', value: missing, tone: 'balance' }],
    charts: [{ title: `Standard and actual time by ${span.from === span.to ? 'line' : slots.word} (min)`, data: [...group(l, span.from === span.to ? (c) => c.line : (c) => slots.of(c.date))].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })).map(([d, x]) => ({ name: span.from === span.to ? d : slots.name(d), s: add(x, (c) => c.standard || 0), a: add(x, (c) => c.actual) })), series: [['s', 'Standard', 'BLUE'], ['a', 'Actual', 'RED']] }],
    columns: [date(), ...JOB, text('style', 'Style', 130), plain('smv', 'SMV', 2), text('floor', 'Floor', 130), text('line', 'Line', 70), text('previous', 'Previous job', 120), text('start', 'Start', 65), text('good', 'First good piece', 90), sum('standard', 'Standard (min)'), sum('actual', 'Actual (min)'), sum('loss', 'Loss (min)'), share('ach', 'Achievement %', 'standard', 'timed'), text('reason', 'Reason', 230), text('responsible', 'Responsible', 130)],
    rows: l.map((c): Row => ({ id: c.id, date: c.date, buyer: c.buyer, job: job(c), jobNo: c.jobNo, style: c.styleNo, smv: c.smv || null, floor: c.floor, line: c.line, previous: c.previousJob, start: c.start, good: c.firstGood, standard: c.standard, actual: c.actual, timed: c.standard ? c.actual : 0, loss: c.standard ? Math.max(0, c.actual - c.standard) : null, reason: c.reason, responsible: c.responsible })).sort(sortBy('date', 'floor', 'line')), total: true,
  };
}
