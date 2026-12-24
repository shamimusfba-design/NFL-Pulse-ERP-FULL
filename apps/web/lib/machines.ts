/** Figures of the machine department: what the factory has, what the line plan needs, and the breakdowns. */
import { fmtNum } from './format';
import { group } from './ie';
import { QualityFilter, Tone } from './quality';
import { sum } from './yarn';

export type MachineType = { id: string; factory: string; name: string; key: string; total: number; rent: number; broken: number; used: number | null; remarks: string | null; reportOn: string | null; file: string | null };
export type Plan = { styleId: string; jobNo: string; styleNo: string; buyer: string; factory: string; line: string; floor: string; start: string; finish: string; machines: { name: string; key: string; qty: number }[]; untyped: number; released: boolean };
export type Breakdown = { id: string; machineId: string; type: string; factory: string; machineNo: string | null; floor: string; line: string | null; problem: string; reportedAt: string; reportedBy: string | null; reportedById: string; mechanic: string | null; startedAt: string | null; fixedAt: string | null; work: string | null; parts: string | null; stopMinutes: number | null; people: number | null; cancelledAt: string | null; cancelReason: string | null };
export type MachineData = { me: string; can: { edit: boolean; report: boolean }; types: MachineType[]; plans: Plan[]; breakdowns: Breakdown[]; lines: { key: string; line: string; floor: string; factory: string }[]; factories: string[] };

/** The board looks this many days ahead for machines that will be short. */
export const NEAR = 7;
export const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
export const isOpen = (b: Breakdown) => !b.fixedAt && !b.cancelledAt;
export type State = 'WAITING' | 'REPAIR' | 'FIXED' | 'CANCELLED';
export const stateOf = (b: Breakdown): State => (b.cancelledAt ? 'CANCELLED' : b.fixedAt ? 'FIXED' : b.startedAt ? 'REPAIR' : 'WAITING');
export const minutes = (from: string, to: string | number) => Math.max(0, Math.round((+new Date(to) - +new Date(from)) / 60_000));
export const waited = (b: Breakdown, now: number) => minutes(b.reportedAt, b.startedAt || now);
export const spent = (m: number | null) => (m === null ? '—' : m < 60 ? `${m} min` : m < 2880 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} m` : ''}` : `${fmtNum(Math.floor(m / 1440))} days`);
export const placeOf = (b: { line: string | null; floor: string }) => (b.line ? `Line ${b.line}` : b.floor);

export type TypeRow = MachineType & { row: string; listed: boolean; open: number; down: number; ready: number; need: number; idle: number; short: number; peak: number; peakOn: string | null; shortOn: string | null; most: number; lines: string[] };
/** Every machine type with today's need and the highest need of the next days. Types that a job needs and the list does not have are added. */
export function typeRows(d: Pick<MachineData, 'types' | 'plans' | 'breakdowns'>, today: string, days = NEAR): TypeRow[] {
  const out = group(d.breakdowns.filter(isOpen), (b) => b.machineId), rows = new Map(d.types.map((t) => [`${t.factory}|${t.key}`, { ...t, listed: true }]));
  const need = new Map<string, { plan: Plan; qty: number }[]>();
  for (const p of d.plans) for (const m of p.machines) { const k = `${p.factory}|${m.key}`; need.set(k, [...(need.get(k) || []), { plan: p, qty: m.qty }]); if (!rows.has(k)) rows.set(k, { id: '', factory: p.factory, name: m.name, key: m.key, total: 0, rent: 0, broken: 0, used: null, remarks: null, reportOn: null, file: null, listed: false }); }
  const list = Array.from({ length: days }, (_, i) => addDays(today, i));
  return [...rows].map(([row, t]) => {
    const jobs = need.get(row) || [], on = (day: string) => jobs.filter((j) => j.plan.start <= day && j.plan.finish >= day), open = t.id ? (out.get(t.id) || []).length : 0, down = Math.max(t.broken, open), ready = Math.max(0, t.total + t.rent - down);
    const per = list.map((day) => ({ day, qty: sum(on(day), (j) => j.qty) })), top = per.reduce((a, x) => (x.qty > a.qty ? x : a), { day: '', qty: 0 }), now = per[0]?.qty || 0;
    return { ...t, row, open, down, ready, need: now, idle: Math.max(0, ready - now), short: Math.max(0, now - ready), peak: top.qty, peakOn: top.day || null, shortOn: per.find((x) => x.qty > ready)?.day || null, most: Math.max(0, top.qty - ready), lines: [...new Set(on(today).map((j) => j.plan.line))] };
  }).filter((r) => r.listed || r.peak > 0).sort((a, b) => b.short - a.short || b.most - a.most || b.need - a.need || b.total - a.total || a.name.localeCompare(b.name));
}
export const typeTone = (r: TypeRow): Tone => (r.short > 0 ? 'due' : r.most > 0 ? 'mid' : 'done');

export type Change = { id: string; factory: string; line: string; floor: string; date: string; from: Plan; to: Plan; moves: { name: string; qty: number }[] };
/** Machines to bring to a line or take away when its next job starts. Only for jobs whose bulletin names the machines. */
export function changes(plans: Plan[], today: string): Change[] {
  const out: Change[] = [];
  for (const l of group(plans, (p) => `${p.factory}|${p.line}`).values()) {
    const s = [...l].sort((a, b) => a.start.localeCompare(b.start));
    s.forEach((to, i) => {
      const from = s.slice(0, i).reverse().find((p) => p.start < to.start); if (!from || to.start < today || !from.machines.length || !to.machines.length) return;
      const m = new Map<string, { name: string; qty: number }>(); for (const x of to.machines) m.set(x.key, { name: x.name, qty: x.qty }); for (const x of from.machines) { const h = m.get(x.key); if (h) h.qty -= x.qty; else m.set(x.key, { name: x.name, qty: -x.qty }); }
      const moves = [...m.values()].filter((x) => x.qty).sort((a, b) => b.qty - a.qty); if (moves.length) out.push({ id: to.styleId, factory: to.factory, line: to.line, floor: to.floor, date: to.start, from, to, moves });
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.line.localeCompare(b.line, undefined, { numeric: true }));
}
export const moveText = (m: Change['moves']) => m.map((x) => `${x.qty > 0 ? '+' : '−'}${Math.abs(x.qty)} ${x.name}`).join(', ');

/** The shared filter: "buyer" is the factory, "line" the machine type. */
export function cutMachines(d: MachineData, all: TypeRow[], f: QualityFilter) {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean), says = (...t: (string | null | undefined)[]) => { const s = t.filter(Boolean).join(' ').toLowerCase(); return words.every((w) => s.includes(w)); };
  const breakdowns = d.breakdowns.filter((b) => (!f.buyer || b.factory === f.buyer) && (!f.floor || b.floor === f.floor) && (!f.line || b.type === f.line) && says(b.type, b.machineNo, placeOf(b), b.problem, b.mechanic, b.work));
  const named = new Map(all.map((t) => [t.row, t.name])), nameOf = (p: Plan, k: string) => named.get(`${p.factory}|${k}`);
  const plans = d.plans.filter((p) => (!f.buyer || p.factory === f.buyer) && (!f.floor || p.floor === f.floor) && (!f.line || p.machines.some((m) => nameOf(p, m.key) === f.line)) && says(p.jobNo, p.styleNo, p.buyer, `Line ${p.line}`, ...p.machines.map((m) => nameOf(p, m.key))));
  const used = new Set([...plans.flatMap((p) => p.machines.map((m) => `${p.factory}|${m.key}`)), ...breakdowns.filter(isOpen).map((b) => { const t = d.types.find((x) => x.id === b.machineId); return t ? `${t.factory}|${t.key}` : ''; })]);
  const types = all.filter((t) => (!f.buyer || t.factory === f.buyer) && (!f.line || t.name === f.line) && (!f.floor || used.has(t.row)) && (!words.length || says(t.name) || used.has(t.row)));
  return { breakdowns, plans, types };
}

const mean = (l: number[]) => (l.length ? Math.round(sum(l, (x) => x) / l.length) : null);
export type By = 'type' | 'floor' | 'line' | 'problem' | 'mechanic' | 'month';
export type Report = { id: string; count: number; open: number; wait: number | null; repair: number | null; stop: number; lost: number };
const figures = (l: Breakdown[]) => ({ count: l.length, open: l.filter(isOpen).length, wait: mean(l.filter((b) => b.startedAt).map((b) => minutes(b.reportedAt, b.startedAt!))), repair: mean(l.filter((b) => b.fixedAt).map((b) => minutes(b.startedAt!, b.fixedAt!))), stop: sum(l, (b) => b.stopMinutes || 0), lost: sum(l, (b) => (b.stopMinutes || 0) * (b.people || 0)) });
/** Breakdowns since a day, without cancelled reports. */
export const since = (l: Breakdown[], day: string) => l.filter((b) => !b.cancelledAt && dayOf(b.reportedAt) >= day);
export const dayOf = (t: string) => new Date(+new Date(t) + 6 * 3600_000).toISOString().slice(0, 10);
export const totals = (l: Breakdown[]) => figures(l);
export function breakReport(l: Breakdown[], by: By): Report[] {
  const key = (b: Breakdown) => (by === 'type' ? b.type : by === 'floor' ? b.floor : by === 'line' ? placeOf(b) : by === 'problem' ? b.problem : by === 'month' ? dayOf(b.reportedAt).slice(0, 7) : b.mechanic || 'Not started');
  return [...group(l, key)].map(([id, x]) => ({ id, ...figures(x) })).sort((a, b) => (by === 'month' ? a.id.localeCompare(b.id) : b.count - a.count || a.id.localeCompare(b.id)));
}
