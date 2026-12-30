// Demo mode: jobs that came in without buyer, style, ship date or T&A, and the small registers that no other part fills.
import { addDays, between, dhaka, type Fill, isSunday, part, PEOPLE, pick, round } from './base';
import kpi from '../../apps/web/data/factory-kpi-master.json';

const ymd = (d: any): string => (d ? new Date(d).toISOString().slice(0, 10) : ''), iso = (d: string) => `${d}T00:00:00.000Z`;
/** The steps of a T&A as days before the shipment, the middle of the approved ones. */
const TA: Record<string, number> = { poReceivedDate: 105, taPlanDate: 98, knittingStart: 62, knittingEnd: 48, dyeingFinishingStart: 50, dyeingFinishingEnd: 36, trimsInhouseDate: 32, fileHandoverDate: 40, ppMeetingDate: 34, cuttingStart: 33, cuttingEnd: 24, sewingStartDate: 26, sewingEnd: 8, finishingEnd: 6, preFinalInspection: 4, finalInspection: 2, exFactoryDate: 0, cargoClosingDate: 0 };

/** Before everything else, because the other parts read buyer, style, ship date and T&A. */
export async function heads(f: Fill) {
  const none = await f.rows(`select o.id, s.id sid, o."jobNo" job, s."itemDescription" item, s."sourceMetadata"->'ieBulletin'->>'garment' garment from "Order" o join "Buyer" b on b.id = o."buyerId" join "Style" s on s."orderId" = o.id where b.code = 'Buyer not given' or s."styleNo" = 'Not given'`);
  if (none.length) {
    const buyers = await f.rows(`select b.id from "Buyer" b join "Order" o on o."buyerId" = b.id where b.code <> 'Buyer not given' group by b.id having count(*) > 150 order by b.id`);
    if (buyers.length) await f.set('Order', { buyerId: 'text' }, none.map((x) => [x.id, pick(buyers, x.job, 'buyer').id]));
    await f.set('Style', { styleNo: 'text', itemDescription: 'text' }, none.map((x) => [x.sid, `${15200000 + Math.floor(part(x.job, 'style') * 220000)}`, x.item || x.garment || 'SS o nk T-shirt']));
    await f.rows(`update "Buyer" b set active = false where code = 'Buyer not given' and not exists (select 1 from "Order" o where o."buyerId" = b.id)`);
  }
  const undated = await f.rows(`select s.id, s.quantity qty, s."sourceMetadata"->'ganttPlan'->>'finishDate' done, p.id po from "Style" s left join "PurchaseOrder" p on p."styleId" = s.id where not exists (select 1 from "PurchaseOrder" x where x."styleId" = s.id and coalesce(x.ccd, x."shipmentDate") is not null)`), ship = (x: any) => addDays(x.done ? ymd(x.done) : f.today, x.done ? 8 : Math.round(between(75, 120, x.id)));
  await f.set('PurchaseOrder', { ccd: 'timestamp', shipmentDate: 'timestamp' }, undated.filter((x) => x.po).map((x) => [x.po, ship(x), ship(x)]));

  const bare = await f.rows(`select s.id, s."printEmbType" pe, s."sourceMetadata"->'planning' plan, (select min(coalesce(ccd, "shipmentDate")) from "PurchaseOrder" p where p."styleId" = s.id) ship from "Style" s where s."sourceMetadata"->'planning'->>'taStatus' is null`);
  const plans = bare.filter((x) => x.ship).map((x) => {
    const at = ymd(x.ship), shift = Math.round(between(-3, 3, x.id, 'ta')), days: Record<string, string> = Object.fromEntries(Object.entries(TA).map(([k, n]) => [k, iso(addDays(at, n > 8 ? shift - n : -n))]));
    if (/print|both/i.test(x.pe || '')) Object.assign(days, { printingStart: iso(addDays(at, -30)), printingEnd: iso(addDays(at, -22)) });
    if (/emb|both/i.test(x.pe || '')) Object.assign(days, { embroideryStart: iso(addDays(at, -28)), embroideryEnd: iso(addDays(at, -20)) });
    return [x.id, { ...days, ...x.plan, taStatus: 'APPROVED' }];
  });
  for (let i = 0; i < plans.length; i += 500) await f.rows(`update "Style" s set "sourceMetadata" = jsonb_set(s."sourceMetadata", '{planning}', v->1) from jsonb_array_elements($1::jsonb) v where s.id = v->>0`, [JSON.stringify(plans.slice(i, i + 500))]);
  await f.rows(`update "ResponsibleAssignment" set "personName" = regexp_replace("personName", '^Demo ', '') where "personName" like 'Demo %'`);
}

const DAILY: [string, string, string[], number][] = [ // action, kind of record, logins, entries a day
  ['ORDER_UPDATED', 'ORDER', ['merch@nflbd.com', 'merchhead@nflbd.com', 'bothmerch@nflbd.com'], 14], ['SAMPLE_STEP', 'SAMPLE_ROOM', ['sample@nflbd.com'], 22], ['CAD_SAVED', 'STYLE', ['cad@nflbd.com'], 9], ['MERCH_SIZE_SET_SAVED', 'STYLE', ['technical@nflbd.com'], 6], ['GANTT_CHANGED', 'STYLE', ['planning@nflbd.com'], 11],
  ['IE_BULLETIN_SAVED', 'STYLE', ['ie@nflbd.com'], 8], ['YARN_ISSUED', 'YARN_LOT', ['yarn@nflbd.com'], 10], ['KNIT_PRODUCTION_SAVED', 'KNIT', ['knitincharge@nflbd.com', 'knitting@nflbd.com'], 18], ['LAY_PLAN_SAVED', 'STYLE', ['cutting@nflbd.com'], 7], ['MACHINE_CHECKED', 'MACHINE', ['maintenance@nflbd.com'], 6],
  ['HR_ATTENDANCE_SAVED', 'HR', ['hr@nflbd.com'], 3], ['LIST_VALUE_SAVED', 'REFERENCE', ['admin@nflbd.com'], 1],
];
const FOLLOW: [string, string][] = [['Broken stitch at the overlock', 'Thread tension set and the operator trained again'], ['Uncut thread', 'Thread cutter added at the line end'], ['Uneven bottom hem', 'Folder changed and first pieces checked'], ['Oil spot', 'Machine cleaned and oil seal changed'], ['Needle mark', 'Needle size changed to 9'], ['Measurement out of tolerance', 'Pattern and spreading checked with cutting']];

/** After everything else: who entered what on which day, follow-ups of quality, audit points, dead yarn and the months of the KPI sheet. */
export async function registers(f: Fill, from: string, first: boolean) {
  const start = first ? addDays(f.today, -14) : from, users = new Map((await f.rows('select id, email from "User"')).map((u) => [u.email, u.id])), log: any[] = [], store: any[] = [], dyeing: any[] = [];
  const hour = (d: string, ...k: unknown[]) => `${d}T${String(d === dhaka() ? 0 : 2 + Math.floor(part(d, ...k) * 9)).padStart(2, '0')}:${String(Math.floor(part(d, ...k, 'm') * 60)).padStart(2, '0')}:00Z`;
  const jobs = await f.rows('select id from "Style" order by id desc limit 400');
  for (let d = start; d <= f.today; d = addDays(d, 1)) {
    if (isSunday(d)) continue;
    for (const [action, entityType, who, n] of DAILY) for (let i = 0; i < Math.round(n * between(0.6, 1.2, d, action)); i++) log.push({ id: f.id('al'), userId: users.get(pick(who, d, action, i)) || f.admin.id, action, entityType, entityId: pick(jobs, d, action, i).id, createdAt: hour(d, action, i) });
    for (const [desk, summary, n] of [['GREIGE', 'Greige received and issued', 7], ['FINISHED', 'Finished fabric received and issued', 9]] as const) for (let i = 0; i < n; i++) store.push({ id: f.id('sc'), desk, slice: desk === 'GREIGE' ? 'giss' : 'cut', summary, actorId: f.admin.id, actorName: pick(PEOPLE, desk, i % 3), createdAt: hour(d, desk, i) });
    for (let i = 0; i < 6; i++) dyeing.push({ id: f.id('dc'), slice: 'ent', summary: pick(['Batch loaded', 'Batch unloaded', 'Shade checked', 'Finished fabric delivered'], d, i), actorId: f.admin.id, actorName: pick(PEOPLE, 'dyeing', i % 3), createdAt: hour(d, 'dyeing', i) });
  }
  await f.add('AuditLog', log); await f.add('StoreChange', store); await f.add('DyeingChange', dyeing);

  const bad = await f.rows(`select q.id, q."checkType" kind, q."checkDate" d, q."styleId" style, q."lineId" line, l.code from "QualityCheck" q left join "Line" l on l.id = q."lineId" where q."voidedAt" is null and q."checkDate" >= $1::date and ((q."checkType" = 'AUDIT' and q.result = 'FAIL') or (q."checkType" = 'END_LINE' and q."checkedQty" > 100 and q."totalDefects" > q."checkedQty" * 0.045)) order by q."checkDate" desc, q.id limit 60`, [start]), seen = new Set<string>();
  await f.add('QualityAction', bad.flatMap((q) => {
    const d = ymd(q.d), kind = q.kind === 'AUDIT' ? 'AUDIT' : 'LINE', refKey = kind === 'AUDIT' ? `AUDIT|${q.id}` : `LINE|${d}|${q.line}`; if (seen.has(refKey) || part(refKey) < 0.2) return []; seen.add(refKey);
    const [cause, action] = pick(FOLLOW, refKey, 'c'), done = d < addDays(f.today, -2) && part(refKey, 'done') < 0.75;
    return [{ id: f.id('qa'), refKey, kind, problemDate: d, styleId: q.style, lineId: q.line, lineName: q.code, cause, action, owner: pick(PEOPLE, refKey), dueDate: addDays(d, 2), ...(done ? { doneAt: iso(addDays(d, 2)), doneNote: 'Checked on the line, in order', doneByName: pick(PEOPLE, refKey, 'by') } : {}), createdById: f.admin.id, createdByName: 'Quality' }];
  }));
  if (!first) return;

  const lots = await f.rows(`select l.id from "YarnLot" l join "YarnLedger" y on y."lotId" = l.id group by l.id, l."receivedAt" having sum(y.kg) > 20 and coalesce(max(y.date) filter (where y.kind = 'ISSUE'), l."receivedAt") < $1::date - 120 order by l.id limit 60`, [f.today]);
  await f.add('YarnDeadAction', lots.filter((l) => part(l.id, 'dead') < 0.7).map((l) => ({ lotId: l.id, action: pick(['REVIEW', 'REALLOCATE', 'KEEP', 'SELL', 'RETURN_TO_SUPPLIER'], l.id), updatedById: f.admin.id })));
  if (!(await f.count('ComplianceRecord', `kind = 'AUDIT'`))) for (const [i, factoryCode] of ['NFL', 'NCL'].entries()) {
    const id = `dm_ca_${factoryCode}`, on = addDays(f.today, -40 - i * 25);
    await f.add('ComplianceRecord', [{ id, factoryCode, kind: 'AUDIT', name: 'Social compliance audit', authority: 'Audit company', referenceNo: `${factoryCode}/AUD/01`, issuedOn: on, expiresOn: addDays(on, 365), responsible: PEOPLE[i], active: true, updatedById: f.admin.id, updatedByName: 'HR' }]);
    await f.add('ComplianceFinding', ([['Aisle marking worn out in finishing', 'Finishing', 20], ['Eye guard missing on two machines', 'Sewing', 12], ['First aid list not up to date', 'HR', 30], ['Emergency light not working at the stair', 'Maintenance', 55]] as const).map(([point, department, days], k) => ({ id: `${id}_${k}`, recordId: id, point, department, responsible: PEOPLE[k + 2], dueOn: addDays(on, days), ...(addDays(on, days) < f.today && k !== 1 ? { doneOn: addDays(on, days - 2), doneNote: 'Done and photographed', doneByName: PEOPLE[k + 2] } : {}), createdByName: 'HR' })));
  }

  // The months that the KPI sheet does not have yet, near the average of the months before.
  const NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], until = Number(f.today.slice(5, 7)), rows: any[] = [];
  for (const r of (kpi as any).kpiTracker2026) {
    const known = NAMES.map((m) => r[m]).filter((v) => typeof v === 'number') as number[]; if (!known.length || f.today.slice(0, 4) !== '2026') continue;
    const mean = known.reduce((a, b) => a + b, 0) / known.length, whole = known.every((v) => Number.isInteger(v));
    NAMES.forEach((m, i) => { if (typeof r[m] === 'number' || i >= until) return; rows.push({ id: f.id('kv'), year: 2026, month: i + 1, section: r.department, kpiKey: `${r.department}_${r.particular}`.toUpperCase().replace(/[^A-Z0-9]/g, '_'), kpiName: r.particular, value: round(mean * between(0.94, 1.05, r.particular, m), whole ? 1 : 0.1), unit: r.unit, enteredBy: 'IE' }); });
  }
  await f.add('KpiManualValue', rows);
}
