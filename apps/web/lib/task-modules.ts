/** The department of a task and the screen where its work is done. */
export const TASK_MODULE: Record<string, [string, string]> = {
  SAMPLE: ['Sample', '/merchandising-sample'],
  MERCH: ['Merchandising', '/order-workflow'],
  MERCHANDISING: ['Merchandising', '/order-workflow'],
  KNITTING: ['Knitting', '/modules/knitting'],
  YARN: ['Yarn', '/modules/yarn'],
  PROCUREMENT: ['Yarn purchase', '/modules/yarn'],
  CUTTING: ['Cutting', '/modules/cutting'],
  CUTTING_FABRIC: ['Finished Fabric Store', '/modules/finished-fabric/entry'],
  GREIGE: ['Greige Store', '/modules/greige-store'],
  DYEING: ['Dyeing', '/modules/dyeing/entry'],
  FABRIC_TEST: ['Testing Lab', '/modules/testing-lab/entry'],
  FABRIC_CHECK: ['Fabric Quality', '/modules/fabric-quality'],
  PRINTING: ['Printing', '/modules/printing'],
  EMBROIDERY: ['Embroidery', '/modules/embroidery'],
  INPUT: ['Cutting', '/modules/cutting'],
  SEWING: ['Sewing', '/modules/sewing/entry'],
  FINISHING: ['Finishing', '/modules/finishing'],
  QUALITY: ['Quality', '/quality'],
  STORE: ['Trims Store', '/modules/trims'],
  PLANNING: ['Planning', '/modules/planning-approvals'],
  'T&A': ['T&A', '/modules/ta'],
  TECHNICAL: ['Technical', '/modules/technical'],
  CAD: ['CAD', '/modules/cad'],
  IE: ['IE', '/modules/ie-bulletin'],
  SHIPMENT: ['Shipment', '/modules/shipment'],
  ACCOUNTS: ['Users', '/modules/admin-access'],
};
/** A step of the order workflow is worked on in the department that has it. */
const STEP_PAGE: [start: string, href: string][] = [
  ['Trims list to store:', '/modules/order-tracking?view=list'], ['Lab dip approval:', '/modules/order-tracking?view=list'], ['Fabric consumption:', '/modules/cad'], ['IE bulletin:', '/modules/ie-bulletin'], ['Thread consumption:', '/modules/ie-bulletin'], ['Generate and approve TNA:', '/modules/ta'], ['Size set:', '/modules/technical'], ['Call PP meeting:', '/modules/technical'],
];
/** Where the work of a task is done; empty for a task that has no page of its own. */
export function taskPage(t: { module: string; title: string; jobNo?: string }) {
  const page = (t.module === 'SAMPLE' && /^(Accept sample work order|Sample TNA|Sample T&A returned)/.test(t.title) && '/merchandising-sample?view=tna') || (t.module.startsWith('MERCH') && STEP_PAGE.find(([start]) => t.title.startsWith(start))?.[1]) || TASK_MODULE[t.module]?.[1] || '';
  return page && t.jobNo ? `${page}${page.includes('?') ? '&' : '?'}q=${encodeURIComponent(t.jobNo)}` : page;
}
