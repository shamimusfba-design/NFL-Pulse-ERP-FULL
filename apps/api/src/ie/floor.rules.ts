/**
 * Line figures of the IE floor screens, pure rules.
 * Efficiency = earned minutes / available minutes. Every figure is a sum over slices (one line, one day, one job), so any
 * filter adds up the slices first and divides once. A percentage is never averaged.
 */
export type IeSettings = { countHelpers: boolean; countFinishing: boolean; normalHours: number; shortBelow: number; shortFactor: number; stopTypes: string[] };
export const IE_DEFAULTS: IeSettings = {
  countHelpers: true, countFinishing: true, normalHours: 8, shortBelow: 200, shortFactor: 2,
  // The lost time reasons of the factory's NPT workbook.
  stopTypes: ['Machine breakdown', 'Waiting for machine', 'Waiting for folder', 'Technical problem', 'Machine start delay', 'Machine cleaning', 'Input shortage', 'Cutting problem', 'Shading problem', 'Trims shortage', 'Quality problem', 'Re-work', 'Rectify', 'Style changeover', 'Re-changeover', 'Colour change', 'Learning curve', 'Low capacity', 'Capacity loss', 'Absent operator', 'Supervision problem', 'Needle change', 'Broken needle', 'Power or air failure', 'Production meeting', 'Salary payment', 'Fire drill or training', 'Other'],
};
export type People = { operators: number; helpers: number; finishing: number; overtimePeople: number | null; workedHours: number | null; /** the hours after the normal ones are a second shift with its own people, not overtime */ secondShift?: boolean };
export type Target = { styleId: string | null; jobNo: string; smv: number; manpower: number; plannedHours: number; targetPerHour: number; finalTarget: number };
export type Sewn = { styleId: string; hour: number | null; qty: number };
export type Slice = {
  styleId: string | null; jobNo: string | null; output: number; hours: Record<number, number>; smv: number | null;
  /** null = cannot be known: no SMV, or no people entered for the line */
  earned: number | null; available: number | null; overtime: number;
  target: number; due: number; hasTarget: boolean; people: number | null; source: 'LIVE' | 'MIS';
};

export const countedPeople = (p: Pick<People, 'operators' | 'helpers' | 'finishing'>, s: IeSettings) => p.operators + (s.countHelpers ? p.helpers : 0) + (s.countFinishing ? p.finishing : 0);
export const targetPerHour = (smv: number, people: number, efficiency: number) => (smv > 0 && people > 0 && efficiency > 0 ? Math.floor((people * 60 * efficiency) / 100 / smv + 1e-9) : 0);

/** A last small balance runs slower: below the limit the SMV counts more. The target never passes the balance. */
export function planTarget(p: { smv: number; people: number; efficiency: number; hours: number; balance?: number | null }, s: IeSettings) {
  const factor = p.balance && p.balance < s.shortBelow ? s.shortFactor : 1, perHour = targetPerHour(p.smv * factor, p.people, p.efficiency), full = Math.floor(perHour * p.hours);
  return { factor, perHour, target: p.balance ? Math.min(full, p.balance) : full };
}

const sum = <T>(l: T[], f: (x: T) => number) => l.reduce((a, x) => a + f(x), 0);

/** One line on one day, cut into jobs. The minutes of an hour with two jobs are shared, so the hour counts once. */
export function lineDay(d: { today: boolean; sewn: Sewn[]; targets: Target[]; people: People | null; smvOf: (styleId: string) => number | null }, s: IeSettings): Slice[] {
  const styles = [...new Set([...d.sewn.map((r) => r.styleId), ...d.targets.flatMap((t) => (t.styleId ? [t.styleId] : []))])];
  const perHour = new Map<number, Map<string, number>>(), total = new Map<string, number>();
  for (const r of d.sewn) {
    total.set(r.styleId, (total.get(r.styleId) || 0) + r.qty);
    if (r.hour) { const h = perHour.get(r.hour) || new Map<string, number>(); h.set(r.styleId, (h.get(r.styleId) || 0) + r.qty); perHour.set(r.hour, h); }
  }
  const worked = [...perHour].filter(([, m]) => [...m.values()].some((q) => q > 0)).map(([h]) => h);
  const loose = sum(d.sewn.filter((r) => !r.hour), (r) => r.qty) > 0;
  const people = d.people ? countedPeople(d.people, s) : Math.max(0, ...d.targets.map((t) => t.manpower)), late = d.people?.overtimePeople ?? people;
  const smv = new Map(styles.map((id) => [id, d.smvOf(id)])), known = styles.every((id) => smv.get(id) || !total.get(id));
  const weightOf = (m: Map<string, number>, id: string) => Math.max(0, m.get(id) || 0) * (known ? smv.get(id) || 0 : 1);

  // An hour without output between two working hours was a stoppage: its minutes still count.
  const slots = worked.length ? Array.from({ length: Math.max(...worked) - Math.min(...worked) + 1 }, (_, i) => Math.min(...worked) + i) : [];
  const at = (h: number) => (h > s.normalHours ? late : people) * 60;
  const byCount = (h: number) => 60 * (Math.min(h, s.normalHours) * people + Math.max(0, h - s.normalHours) * late);
  const planned = sum(d.targets, (t) => t.plannedHours);
  const counted = d.people?.workedHours ?? (loose ? Math.max(planned, slots.length) || null : null); // a day total has no hours of its own
  const slotMinutes = sum(slots, at), all = !people ? null : counted ? byCount(counted) : slots.length && !loose ? slotMinutes : null;
  const share = new Map<string, number>();
  if (all !== null) {
    const spread = (minutes: number, m: Map<string, number>) => { const w = sum(styles, (id) => weightOf(m, id)); for (const id of styles) if (w) share.set(id, (share.get(id) || 0) + (minutes * weightOf(m, id)) / w); };
    if (slots.length && !loose) for (const h of slots) { const own = perHour.get(h); spread((at(h) * all) / slotMinutes, own && worked.includes(h) ? own : total); }
    else spread(all, total);
  }
  const overtime = all === null || d.people?.secondShift ? 0 : (counted ? Math.max(0, counted - s.normalHours) : slots.filter((h) => h > s.normalHours).length) * 60 * late;

  // Today only the hours up to the last entry are due. The jobs of a line run one after the other in the order of the plan.
  let left = d.today ? (worked.length ? Math.max(...worked) : 0) : Infinity;
  const due = d.targets.map((t) => { const h = Math.min(left, t.plannedHours); left -= h; return d.today ? Math.min(t.finalTarget, Math.round(t.targetPerHour * h)) : t.finalTarget; });
  const day = sum(styles, (id) => Math.max(0, total.get(id) || 0));
  return styles.filter((id) => total.get(id) || d.targets.some((t) => t.styleId === id)).map((id) => {
    const output = total.get(id) || 0, v = smv.get(id) || null, mine = d.targets.map((t, i) => ({ ...t, due: due[i] })).filter((t) => t.styleId === id);
    const available = output > 0 && share.has(id) && v ? share.get(id)! : null;
    return {
      styleId: id, jobNo: null, output, hours: Object.fromEntries([...perHour].flatMap(([h, m]) => (m.get(id) ? [[h, m.get(id)!]] : []))), smv: v,
      earned: available === null ? null : output * v!, available, overtime: day ? (overtime * Math.max(0, output)) / day : 0,
      target: sum(mine, (t) => t.finalTarget), due: sum(mine, (t) => t.due), hasTarget: d.targets.length > 0, people: people || null, source: 'LIVE' as const,
    };
  });
}

export type QcoRule = { minSmv: number; maxSmv: number | null; standardMin: number };
/** From the factory's 2026 changeover workbook; IE edits them in Settings. */
export const QCO_DEFAULTS: QcoRule[] = [[0, 8, 60], [8, 12, 100], [12, 15, 125], [15, 18, 180], [18, 22, 220], [22, 30, 250]].map(([minSmv, maxSmv, standardMin]) => ({ minSmv, maxSmv, standardMin }));
/** The ranges meet at 8.00 / 8.01, so the first rule whose upper end is not passed is the right one. null = the SMV is outside the list. */
export const qcoStandard = (smv: number, rules: QcoRule[]) => (smv > 0 ? [...rules].sort((a, b) => a.minSmv - b.minSmv).find((r) => r.maxSmv === null || smv <= r.maxSmv)?.standardMin ?? null : null);
/** Minutes between two clock times; past midnight counts on. */
export function minutesBetween(from: string, to: string) {
  const m = (t: string) => { const x = t.match(/^([01]?\d|2[0-3]):([0-5]\d)$/); return x ? Number(x[1]) * 60 + Number(x[2]) : null; }, a = m(from), b = m(to);
  return a === null || b === null ? null : (b - a + 1440) % 1440;
}
