/** What sewing a job took and cost, for the cards of Job 360. */
export type SewDay = { date: string; styleId?: string | null; output: number; earned: number | null; available: number | null; people: number | null };
export type Rate = { taka: number; dollar: number; usd: number; on: string };
export type Money = { money: false } | { money: true; /** $ a dozen */ cm: number | null; from: 'COST_SHEET' | 'CHART' | null; rate: Rate | null; /** may enter the cost of a minute */ can?: boolean };
export type SewingFacts = {
  /** hours that lines worked on the job, a line shared with another job by its share */ hours: number | null; days: number; perDay: number | null; perHour: number | null; efficiency: number | null; people: number | null; sewn: number; /** pieces of the days whose people are known */ known: number;
  /** $ */ cost: number | null; earnedCm: number | null; gain: number | null; costPerDozen: number | null;
  /** efficiency, and pieces an hour of one line, at which the CM pays the minutes */ breakEven: number | null; breakEvenHour: number | null;
};
const add = (l: SewDay[], f: (d: SewDay) => number) => l.reduce((a, d) => a + f(d), 0);
/**
 * Hours = person minutes ÷ people ÷ 60. Cost = person minutes × cost per minute; CM earned = the same pieces × CM. Days without people or SMV count in the output only.
 * Break-even: CM of a piece ÷ cost per minute = the minutes that may be spent on it; the SMV against these minutes is the efficiency.
 */
export function sewingFacts(days: SewDay[], money: Money | undefined): SewingFacts {
  const sewn = add(days, (d) => d.output), dates = new Set(days.filter((d) => d.output > 0).map((d) => d.date)).size, k = days.filter((d) => d.available && d.earned !== null && d.output > 0), staffed = k.filter((d) => d.people);
  const used = add(k, (d) => d.available!), earned = add(k, (d) => d.earned!), known = add(k, (d) => d.output), hours = add(staffed, (d) => d.available! / d.people! / 60), people = hours ? add(staffed, (d) => d.available!) / 60 / hours : null;
  const cm = money?.money && money.cm ? money.cm / 12 : null, minute = money?.money && money.rate ? money.rate.usd : null, cost = minute && used ? used * minute : null, earnedCm = cm && known ? cm * known : null, smv = known ? earned / known : 0;
  return {
    hours: hours || null, days: dates, perDay: dates ? sewn / dates : null, perHour: hours ? add(staffed, (d) => d.output) / hours : null, efficiency: used ? (earned / used) * 100 : null, people, sewn, known,
    cost, earnedCm, gain: cost !== null && earnedCm !== null ? earnedCm - cost : null, costPerDozen: cost && known ? (cost / known) * 12 : null,
    breakEven: cm && minute && smv ? ((smv * minute) / cm) * 100 : null, breakEvenHour: cm && minute && people ? (people * 60 * minute) / cm : null,
  };
}

export type CutUse = { need: number | null; diff: number | null; kgDz: number | null };
/** Fabric used against the consumption of the file, for the pieces that were cut from weighed fabric. Above 0: more than the file. */
export const cutUse = (u: { used: number; pcs: number }, fileKgDz: number | null): CutUse => { const need = fileKgDz && u.pcs ? (fileKgDz * u.pcs) / 12 : null; return { need, diff: need !== null && u.used ? u.used - need : null, kgDz: u.used && u.pcs ? (u.used / u.pcs) * 12 : null }; };
