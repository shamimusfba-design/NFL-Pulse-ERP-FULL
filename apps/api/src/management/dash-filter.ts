/**
 * The one filter line of the dashboards: shipment month, factory, buyer, team and merchandiser.
 * It works on jobs, so every figure made from the jobs follows it. A choice the login does not have narrows to nothing, never to more.
 */
export type DashFilter = { period: string; factory: string; buyer: string; brand: string; team: string; merchandiser: string };
export type DashJobKeys = { buyer: string; /** the sub-brand, as the dashboard names it */ brand: string; team: string; merchandiser: string; factory: string | null; month: string | null };
export const NO_TEAM = 'No team', NO_MERCHANDISER = 'No merchandiser';
/** The factory choice for jobs that are on no line yet. */
export const NO_FACTORY = 'NONE';

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
/** Period: '' = every month, 'year' = shipment in this year, or one month as YYYY-MM. Anything else is refused by `null`. */
export function readFilter(q: Partial<Record<keyof DashFilter, unknown>>): DashFilter | null {
  const period = text(q.period);
  if (period && period !== 'year' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return null;
  return { period, factory: text(q.factory).toUpperCase(), buyer: text(q.buyer), brand: text(q.brand), team: text(q.team), merchandiser: text(q.merchandiser) };
}
/** True when something other than the factory is chosen. */
export const narrows = (f: DashFilter) => !!(f.period || f.buyer || f.brand || f.team || f.merchandiser);
export const filterOn = (f: DashFilter) => narrows(f) || !!f.factory;
/** `year`: the running year, as YYYY. */
export const fits = (f: DashFilter, year: string) => (j: DashJobKeys) =>
  (!f.period || (f.period === 'year' ? !!j.month && j.month.startsWith(year) : j.month === f.period)) &&
  (!f.factory || (f.factory === NO_FACTORY ? !j.factory : j.factory === f.factory)) && (!f.buyer || j.buyer === f.buyer) && (!f.brand || j.brand === f.brand) && (!f.team || j.team === f.team) && (!f.merchandiser || j.merchandiser === f.merchandiser);

const names = (all: string[], last: string) => [...new Set(all)].sort((a, b) => (a === last ? 1 : b === last ? -1 : a.localeCompare(b)));
/** What the lists of the filter offer: only what stands in the jobs this login sees. */
export function choicesOf(jobs: DashJobKeys[]) {
  return {
    months: [...new Set(jobs.map((j) => j.month).filter(Boolean) as string[])].sort(), factories: [...[...new Set(jobs.map((j) => j.factory).filter(Boolean) as string[])].sort(), ...(jobs.some((j) => !j.factory) ? [NO_FACTORY] : [])],
    buyers: names(jobs.map((j) => j.buyer), ''), brands: names(jobs.map((j) => j.brand), ''), teams: names(jobs.map((j) => j.team), NO_TEAM), merchandisers: names(jobs.map((j) => j.merchandiser), NO_MERCHANDISER),
  };
}
/**
 * Cross-filtering: a chart of one dimension is added up with every choice EXCEPT its own, so the chosen part can stand out among the others
 * and another part can be clicked. This is the filter without that choice.
 */
export const without = (f: DashFilter, dim: keyof DashFilter): DashFilter => ({ ...f, [dim]: '' });
