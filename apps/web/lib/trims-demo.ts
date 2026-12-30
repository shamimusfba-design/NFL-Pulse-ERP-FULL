/** Demo mode: the Trims Store goes on by itself. Ship dates around today, quantities where the sheet has none, and goods that come in and go out every working day. */
import { partOf } from './demo-fill';
import { addDays } from './planning';
import { applyIssue, applyReceive, issuableQty, withItems, withQty, type StoreData, type TrimsItem, type TrimsJob } from './trims-store';

const LINES = ['A1', 'B2', 'C', 'D1', 'F', 'H1', 'K2', 'M1', 'Q1', 'S1', 'V1', 'W2'], PEOPLE = ['Rahima Begum', 'Kamrul Hasan', 'Lipi Khatun', 'Sohel Rana'], BACK = 20;
const need = (it: TrimsItem, pcs: number) => Math.max(1, Math.round(pcs * (it.unit === 'CONES' ? 0.032 : it.unit === 'METER' || it.unit === 'YARDS' ? 1.1 : /carton/i.test(it.itemName) ? 0.04 : 1.02)));

export function demoStore(d: StoreData, today: string): StoreData {
  if (d.demoDay && d.demoDay >= today) return d;
  const first = !d.demoDay, pick = <T>(l: T[], k: string) => l[Math.floor(partOf(k) * l.length)];
  let { movements, gatePasses } = d;
  const jobs = d.jobs.map((j): TrimsJob => {
    if (!first) return j;
    const ship = addDays(today, Math.round(partOf(`${j.id}ship`) * 75) - 12);
    return withItems({ ...j, shipmentDate: ship, ccd: ship }, j.items.map((it) => (it.totalOrderQty > 0 ? it : { ...withQty({ ...it, requiredQty: need(it, j.orderQty), totalOrderQty: need(it, j.orderQty) }, it.receivedQty) })));
  });
  for (let day = first ? addDays(today, -BACK) : addDays(d.demoDay!, 1); day <= today; day = addDays(day, 1)) {
    if (new Date(day).getUTCDay() === 0) continue;
    const at = jobs.map((_, i) => i).filter((i) => !jobs[i].closedAt && jobs[i].checklistStatus === 'ACCEPTED').sort((a, b) => (jobs[a].shipmentDate || '9').localeCompare(jobs[b].shipmentDate || '9') || a - b);
    const due = at.filter((i) => jobs[i].items.some((it) => it.receivedQty < it.totalOrderQty) && partOf(`${jobs[i].id}${day}in`) < 0.3).slice(0, 9);
    for (const i of due) {
      const open = jobs[i].items.filter((it) => it.receivedQty < it.totalOrderQty).slice(0, 4), some = partOf(`${jobs[i].id}${day}part`) < 0.25;
      const r = applyReceive(jobs[i], Object.fromEntries(open.map((it) => [it.id, { receiveQty: Math.ceil((it.totalOrderQty - it.receivedQty) * (some ? 0.6 : 1)), qualityStatus: 'PASS' as const }])), { day, challan: `CH-${1000 + Math.floor(partOf(`${jobs[i].id}${day}ch`) * 8999)}` });
      jobs[i] = r.job; movements = [...r.movements, ...movements];
    }
    const out = at.filter((i) => jobs[i].shipmentDate <= addDays(day, 26) && jobs[i].items.some((it) => issuableQty(it) > 0) && partOf(`${jobs[i].id}${day}out`) < 0.35).slice(0, 7);
    for (const i of out) {
      const r = applyIssue(jobs[i], Object.fromEntries(jobs[i].items.filter((it) => issuableQty(it) > 0).slice(0, 8).map((it) => [it.id, issuableQty(it)])), { line: pick(LINES, jobs[i].id), receivedBy: pick(PEOPLE, `${jobs[i].id}${day}`), day });
      jobs[i] = r.job; movements = [...r.movements, ...movements]; if (r.pass) gatePasses = [r.pass, ...gatePasses];
    }
  }
  return { ...d, jobs, movements, gatePasses, demoDay: today };
}
