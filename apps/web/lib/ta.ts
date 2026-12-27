/** The T&A filter of every section: what is over its last day with work left, what ends in a ten-day slot, and what has no T&A date. */
export type TaEnd = { end: string | null; done: boolean };
/** Last day of one step of the T&A, by job number and by style. */
export type TaEnds = Record<string, TaEnd>;
/** What is chosen: "over", "none" or a slot, with the dates it is compared with. */
export type TaPick = { pick: string; today: string; ends: TaEnds };
/** A row that has a T&A date of its own (a knitting line, a dyeing line) keeps to that one; every other row takes the date of its job. */
export type HasTa = { jobNo?: string | null; styleId?: string | null; taEnd?: TaEnd };
export const OVER = 'over', NO_DATE = 'none';

/** "2027-01-2": the second slot of January. Day 1 to 10, 11 to 20 and the rest of the month, as in the factory's own files. */
export const slotOf = (d: string) => `${d.slice(0, 7)}-${d.slice(8, 10) <= '10' ? 1 : d.slice(8, 10) <= '20' ? 2 : 3}`;
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], NTH = ['1st', '2nd', '3rd'];
/** Jan-2nd'27 */
export const slotName = (s: string) => `${MONTH[Number(s.slice(5, 7)) - 1]}-${NTH[Number(s.slice(8)) - 1]}'${s.slice(2, 4)}`;

/** Null: a row without a job, such as stock of nobody. */
export const taOf = (r: HasTa, ends: TaEnds): TaEnd | null => r.taEnd || (r.styleId && ends[r.styleId]) || (r.jobNo ? ends[r.jobNo] || { end: null, done: false } : null);
export function isTa(r: HasTa, f: TaPick): boolean {
  const t = taOf(r, f.ends); if (!t) return false;
  return f.pick === OVER ? !t.done && !!t.end && t.end < f.today : f.pick === NO_DATE ? !t.done && !t.end : !!t.end && slotOf(t.end) === f.pick;
}

export type TaChoices = { over: number; none: number; slots: { slot: string; jobs: number }[]; past: { slot: string; jobs: number }[] };
/** What can be chosen and how many jobs each choice has: this slot and the coming ones first, the past ones after them, the latest first. */
export function taChoices(rows: HasTa[], ends: TaEnds, today: string): TaChoices {
  const over = new Set<string>(), none = new Set<string>(), by = new Map<string, Set<string>>(), now = slotOf(today);
  for (const r of rows) {
    const t = taOf(r, ends), job = r.jobNo || r.styleId; if (!t || !job) continue;
    if (t.end) { const s = slotOf(t.end); by.set(s, (by.get(s) || new Set()).add(job)); if (!t.done && t.end < today) over.add(job); } else if (!t.done) none.add(job);
  }
  const all = [...by].map(([slot, jobs]) => ({ slot, jobs: jobs.size })).sort((a, b) => a.slot.localeCompare(b.slot));
  return { over: over.size, none: none.size, slots: all.filter((x) => x.slot >= now), past: all.filter((x) => x.slot < now).reverse() };
}

/** What the server gives: every job with the last day of its steps. */
export type TaJobs = { today: string; jobs: { id: string; jobNo: string; ccd: string | null; shipped: boolean; steps: Record<string, [end: string, done: 0 | 1]> }[] };
/** The dates of one step; a shipment without a T&A date has the date of the buyer. Without a step: the first one that is not finished yet, for the lists that follow a job through all sections. */
export function endsOf(d: TaJobs, step: string): TaEnds {
  const out: TaEnds = {};
  for (const j of d.jobs) {
    const all = Object.values(j.steps), own = step ? j.steps[step] : all.filter((s) => !s[1]).sort((a, b) => a[0].localeCompare(b[0]))[0] || all[all.length - 1];
    out[j.id] = out[j.jobNo] = { end: own?.[0] || (step === 'exFactory' ? j.ccd : null), done: j.shipped || own?.[1] === 1 };
  }
  return out;
}

export type SlotBar = { id: string; name: string; kg: number; jobs: number; late: boolean };
/** Work left by the end of its T&A: what is over first, then the coming slots, then what has no date. `id` is what the T&A filter picks. */
export function slotBars<T extends HasTa>(rows: T[], left: (r: T) => number, today: string, coming = 7, ends: TaEnds = {}): SlotBar[] {
  const by = new Map<string, { kg: number; jobs: Set<string> }>();
  for (const r of rows) {
    const kg = left(r), t = taOf(r, ends); if (!t || kg <= 0 || (t.done && (!t.end || t.end < today))) continue;
    const id = !t.end ? NO_DATE : t.end < today ? OVER : slotOf(t.end), x = by.get(id) || { kg: 0, jobs: new Set<string>() }; x.kg += kg; if (r.jobNo) x.jobs.add(r.jobNo); by.set(id, x);
  }
  const bar = (id: string, name: string): SlotBar[] => { const x = by.get(id); return x ? [{ id, name, kg: Math.round(x.kg), jobs: x.jobs.size, late: id === OVER }] : []; };
  return [...bar(OVER, 'T&A overdue'), ...[...by.keys()].filter((k) => k !== OVER && k !== NO_DATE).sort().slice(0, coming).flatMap((k) => bar(k, slotName(k))), ...bar(NO_DATE, 'No T&A date')];
}
