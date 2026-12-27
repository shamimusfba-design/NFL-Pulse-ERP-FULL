/**
 * Which cards and charts of the dashboards the factory has switched off (Settings > Dashboard), per group of people:
 * ALL = whoever sees every job (management, head, admin), OWN = a merchandiser or team leader on the own jobs.
 * It is display only: a hidden part is not shown, and showing a part never gives a login more than its rights.
 */
export type DashGroup = 'ALL' | 'OWN';
export type DashboardParts = { hidden: Record<DashGroup, string[]> };
export const NO_PARTS: DashboardParts = { hidden: { ALL: [], OWN: [] } };
const ID = /^[a-z]{2,12}\.[a-z]{2,16}$/;
const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && ID.test(x)))].sort().slice(0, 80) : []);
export const cleanParts = (v: any): DashboardParts => ({ hidden: { ALL: ids(v?.hidden?.ALL), OWN: ids(v?.hidden?.OWN) } });
