/** The one list of menus and pages. The side menu, the page tabs, the header, the search box and the print head all read it. */
/** `href` may end in ?view=…: one screen of a page that holds several. */
export type NavPage = { name: string; href: string; /** address that tells how much waits on this page */ count?: string };
export type NavSection = {
  id: string;
  /** full name, on prints and in the search box */
  name: string;
  /** name in the side menu and the header, where the full one is too long */
  short?: string;
  href: string;
  /** other addresses that belong to this section */
  match?: string[];
  pages?: NavPage[];
};
export type NavGroup = { id: string; name: string; sections: NavSection[] };

/** Groups follow the way of an order through the factory. */
export const NAV_GROUPS: NavGroup[] = [
  { id: 'overview', name: 'Overview', sections: [
    { id: 'dashboard', name: 'Dashboard', href: '/', match: ['/management'] },
    { id: 'nfl-live', name: 'NFL Live', href: '/nfl-live' },
    { id: 'jobs', name: 'Job 360', href: '/jobs' },
    { id: 'tasks', name: 'My Tasks', href: '/my-pending-work', match: ['/tasks'] },
  ] },
  { id: 'orders', name: 'Orders', sections: [
    { id: 'merchandising', name: 'Sales & Merchandising', short: 'Merchandising', href: '/modules/merchandising-overview', match: ['/merchandising-bulk', '/merchandising-sample', '/order-workflow', '/modules/merchandising-overview', '/modules/production-status', '/modules/merchandising', '/merchandising', '/modules/production-lots', '/modules/order-entry', '/modules/approved-docs', '/modules/checklist', '/modules/order-tracking', '/modules/merch-work', '/modules/cost-sheet', '/orders/new', '/modules/sample-orders'], pages: [
      // The order of the work itself (owner, 27 December 2026): a style is sampled, costed and its yarn estimated before the order comes.
      { name: 'Dashboard', href: '/modules/merchandising-overview' },
      { name: 'Sample', href: '/merchandising-sample' },
      { name: 'Work Order Requests', href: '/modules/sample-orders' },
      { name: 'Cost Sheet', href: '/modules/cost-sheet' },
      { name: 'Yarn Requisition', href: '/modules/merch-work?view=yarn' },
      { name: 'Order Entry', href: '/modules/order-entry' },
      { name: 'Submit Docs', href: '/modules/approved-docs' },
      { name: 'Fabric Order', href: '/modules/merch-work?view=fabric' },
      { name: 'Trims Order (BOM)', href: '/modules/checklist' },
      { name: 'Work Orders', href: '/modules/work-orders' },
      { name: 'T&A', href: '/modules/merch-work?view=ta' },
      // The job list (Bulk Follow-up), the workflow of a job and its lots open from here: one page for all work on a job.
      { name: 'Order Tracking', href: '/modules/order-tracking' },
      { name: 'Production Status', href: '/modules/production-status' },
    ] },
    { id: 'sample-room', name: 'Sample Room', href: '/modules/sample-room/board', match: ['/modules/sample-room'], pages: [
      { name: 'Dashboard', href: '/modules/sample-room/board' },
      { name: 'Work Order Requests', href: '/modules/sample-orders?view=sample-room' },
      { name: 'Sample Follow-up', href: '/modules/sample-room/follow-up' },
      { name: 'Daily Work', href: '/modules/sample-room' },
      { name: 'Sample Quota', href: '/modules/sample-room/quota' },
      { name: 'KPI', href: '/modules/sample-room/kpi' },
      { name: 'TV Board', href: '/modules/sample-room/tv' },
    ] },
    { id: 'cad', name: 'CAD', href: '/modules/cad' },
    { id: 'technical', name: 'Technical', href: '/modules/technical' },
  ] },
  { id: 'planning', name: 'Planning', sections: [
    { id: 'central-planning', name: 'Central Planning', href: '/modules/central-planning', match: ['/modules/follow-up', '/modules/execution', '/modules/ta', '/modules/planning-approvals', '/modules/capacity', '/modules/sewing-planning', '/modules/subcontract', '/modules/quota'], pages: [
      // The owner's order (28 December 2026); the pages that were there before stand at the end.
      { name: 'Dashboard', href: '/modules/central-planning' },
      { name: 'Pending Approval', href: '/modules/planning-approvals', count: '/planning/approvals/count' },
      { name: 'T&A', href: '/modules/ta' },
      { name: 'Capacity', href: '/modules/capacity' },
      { name: 'Line Plan', href: '/modules/sewing-planning' },
      { name: 'Follow-up', href: '/modules/follow-up' },
      { name: 'Execution Summary', href: '/modules/execution' },
    ] },
  ] },
  { id: 'stores', name: 'Stores', sections: [
    { id: 'yarn-store', name: 'Yarn Store', href: '/modules/yarn-store', match: ['/modules/yarn-knitting', '/modules/yarn'], pages: [
      { name: 'Yarn Store', href: '/modules/yarn-store' },
      { name: 'Yarn Purchasing', href: '/modules/yarn' },
    ] },
    { id: 'greige-store', name: 'Greige Fabric Store', href: '/modules/greige-store' },
    { id: 'finished-fabric', name: 'Finished Fabric Store', href: '/modules/finished-fabric/entry', match: ['/modules/finished-fabric'], pages: [
      { name: 'Stock & Challans', href: '/modules/finished-fabric/entry' },
      { name: 'Report Dashboard', href: '/modules/finished-fabric' },
    ] },
    { id: 'trims', name: 'Trims & Accessories Store', short: 'Trims Store', href: '/modules/trims', match: ['/modules/sample-trims'] },
  ] },
  { id: 'production', name: 'Production', sections: [
    { id: 'knitting', name: 'Knitting', href: '/modules/knitting', pages: [
      { name: 'Knitting', href: '/modules/knitting' },
      { name: 'Sample Knitting', href: '/modules/knitting/sample' },
      { name: 'Work Order Requests', href: '/modules/sample-orders?view=knitting' },
      { name: 'Work Order Sheets', href: '/modules/work-orders?kind=KNITTING' },
    ] },
    { id: 'dyeing', name: 'Dyeing', href: '/modules/dyeing/entry', match: ['/modules/dyeing', '/modules/dyeing-machine-loading', '/modules/fabric-finishing'], pages: [
      { name: 'Program', href: '/modules/dyeing/entry' },
      { name: 'Day Entry', href: '/modules/dyeing/entry?view=entry' },
      { name: 'Sample Dyeing', href: '/modules/dyeing/sample' },
      { name: 'Work Order Requests', href: '/modules/sample-orders?view=dyeing' },
      { name: 'Machine Loading', href: '/modules/dyeing/entry?view=machines' },
      { name: 'Work Orders', href: '/modules/dyeing/entry?view=orders' },
      { name: 'Work Order Sheets', href: '/modules/work-orders?kind=DYEING' },
      { name: 'Entries', href: '/modules/dyeing/entry?view=entries' },
      { name: 'Report', href: '/modules/dyeing/entry?view=report' },
      { name: 'Dashboard', href: '/modules/dyeing' },
      { name: 'TV Board', href: '/modules/dyeing/entry?view=board' },
    ] },
    { id: 'dyeing-lab', name: 'Dyeing Lab', href: '/modules/dyeing-lab/entry', match: ['/modules/dyeing-lab'] },
    { id: 'cutting', name: 'Cutting & Input Management', short: 'Cutting & Input', href: '/modules/cutting', pages: [
      { name: 'Cutting & Input', href: '/modules/cutting' },
      { name: 'Lay Plan', href: '/modules/cutting/lay' },
    ] },
    { id: 'printing', name: 'Printing', href: '/modules/printing', pages: [
      { name: 'Printing', href: '/modules/printing' },
      { name: 'Sample Print', href: '/modules/printing/sample' },
      { name: 'Work Order Requests', href: '/modules/sample-orders?view=printing' },
    ] },
    { id: 'embroidery', name: 'Embroidery', href: '/modules/embroidery', pages: [
      { name: 'Embroidery', href: '/modules/embroidery' },
      { name: 'Sample Embroidery', href: '/modules/embroidery/sample' },
      { name: 'Work Order Requests', href: '/modules/sample-orders?view=embroidery' },
    ] },
    { id: 'sewing', name: 'Sewing & Finishing', href: '/modules/sewing/entry', match: ['/modules/sewing', '/modules/finishing', '/modules/finished-goods', '/modules/shipment'], pages: [
      { name: 'Hourly Entry', href: '/modules/sewing/entry' },
      { name: 'Sewing Lines', href: '/modules/sewing' },
      { name: 'Line Status', href: '/modules/sewing/line-plan' },
      { name: 'Finishing & Packing', href: '/modules/finishing' },
      { name: 'Finished Goods Warehouse', href: '/modules/finished-goods' },
      { name: 'Shipment', href: '/modules/shipment' },
    ] },
  ] },
  { id: 'quality', name: 'Quality & Engineering', sections: [
    { id: 'testing-lab', name: 'Testing Lab', href: '/modules/testing-lab/entry', match: ['/modules/testing-lab'] },
    { id: 'fabric-quality', name: 'Fabric Quality', href: '/modules/fabric-quality' },
    { id: 'floor-entry', name: 'Floor Entry', href: '/modules/floor-entry' },
    { id: 'quality', name: 'Garments Quality', href: '/quality', match: ['/modules/garment-quality', '/modules/quality-history', '/modules/quality-reports', '/modules/quality-360'], pages: [
      { name: 'Quality Checks', href: '/quality' },
      { name: 'Quality 360', href: '/modules/quality-360' },
      { name: 'Quality Reports', href: '/modules/quality-reports' },
    ] },
    { id: 'ie', name: 'Industrial & Production Engineering', short: 'Industrial Engineering', href: '/modules/ie-overview', match: ['/modules/kpi-board', '/modules/ie-bulletin', '/modules/ie-bulletin-prep', '/modules/ie-smv-bank', '/modules/ie-plan', '/modules/ie-cm', '/modules/ie-daily-target', '/modules/ie-mis-import', '/modules/ie-npt', '/modules/ie-qco', '/modules/ie-line-performance', '/modules/ie-responsibility', '/modules/ie-skill-matrix', '/modules/ie-production-checkpoints', '/modules/ie-readiness', '/modules/kaizen', '/modules/ie-reports'], pages: [
      { name: 'Lines & Targets', href: '/modules/ie-overview' },
      { name: 'IE Reports', href: '/modules/ie-reports' },
      { name: 'Bulletin Preparation', href: '/modules/ie-bulletin-prep' },
      { name: 'Bulletin', href: '/modules/ie-bulletin' },
      { name: 'SMV Data Bank', href: '/modules/ie-smv-bank' },
      { name: 'Line & Machine Plan', href: '/modules/ie-plan' },
      { name: 'SMV & CM', href: '/modules/ie-cm' },
      { name: 'Skill Matrix', href: '/modules/ie-skill-matrix' },
      { name: 'Responsible People', href: '/modules/ie-responsibility' },
      { name: 'Kaizen', href: '/modules/kaizen' },
      { name: 'Factory KPI', href: '/modules/kpi-board' },
    ] },
  ] },
  { id: 'admin', name: 'Reports & Admin', sections: [
    { id: 'mis-it', name: 'MIS & IT', href: '/modules/mis-it', match: ['/floor-display', '/modules/reports', '/modules/lead-time-history', '/modules/maintenance'], pages: [
      { name: 'Entry Status', href: '/modules/mis-it' },
      { name: 'Floor TV', href: '/floor-display' },
      { name: 'Reports', href: '/modules/reports' },
      { name: 'Lead Time', href: '/modules/lead-time-history' },
      { name: 'Machines', href: '/modules/maintenance' },
    ] },
    { id: 'hr-compliance', name: 'HR Admin & Compliance', short: 'HR & Compliance', href: '/modules/hr-admin-compliance' },
    { id: 'forms-print', name: 'Forms & Print', href: '/modules/forms-print' },
    { id: 'data-import', name: 'Excel Import', href: '/modules/data-import', match: ['/data-entry', '/modules/factory-reports'], pages: [
      { name: 'PO Sheet', href: '/modules/data-import' },
      { name: 'Factory Reports', href: '/modules/factory-reports' },
    ] },
    { id: 'nfl-live-data', name: 'NFL Live Data', href: '/modules/nfl-live-data' },
    { id: 'admin-access', name: 'Admin Access Control', short: 'Users & Lines', href: '/modules/admin-access', match: ['/modules/masters'], pages: [
      { name: 'Users', href: '/modules/admin-access' },
      { name: 'Lines and floors', href: '/modules/masters' },
    ] },
    { id: 'settings', name: 'Settings', href: '/settings', pages: [
      { name: 'My settings', href: '/settings' },
      { name: 'Lists', href: '/settings?view=lists' },
      { name: 'Formats and labels', href: '/settings?view=words' },
      { name: 'Rules and limits', href: '/settings?view=limits' },
      { name: 'Dashboard', href: '/settings?view=dashboard' },
      { name: 'Change history', href: '/settings?view=history' },
    ] },
  ] },
];

const SECTIONS = NAV_GROUPS.flatMap((g) => g.sections);
const under = (path: string, base: string) => path === base || (base !== '/' && path.startsWith(`${base}/`));

const HISTORY = '/modules/history';
/** Sections with nothing to correct, or whose history is a page of their own menu. */
const NO_HISTORY = ['dashboard', 'nfl-live', 'jobs', 'tasks', 'forms-print', 'nfl-live-data', 'admin-access', 'settings', 'trims'];
/** Where the changes and the imports of a section are listed. */
export const historyOf = (s: NavSection | null) => (!s || NO_HISTORY.includes(s.id) ? null : `${HISTORY}?view=${s.id}`);

/** The section of an address. The longest match wins, so /modules/sewing-planning is planning and /modules/sewing/entry is sewing. */
export function sectionOf(address: string): NavSection | null {
  // A page that several sections have (Work Order Requests) carries its section in the address.
  const own = address.includes('?') && SECTIONS.find((s) => s.pages?.some((p) => p.href === address)); if (own) return own;
  const path = address.split('?')[0], history = path === HISTORY && SECTIONS.find((s) => historyOf(s) === address); if (history) return history;
  let best: NavSection | null = null, size = 0;
  for (const s of SECTIONS) for (const base of [s.href, ...(s.match || []), ...(s.pages || []).map((p) => p.href)]) if (under(path, base) && base.length > size) { best = s; size = base.length; }
  return best;
}
/** The page of a section that is open. An address with an unknown ?view is the page without one. */
export const pageOf = (section: NavSection | null, address: string) => section?.pages?.find((p) => p.href === address) ?? section?.pages?.find((p) => p.href === address.split('?')[0]) ?? null;
export const groupOf = (section: NavSection | null) => NAV_GROUPS.find((g) => section && g.sections.includes(section)) || null;

/** The sections a role works in every day. A role that is not here (administrator, management) gets the full menu open. */
const ROLE_SECTIONS: Record<string, string[]> = {
  MERCH_SAMPLE: ['merchandising', 'sample-room'], MERCH_BULK: ['merchandising', 'trims'], MERCH_BOTH: ['merchandising', 'sample-room', 'trims'], MERCH_HEAD: ['merchandising', 'sample-room', 'trims'],
  SAMPLE: ['sample-room'], TECHNICAL: ['technical'], CAD: ['cad'], PLANNING: ['central-planning'],
  YARN_MANAGEMENT: ['yarn-store'], PROCUREMENT: ['yarn-store'], YARN_STORE: ['yarn-store'], YARN_DYEING: ['yarn-store', 'dyeing'],
  KNITTING: ['knitting'], KNIT_PLANNER: ['knitting'], KNIT_REPORTER: ['knitting'], KNIT_INCHARGE: ['knitting'], KNIT_QUALITY: ['floor-entry', 'knitting', 'fabric-quality'],
  GREIGE_STORE: ['greige-store'], DYEING: ['dyeing', 'dyeing-lab'], DYEING_PLANNER: ['dyeing'], DYEING_LAB: ['dyeing-lab'], LAB: ['testing-lab'], FABRIC_FINISHING: ['floor-entry', 'fabric-quality', 'dyeing'],
  FINISHED_FABRIC_STORE: ['finished-fabric'], TRIMS_STORE: ['trims'], TRIMS_HEAD: ['trims'], CUTTING: ['cutting'], PRINTING: ['printing'], EMBROIDERY: ['embroidery'],
  SEWING: ['sewing', 'floor-entry'], FINISHING: ['sewing'], SHIPMENT: ['sewing'], QUALITY: ['quality', 'floor-entry'], CUTTING_QC: ['floor-entry', 'quality'], PRINT_QC: ['floor-entry', 'quality'], SEWING_QC: ['floor-entry', 'quality'], FINISHING_QC: ['floor-entry', 'quality'], IE: ['ie', 'floor-entry'], HR: ['hr-compliance'], MAINTENANCE: ['mis-it', 'floor-entry'],
};
/** Where the own page is not the first one of the section. */
const ROLE_HOME: Record<string, string> = { SEWING: '/modules/sewing', FINISHING: '/modules/finished-goods', SHIPMENT: '/modules/shipment', MAINTENANCE: '/modules/maintenance' };
/** The page after sign-in: the dashboard of the own section; the Executive Dashboard for who has the full menu. */
export function homeOf(roles: string[]): string {
  const role = roles.some((r) => r === 'ADMIN' || r === 'MANAGEMENT') ? undefined : roles.find((r) => ROLE_SECTIONS[r]); if (!role) return '/';
  const section = SECTIONS.find((s) => s.id === ROLE_SECTIONS[role][0])!;
  return ROLE_HOME[role] || section.pages?.find((p) => p.name === 'Dashboard')?.href || section.href;
}
const SEES_USERS = ['ADMIN', 'MANAGEMENT', 'PLANNING', 'IE', 'MERCH_HEAD'];

/** The menu of a user: the own department first. Nothing is taken away but the page that only some roles may open; the server guards every save. */
export function menuFor(roles?: string[]): NavGroup[] {
  if (!roles?.length || roles.includes('ADMIN')) return NAV_GROUPS;
  const mine = new Set(roles.flatMap((r) => ROLE_SECTIONS[r] || [])), full = roles.includes('MANAGEMENT') || !mine.size;
  const groups = NAV_GROUPS.map((g) => ({ ...g, sections: g.sections.filter((s) => (full || !mine.has(s.id)) && (s.id !== 'admin-access' || roles.some((r) => SEES_USERS.includes(r)))) }));
  if (full) return groups;
  const [overview, ...rest] = groups;
  return [overview, { id: 'mine', name: 'My department', sections: SECTIONS.filter((s) => mine.has(s.id)) }, ...rest.filter((g) => g.sections.length)];
}

/** Every page once, for the search box. */
export const ALL_PAGES: (NavPage & { section: string })[] = (() => {
  const seen = new Map<string, NavPage & { section: string }>();
  for (const s of SECTIONS) for (const p of s.pages?.length ? s.pages : [{ name: s.name, href: s.href }]) if (!seen.has(p.href)) seen.set(p.href, { ...p, section: s.pages?.length ? s.name : '' });
  return [...seen.values()];
})();
