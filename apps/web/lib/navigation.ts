/** The one list of menus and pages. The side menu, the page tabs, the header, the search box and the print head all read it. */
export type NavPage = { name: string; href: string };
export type NavSection = {
  id: string;
  /** full name, shown in the header and on prints */
  name: string;
  /** name in the side menu, where the full one is too long */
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
    { id: 'jobs', name: 'Job 360', href: '/jobs' },
    { id: 'tasks', name: 'My Tasks', href: '/my-pending-work', match: ['/tasks'] },
  ] },
  { id: 'orders', name: 'Orders', sections: [
    { id: 'merchandising', name: 'Sales & Merchandising', short: 'Merchandising', href: '/merchandising-bulk', match: ['/merchandising-sample', '/order-workflow', '/modules/merchandising-overview', '/modules/merchandising', '/merchandising', '/modules/production-lots', '/modules/order-entry', '/orders/new'], pages: [
      { name: 'Dashboard', href: '/modules/merchandising-overview' },
      { name: 'Order Entry', href: '/modules/order-entry' },
      { name: 'Order Workflow', href: '/order-workflow' },
      { name: 'Bulk Merchandising', href: '/merchandising-bulk' },
      { name: 'Production Lots', href: '/modules/production-lots' },
      { name: 'Sample Merchandising', href: '/merchandising-sample' },
    ] },
    { id: 'sample-room', name: 'Sample Room', href: '/modules/sample-room/board', match: ['/modules/sample-room'], pages: [
      { name: 'Dashboard', href: '/modules/sample-room/board' },
      { name: 'Samples', href: '/modules/sample-room' },
      { name: 'Monthly Schedule', href: '/modules/sample-room/schedule' },
    ] },
    { id: 'cad', name: 'CAD', href: '/modules/cad' },
    { id: 'technical', name: 'Technical', href: '/modules/technical' },
  ] },
  { id: 'planning', name: 'Planning', sections: [
    { id: 'central-planning', name: 'Central Planning', href: '/modules/central-planning', match: ['/modules/ta', '/modules/planning-approvals', '/modules/capacity', '/modules/sewing-planning', '/modules/subcontract'], pages: [
      { name: 'Planning Board', href: '/modules/central-planning' },
      { name: 'Approval', href: '/modules/planning-approvals' },
      { name: 'T&A Plan', href: '/modules/ta' },
      { name: 'Capacity', href: '/modules/capacity' },
      { name: 'Sewing Gantt', href: '/modules/sewing-planning' },
      { name: 'Subcontract', href: '/modules/subcontract' },
    ] },
  ] },
  { id: 'materials', name: 'Materials', sections: [
    { id: 'yarn-knitting', name: 'Yarn Store & Knitting', href: '/modules/yarn-store', match: ['/modules/yarn-knitting', '/modules/yarn', '/modules/knitting'], pages: [
      { name: 'Yarn Store', href: '/modules/yarn-store' },
      { name: 'Yarn Purchasing', href: '/modules/yarn' },
      { name: 'Knitting', href: '/modules/knitting' },
    ] },
    { id: 'greige-store', name: 'Greige Fabric Store', href: '/modules/greige-store' },
    { id: 'dyeing-lab', name: 'Dyeing Lab', href: '/modules/dyeing-lab/entry', match: ['/modules/dyeing-lab'] },
    { id: 'dyeing', name: 'Dyeing', href: '/modules/dyeing/entry', match: ['/modules/dyeing', '/modules/dyeing-machine-loading', '/modules/fabric-finishing'], pages: [
      { name: 'Program & Machines', href: '/modules/dyeing/entry' },
      { name: 'Report Dashboard', href: '/modules/dyeing' },
    ] },
    { id: 'testing-lab', name: 'Testing Lab', href: '/modules/testing-lab/entry', match: ['/modules/testing-lab'] },
    { id: 'fabric-quality', name: 'Fabric Quality', href: '/modules/fabric-quality' },
    { id: 'finished-fabric', name: 'Finished Fabric Store', href: '/modules/finished-fabric/entry', match: ['/modules/finished-fabric'], pages: [
      { name: 'Stock & Challans', href: '/modules/finished-fabric/entry' },
      { name: 'Report Dashboard', href: '/modules/finished-fabric' },
    ] },
    { id: 'trims', name: 'Trims & Accessories Store', short: 'Trims Store', href: '/modules/trims' },
  ] },
  { id: 'production', name: 'Production', sections: [
    { id: 'cutting', name: 'Cutting & Input Management', short: 'Cutting & Input', href: '/modules/cutting', pages: [
      { name: 'Cutting & Input', href: '/modules/cutting' },
      { name: 'Lay Plan', href: '/modules/cutting/lay' },
    ] },
    { id: 'printing', name: 'Printing', href: '/modules/printing' },
    { id: 'embroidery', name: 'Embroidery', href: '/modules/embroidery' },
    { id: 'sewing', name: 'Sewing & Finishing', href: '/modules/sewing/entry', match: ['/modules/sewing', '/modules/finishing', '/modules/shipment'], pages: [
      { name: 'Hourly Entry', href: '/modules/sewing/entry' },
      { name: 'Sewing Board', href: '/modules/sewing' },
      { name: 'Line Plan', href: '/modules/sewing/line-plan' },
      { name: 'Finishing & Packing', href: '/modules/finishing' },
      { name: 'Shipment', href: '/modules/shipment' },
    ] },
  ] },
  { id: 'quality', name: 'Quality & Engineering', sections: [
    { id: 'quality', name: 'Garments Quality', href: '/quality', match: ['/modules/garment-quality', '/modules/quality-history'], pages: [
      { name: 'Quality Checks', href: '/quality' },
      { name: 'Quality History', href: '/modules/quality-history' },
    ] },
    { id: 'ie', name: 'Industrial & Production Engineering', short: 'Industrial Engineering', href: '/modules/ie-overview', match: ['/modules/kpi-board', '/modules/ie-bulletin', '/modules/ie-daily-target', '/modules/ie-mis-import', '/modules/ie-npt', '/modules/ie-qco', '/modules/ie-line-performance', '/modules/ie-responsibility', '/modules/ie-skill-matrix', '/modules/ie-production-checkpoints', '/modules/ie-readiness', '/modules/kaizen', '/modules/ie-reports'], pages: [
      { name: 'Lines & Targets', href: '/modules/ie-overview' },
      { name: 'Bulletin', href: '/modules/ie-bulletin' },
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
    { id: 'data-import', name: 'Excel Import', href: '/modules/data-import', match: ['/data-entry'] },
    { id: 'admin-access', name: 'Admin Access Control', short: 'Users & Masters', href: '/modules/admin-access', match: ['/modules/masters'], pages: [
      { name: 'Users', href: '/modules/admin-access' },
      { name: 'Masters', href: '/modules/masters' },
    ] },
    { id: 'settings', name: 'Settings', href: '/settings' },
  ] },
];

const SECTIONS = NAV_GROUPS.flatMap((g) => g.sections);
const under = (path: string, base: string) => path === base || (base !== '/' && path.startsWith(`${base}/`));

/** The section of an address. The longest match wins, so /modules/sewing-planning is planning and /modules/sewing/entry is sewing. */
export function sectionOf(path: string): NavSection | null {
  let best: NavSection | null = null, size = 0;
  for (const s of SECTIONS) for (const base of [s.href, ...(s.match || []), ...(s.pages || []).map((p) => p.href)]) if (under(path, base) && base.length > size) { best = s; size = base.length; }
  return best;
}
export const groupOf = (section: NavSection | null) => NAV_GROUPS.find((g) => section && g.sections.includes(section)) || null;

/** Every page once, for the search box. */
export const ALL_PAGES: (NavPage & { section: string })[] = (() => {
  const seen = new Map<string, NavPage & { section: string }>();
  for (const s of SECTIONS) for (const p of s.pages?.length ? s.pages : [{ name: s.name, href: s.href }]) if (!seen.has(p.href)) seen.set(p.href, { ...p, section: s.pages?.length ? s.name : '' });
  return [...seen.values()];
})();
