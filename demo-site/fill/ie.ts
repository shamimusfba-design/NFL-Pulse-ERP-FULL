// Industrial engineering, maintenance and HR lists: what is written once and not every day.
import { classify, ITEM_NAMES } from '../../apps/api/src/ie/library.rules';
import { addDays, between, daysFrom, type Fill, part, PEOPLE, pick, round } from './base';
import { smvOf } from './floor';

type Op = { code: string; part: string; group: string; operation: string; machine: string; smv: number; only?: RegExp };
const op = (code: string, part: string, group: string, operation: string, machine: string, smv: number, only?: RegExp): Op => ({ code, part, group, operation, machine, smv, only });
const TOP = /T-shirt|Polo|Tank|Shirt|Sweatshirt|Hoodie|Cardigan|Dress|Bodysuit|Romper|Night|Set|Other/, LOWER = /Pant|Shorts|Legging|Skirt|Night|Set/;
const BANK: Op[] = [
  op('1.1', 'SEWING', 'Shoulder', 'Shoulder join with tape', 'O/L', 0.42, TOP), op('1.2', 'SEWING', 'Shoulder', 'Shoulder top stitch', 'F/L', 0.36, TOP),
  op('2.1', 'SEWING', 'Neck', 'Neck rib make', 'SND', 0.32, TOP), op('2.2', 'SEWING', 'Neck', 'Neck rib join', 'O/L', 0.52, TOP), op('2.3', 'SEWING', 'Neck', 'Neck top stitch', 'F/L', 0.4, TOP), op('2.4', 'SEWING', 'Neck', 'Back neck tape attach', 'SND', 0.48, TOP),
  op('3.1', 'SEWING', 'Sleeve', 'Sleeve hem', 'F/L', 0.5, TOP), op('3.2', 'SEWING', 'Sleeve', 'Sleeve join', 'O/L', 0.78, TOP), op('3.3', 'SEWING', 'Sleeve', 'Cuff make and join', 'O/L', 0.95, /Sweat|Hood|Cardigan/),
  op('4.1', 'SEWING', 'Side seam', 'Side seam with care label', 'O/L', 0.88, TOP), op('4.2', 'SEWING', 'Side seam', 'Side and inseam join', 'O/L', 1.05, LOWER),
  op('5.1', 'SEWING', 'Bottom', 'Bottom hem', 'F/L', 0.48), op('5.2', 'SEWING', 'Bottom', 'Bottom rib join', 'O/L', 0.7, /Sweat|Hood|Cardigan/),
  op('6.1', 'SEWING', 'Label', 'Main label attach', 'SND', 0.3), op('7.1', 'SEWING', 'Pocket', 'Pocket attach', 'SND', 0.95, /Hood|Pant|Shorts|Shirt$/),
  op('8.1', 'SEWING', 'Placket', 'Placket make and attach', 'SND', 1.6, /Polo|Shirt$|Cardigan/), op('8.2', 'SEWING', 'Placket', 'Button hole', 'BTH', 0.35, /Polo|Shirt$|Cardigan/), op('8.3', 'SEWING', 'Placket', 'Button attach', 'BTA', 0.35, /Polo|Shirt$|Cardigan/),
  op('9.1', 'SEWING', 'Waist', 'Waist elastic attach', 'O/L', 0.62, LOWER), op('9.2', 'SEWING', 'Waist', 'Waist top stitch', 'KANSAI', 0.45, LOWER), op('9.3', 'SEWING', 'Rise', 'Front and back rise join', 'O/L', 0.55, LOWER), op('9.4', 'SEWING', 'Waist', 'Drawstring insert', 'BTK', 0.4, /Pant|Shorts/),
  op('10.1', 'SEWING', 'Hood', 'Hood make and join', 'O/L', 1.7, /Hood/), op('10.2', 'SEWING', 'Zip', 'Zipper attach', 'SND', 1.5, /Hood|Cardigan/),
  op('H1.1', 'HAND', 'Thread cut', 'Thread cut and check', 'Manual', 0.42), op('H1.2', 'HAND', 'Mark', 'Label position mark', 'Manual', 0.14),
  op('F1.1', 'FINISHING', 'Iron', 'Iron', 'IR', 0.6), op('F2.1', 'FINISHING', 'Inspection', 'Final check', 'QI', 0.5), op('F3.1', 'FINISHING', 'Folding', 'Fold and poly', 'H/W', 0.45),
];
const isMachine = (m: string) => !/^(Manual|IR|QI|H\/W)?$/.test(m);

/** The operation bulletin of a garment whose minutes are known: the operations share them out. */
export function bulletin(item: string, smv: number, people: number) {
  const used = BANK.filter((o) => !o.only || o.only.test(item)), bundle = round(smv * 0.03, 0.01), scale = (smv - bundle) / used.reduce((n, o) => n + o.smv, 0), each = people / smv;
  const operations = used.map((o) => ({ code: o.code, operation: o.operation, machineType: o.machine, smv: round(o.smv * scale, 0.001), manpower: Math.max(1, Math.round(o.smv * scale * each)), note: '' }));
  operations.splice(Math.max(0, operations.findIndex((o) => o.machineType === 'Manual')), 0, { code: '', operation: 'Bundle handling time', machineType: '', smv: bundle, manpower: 0, note: '' });
  const many = (test: (m: string) => boolean) => operations.filter((o) => o.machineType && test(o.machineType)).reduce((n, o) => n + o.manpower, 0), types = [...new Set(operations.map((o) => o.machineType).filter(isMachine))];
  return { operations, machines: types.map((machineType) => ({ machineType, qty: many((m) => m === machineType) })), operator: many(isMachine), helper: many((m) => m === 'Manual'), finishing: many((m) => !isMachine(m) && m !== 'Manual'), manpower: many(() => true) };
}

export async function ie(f: Fill) {
  // Machines of the factories come first: the daily use and the breakdowns stand on them
  if (!(await f.count('MaintenanceMachine'))) {
    const plants = await f.rows(`select id, code from "Factory"`);
    await f.add('MaintenanceMachine', ([['Overlock 4 thread', '4t ol', 920], ['Overlock 5 thread', '5t ol', 60], ['Flatlock', 'flatlock', 510], ['Plain machine', 'snls', 640], ['Kansai', 'kansai', 38], ['Button hole', 'buttonhole', 26], ['Button attach', 'button attach', 24], ['Bartack', 'bartack', 42], ['Zigzag', 'zigzag', 12], ['Feed off arm', 'feed off arm', 18]] as const).flatMap(([machineType, normalizedKey, qty]) => plants.map((p) => ({ id: `dm_mc_${p.code}_${normalizedKey.replaceAll(' ', '_')}`, factoryId: p.id, machineType, normalizedKey, totalQty: Math.round(p.code === 'NFL' ? qty : qty * 0.62), active: true }))));
  }
  if (!(await f.count('MachinePool', '"machineCount" > 0'))) await f.set('MachinePool', { machineCount: 'int' }, (await f.rows(`select id from "MachinePool"`)).map((p) => [p.id, Math.round(between(28, 46, p.id))]));

  if (!(await f.count('IeOperation'))) await f.add('IeOperation', BANK.map((o, i) => ({ id: `dm_op_${o.code}`, code: o.code, part: o.part, groupName: o.group, operation: o.operation, machineType: o.machine, smv: o.smv, estimated: i % 9 === 8, fabric: i % 3 ? 'S/J 160' : 'Interlock 200', item: 'T-shirt', studiedOn: i % 9 === 8 ? null : addDays(f.today, -180 - i * 7), active: true, updatedByName: 'IE' })));

  // Bulletins: a job without minutes gets them, and every job still to be made gets its operations
  const styles = await f.rows(`select s.id, s."styleNo", o."jobNo", s.quantity, coalesce(s."planningItemDesc", s."itemDescription", '') item, s."sourceMetadata"->'ieBulletin' b, s."sourceMetadata"->'ganttPlan' g, (select min(coalesce(p.ccd, p."shipmentDate"))::date::text from "PurchaseOrder" p where p."styleId" = s.id) ccd,
      coalesce((select sum(e.qty) from "ProductionEntry" e where e."styleId" = s.id and e.process = 'SHIP'), 0)::int shipped
    from "Style" s join "Order" o on o.id = s."orderId" where s."sourceMetadata"->'ieBulletin'->'operations' is null`), set: unknown[][] = [];
  for (const s of styles) {
    const old = s.b || {}, open = s.shipped < s.quantity * 0.9, ccd = s.ccd || addDays(f.today, 60), left = daysFrom(f.today, ccd); if (!open && old.smv) continue;
    // IE has some of the later jobs still to make, as it always has
    if (open && !old.smv && left > 45 && part(s.id, 'ie') < 0.06) continue;
    const smv = Number(old.smv || s.g?.smv) || smvOf(s.item, s.id), group = classify(s.item).itemGroup || 'T-shirt', people = Math.max(14, Math.min(70, Math.round(old.machineQty ? old.machineQty * 1.35 : 20 + smv * 2))), at = old.bulletinDate || addDays(ccd < f.today ? ccd : f.today, ccd < f.today ? -40 : -Math.round(between(2, 40, s.id, 'bul')));
    const perHour = Number(old.targetPerHour) || Math.floor((people * 60 * 0.68) / smv), head = { smv, status: 'RELEASED', garment: old.garment || s.item || group, bulletinDate: at, workingHours: 8, targetPerHour: perHour, dailyTarget: perHour * 8, achievableEfficiencyPct: 68, revision: 1, releasedRevision: 1, releasedAt: `${at.slice(0, 10)}T05:00:00.000Z`, releasedByName: PEOPLE[4], preparedBy: pick(PEOPLE, s.id) };
    if (!open) { set.push([s.id, { ...head, ...old }]); continue; }
    const b = bulletin(group, smv, people);
    set.push([s.id, { ...head, machineQty: b.operator, ...old, operations: b.operations, machineRequirements: b.machines, operator: b.operator, helper: b.helper, finishingManpower: b.finishing, manpower: b.manpower }]);
  }
  for (let at = 0; at < set.length; at += 400) await f.db.query(`update "Style" s set "sourceMetadata" = s."sourceMetadata" || jsonb_build_object('ieBulletin', v->1) from jsonb_array_elements($1::jsonb) v where s.id = v->>0`, [JSON.stringify(set.slice(at, at + 400))]);

  if (!(await f.count('IeBulletinDoc'))) await f.add('IeBulletinDoc', ITEM_NAMES.filter((n) => n !== 'Other').flatMap((item, i) => ['SS', 'LS'].slice(0, /T-shirt|Polo|Sweatshirt|Dress/.test(item) ? 2 : 1).map((sleeve, k) => {
    const garment = /T-shirt|Polo|Sweatshirt|Dress/.test(item) ? `${sleeve} ${item}` : item, smv = round(smvOf(garment, garment) + k * 1.2, 0.01), b = bulletin(item, smv, Math.round(20 + smv * 2)), c = classify(garment);
    return { id: `dm_bd_${i}_${k}`, jobNo: '', styleNo: `MODEL-${i + 1}${k ? 'L' : ''}`, variant: `Standard ${i * 2 + k + 1}`, standard: String(i * 2 + k + 1), buyer: '', itemGroup: c.itemGroup || item, subItem: c.subItem, garment, title: garment, smv, manpower: b.manpower, processes: b.operations.length, active: true, updatedByName: 'IE', data: { operations: b.operations, machines: b.machines, operator: b.operator, helper: b.helper, finishing: b.finishing, machineQty: b.operator, efficiency: 70, hours: 8, changeover: null, fabric: '', line: '', preparedBy: '', remarks: '', date: null, orderQty: null } };
  })));

  if (!(await f.count('IeSkillMatrix'))) {
    const lines = await f.rows(`select l.code, o.code floor, x.code factory from "Line" l join "Floor" o on o.id = l."floorId" join "Section" s on s.id = o."sectionId" join "Factory" x on x.id = s."factoryId" where l.active and (s.code like 'SEW%' or s.code like 'S-%') order by x.code desc, l.code`), OPS = BANK.filter((o) => isMachine(o.machine)).slice(0, 14), names = ['Akter', 'Begum', 'Khatun', 'Hossain', 'Islam', 'Mia'], given = ['Shapla', 'Rina', 'Mitu', 'Sumi', 'Ruma', 'Kohinur', 'Asma', 'Shilpi', 'Rubel', 'Masud', 'Parvin', 'Lucky'];
    await f.add('IeSkillMatrix', lines.flatMap((l, i) => Array.from({ length: 12 }, (_, k) => { const no = 20001 + i * 12 + k, name = `${pick(given, no)} ${pick(names, no, 'n')}`, n = 1 + Math.floor(part(no, 'many') * 4); return Array.from({ length: n }, (_, j) => { const o = OPS[(k + j * 5) % OPS.length], proficiencyPct = Math.round(between(48, 98, no, j)); return { id: `dm_sk_${no}_${j}`, employeeId: String(no), employeeName: name, factoryCode: l.factory, floorCode: l.floor, lineCode: l.code, operation: o.operation, machineType: o.machine, skillLevel: proficiencyPct >= 90 ? 5 : proficiencyPct >= 78 ? 4 : proficiencyPct >= 65 ? 3 : 2, proficiencyPct, active: true }; }); }).flat()));
  }
  if (!(await f.count('KaizenEntry'))) await f.add('KaizenEntry', ([['Thread cone holder beside the machine', 'Cones on the floor', 'Holder at every machine', 'Productivity'], ['Painted places for trolleys', 'Trolleys blocked the aisle', 'Marked places on the floor', '5S'], ['Needle check card', 'Checked from memory', 'Card at every machine', 'Quality'], ['Bundle rack by size', 'Bundles of two sizes mixed', 'Rack with size labels', 'Quality'], ['Folder for the bottom hem', 'Hem folded by hand', 'Folder on the flatlock', 'Productivity'], ['Air gun hook at the snap machine', 'Air gun hanging loose', 'Hook with spring', 'Safety'], ['Marking jig for pocket place', 'Marked with a pattern', 'Jig with two pins', 'Productivity'], ['Light switch per table', 'All lights on all day', 'Switch for every table', 'Cost'], ['Waste bags by colour', 'Waste sorted at the end', 'Sorted at the table', 'Cost'], ['Input board at the line', 'Input asked by phone', 'Board with the next three jobs', 'Productivity']]).map(([title, beforeText, afterText, category], i) => { const monthlySaving = round(between(4000, 42000, title), 500), done = i % 3 !== 2; return { id: `dm_kz_${i}`, kaizenNo: `KZ-26-${String(i + 1).padStart(3, '0')}`, title, beforeText, afterText, category, employeeName: pick(PEOPLE, title), department: i % 4 === 3 ? 'Finishing' : 'Sewing', section: 'Sewing', lineCode: pick(['A1', 'B', 'K1', 'L2', 'S1', 'T1'], title), monthlySaving, annualSaving: monthlySaving * 12, status: done ? (i % 2 ? 'SUSTAINED' : 'IMPLEMENTED') : 'SUBMITTED', implementationDate: done ? addDays(f.today, -10 - i * 9) : null, submittedBy: pick(PEOPLE, title, 'by') }; }));

  // Licences, renewals and audits
  if (!(await f.count('ComplianceRecord'))) {
    const who = { updatedById: f.admin.id, updatedByName: 'HR' }, list: [string, string, string, number][] = [['Trade licence', 'LICENCE', 'City corporation', 182], ['Factory licence', 'LICENCE', 'Department of Inspection', 212], ['Fire licence', 'LICENCE', 'Fire service', 38], ['Boiler certificate', 'LICENCE', 'Boiler inspector', 74], ['Environment clearance', 'LICENCE', 'Department of Environment', 121], ['Building safety certificate', 'LICENCE', 'Engineering council', 300], ['Group insurance', 'LICENCE', 'Insurance company', -6], ['Generator licence', 'LICENCE', 'Energy commission', 155]];
    await f.add('ComplianceRecord', ['NFL', 'NCL'].flatMap((factoryCode, k) => list.map(([name, , authority, end], i) => ({ id: `dm_cr_${factoryCode}_${i}`, factoryCode, name, authority, referenceNo: `${factoryCode}/${2026}/${100 + i * 7}`, issuedOn: addDays(f.today, end + k * 23 - 365), expiresOn: addDays(f.today, end + k * 23), responsible: pick(PEOPLE, name), active: true, ...who }))));
  }
}
