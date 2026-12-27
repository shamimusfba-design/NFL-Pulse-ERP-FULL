/** The numbers that decide the colours, lists and limits of all departments. Management changes them on the Settings page.
 *  apps/api/src/settings/limits.ts is the same file, a test compares them. */
type Def = [group: string, label: string, unit: string, value: number, min: number, max: number];
export const LIMITS = {
  doneShare: ['Orders and shipment', 'A PO or step counts as finished at', '% of the order', 97, 80, 100],
  nearDays: ['Orders and shipment', 'Job must be in production before the ship date by', 'days', 45, 1, 180],
  shipAmber: ['Orders and shipment', 'Ship date turns amber before', 'days', 7, 0, 60],
  shipRed: ['Orders and shipment', 'Ship date turns red before', 'days', 2, 0, 60],
  estCmShare: ['Orders and shipment', 'Estimated FOB of a job without a price: CM is this share of the FOB', '%', 20, 5, 60],
  stepDue: ['Planning and T&A', 'T&A step shows as due before', 'days', 7, 1, 60],
  sewNear: ['Planning and T&A', 'PP meeting must be done before sewing by', 'days', 7, 1, 60],
  cadDays: ['CAD and samples', 'A job may wait at CAD', 'days', 2, 0, 30],
  cadNear: ['CAD and samples', 'CAD job is urgent before the ship date by', 'days', 60, 1, 180],
  cadOver: ['CAD and samples', 'Cutting may use more fabric than CAD by', '%', 2, 0, 20],
  sampleSoon: ['CAD and samples', 'Sample shows as due before', 'days', 7, 1, 60],
  sampleMonth: ['CAD and samples', 'Sample room can make in a month', 'styles', 800, 1, 10000],
  yarnStock: ['Yarn, knitting and dyeing', 'Yarn to keep in the store', 't', 800, 0, 100000],
  yarnPipe: ['Yarn, knitting and dyeing', 'Yarn to keep on order', 't', 700, 0, 100000],
  knitOver: ['Yarn, knitting and dyeing', 'Knitting may pass the program by', '%', 10, 0, 50],
  knitFree: ['Yarn, knitting and dyeing', 'Machine shows as free soon before', 'days', 2, 0, 30],
  dyeMost: ['Yarn, knitting and dyeing', 'Dyeing may reach at most', '% of the order', 150, 100, 300],
  inputAmber: ['Cutting and sewing', 'Input in hand is amber under', 'days', 1, 0.1, 10],
  inputRed: ['Cutting and sewing', 'Input in hand is red under', 'days', 0.5, 0, 10],
  lineGreen: ['Cutting and sewing', 'Line is green from', '% of the target', 100, 1, 200],
  lineAmber: ['Cutting and sewing', 'Line is amber from', '% of the target', 80, 1, 200],
  packLong: ['Cutting and sewing', 'Goods may stand in finishing', 'days', 3, 1, 60],
  outLate: ['Print and embroidery', 'Goods without a date are late after', 'days', 7, 1, 90],
  outReject: ['Print and embroidery', 'Reject is red above', '%', 2, 0, 50],
  machineWait: ['Machines', 'Broken machine is red after waiting', 'minutes', 30, 1, 1440],
  machineLook: ['Machines', 'Look for short machines ahead', 'days', 7, 1, 60],
  absentAmber: ['HR', 'Absent is amber from', '%', 5, 0, 100],
  absentRed: ['HR', 'Absent is red from', '%', 8, 0, 100],
  otHours: ['HR', 'Overtime of one person is red above', 'hours a day', 2, 0, 12],
  licenceDays: ['HR', 'Licence shows as due before its end by', 'days', 60, 1, 365],
  taskAmber: ['Tasks', 'Task without a date is amber after', 'days', 2, 0, 60],
  taskRed: ['Tasks', 'Task without a date is red after', 'days', 5, 0, 90],
  dailyBehind: ['Entry status', 'Department with daily work is behind after', 'days', 2, 1, 30],
  otherBehind: ['Entry status', 'Other departments are behind after', 'days', 7, 1, 90],
} satisfies Record<string, Def>;
export type LimitKey = keyof typeof LIMITS;
export type Limits = Record<LimitKey, number>;
export const LIMIT_KEYS = Object.keys(LIMITS) as LimitKey[];
export const DEFAULTS = Object.fromEntries(LIMIT_KEYS.map((k) => [k, LIMITS[k][3]])) as Limits;
/** The values in use now. */
export const LIMIT: Limits = { ...DEFAULTS };
export function setLimits(own: Partial<Record<string, number>>) {
  let changed = false;
  for (const k of LIMIT_KEYS) { const v = own[k], next = typeof v === 'number' && Number.isFinite(v) ? v : DEFAULTS[k]; if (LIMIT[k] !== next) { LIMIT[k] = next; changed = true; } }
  return changed;
}
/** The second must not be smaller than the first. */
const ORDER: [LimitKey, LimitKey][] = [['shipRed', 'shipAmber'], ['inputRed', 'inputAmber'], ['lineAmber', 'lineGreen'], ['absentAmber', 'absentRed'], ['taskAmber', 'taskRed']];
export function limitsProblem(v: Limits): string | null {
  for (const k of LIMIT_KEYS) { const [, label, unit, , min, max] = LIMITS[k]; if (typeof v[k] !== 'number' || !Number.isFinite(v[k]) || v[k] < min || v[k] > max) return `${label}: write ${min} to ${max} ${unit}`; }
  for (const [a, b] of ORDER) if (v[a] > v[b]) return `"${LIMITS[a][1]}" cannot be more than "${LIMITS[b][1]}"`;
  return null;
}
