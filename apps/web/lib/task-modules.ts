/** The department of a task and the screen where its work is done. */
export const TASK_MODULE: Record<string, [string, string]> = {
  SAMPLE: ['Sample', '/merchandising-sample'],
  MERCH: ['Merchandising', '/order-workflow'],
  MERCHANDISING: ['Merchandising', '/order-workflow'],
  KNITTING: ['Knitting', '/modules/knitting'],
  YARN: ['Yarn', '/modules/yarn'],
  PROCUREMENT: ['Yarn purchase', '/modules/yarn'],
  CUTTING: ['Cutting', '/modules/cutting'],
  DYEING: ['Dyeing', '/modules/dyeing/entry'],
  SEWING: ['Sewing', '/modules/sewing/entry'],
  FINISHING: ['Finishing', '/modules/finishing'],
  STORE: ['Trims Store', '/modules/trims'],
  PLANNING: ['Planning', '/modules/planning-approvals'],
  'T&A': ['T&A', '/modules/ta'],
  CAD: ['CAD', '/modules/cad'],
  IE: ['IE', '/modules/ie-bulletin'],
  SHIPMENT: ['Shipment', '/modules/shipment'],
};
