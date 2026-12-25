/**
 * How many pieces a line sews on each working day of a plan. A new style starts below the full efficiency and gains the same step every day.
 * The web board shows the same numbers while a planner types: apps/web/lib/planning-curve.ts is a copy, and a test keeps the two equal.
 */
export type Pace = {
  /** pieces still to sew on the line */
  qty: number;
  /** pieces a day at full efficiency */
  fullTarget: number;
  startPct: number;
  fullPct: number;
  /** working days until the line reaches full efficiency; 0 = from the first day */
  learningDays: number;
  /** part of the first days that is lost to the changeover, in days */
  changeoverDays?: number;
};
/** Not confirmed by the factory; a planner changes it per job. */
export const LEARNING_DAYS = 4;

export function efficiencyOnDay(p: Pick<Pace, 'startPct' | 'fullPct' | 'learningDays'>, day: number) {
  if (day >= p.learningDays || p.startPct >= p.fullPct) return p.fullPct;
  return p.startPct + ((p.fullPct - p.startPct) * day) / p.learningDays;
}

/** Pieces of every working day; the length is the number of days the job needs, at least 1. */
export function sewingDays(p: Pace): number[] {
  const days: number[] = [], full = Math.max(1, p.fullTarget);
  let left = Math.max(0, p.qty), lost = Math.max(0, p.changeoverDays || 0), done = 0, shown = 0;
  while (left > 1e-6 && days.length < 730) {
    const free = 1 - Math.min(1, lost);
    lost = Math.max(0, lost - 1);
    const pace = full * (efficiencyOnDay(p, days.length) / Math.max(1, p.fullPct)) * free;
    // A few last pieces are made up on the same day: they do not keep the line for another one.
    const made = left <= pace + (free ? full * 0.05 : 0) ? left : pace;
    left -= made; done += made;
    days.push(Math.round(done) - shown); shown = Math.round(done);
  }
  return days.length ? days : [0];
}

/** The pace of what is left on a job that is already running: the days worked count for the learning, and the changeover is over. */
export function runningPace(p: Pace, worked: number): Pace {
  return worked > 0 ? { ...p, startPct: efficiencyOnDay(p, worked), learningDays: Math.max(0, p.learningDays - worked), changeoverDays: 0 } : p;
}

/** Lines that share a job work at the same time, so the line with the biggest share decides how long it takes. */
export function largestShare(split?: { pct?: number }[] | null) {
  const parts = (split || []).map((x) => Math.max(0, Number(x.pct || 0)));
  return Math.max(1, 100 - parts.reduce((a, b) => a + b, 0), ...parts) / 100;
}
