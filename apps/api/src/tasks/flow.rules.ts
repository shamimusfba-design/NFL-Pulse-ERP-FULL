/**
 * The way of a job from the order to the shipment, pure rules. Every step gets its work from what the step before has entered:
 * a section finishes something, and the same quantity is waiting at the next one. Nothing here is typed by anybody.
 */
import { type Actuals, doneShare } from '../planning-records/actuals.rules';
import { AuditState } from '../production/quality.rules';
import { balances, Needs, PROCESSES, Totals } from '../production/production.rules';

export type FlowKey = 'trimsList' | 'labDip' | 'trims' | 'yarn' | 'knitting' | 'greige' | 'dyeing' | 'fabricTest' | 'fabricCheck' | 'fabricStore' | 'cutting' | 'printing' | 'embroidery' | 'input' | 'sewing' | 'finishing' | 'inspection' | 'shipment';
type Step = {
  key: FlowKey; name: string; role: string; module: string; title: string;
  /** date of the T&A by which it must be done */ due: string[]; unit: 'kg' | 'pcs' | 'items' | 'colours';
  /** titles of the same work from before 25 December 2026 */ old?: string;
  /** made only when something has arrived, not already with the approved T&A */ onArrival?: boolean;
};
/** To change who gets a step or how it is called, change only this table. */
export const FLOW: Step[] = [
  { key: 'trimsList', name: 'Merchandising', role: 'MERCH_BULK', module: 'MERCHANDISING', title: 'Trims list to store', due: [], unit: 'items', onArrival: true },
  { key: 'labDip', name: 'Merchandising', role: 'MERCH_BULK', module: 'MERCHANDISING', title: 'Lab dip approval', due: ['dyeingFinishingStart'], unit: 'colours', onArrival: true },
  { key: 'trims', name: 'Trims store', role: 'TRIMS_STORE', module: 'STORE', title: 'Trims in-house', due: ['trimsInhouseDate'], unit: 'items', old: 'Ensure Trims In-house for ' },
  { key: 'yarn', name: 'Yarn store', role: 'YARN_STORE', module: 'YARN', title: 'Yarn to knitting', due: ['knittingStart'], unit: 'kg' },
  { key: 'knitting', name: 'Knitting', role: 'KNITTING', module: 'KNITTING', title: 'Knitting', due: ['knittingEnd'], unit: 'kg', old: 'Complete Knitting for ' },
  { key: 'greige', name: 'Greige store', role: 'GREIGE_STORE', module: 'GREIGE', title: 'Receive greige', due: ['knittingEnd'], unit: 'kg', onArrival: true },
  { key: 'dyeing', name: 'Dyeing', role: 'DYEING', module: 'DYEING', title: 'Dyeing and finishing', due: ['dyeingFinishingEnd'], unit: 'kg', old: 'Complete Dyeing & Finishing for ' },
  { key: 'fabricTest', name: 'Testing lab', role: 'LAB', module: 'FABRIC_TEST', title: 'Test dyed fabric', due: ['dyeingFinishingEnd'], unit: 'kg', onArrival: true },
  { key: 'fabricCheck', name: 'Fabric inspection', role: 'FABRIC_FINISHING', module: 'FABRIC_CHECK', title: 'Inspect dyed fabric', due: ['dyeingFinishingEnd'], unit: 'kg', onArrival: true },
  { key: 'fabricStore', name: 'Finished fabric store', role: 'FINISHED_FABRIC_STORE', module: 'CUTTING_FABRIC', title: 'Receive dyed fabric', due: ['dyeingFinishingEnd'], unit: 'kg', onArrival: true },
  { key: 'cutting', name: 'Cutting', role: 'CUTTING', module: 'CUTTING', title: 'Bulk cutting', due: ['cuttingEnd'], unit: 'pcs', old: 'Start & Complete Bulk Cutting for ' },
  { key: 'printing', name: 'Printing', role: 'PRINTING', module: 'PRINTING', title: 'Printing', due: ['printingEnd'], unit: 'pcs', old: 'Complete Printing for ' },
  { key: 'embroidery', name: 'Embroidery', role: 'EMBROIDERY', module: 'EMBROIDERY', title: 'Embroidery', due: ['embroideryEnd'], unit: 'pcs', old: 'Complete Embroidery for ' },
  { key: 'input', name: 'Input', role: 'CUTTING', module: 'INPUT', title: 'Input to sewing', due: ['sewingStartDate'], unit: 'pcs', old: 'Start Sewing Line Loading for ' },
  { key: 'sewing', name: 'Sewing', role: 'SEWING', module: 'SEWING', title: 'Sewing', due: ['sewingEnd', 'sewingStartDate'], unit: 'pcs' },
  { key: 'finishing', name: 'Finishing', role: 'FINISHING', module: 'FINISHING', title: 'Finishing and packing', due: ['finishingEnd', 'finalInspection'], unit: 'pcs', old: 'Complete Packing & Final Inspection for ' },
  { key: 'inspection', name: 'Quality', role: 'QUALITY', module: 'QUALITY', title: 'Final inspection', due: ['finalInspection'], unit: 'pcs' },
  { key: 'shipment', name: 'Shipment', role: 'SHIPMENT', module: 'SHIPMENT', title: 'Shipment', due: ['exFactoryDate'], unit: 'pcs' },
];
export const stepOf = (key: string | null | undefined) => FLOW.find((s) => s.key === key);
export const flowTitle = (s: Step, jobNo: string, styleNo: string) => `${s.title}: ${jobNo} / ${styleNo}`.slice(0, 250);
/** The step of a dated task that was made before the flow, by its title. */
export const oldStep = (title: string) => FLOW.find((s) => s.old && title.startsWith(s.old))?.key;

export type FlowFacts = {
  orderQty: number; needs: Needs; actuals: Actuals;
  /** the order went through the order workflow; imported old jobs did not */ workflow: boolean;
  /** bulk cutting must wait for the PP meeting */ ppDue: boolean;
  floor: { totals: Totals; audit: AuditState }[];
  trims: { items: number; inHouse: number } | null; trimsListSent: boolean; labDip: { colours: number; approved: number };
  /** kg in every place, added up from the desks; null when the job has no lines there */
  yarnNeed: number | null; toKnit: number | null; greigeWaiting: number; greigeInHand: number; toTest: number; toCheck: number; toDeliver: number; storeWaiting: number;
  fabricPct: number | null;
};
export type StepState = { done: boolean; /** what the step before has delivered and still waits here */ qty: number; /** the step it comes from, or the one it waits for */ from: string };
/** Kg below this is a rounding rest, not work. */
const REST = 1;

export function flowOf(f: FlowFacts): Partial<Record<FlowKey, StepState>> {
  const out: Partial<Record<FlowKey, StepState>> = {}, a = f.actuals, done = (k: string) => !!a[k]?.done;
  const put = (key: FlowKey, qty: number, from: string, isDone: boolean) => { out[key] = { done: isDone, qty: isDone ? 0 : Math.max(0, Math.round(qty)), from }; };
  const kg = (v: number) => (v >= REST ? v : 0), sum = (pick: (x: { t: Totals; b: ReturnType<typeof balances>; audit: AuditState }) => number) => f.floor.reduce((n, x) => n + Math.max(0, pick({ t: x.totals, b: balances(x.totals, f.needs), audit: x.audit })), 0);
  const good = (p: (typeof PROCESSES)[number]) => sum((x) => x.t[p].good), cut = good('CUT'), cutDone = done('cutting');

  // ---- order: work that starts with the PO ----
  if (f.workflow) {
    put('trimsList', 1, 'Order', f.trimsListSent || done('trims') || cutDone);
    put('labDip', f.labDip.colours - f.labDip.approved, 'Order', !f.labDip.colours || f.labDip.approved >= f.labDip.colours || cutDone);
  }
  put('trims', f.trims ? f.trims.items - f.trims.inHouse : 0, 'Merchandising', done('trims'));

  // ---- yarn to finished fabric ----
  const fabricIn = done('dyeing') || cutDone;
  put('yarn', kg(f.yarnNeed || 0), 'Knitting plan', done('knitting') || fabricIn || f.yarnNeed === 0);
  put('knitting', kg(Math.max(0, (f.toKnit || 0) - (f.yarnNeed || 0))), 'Yarn store', done('knitting') || fabricIn || f.toKnit === 0);
  put('greige', kg(f.greigeWaiting), 'Knitting', fabricIn && !kg(f.greigeWaiting));
  put('dyeing', kg(f.greigeInHand) + kg(f.toDeliver), kg(f.greigeInHand) || !kg(f.toDeliver) ? 'Greige store' : 'Testing lab', fabricIn);
  put('fabricTest', kg(f.toTest), 'Dyeing', fabricIn); put('fabricCheck', kg(f.toCheck), 'Dyeing', fabricIn);
  put('fabricStore', kg(f.storeWaiting), 'Dyeing', fabricIn && !kg(f.storeWaiting));

  // ---- floor ----
  // Fabric that is here allows this share of the order to be cut. Without fabric entries, cutting that has started goes on.
  const allowed = f.fabricPct === null ? (cut > 0 ? f.orderQty : 0) : f.orderQty * Math.min(1, f.fabricPct / 100);
  put('cutting', f.ppDue ? 0 : allowed - cut, f.ppDue ? 'PP meeting' : 'Finished fabric store', cutDone);
  if (f.needs.print) put('printing', sum((x) => x.t.CUT.good - x.t.PRINT_RECEIVE.good - x.t.PRINT_RECEIVE.reject), 'Cutting', done('printing'));
  if (f.needs.emb) put('embroidery', sum((x) => (f.needs.print ? x.t.PRINT_RECEIVE.good : x.t.CUT.good) - x.t.EMB_RECEIVE.good - x.t.EMB_RECEIVE.reject), f.needs.print ? 'Printing' : 'Cutting', done('embroidery'));
  // A step of the floor is over when it has done its share of the order and nothing is left in front of it.
  const enough = (n: number) => f.orderQty > 0 && n >= f.orderQty * doneShare(), sewn = done('sewing');
  put('input', sum((x) => x.b.readyForInput), f.needs.emb ? 'Embroidery' : f.needs.print ? 'Printing' : 'Cutting', sewn || enough(good('INPUT')));
  put('sewing', sum((x) => x.b.sewingWip), 'Input', sewn);
  put('finishing', sum((x) => x.b.finishingWip + Math.max(0, x.b.packingWip)), 'Sewing', done('finishing'));
  const shipped = done('exFactory'), packed = (states: AuditState[]) => sum((x) => (states.includes(x.audit) ? x.b.packedStock : 0));
  put('inspection', packed(['NONE', 'FAILED']), 'Finishing', shipped || (done('finishing') && packed(['NONE', 'FAILED']) === 0));
  put('shipment', packed(['PASSED', 'RELEASED']), packed(['NONE', 'FAILED']) ? 'Quality' : 'Finishing', shipped);
  return out;
}

export type OpenTask = { id: string; flowKey: string | null; title: string; readyQty: number | null; readyAt: Date | null; fromSection: string | null };
export type FlowChange = { create: FlowKey[]; close: string[]; update: { id: string; flowKey: FlowKey; readyQty: number; fromSection: string; readyAt: 'now' | 'keep' | 'none' }[] };
/** What has to change in the tasks of one style so that they say the same as the entries. `byHand`: steps somebody closed with a reason. */
export function planTasks(state: Partial<Record<FlowKey, StepState>>, open: OpenTask[], byHand: string[]): FlowChange {
  const out: FlowChange = { create: [], close: [], update: [] }, has = new Set<string>();
  for (const t of open) {
    const key = (t.flowKey || oldStep(t.title)) as FlowKey | undefined; if (!key) continue;
    const s = state[key];
    if (!s) { has.add(key); if (!t.flowKey) out.update.push({ id: t.id, flowKey: key, readyQty: 0, fromSection: '', readyAt: 'none' }); continue; }
    if (s.done || has.has(key)) { out.close.push(t.id); continue; }
    has.add(key);
    const readyAt = s.qty > 0 ? (t.readyAt ? 'keep' : 'now') : t.readyAt ? 'none' : 'keep';
    if (!t.flowKey || (t.readyQty || 0) !== s.qty || t.fromSection !== s.from || readyAt !== 'keep') out.update.push({ id: t.id, flowKey: key, readyQty: s.qty, fromSection: s.from, readyAt });
  }
  for (const [key, s] of Object.entries(state) as [FlowKey, StepState][]) if (!s.done && s.qty > 0 && !has.has(key) && !byHand.includes(key)) out.create.push(key);
  return out;
}
