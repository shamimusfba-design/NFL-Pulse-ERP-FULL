/**
 * The cards and charts of the dashboards, and which of them the factory has switched off (Settings > Dashboard).
 * Two groups: ALL = whoever sees every job (management, head, admin), OWN = a merchandiser or team leader on the own jobs.
 * Display only: a login never gets more than its rights by a part being shown. The server keeps the choice (apps/api/src/settings/dashboard-parts.ts).
 */
export type DashGroup = 'ALL' | 'OWN';
export type DashboardParts = { hidden: Record<DashGroup, string[]> };
export const DASH_GROUPS: [DashGroup, string][] = [['ALL', 'Management, head, admin'], ['OWN', 'Merchandiser, team leader']];
/** id, page, name, and the groups that have the part at all. A new card of a dashboard gets a line here. */
export const DASH_PARTS: [id: string, page: string, name: string, groups: DashGroup[]][] = [
  ['main.orders', 'Main dashboard', 'Figures on top: open orders, closing, shipped, DHU, OQL', ['ALL']],
  ['main.ready', 'Main dashboard', 'Shipments of the coming days: fabric and cutting', ['ALL']],
  ['main.stock', 'Main dashboard', 'Fabric and work in progress, the twelve tiles', ['ALL']],
  ['main.months', 'Main dashboard', 'Chart: orders by closing month', ['ALL']],
  ['main.stages', 'Main dashboard', 'Chart: open orders by stage', ['ALL']],
  ['main.production', 'Main dashboard', 'Chart: production, last 14 days', ['ALL']],
  ['main.buyers', 'Main dashboard', 'Chart: orders by buyer', ['ALL']],
  ['main.waiting', 'Main dashboard', 'Waiting for work or approval', ['ALL']],
  ['main.jobs', 'Main dashboard', 'Job list', ['ALL']],
  ['main.figures', 'Main dashboard', 'Part "Orders, value, quota and CM"', ['ALL']],
  ['work.kpis', 'Merchandising: work and follow-up', 'Figures on top', ['ALL', 'OWN']],
  ['work.stages', 'Merchandising: work and follow-up', 'Jobs by stage', ['ALL', 'OWN']],
  ['work.due', 'Merchandising: work and follow-up', 'Pending with Merchandising', ['ALL', 'OWN']],
  ['work.stuck', 'Merchandising: work and follow-up', 'Delayed jobs by section', ['ALL', 'OWN']],
  ['work.people', 'Merchandising: work and follow-up', 'Jobs by team and by merchandiser', ['ALL', 'OWN']],
  ['work.jobs', 'Merchandising: work and follow-up', 'Jobs of the selection', ['ALL', 'OWN']],
  ['work.months', 'Merchandising: work and follow-up', 'Orders and shipments by month', ['ALL', 'OWN']],
  ['fig.kpis', 'Orders, value, quota and CM', 'Figures on top', ['ALL', 'OWN']],
  ['fig.value', 'Orders, value, quota and CM', 'Orders and value', ['ALL', 'OWN']],
  ['fig.compare', 'Orders, value, quota and CM', 'Comparison', ['ALL', 'OWN']],
  ['fig.share', 'Orders, value, quota and CM', 'Comparison: chart of the share of all orders', ['ALL', 'OWN']],
  ['fig.avgqty', 'Orders, value, quota and CM', 'Comparison: chart of the average order quantity', ['ALL', 'OWN']],
  ['fig.shipment', 'Orders, value, quota and CM', 'Shipment: in time, and order against shipped', ['ALL', 'OWN']],
  ['fig.quota', 'Orders, value, quota and CM', 'Quota', ['ALL', 'OWN']],
  ['fig.cm', 'Orders, value, quota and CM', 'CM', ['ALL', 'OWN']],
];
const KEY = 'nos-dashboard', ids = new Set(DASH_PARTS.map((p) => p[0]));
export const cleanParts = (v: any): DashboardParts => { const of = (x: unknown) => (Array.isArray(x) ? x.filter((i): i is string => typeof i === 'string' && ids.has(i)) : []); return { hidden: { ALL: of(v?.hidden?.ALL), OWN: of(v?.hidden?.OWN) } }; };
let now: DashboardParts | null = null;
const read = (): DashboardParts => { if (now) return now; if (typeof window === 'undefined') return cleanParts(null); try { now = cleanParts(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch { now = cleanParts(null); } return now; };
/** Keeps what the server sent. True when it differs from what this browser had. */
export function keepParts(v: unknown) { const next = cleanParts(v), changed = JSON.stringify(next) !== JSON.stringify(read()); now = next; try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage is off */ } return changed; }
/** Is this part shown to the group? */
export const shown = (group: DashGroup, id: string) => !read().hidden[group].includes(id);
