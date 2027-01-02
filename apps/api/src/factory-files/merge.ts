import { buyerName } from '../buyer-name';
import { addDays, colourKey, firstJob, jobKeys, jobName, text } from './cells';
import { Kind, Piece, TNA_DAYS } from './readers';

/**
 * Joins the reports by job number. No database here: what goes in is the newest file of every report, what comes out is every job
 * with what each section knows about it. A job that only some sections have is taken with what there is.
 */
export type Move = { date: string; process: string; colour: string; qty: number; line?: string; factory?: string; party?: string; po?: string; mode?: string; challan?: string; cartons?: number; opening?: boolean; /** no report has it: the ship date is over, so it counts as shipped */ assumed?: boolean };
export type Segment = { factory: 'NFL' | 'NCL'; line: string; nth: number; start: string; end: string; qty: number; machines: number; note?: string };
export type Job = {
  key: string; jobNo: string; buyer: string; brand: string; /** heading of the execution report: it names the sub-brand */ group: string; style: string; item: string; desc: string; qty: number; merch: string; factory: 'NFL' | 'NCL'; floor: string; lineText: string;
  dates: Partial<Record<(typeof TNA_DAYS)[number], string>>; approved: boolean; status: string; remarks: string; pp: string; ppSent: string; printEmb: 'Print' | 'Embroidery' | 'Print + Embroidery' | 'None'; printEmbDesc: string; printPos: string; embPos: string;
  fabricReq: number; fabricRcv: number; trims: { status: string; due: string; remarks: string } | null; size: any; bulletin: any; ship: string;
  colours: { colour: string; qty: number }[]; /** the colours come from the fabric plan, the pieces are shared by kg */ colourGuess: boolean;
  plan: Segment[]; moves: Move[]; from: string[]; totals: { cut: number; input: number; sewn: number; shipped: number };
};
/** What two reports say differently, or what has no job: it is shown to a person, never dropped. */
/** The pieces of a job that the Cutting report does not list. Job 360 looks for this name, and the migration cutting_in_part uses it too. */
export const NOT_LISTED = 'Not in Cutting report';
export type Differ = { what: 'EXPORT_NO_JOB' | 'EXPORT_OVER' | 'SEWN_OVER_INPUT' | 'SEWN_OVER_CUT' | 'CUT_PART'; job: string; buyer: string; style: string; /** what the first section says */ says: number; /** what the other one says */ other: number };
export type Merged = { jobs: Job[]; asOf: string; notes: Record<string, number>; differ: Differ[]; mis: MisRow[]; quality: QualityRow[] };
export type MisRow = { date: string; key: string; keys: string[]; row: any };
export type QualityRow = { kind: Kind; date: string; key: string; row: any };
type Data = Partial<Record<Kind, any[]>>;

const sum = <T>(l: T[], f: (x: T) => number) => l.reduce((a, x) => a + f(x), 0);
/** A figure far above its own order is a typing mistake of the sheet. */
const fair = (r: any, j: { qty: number }, f: 'sewn' | 'shipped') => (r[f] && r[f] <= (r.qty || j.qty) * 1.15 ? (r[f] as number) : 0);
const dates_ = (l: any[] = []) => [...new Set(l.map((x) => x.date as string))].sort();
const sunday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() === 0;
export function workDays(from: string, to: string) { const out: string[] = []; for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) if (!sunday(d)) out.push(d); return out.length ? out : [from]; }
/** Shares a quantity by weights, in whole pieces that add up. */
export function share(total: number, weights: number[]) {
  const all = weights.reduce((a, x) => a + x, 0); if (!weights.length) return []; const w = all > 0 ? weights : weights.map(() => 1), s = all > 0 ? all : w.length; let sofar = 0, given = 0;
  return w.map((x) => { sofar += x; const upTo = Math.round((total * sofar) / s), q = upTo - given; given = upTo; return q; });
}
/** Group headings of the execution report name the buyer in many ways: "Bestseller -ONLY (Jersey) …", "OVS -UPIM Womens". */
const KNOWN: [RegExp, string][] = [[/only ?(&|and) ?sons|\bons\b/i, 'Only & Sons'], [/name ?-?it|\bnmt\b/i, 'Name It'], [/\bonly\b|\bonl\b/i, 'ONLY'], [/\bovs\b|up[i]?[iu]m/i, 'OVS'], [/\butg\b/i, 'UTG'], [/new ?look/i, 'New Look'], [/lewin/i, 'T.M Lewin'], [/maurice/i, 'Maurices'], [/sel?l?fridge/i, 'Miss Selfridge'], [/sains?b/i, "Sainsbury's"], [/anthony/i, "Anthony's"], [/guess/i, 'Guess']];
export const buyerOf = (raw: string) => { const n = buyerName(raw); return KNOWN.some(([, k]) => k === n) ? n : KNOWN.find(([re]) => re.test(raw))?.[1] || n; };
const styleTokens = (v: unknown) => { const t = text(v).toUpperCase().split(/[\/+,&\s]+/).filter((x) => x.length > 2); return [...new Set(t.flatMap((x) => { const base = x.split('-')[0]; return base.length >= 6 && base !== x ? [x, base] : [x]; }))]; };

/** "BAD1468mamaAJ" of the T&A is "BAD1468AJ" in the export report. */
const bareStyle = (x: string) => x.replace(/^([A-Z]{2,}\d{3,})(?:MAMA|NURS|M(?=[A-Z]))/, '$1');
const stylesOf = (v: unknown) => [...new Set(styleTokens(v).flatMap((x) => [x, bareStyle(x)]))];
/** One line of the plan sheet → a line for every job in it, one after the other by quantity. */
function segments(d: Data, today: string) {
  const by = new Map<string, Segment[]>();
  for (const [kind, factory] of [['LINE_PLAN_NFL', 'NFL'], ['LINE_PLAN_NCL', 'NCL']] as const) for (const r of d[kind] || []) {
    const days = workDays(r.start, r.end), all = sum(r.qty as number[], (x) => x), weights: number[] = all ? r.qty : r.jobs.map(() => 1), total = sum(weights, (x) => x); let at = 0;
    r.jobs.forEach((key: string, i: number) => {
      const from = Math.min(days.length - 1, Math.floor((at / total) * days.length)); at += weights[i]; const to = Math.max(from, Math.min(days.length - 1, Math.ceil((at / total) * days.length) - 1));
      const s: Segment = { factory, line: r.line, nth: r.nth, start: days[from], end: days[to], qty: r.qty[i], machines: r.machines, note: r.note };
      const l = by.get(key) || [], had = l.find((x) => x.factory === factory && x.line === s.line && x.nth === s.nth && s.start >= x.start && s.start <= addDays(x.end, 4));
      if (had) { had.qty = s.start.slice(0, 7) !== had.start.slice(0, 7) ? Math.max(had.qty, s.qty) : had.qty + s.qty; if (s.end > had.end) had.end = s.end; had.machines ||= s.machines; } else l.push(s);
      by.set(key, l);
    });
  }
  // A job that is planned again keeps the plan that is running or to come; a plan that is over stays only when there is no other.
  for (const [k, l] of by) { const open = l.filter((x) => x.end >= today); if (open.length && open.length < l.length && sum(open, (x) => x.qty) > 0) by.set(k, [...l.filter((x) => x.end < today && x.end >= addDays(today, -45)), ...open]); }
  return by;
}

/** The ship date of a job, the later one when it has an extension or several deliveries. */
export const lastDate = (j: Job) => [j.ship, j.dates.exFactory].filter(Boolean).sort().pop() || '';
/** `shippedTo`: jobs with a ship date up to this day have left the factory, whatever the reports still say. */
export function mergeFiles(pieces: Piece[], today: string, shippedTo = ''): Merged {
  const d: Data = {}, dates: Partial<Record<Kind, string>> = {}, notes: Record<string, number> = {}, note = (k: string, n = 1) => { notes[k] = (notes[k] || 0) + n; }, differ: Differ[] = [];
  const newest = pieces.filter((p) => p.kind === 'CUTTING').map((p) => p.date).sort().pop() || '';
  // The totals of cutting, print and input come from the newest report, the pieces of each day from the report of that day.
  const daily = new Map<string, any[]>(); for (const p of pieces) if (p.kind === 'CUTTING') for (const r of p.rows) if (r.cutToday || r.sentToday || r.backToday || r.inToday) daily.set(r.key, [...(daily.get(r.key) || []), { ...r, date: p.date }]);
  for (const p of pieces) { if (p.kind === 'CUTTING' && p.date !== newest) continue; d[p.kind] = [...(d[p.kind] || []), ...p.rows]; if (p.date > (dates[p.kind] || '')) dates[p.kind] = p.date; }
  const asOf = [newest, dates.EXPORT, dates.MIS].filter(Boolean).sort().pop() || today, yesterday = addDays(asOf, -1), cap = (x: string | undefined, max = yesterday) => (x && x < max ? x : max);
  const group = (rows: any[] = []) => { const m = new Map<string, any[]>(); for (const r of rows) { const l = m.get(r.key); if (l) l.push(r); else m.set(r.key, [r]); } return m; };
  const ta = group(d.TNA), tm = group(d.TNA_MONTHS), pes = group(d.EXECUTION), cut = group(d.CUTTING), plan = segments(d, today), size = group(d.SIZE_SET), trims = group(d.TRIMS_STATUS), bul = group(d.BULLETIN);
  const fab = new Map<string, any[]>(); for (const r of d.FABRIC || []) { const k = firstJob(r.j); if (k) fab.set(k, [...(fab.get(k) || []), r]); }

  const live = [...plan].filter(([, l]) => l.some((s) => s.end >= `${today.slice(0, 7)}-01`)).map(([k]) => k), jobs = new Map<string, Job>();
  for (const key of new Set([...ta.keys(), ...tm.keys(), ...pes.keys(), ...cut.keys(), ...live])) {
    const t = ta.get(key)?.[0], m = tm.get(key)?.[0], a = { ...m, ...t }, e = pes.get(key) || [], c = cut.get(key) || [], segs = (plan.get(key) || []).sort((x, y) => x.start.localeCompare(y.start)), z = size.get(key)?.slice(-1)[0], tr = trims.get(key)?.[0], last = e[e.length - 1];
    // Order quantity: merchandising's T&A first. The execution report may hold a job on two rows, for two deliveries or for top and bottom.
    const cutQty = sum(c, (r) => r.qty || 0), eQty = sum(e, (r) => r.qty || 0), planQty = Math.max(0, ...segs.map((s) => s.qty)), qty = a.qty || eQty || cutQty || planQty; if (!qty) { note('noQuantity'); continue; }
    const raw = a.buyer || c[0]?.buyer || last?.head || '', buyer = buyerOf(raw) || 'Buyer not given', floorText = `${a.floor || ''} ${a.line || ''} ${last?.line || ''}`;
    const factory: 'NFL' | 'NCL' = segs.length ? segs[segs.length - 1].factory : /NCL|\bN\/[123]\b/i.test(floorText) ? 'NCL' : 'NFL';
    const print = !!(a.printPos || a.printStart || e.some((r) => r.print)), emb = !!(a.embPos || a.embStart || e.some((r) => r.emb && !/^p\b|print/i.test(r.emb))), sent = c.some((r) => r.sent);
    const job: Job = {
      key, jobNo: jobName(key), buyer, brand: raw, group: last?.head || '', style: a.style || c[0]?.style || last?.style || 'Not given', item: a.item || last?.item || '', desc: a.desc || last?.item || last?.name || '', qty, merch: a.merch || '', factory, floor: a.floor || '', lineText: a.line || last?.line || '',
      dates: Object.fromEntries(TNA_DAYS.filter((k) => a[k]).map((k) => [k, a[k]])), approved: !!(t || m), status: t?.status || z?.status || '', remarks: a.remarks || last?.remarks || '', pp: t?.pp || z?.pp || '', ppSent: /^\d{4}-/.test(t?.ppSent || '') ? t.ppSent : z?.ppSent || '',
      printEmb: emb && (print || sent) ? (print ? 'Print + Embroidery' : 'Embroidery') : print || (sent && !emb) ? 'Print' : 'None', printPos: a.printPos || '', embPos: a.embPos || '', printEmbDesc: a.peDesc || [a.printPos || e.find((r) => r.print)?.print, a.embPos || e.find((r) => r.emb)?.emb].filter(Boolean).join(' · '),
      fabricReq: a.fabricReq || 0, fabricRcv: t?.fabRcv || 0, trims: tr ? { status: tr.status || '', due: tr.due || '', remarks: tr.remarks || '' } : null, size: z || null, bulletin: bul.get(key)?.slice(-1)[0] || null, ship: last?.ship || last?.firstShip || a.ccd || a.exFactory || '',
      colours: [], colourGuess: false, plan: segs, moves: [], from: [t && 'TNA', m && 'TNA_MONTHS', e.length && 'EXECUTION', c.length && 'CUTTING', segs.length && 'LINE_PLAN', fab.has(key) && 'FABRIC'].filter(Boolean) as string[], totals: { cut: 0, input: 0, sewn: 0, shipped: 0 },
    };
    const col = new Map<string, { colour: string; qty: number }>(), put = (colour: string, q: number) => { const k = colourKey(colour) || 'x', had = col.get(k); if (had) had.qty += q; else col.set(k, { colour: text(colour).slice(0, 120), qty: q }); };
    if (c.length) c.forEach((r) => put(r.colour, r.qty || 0));
    else { const f = (fab.get(key) || []).filter((r) => r.c); const kgOf = new Map<string, number>(); for (const r of f) kgOf.set(r.c, (kgOf.get(r.c) || 0) + (r.rb || r.rt || 0)); share(qty, [...kgOf.values()]).forEach((q, i) => put([...kgOf.keys()][i], q)); job.colourGuess = col.size > 1; }
    job.colours = [...col.values()].filter((x) => x.qty > 0 || c.length); if (!job.colours.length) job.colours = [{ colour: 'All colours', qty }];
    jobs.set(key, job);
  }

  // ---------- which job a line, a style or a short job number means ----------
  const byBase = new Map<string, Job[]>(); for (const j of jobs.values()) { const b = j.key.split('|')[0]; byBase.set(b, [...(byBase.get(b) || []), j]); }
  // The sections write the style of a job in different ways, so it is known by every name it has in any report.
  const byStyle = new Map<string, Job[]>(); for (const j of jobs.values()) for (const s of new Set([j.style, ...[ta, tm, pes, cut].flatMap((g) => (g.get(j.key) || []).map((r) => r.style)), ...(fab.get(j.key) || []).map((r) => r.st)].flatMap(stylesOf))) byStyle.set(s, [...(byStyle.get(s) || []), j]);
  /** "271PJA416SP" is a delivery of style 271PJA416: a name that is longer by at most three signs. */
  const jobsOfStyle = (style: unknown) => { const all = stylesOf(style).flatMap((s) => byStyle.get(s) || []); return [...new Set(all.length ? all : stylesOf(style).flatMap((s) => [1, 2, 3].map((n) => s.slice(0, -n)).filter((x) => x.length >= 9 && /[A-Z]/.test(x)).flatMap((x) => byStyle.get(x) || [])))]; };
  const cutOf = (key: string) => sum(cut.get(key) || [], (r) => r.cut || 0);
  const inputOf = (key: string) => sum(cut.get(key) || [], (r) => r.input || 0);
  /** MIS writes "NMT-50017" for the lot that is on the line now: the lot with a plan on that day, then the one with input. */
  const lotFor = (key: string, date: string) => {
    const base = key.split('|')[0], list = byBase.get(base) || []; if (key.includes('|') && jobs.has(key)) return key; if (list.length <= 1) return list[0]?.key || '';
    const near = (j: Job) => Math.min(...j.plan.map((s) => (date < s.start ? Date.parse(s.start) - Date.parse(date) : date > s.end ? Date.parse(date) - Date.parse(s.end) : 0) / 864e5), 999);
    return [...list].sort((x, y) => near(x) - (inputOf(x.key) ? 6 : 0) - (near(y) - (inputOf(y.key) ? 6 : 0)))[0].key;
  };

  // ---------- shipment ----------
  const shipped = new Map<string, number>(), ships = new Map<string, any[]>(), /** Top and bottom of a set stand on two rows of the execution report, each with the full order: they count once. */
    scale = (j: Job) => { const q = sum(pes.get(j.key) || [], (r) => r.qty || 0); return q > j.qty * 1.3 ? j.qty / q : 1; }, booked = (j: Job) => Math.round(sum(pes.get(j.key) || [], (r) => fair(r, j, 'shipped')) * scale(j)),
    /** pieces that left before the months of the export files */ before = (j: Job) => { const first = [...dates_(d.EXPORT)][0] || '9'; const l = (pes.get(j.key) || []).filter((r) => r.shipped && (r.ship || r.revised || r.firstShip || '') < first); return Math.round(sum(l, (r) => fair(r, j, 'shipped')) * scale(j)); };
  const left = new Map<string, number>(), over = new Map<string, Differ>(), lost = (what: Differ['what'], x: any, job: string, q: number) => { const k = `${what}|${x.buyer}|${x.style}`, had = over.get(k); if (had) had.says += q; else over.set(k, { what, job, buyer: buyerOf(x.buyer), style: text(x.style), says: q, other: 0 }); };
  for (const x of [...(d.EXPORT || [])].sort((p, q) => p.date.localeCompare(q.date))) {
    const who = buyerOf(x.buyer), all = jobsOfStyle(x.style), same = all.filter((j) => j.buyer === who), list = same.length ? same : all; if (!list.length) { note('exportWithoutJob', x.qty); lost('EXPORT_NO_JOB', x, '', x.qty); continue; }
    // A repeat style has several jobs: first the one whose ship date is nearest, and what is more than its order goes to the next one.
    // No more leaves than was cut, where Cutting has the job.
    const room = (j: Job) => left.get(j.key) ?? Math.min(Math.round(j.qty * 1.05), cutOf(j.key) || Infinity) - before(j), gap = (j: Job) => Math.abs(Date.parse(j.ship || j.dates.ccd || '2030-01-01') - Date.parse(x.date)); let rest: number = x.qty;
    for (const j of [...list].sort((p, q) => gap(p) - gap(q))) { const q = Math.min(rest, Math.max(0, room(j))); if (q <= 0) continue; left.set(j.key, room(j) - q); ships.set(j.key, [...(ships.get(j.key) || []), { ...x, qty: q, cartons: q === x.qty ? x.cartons : undefined }]); rest -= q; if (!rest) break; }
    if (rest) { note('exportMoreThanOrder', rest); lost('EXPORT_OVER', x, [...list].sort((p, q) => gap(p) - gap(q))[0].jobNo, rest); }
  }
  for (const j of jobs.values()) { const exp = sum(ships.get(j.key) || [], (x) => x.qty); const both = exp + before(j); shipped.set(j.key, both > j.qty * 1.1 ? Math.max(exp, booked(j)) : Math.max(both, booked(j))); note('exportMatched', exp); }

  // ---------- sewing of every line and day (MIS) ----------
  const mis: MisRow[] = [], made = new Map<string, { date: string; line: string; qty: number }[]>(), running = new Map<string, { line: string; wip: number }>(), lastDay = dates.MIS || '';
  for (const r of pieces.filter((p) => p.kind === 'MIS').sort((p, q) => p.date.localeCompare(q.date)).flatMap((p) => p.rows.map((row) => ({ date: p.date, row })))) {
    const keys = [...new Set(jobKeys(r.row.job).map((k) => lotFor(k, r.date)).filter(Boolean))]; if (!keys.length) { note('misWithoutJob'); continue; } mis.push({ date: r.date, key: keys[0], keys, row: r.row });
    // Two jobs on one line on one day: the pieces go to the first until its order is sewn, then to the next.
    let rest: number = r.row.made || 0; const lots = keys.flatMap((k) => (byBase.get(k.split('|')[0]) || []).map((j) => j.key).filter((k2) => !keys.includes(k2) && (inputOf(k2) || pes.has(k2))));
    for (const k of [...keys, ...lots]) { const l = made.get(k) || [], full = Math.round(jobs.get(k)!.qty * 1.04) - sum(l, (x) => x.qty), q = Math.min(rest, Math.max(0, full)); if (q > 0) { l.push({ date: r.date, line: r.row.line, qty: q }); made.set(k, l); rest -= q; } }
    if (rest) note('misMoreThanOrder', rest); note('misMade', r.row.made || 0);
    if (r.date === lastDay) for (const k of keys) { const had = running.get(k); running.set(k, { line: had?.line || r.row.line, wip: (had?.wip || 0) + Math.round((r.row.wip || r.row.tgt || r.row.made || 0) / keys.length) }); }
  }

  // ---------- pieces of every step ----------
  for (const j of jobs.values()) {
    const c = cut.get(j.key) || [], e = pes.get(j.key) || [], own = made.get(j.key) || [], sewnNow = sum(own, (x) => x.qty), known = shipped.get(j.key) || 0, said = Math.round(sum(e, (r) => fair(r, j, 'sewn')) * scale(j)), run = running.get(j.key);
    let input = sum(c, (r) => r.input || 0), cutAll = sum(c, (r) => r.cut || 0);
    // Sewn: the planning report, never less than what the lines have made or what has left. Input without any sewing figure is sewn, but for a day's work on the line.
    let sewn = Math.max(said, known, sewnNow);
    if (input > 0 && !run && sewn < input) { const onLine = j.plan.some((s) => s.start <= asOf && s.end >= asOf), dayWork = onLine ? Math.round(j.qty / Math.max(1, sum(j.plan, (s) => workDays(s.start, s.end).length))) : 0; sewn = Math.max(sewn, said && onLine ? said : input - Math.min(input, dayWork)); }
    if (run && input > sewn && !said) sewn = Math.max(sewn, input - run.wip);
    // The ship date with its extension is over: the job has left. The T&A report empties the figures of a job that is finished, so "Cut Ok" without any pieces means the same.
    // A job that is on a line now, or that the line plan still holds, has not left.
    const due = lastDate(j), busy = !!run || j.plan.some((s) => s.end >= asOf), emptied = /^cut ok/i.test(j.status) && !cutAll && !input && !sewn && due < asOf;
    let S = known; if (due && S < j.qty * 0.97 && (emptied || due <= shippedTo)) { if (busy) note('dueButOnLine'); else { note('assumedShipped'); if (!sewn && !emptied) note('assumedNotSewn'); sewn = Math.max(sewn, j.qty); S = sewn; note('assumedPieces', S - known); } }
    // Cutting's own count of the cut pieces stands. Nothing is sewn that was not cut; what was sewn has been given to the line, also when the input sheet is behind.
    // Unless the Cutting report holds only a part of the order: then the pieces it leaves out stand apart, under no colour's name.
    const cutSaid = cutAll, inSaid = input, listed = sum(c, (r) => r.qty || 0), part = cutSaid > 0 && listed < j.qty * 0.9 && Math.max(said, sewnNow) > cutSaid;
    if (part) { differ.push({ what: 'CUT_PART', job: j.jobNo, buyer: j.buyer, style: j.style, says: cutSaid, other: sewn }); note('cuttingInPart'); j.colours.push({ colour: NOT_LISTED, qty: j.qty - listed }); }
    else if (cutSaid && sewn > cutSaid) { differ.push({ what: 'SEWN_OVER_CUT', job: j.jobNo, buyer: j.buyer, style: j.style, says: cutSaid, other: sewn }); note('sewnAboveCut'); sewn = cutSaid; S = Math.min(S, sewn); }
    if (sewn > input) { if (!part && c.length && (input || cutSaid)) { note('inputRaised'); differ.push({ what: 'SEWN_OVER_INPUT', job: j.jobNo, buyer: j.buyer, style: j.style, says: inSaid, other: sewn }); } input = sewn; } if (input > cutAll) cutAll = input;
    const colours = j.colours, n = colours.length, row = (i: number, f: string) => (c.length ? sum(c.filter((r) => colourKey(r.colour) === (colourKey(colours[i].colour) || 'x')), (r) => r[f] || 0) : 0), weights = colours.map((x) => x.qty);
    const fit = (total: number, base: number[], max?: number[]) => { // spreads a total over the colours, near the known figures and never above the step before
      const have = sum(base, (x) => x); let out = have ? (total >= have ? base.map((b, i) => b + share(total - have, weights)[i]) : share(total, base)) : share(total, weights); if (!max) return out;
      let over = 0; out = out.map((q, i) => { const m = Math.min(q, max[i]); over += q - m; return m; }); for (let i = 0; i < out.length && over > 0; i++) { const g = Math.min(over, max[i] - out[i]); out[i] += g; over -= g; } return out;
    };
    const idx = [...Array(n).keys()], shipC0 = fit(S, []), most = cutSaid ? idx.map((i) => (part && i === n - 1 ? Math.max(0, sewn - cutSaid) : row(i, 'cut'))) : undefined, sewnC = fit(sewn, idx.map((i) => row(i, 'input')), most);
    const inC = idx.map((i) => Math.max(row(i, 'input'), sewnC[i])), cutC = idx.map((i) => Math.max(row(i, 'cut'), inC[i])), shipC = fit(S, shipC0, sewnC);
    { const extra = input - sum(inC, (x) => x); if (extra > 0) fit(extra, [], most?.map((q, i) => Math.max(0, q - inC[i]))).forEach((q, i) => { inC[i] += q; cutC[i] = Math.max(cutC[i], inC[i]); }); }
    j.totals = { cut: sum(cutC, (x) => x), input: sum(inC, (x) => x), sewn: sum(sewnC, (x) => x), shipped: sum(shipC, (x) => x) };
    const add = (m: Move) => { if (m.qty > 0) j.moves.push(m); }, line = run?.line || own[own.length - 1]?.line || '', plan0 = j.plan[0], lineOf = line || (plan0 ? `${plan0.line}#${plan0.nth}` : ''), factory = j.factory;
    // What was done before the daily reports begin has no day of its own. It gets the day of the T&A; without one, or when the work was ahead of it, a usual distance to the next step.
    const exps = (ships.get(j.key) || []).map((x) => x.date).sort(), before = (d: string, days: number) => addDays(d, -days), early_ = (x: string | undefined, max: string) => (x && x <= max ? x : max);
    const shipDay = [e.map((r) => r.ship || r.revised || r.exFactory || r.firstShip).filter(Boolean).sort().pop(), j.dates.exFactory, j.ship, exps[0]].filter((x): x is string => !!x && x <= yesterday)[0] || yesterday, firstSewn = own.map((x) => x.date).sort()[0];
    const goodsOut = exps[0] && exps[0] < shipDay ? exps[0] : shipDay, sewDay = early_(j.dates.sewEnd, firstSewn ? before(firstSewn, 1) : S > 0 || j.ship < asOf ? before(goodsOut, 4) : before(yesterday, 7)), inDay = early_(j.dates.sewStart, before(sewDay, firstSewn && !(sewn > sewnNow) ? 1 : 5)), backDay = early_(j.dates.printEnd || j.dates.embEnd, before(inDay, 1)), sentDay = early_(j.dates.printStart || j.dates.embStart, before(backDay, 4)), cutDay = early_(j.dates.cutEnd, before(j.printEmb === 'None' ? inDay : sentDay, 1));
    const D = { cut: cutDay, sent: sentDay, back: backDay, input: inDay, sew: sewDay, ship: goodsOut };
    const pe = j.printEmb, sendP = pe === 'Embroidery' ? 'EMB' : 'PRINT';
    const party = text(c.find((r) => r.party)?.party);
    idx.forEach((i) => {
      const colour = colours[i].colour, day = (process: string, total: number, field: string, when: string, extra: Partial<Move> = {}) => {
        let left = total; for (const r of (daily.get(j.key) || []).filter((r) => colourKey(r.colour) === (colourKey(colour) || 'x')).sort((x, y) => y.date.localeCompare(x.date))) { const q = Math.min(r[field] || 0, left); add({ date: r.date, process, colour, qty: q, factory, ...extra }); left -= q; }
        add({ date: when, process, colour, qty: left, opening: true, factory, ...extra });
      };
      day('CUT', cutC[i], 'cutToday', D.cut);
      if (pe !== 'None') {
        const back = Math.min(cutC[i], Math.max(row(i, 'back'), inC[i])), sent = Math.min(cutC[i], Math.max(row(i, 'sent'), back)); if (inC[i] > row(i, 'back') && row(i, 'back')) note('printBackRaised');
        day(`${sendP}_SEND`, sent, 'sentToday', D.sent, { party }); day(`${sendP}_RECEIVE`, back, 'backToday', D.back, { party });
        if (pe === 'Print + Embroidery') { add({ date: D.back, process: 'EMB_SEND', colour, qty: back, opening: true, factory }); add({ date: D.back, process: 'EMB_RECEIVE', colour, qty: back, opening: true, factory }); }
      }
      day('INPUT', inC[i], 'inToday', D.input, { line: lineOf });
    });
    // Days and lines of the MIS, colour after colour; what was sewn before stands as one opening entry.
    const free = [...sewnC], early = Math.max(0, sewn - sewnNow); let open = early;
    for (const i of idx) { const q = Math.min(open, free[i]); add({ date: D.sew, process: 'SEW', colour: colours[i].colour, qty: q, opening: true, line: lineOf, factory }); free[i] -= q; open -= q; }
    for (const x of own) { let q = x.qty; for (const i of idx) { const g = Math.min(q, free[i]); add({ date: x.date, process: 'SEW', colour: colours[i].colour, qty: g, line: x.line, factory: 'NFL' }); free[i] -= g; q -= g; } }
    // No report has packing. A garment is packed the day after it is sewn, so what the lines made on the last day waits for packing.
    const nextDay = (x: string) => { const n = addDays(x, new Date(x).getUTCDay() === 6 ? 2 : 1); return n < asOf ? n : asOf; }, sews = j.moves.filter((x) => x.process === 'SEW'), done = colours.map(() => 0);
    for (const last of [false, true]) for (const x of sews) { if ((!x.opening && x.date >= lastDay) !== last) continue; const i = colours.findIndex((q) => q.colour === x.colour), qty = last ? Math.min(x.qty, Math.max(0, shipC[i] - done[i])) : x.qty; done[i] += qty; add({ date: nextDay(x.date), process: 'PACK', colour: x.colour, qty, opening: true, factory }); }
    const goods = [...shipC], exp = (ships.get(j.key) || []).slice(); let old = known - sum(exp, (x) => x.qty), guess = S - known;
    for (const i of idx) { const q = Math.min(old, goods[i]); add({ date: D.ship, process: 'SHIP', colour: colours[i].colour, qty: q, opening: true, factory }); goods[i] -= q; old -= q; }
    for (const i of idx) { const q = Math.min(guess, goods[i]); add({ date: D.ship, process: 'SHIP', colour: colours[i].colour, qty: q, opening: true, assumed: true, factory }); goods[i] -= q; guess -= q; }
    for (const x of exp) { let q = x.qty; for (const i of idx) { const g = Math.min(q, goods[i]); add({ date: x.date, process: 'SHIP', colour: colours[i].colour, qty: g, po: x.po, mode: x.mode, challan: x.challan, cartons: g === x.qty ? x.cartons : undefined, factory }); goods[i] -= g; q -= g; } }
  }

  // ---------- quality ----------
  const quality: QualityRow[] = [], onLine = new Map<string, string>(), lineName = (l: string) => l.replace(/\s+/g, '').toUpperCase(), short = (l: string) => lineName(l).replace(/(?<=\d)[AB]$/, '').replace(/^([FU])[AB]$/, '$1'), bare = (l: string) => short(l).replace(/^([BC])1$/, '$1');
  for (const m of mis) onLine.set(`${m.date}|${bare(m.row.line)}`, m.key);
  for (const p of pieces) if (['END_LINE', 'OQL', 'LINE_AUDIT', 'CUT_FEEDBACK', 'NEEDLE'].includes(p.kind)) for (const row of p.rows) {
    const key = p.kind === 'NEEDLE' ? '-' : row.key && lotFor(row.key, p.date) ? lotFor(row.key, p.date) : onLine.get(`${p.date}|${bare(row.line)}`) || ''; if (!key) { note('qualityWithoutJob'); continue; } quality.push({ kind: p.kind, date: p.date, key, row });
  }
  differ.unshift(...[...over.values()].sort((x, y) => y.says - x.says));
  return { jobs: [...jobs.values()], asOf, notes, differ, mis, quality };
}
