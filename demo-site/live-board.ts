// The sewing board on a TV shows the figures of the day it was published (sample/tv.ts), because a TV cannot run the database. What comes from NFL Live
// is put into those answers here, by the same rules as on a PC: a line that is entered there shows its real figures only.
import { describe, type Doc, type Collection, type Entry, type LiveKind, lineDayOf, matchJob, SEWING_KINDS } from '../apps/api/src/nfl-live/live.rules';
import { countedPeople, lineDay } from '../apps/api/src/ie/floor.rules';
import type { Sent } from './feed';

export type Live = { /** unit of NFL Live → its first day */ since: Record<string, string>; /** job text → style, chosen by hand */ jobs: Record<string, string>; today: string; /** the day as the board names it, and the real one */ days: { shown: string; real: string; records: Sent[] }[] };
const plus = (day: string, n: number) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10), sum = <T,>(l: T[], f: (x: T) => number) => l.reduce((a, x) => a + f(x), 0);

/** `board` and `ie`: the answers of /production/sewing/board and /ie-floor for the same period. Gives both with the entries in them. */
export function withLive(board: any, ie: any, live: Live): { board: any; ie: any } {
  const lines = new Map<string, any>(board.lines.map((l: any) => [l.key, l])), keyOf = (unit: string) => { const k = `NFL|${unit.replace(/\s+/g, '').toUpperCase()}`; return lines.has(k) ? k : lines.has(k.replace(/[AB]$/, '')) ? k.replace(/[AB]$/, '') : null; };
  const first = new Map<string, string>(); for (const [unit, day] of Object.entries(live.since)) { const k = keyOf(unit); if (k && !(first.get(k)! <= day)) first.set(k, day); }
  const last = live.days[live.days.length - 1]; if (!first.size || !last) return { board, ie };
  const ahead = Math.round((Date.parse(last.real) - Date.parse(last.shown)) / 864e5), made = (r: { date: string; key: string | null }) => !(r.key && first.get(r.key)! <= plus(r.date, ahead)); // of a line that nobody enters in NFL Live
  const styles = board.jobs.map((j: any) => ({ id: j.styleId, styleNo: j.styleNo, jobNo: j.jobNo })), found = new Map<string, string | null>(), match = (j: { jobNo: string; styleNo: string }) => { const k = `${j.jobNo}|${j.styleNo}`; if (!found.has(k)) found.set(k, matchJob(j, styles, live.jobs)); return found.get(k)!; };
  const flow: any[] = [], checks: any[] = [], days: any[] = [], people: any[] = [], plans: any[] = [], stops: any[] = [];
  for (const { shown: date, real, records } of live.days) {
    const byLine = new Map<string, Entry[]>();
    for (const r of records) {
      const what = describe(r.collection as Collection, r as Doc), key = what && what.workDate === real && SEWING_KINDS.includes(what.kind as LiveKind) ? keyOf(what.unit) : null; if (!what || !key) continue;
      byLine.set(key, [...(byLine.get(key) || []), { id: `${r.collection}/${r.id}`, unit: what.unit, kind: what.kind as LiveKind, data: r.data }]);
    }
    for (const [key, entries] of byLine) {
      const d = lineDayOf(real, entries), l = lines.get(key), place = { key, line: l.line, floor: l.floor }, sewn = d.sew.flatMap((r) => { const styleId = match(r.job); return styleId ? [{ styleId, hour: r.hour, qty: r.qty }] : []; });
      for (const styleId of new Set(sewn.map((r) => r.styleId))) flow.push({ date, process: 'SEW', key, styleId, color: '', qty: sum(sewn.filter((r) => r.styleId === styleId), (r) => r.qty), reject: 0 });
      for (const c of d.checks) { const styleId = c.kind === 'IN_LINE' || c.kind === 'END_LINE' ? match(c.job) : null; if (styleId) checks.push({ date, key, styleId, checked: c.checked, defects: c.total }); }
      const targets = d.targets.map((t) => ({ styleId: match(t.job), jobNo: t.job.jobNo, smv: t.smv, manpower: t.people, plannedHours: t.hours, targetPerHour: t.perHour, finalTarget: t.target }));
      const crew = d.people && d.people.operators + d.people.helpers + d.people.finishing ? { operators: d.people.operators, helpers: d.people.helpers, finishing: d.people.finishing, overtimePeople: d.people.late, workedHours: null, secondShift: d.people.secondShift } : null;
      const smvOf = (id: string) => targets.find((t) => t.styleId === id && t.smv > 0)?.smv || ie.jobs[id]?.smv || null;
      for (const { jobNo, ...s } of lineDay({ today: real === live.today, sewn, targets, people: crew, smvOf }, ie.setting)) days.push({ ...s, date, ...place, jobText: jobNo });
      if (crew) people.push({ date, key, ...crew, counted: countedPeople(crew, ie.setting) });
      targets.forEach((t, i) => plans.push({ id: `live:${key}:${date}:${i}`, date, key, styleId: t.styleId, jobNo: t.jobNo, smv: t.smv, efficiency: d.targets[i].efficiency, hours: t.plannedHours, balance: null, perHour: t.targetPerHour, target: t.finalTarget, by: 'NFL Live' }));
      for (const s of d.stops) stops.push({ id: `live:${s.src}`, date, ...place, detail: false, hour: s.hour, type: s.type, minutes: s.minutes, people: s.people, lost: s.minutes * s.people, styleId: match(s.job), machine: s.machine || null, waiting: null, repair: null, responsible: null, remarks: s.remarks || null, by: s.by || 'NFL Live', voidedAt: null, voidReason: null });
    }
  }
  // What waits on the line and its target of today. shortcut: a TV knows the days of its answer only, so sewing of earlier days is taken as published until the next publication
  const now = last.real === live.today, sewing = (l: any[], key: string, styleId: string) => sum(l.filter((r) => r.process === 'SEW' && r.key === key && r.styleId === styleId), (r) => r.qty + r.reject), gone = board.flow.filter((r: any) => !made(r));
  const onLine = (l: any) => {
    const ieTarget = sum(plans.filter((p) => p.key === l.key && p.date === last.shown), (p) => p.target), plan = Math.max(0, ...board.jobs.filter((j: any) => j.lineId === l.key && j.start?.slice(0, 10) <= last.shown && j.finish?.slice(0, 10) >= last.shown).map((j: any) => j.dailyTarget || 0));
    const target = ieTarget ? { target: ieTarget, targetFrom: 'IE' } : l.targetFrom === 'IE' ? { target: plan || null, targetFrom: plan ? 'PLAN' : null } : {}; // the made-up target of IE goes too
    const old = new Map<string, any>(l.jobs.map((j: any) => [j.styleId, j])), ids = new Set<string>([...old.keys(), ...[...gone, ...flow].filter((r) => r.key === l.key && r.process === 'SEW').map((r) => r.styleId)]);
    const jobs = [...ids].map((styleId) => { const j = old.get(styleId), wip = Math.max(0, (j?.wip || 0) + sewing(gone, l.key, styleId) - sewing(flow, l.key, styleId)); return { styleId, wip, colors: [{ color: j?.colors[0]?.color || '', wip }], input: j?.input || board.flow.filter((r: any) => r.process === 'INPUT' && r.key === l.key && r.styleId === styleId).map((r: any) => r.date).sort().pop() || null }; });
    return { ...l, jobs: jobs.filter((j) => j.wip).sort((a, b) => b.wip - a.wip), ...target };
  };
  return {
    board: { ...board, liveDay: last.real, lines: board.lines.map((l: any) => ({ ...(now && first.has(l.key) ? onLine(l) : l), live: first.get(l.key)! <= last.real })), flow: [...board.flow.filter((r: any) => r.process !== 'SEW' || made(r)), ...flow], checks: [...board.checks.filter(made), ...checks] },
    ie: { ...ie, days: [...ie.days.filter(made), ...days], people: [...ie.people.filter(made), ...people], plans: [...ie.plans.filter(made), ...plans], stops: [...ie.stops.filter(made), ...stops], changes: ie.changes.filter(made) },
  };
}
