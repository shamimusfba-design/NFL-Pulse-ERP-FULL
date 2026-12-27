/** Figures of the knitting screens. The server gives every line of the program, the machine queue, and what was knitted in the period. */
import { group } from './ie';
import { Filterable, filterQuality, QualityFilter, Tone } from './quality';
import { KnitRow, sum } from './yarn';
import { LIMIT } from './limits';

export type { KnitRow };
export type Machine = { id: string; dia: string; capKgDay: number; active: boolean; loadDays: number };
export type KnitFlow = { id: string; date: string; lineId: string; machineId: string | null; knittedKg: number; deliveredKg: number; rejectedKg: number; by: string | null; reversalOfId: string | null; reversed: boolean; reason: string | null };
export type Inspection = { id: string; inspNo: string; date: string; lineId: string; jobCode: string; buyer: string; colour: string; fabric: string; factory: string; machine: string | null; rolls: number | null; inspectedKg: number; defect: string; defectKg: number; rejectedKg: number; decision: 'PASS' | 'HOLD' | 'REJECT'; remarks: string | null };
export type KnitJob = { id: string; jobNo: string; buyer: string; styleNo: string | null; merchandiser: string | null; ccd: string | null; taClose: string | null; approvedAt: string | null; status: string; lines: { colour: string; part?: string; fabric: string; fabricType?: string; gsm?: string; dia?: string; countType?: string; composition?: string; finishing?: string[]; finishKg: number }[] };
export type Capacity = { factory: string; bookedTons: number; loadedTons: number };
export type KnitData = { today: string; from: string; to: string; can: Record<'plan' | 'report' | 'incharge' | 'quality' | 'import', boolean>; lines: KnitRow[]; machines: Machine[]; jobs: KnitJob[]; flow: KnitFlow[]; inspections: Inspection[]; capacity: Capacity[]; dayPlan: { lineId: string; machineId: string; plannedKg: number }[]; loss: { fabricType: string; lossPct: number }[]; plan: any };

const DAY = 86400_000;
/** Two shifts a day, one on Sunday. */
export const workDays = (from: string, to: string) => { let n = 0; for (let t = Date.parse(from); t <= Date.parse(to); t += DAY) n += new Date(t).getUTCDay() === 0 ? 0.5 : 1; return n; };
export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
/** Machine, or the outside factory. */
export const placeOf = (l: Pick<KnitRow, 'machineId' | 'factory'>) => l.machineId || l.factory;
/** In these lists the "floor" of the shared filter is the fabric type and the "line" is the machine or factory. */
const rowOf = (l: KnitRow): Filterable & { row: KnitRow } => ({ jobNo: l.jobNo, taEnd: { end: l.taClose, done: l.status === 'DONE' }, buyer: l.buyer, styleNo: l.styleNo || '', ccd: l.ccd, merchandiser: l.merchandiser, floor: l.fabricType, lineId: placeOf(l), lineName: placeOf(l), color: [l.colour, l.fabric, l.yarnCount, l.yarnLot, l.programNo].filter(Boolean).join(' '), row: l });
export type Step = 'PLAN' | 'REPORT' | 'QTY' | 'ACTIVE' | 'DONE';
export type JobRow = KnitJob & { own: KnitRow[]; step: Step; finishKg: number; knitKg: number; knittedKg: number };
export type KnitCut = { lines: KnitRow[]; jobs: JobRow[]; flow: (KnitFlow & { line: KnitRow })[]; inspections: Inspection[]; machines: Machine[] };
export function cutKnit(d: KnitData, f: QualityFilter): KnitCut {
  const lines = filterQuality(d.lines.map(rowOf), f).map((r) => r.row), by = new Map(lines.map((l) => [l.id, l])), own = group(d.lines.filter((l) => l.jobId), (l) => l.jobId!), places = new Set(lines.map((l) => l.machineId)), any = Object.values(f).some(Boolean);
  const jobs = d.jobs.map((j) => {
    const o = own.get(j.id) || [], step: Step = j.status === 'PENDING_PLANNING' ? 'PLAN' : o.some((l) => l.stage === 'REPORT') ? 'REPORT' : o.some((l) => l.stage === 'QTY') ? 'QTY' : o.length && o.every((l) => l.status === 'DONE') ? 'DONE' : 'ACTIVE';
    return { ...j, own: o, step, finishKg: sum(j.lines, (l) => Number(l.finishKg) || 0), knitKg: sum(o, (l) => l.reqKg), knittedKg: sum(o, (l) => l.knittedKg) };
  }).filter((j) => (j.own.length ? !any || j.own.some((l) => by.has(l.id)) : filterQuality([{ ...j, taEnd: { end: j.taClose, done: false }, styleNo: j.styleNo || '', floor: null, lineId: null, color: j.lines.map((l) => `${l.colour} ${l.fabric}`).join(' ') }], { ...f, floor: '', line: '' }).length > 0 && !f.line && (!f.floor || j.lines.some((l) => l.fabricType === f.floor))));
  return { lines, jobs, flow: d.flow.flatMap((x) => { const line = by.get(x.lineId); return line ? [{ ...x, line }] : []; }), inspections: d.inspections.filter((x) => by.has(x.lineId)), machines: d.machines.filter((m) => (any ? places.has(m.id) : m.active || places.has(m.id))) };
}
export const knitChoices = (d: KnitData): Filterable[] => { const moved = new Set(d.flow.map((x) => x.lineId)); return [...d.lines.filter((l) => l.status !== 'DONE' || l.toDeliverKg > 0 || moved.has(l.id)).map(rowOf), ...d.jobs.filter((j) => j.status === 'PENDING_PLANNING').map((j) => ({ ...j, taEnd: { end: j.taClose, done: false }, styleNo: j.styleNo || '' }))]; };

/** Yarn of a program: nothing issued yet, a part, or enough. A program from the old sheet without any issue says nothing. */
export const yarnState = (l: KnitRow): 'NONE' | 'PART' | 'OK' | '' => (l.yarnNeedKg <= 0 ? 'OK' : l.yarnIssuedKg > 0 ? 'PART' : l.source === 'MACHINE_PROGRAM' && l.knittedKg > 0 ? '' : 'NONE');
const place = (l: KnitRow) => (l.position === 'RUN' ? 0 : typeof l.position === 'number' ? l.position : Number(l.position) || 9999);
export const byQueue = (a: KnitRow, b: KnitRow) => Number(!a.machineId) - Number(!b.machineId) || placeOf(a).localeCompare(placeOf(b), undefined, { numeric: true }) || place(a) - place(b);
export type MachineTile = Machine & { run: KnitRow | null; next: KnitRow | null; queue: number; held: number; planned: number; knitted: number; tone: Tone; note: string };
/** What every machine does now. Red: the running program ends after its T&A date, or everything waits. Amber: free soon. */
export function machineTiles(machines: Machine[], all: KnitRow[], dayPlan: KnitData['dayPlan'], flow: KnitFlow[], today: string): MachineTile[] {
  const lines = group(all.filter((l) => l.machineId), (l) => l.machineId!), plan = group(dayPlan, (p) => p.machineId), made = group(flow.filter((x) => x.date === today && x.machineId), (x) => x.machineId!);
  return machines.map((m) => {
    const own = lines.get(m.id) || [], queue = own.filter((l) => !l.hold && l.balanceKg > 0).sort(byQueue), held = own.filter((l) => l.hold && l.balanceKg > 0).length, run = queue[0] || null;
    const tone: Tone = !run ? (held ? 'due' : '') : run.late ? 'due' : m.loadDays < LIMIT.knitFree ? 'mid' : 'done', note = !run ? (held ? 'All on hold' : 'No program') : run.late ? 'Late' : m.loadDays < LIMIT.knitFree ? 'Available soon' : '';
    return { ...m, run, next: queue[1] || null, queue: queue.length, held, planned: sum(plan.get(m.id) || [], (p) => p.plannedKg), knitted: sum(made.get(m.id) || [], (x) => x.knittedKg), tone, note };
  }).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
}
/** Share of the machine capacity that was knitted in the period. Outside factories do not count. */
export const used = (flow: (KnitFlow & { line: KnitRow })[], machines: Machine[], from: string, to: string) => pct(sum(flow, (x) => (x.line.mode === 'IN_HOUSE' ? x.knittedKg : 0)), sum(machines.filter((m) => m.active), (m) => m.capKgDay) * workDays(from, to));

export type KnitBy = 'date' | 'place' | 'job' | 'buyer' | 'fabric';
export type KnitReport = { id: string; date: string; name: string; knitted: number; delivered: number; rejected: number; rejectPct: number | null; inspected: number; qcReject: number };
/** Where an entry or an inspection counts in the report. */
export const knitKey = (l: KnitRow, date: string, machine: string | null, by: KnitBy) => (by === 'date' ? date : by === 'place' ? machine || placeOf(l) : by === 'job' ? l.jobNo : by === 'buyer' ? l.buyer : l.fabricType || l.fabric) || 'none';
export function knitReport(c: Pick<KnitCut, 'flow' | 'inspections' | 'lines'>, by: KnitBy): KnitReport[] {
  const at = new Map(c.lines.map((l) => [l.id, l])), key = (l: KnitRow, date: string, machine: string | null) => knitKey(l, date, machine, by);
  const rows = new Map<string, KnitReport>(), of = (id: string, date: string) => { let r = rows.get(id); if (!r) rows.set(id, (r = { id, date, name: id === 'none' ? '—' : id, knitted: 0, delivered: 0, rejected: 0, rejectPct: null, inspected: 0, qcReject: 0 })); return r; };
  for (const x of c.flow) { const r = of(key(x.line, x.date, x.machineId), x.date); r.knitted += x.knittedKg; r.delivered += x.deliveredKg; r.rejected += x.rejectedKg; }
  for (const x of c.inspections) { const l = at.get(x.lineId); if (!l) continue; const r = of(key(l, x.date, x.machine), x.date); r.inspected += x.inspectedKg; r.qcReject += x.rejectedKg; }
  return [...rows.values()].map((r) => ({ ...r, knitted: Math.round(r.knitted), delivered: Math.round(r.delivered), rejected: Math.round(r.rejected), inspected: Math.round(r.inspected), qcReject: Math.round(r.qcReject), rejectPct: pct(r.rejected, r.knitted) })).sort((a, b) => (by === 'date' ? b.date.localeCompare(a.date) : b.knitted - a.knitted));
}

// ---------- the day of all machines on one sheet ----------
export type Typed = Record<string, Partial<Record<'knitted' | 'rejected' | 'delivered', string>>>;
export const num = (v?: string) => Math.max(0, Math.round((Number(v) || 0) * 100) / 100);
/** What is ready for the greige store, with what is typed on the sheet now. */
export const canDeliver = (l: KnitRow, t: Typed[string] = {}) => Math.round(Math.max(0, l.toDeliverKg + num(t.knitted) - num(t.rejected)) * 100) / 100;
export function sheetRows(lines: KnitRow[], typed: Typed) {
  const rows: { lineId: string; machineId?: string; knittedKg: number; rejectedKg: number; deliveredKg: number }[] = [], wrong: string[] = [];
  for (const l of lines) {
    const t = typed[l.id]; if (!t || !Object.values(t).some((v) => num(v))) continue; const k = num(t.knitted), r = num(t.rejected), d = num(t.delivered), name = `${l.jobNo} ${l.colour}`;
    if (k > l.balanceKg * (1 + LIMIT.knitOver / 100) + 1) wrong.push(`${name}: more than ${LIMIT.knitOver}% over the balance`); else if (r > k) wrong.push(`${name}: rejected is more than knitted`); else if (d > canDeliver(l, t)) wrong.push(`${name}: only ${canDeliver(l, t)} kg can be delivered`);
    rows.push({ lineId: l.id, machineId: l.machineId || undefined, knittedKg: k, rejectedKg: r, deliveredKg: d });
  }
  return { rows, wrong };
}
