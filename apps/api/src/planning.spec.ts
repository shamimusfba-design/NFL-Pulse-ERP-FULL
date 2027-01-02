import { workDayChange } from './planning.holidays';
import { closedSet, floorJobs, floorOver, floorTable, floorUsed, holidaysOn, isOffDay, offDays } from './planning.rules';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  firstCcd,
  daysInSlot,
  estimateKgPerPiece,
  buildTaRows,
  scheduleFromCcd,
  computeCriticalPathAndRisk,
  buildSectionTasksForApprovedTa,
  addWorkingDays,
  workingDays,
  dropReferenceCopies,
  pushLaterPlans,
  followDates,
  shiftWorkingDays,
} from './planning.rules';
import { largestShare, runningPace, sewingDays } from './planning.curve';

test('firstCcd picks the earliest CCD across multiple POs regardless of array order', () => {
  const style = {
    purchaseOrders: [
      { poNo: 'PO-LATE', ccd: '2026-06-25' },
      { poNo: 'PO-EARLIEST', ccd: '2026-05-12' },
      { poNo: 'PO-MID', shipmentDate: '2026-06-01' },
    ],
  };
  const earliest = firstCcd(style);
  assert.ok(earliest);
  assert.equal(earliest.toISOString().slice(0, 10), '2026-05-12');
});

test('daysInSlot treats Sunday as weekly holiday and deducts configured Eid/holiday closures', () => {
  // March 2026 Slot 1 (1–10 March 2026): Sundays are March 1 and March 8 (2 Sundays, 8 Mon-Sat days)
  // For Knitting (sundayFactor = 0.5): 8 * 1 + 2 * 0.5 = 9.0 effective days
  assert.equal(daysInSlot(2026, 2, 1, 0.5, []), 9);
  // For Sewing/Cutting (sundayFactor = 0): 8 * 1 + 2 * 0 = 8.0 effective days
  assert.equal(daysInSlot(2026, 2, 1, 0, []), 8);

  // Add 2 Eid/factory closure holidays on non-Sunday dates (2026-03-03 and 2026-03-04)
  const holidays = [
    { date: '2026-03-03', name: 'Factory Holiday 1', factor: 0 },
    { date: '2026-03-04', name: 'Factory Holiday 2', factor: 0 },
  ];
  assert.equal(daysInSlot(2026, 2, 1, 0, holidays), 6);
  assert.equal(daysInSlot(2026, 2, 1, 0.5, holidays), 7);
});

test('buildTaRows and scheduleFromCcd include Test Cutting / Size Set before bulk cutting', () => {
  const style = {
    id: 'style-1',
    styleNo: 'ST-100',
    quantity: 12000,
    purchaseOrders: [{ ccd: '2026-08-20' }],
    sourceMetadata: {
      production: { fabricRequired: 2400 },
      processRouting: ['KNITTING', 'DYEING', 'PRINTING', 'SEWING'],
    },
  };
  const { rows } = buildTaRows(style);
  const keys = rows.map((r) => r.key);
  const ppIdx = keys.indexOf('pp');
  const testCutIdx = keys.indexOf('testCutting');
  const cutIdx = keys.indexOf('cutting');

  assert.ok(testCutIdx > -1, 'testCutting row must exist in T&A');
  assert.ok(testCutIdx < ppIdx && ppIdx < cutIdx, 'size set comes before the PP meeting, and the PP meeting before bulk cutting');

  const plan = scheduleFromCcd(style, new Date('2026-06-01T00:00:00Z'));
  assert.ok(plan.testCuttingDate, 'scheduleFromCcd must populate testCuttingDate');
  assert.ok(plan.cuttingStart >= plan.testCuttingDate, 'Bulk cutting must start on or after Test Cutting / Size Set');
});

test('computeCriticalPathAndRisk detects delayed/failed activities and projects shipment slip against CCD', () => {
  const style = {
    id: 'style-risk',
    styleNo: 'ST-RISK',
    quantity: 10000,
    purchaseOrders: [{ ccd: '2026-05-20' }],
    sourceMetadata: {
      planning: {
        knittingStart: '2026-04-15',
        knittingEnd: '2026-04-20',
        dyeingFinishingStart: '2026-04-21',
        dyeingFinishingEnd: '2026-05-01',
        trimsInhouseDate: '2026-05-02',
        fileHandoverDate: '2026-05-03',
        ppMeetingDate: '2026-05-04',
        testCuttingDate: '2026-05-05',
        cuttingStart: '2026-05-06',
        cuttingEnd: '2026-05-08',
        sewingStartDate: '2026-05-09',
        sewingEnd: '2026-05-15',
        finishingStart: '2026-05-16',
        finishingEnd: '2026-05-17',
        preFinalInspection: '2026-05-18',
        finalInspection: '2026-05-18',
        exFactoryDate: '2026-05-19',
        cargoClosingDate: '2026-05-20',
        actualDates: {
          knittingEnd: '2026-04-25', // 5 days late
        },
        activityTracking: {
          knitting: {
            actualFinish: '2026-04-25',
            status: 'DELAYED',
            delayReason: 'Yarn lot shade variation',
          },
        },
      },
    },
  };

  const summary = computeCriticalPathAndRisk(style, new Date('2026-04-26T00:00:00Z'));
  assert.equal(summary.maxDelayDays, 5);
  assert.equal(summary.ccdDate, '2026-05-20');
  assert.equal(summary.projectedShipmentDate, '2026-05-25');
  assert.equal(summary.ccdSlipDays, 5);
  assert.equal(summary.riskLevel, 'CRITICAL');
  assert.ok(summary.delayedActivities.some((a) => a.key === 'knitting' && a.delayReason === 'Yarn lot shade variation'));
});

test('buildSectionTasksForApprovedTa creates downstream tasks for Knitting, Dyeing, Store, CAD, Cutting, Sewing & Finishing', () => {
  const plan = {
    knittingEnd: '2026-05-01',
    dyeingFinishingEnd: '2026-05-10',
    trimsInhouseDate: '2026-05-11',
    fileHandoverDate: '2026-05-12',
    testCuttingDate: '2026-05-13',
    cuttingEnd: '2026-05-15',
    printingEnd: '2026-05-17',
    sewingStartDate: '2026-05-18',
    finalInspection: '2026-05-25',
  };
  const tasks = buildSectionTasksForApprovedTa({ id: 'ord-1', jobNo: '48085' }, { id: 'sty-1', styleNo: '13251506' }, plan);
  const modules = tasks.map((t) => t.module);
  assert.ok(modules.includes('KNITTING'));
  assert.ok(modules.includes('DYEING'));
  assert.ok(modules.includes('STORE'));
  assert.ok(modules.includes('MERCHANDISING'));
  assert.ok(modules.includes('CUTTING'));
  assert.ok(modules.includes('PRINTING'));
  assert.ok(modules.includes('SEWING'));
  assert.ok(modules.includes('FINISHING'));
  // sewing and final inspection have their own tasks beside input and packing
  assert.deepEqual(tasks.map((t) => t.flowKey || 'papers').sort(), ['cutting', 'dyeing', 'finishing', 'input', 'inspection', 'knitting', 'papers', 'papers', 'printing', 'sewing', 'trims']);
});

test('working days skip Sundays and full holidays', () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const day = (x: Date) => x.toISOString().slice(0, 10);
  // Sat 2 Jan 2027, 3 days: Sat, Mon, Tue
  assert.equal(day(addWorkingDays(d('2027-01-02'), 3)), '2027-01-05');
  assert.equal(day(addWorkingDays(d('2027-01-03'), 1)), '2027-01-04'); // a Sunday start moves to Monday
  assert.equal(day(addWorkingDays(d('2027-01-02'), 3, [{ date: '2027-01-04', name: 'Holiday', factor: 0 }])), '2027-01-06');
  assert.equal(workingDays(d('2027-01-02'), d('2027-01-05')), 3);
});

test('a T&A reference line is dropped only when the factory has the physical line', () => {
  const line = (name: string, section: string, factory = 'NFL') => ({ name, floor: { section: { code: section, factory: { code: factory } } } });
  const kept = dropReferenceCopies([line('D1', 'SEWING-01'), line('D1', 'SEW-TNA'), line('S+T', 'SEW-TNA'), line('1', 'S-01', 'NCL'), line('1', 'SEW-TNA')]);
  assert.deepEqual(kept.map((l) => `${l.floor.section.code}/${l.name}`), ['SEWING-01/D1', 'SEW-TNA/S+T', 'S-01/1', 'SEW-TNA/1']);
});

test('pushing a line moves only the plans in the way and keeps their working days', () => {
  const plan = (jobNo: string, startDate: string, finishDate: string, locked = false) => ({ styleId: jobNo, jobNo, startDate, finishDate, locked });
  const later = [plan('A', '2027-01-06', '2027-01-07'), plan('B', '2027-01-08', '2027-01-09'), plan('C', '2027-01-20', '2027-01-21')];
  const { moved } = pushLaterPlans(later, '2027-01-04', '2027-01-07');
  assert.deepEqual(moved.map((m) => [m.jobNo, m.newStart.toISOString().slice(0, 10), m.newFinish.toISOString().slice(0, 10)]), [['A', '2027-01-08', '2027-01-09'], ['B', '2027-01-11', '2027-01-12']]);
  assert.equal(pushLaterPlans([plan('L', '2027-01-06', '2027-01-07', true)], '2027-01-04', '2027-01-07').blockedBy?.jobNo, 'L');
  assert.equal(pushLaterPlans([plan('R', '2027-01-02', '2027-01-05')], '2027-01-04', '2027-01-07').blockedBy?.jobNo, 'R');
});

test('a new style gains speed day by day, and the changeover takes the first hours', () => {
  const pace = { qty: 5000, fullTarget: 1300, startPct: 55, fullPct: 65, learningDays: 4 };
  assert.deepEqual(sewingDays(pace), [1100, 1150, 1200, 1250, 300]);
  assert.deepEqual(sewingDays({ ...pace, qty: 2600, learningDays: 0 }), [1300, 1300]);
  assert.deepEqual(sewingDays({ ...pace, qty: 1300, learningDays: 0, changeoverDays: 0.5 }), [650, 650]);
  assert.deepEqual(sewingDays({ ...pace, qty: 1300, learningDays: 0, changeoverDays: 1.5 }), [0, 650, 650]);
  assert.deepEqual(sewingDays({ ...pace, qty: 1312, learningDays: 0 }), [1312]);
  assert.deepEqual(sewingDays({ ...pace, qty: 0 }), [0]);
  assert.equal(sewingDays({ ...pace, qty: 9999.5 }).reduce((a, b) => a + b, 0), 10000);
  // After two days of work the rest starts at 60%, without a second changeover.
  assert.deepEqual(sewingDays(runningPace({ ...pace, qty: 2700, changeoverDays: 1 }, 2)), [1200, 1250, 250]);
  // Lines that share a job work at the same time.
  assert.equal(largestShare([{ pct: 30 }]), 0.7); assert.equal(largestShare([{ pct: 60 }]), 0.6); assert.equal(largestShare([]), 1);
});

test('the web board calculates with the same curve', () => {
  const code = (f: string) => readFileSync(join(__dirname, f), 'utf8').replace(/^\/\*\*[\s\S]*?\*\/\n/, '');
  assert.equal(code('../../web/lib/planning-curve.ts'), code('./planning.curve.ts'));
});

test('steps before sewing follow the line plan by working days, finished steps stay', () => {
  const ta = { cuttingStart: '2027-01-04', cuttingEnd: '2027-01-08', printingStart: '2027-01-09', printingEnd: '2027-01-12', trimsInhouseDate: '2027-01-02', sewingStartDate: '2027-01-14' };
  // 10 and 17 January are Sundays.
  const later = followDates(ta, '2027-01-18', { trims: 'DONE', cutting: 'RUNNING' });
  assert.equal(later.days, 3);
  assert.deepEqual(later.steps.map((s) => [s.key, s.start, s.end]), [['cutting', null, '2027-01-12'], ['printing', '2027-01-13', '2027-01-15']]);
  assert.equal(followDates(ta, '2027-01-11').steps.find((s) => s.key === 'printing')!.start, '2027-01-06');
  assert.deepEqual(followDates(ta, '2027-01-14'), { days: 0, steps: [] });
  assert.equal(shiftWorkingDays(new Date('2027-01-11'), -1, [{ date: '2027-01-09', name: 'x', factor: 0 }]).toISOString().slice(0, 10), '2027-01-08');
});

test("the fabric of a job without a fabric sheet is estimated by its buyer, as Planning's Order Summary does", () => {
  const dozen = (name: string, itemDescription = 'T-Shirt') => Math.round(estimateKgPerPiece({ order: { buyer: { name } }, itemDescription }) * 120) / 10;
  assert.deepEqual([dozen('Name It'), dozen('UTG'), dozen('OVS'), dozen('Only & Sons'), dozen('ONLY'), dozen('ONLY', 'Sweat Shirt'), dozen('New Look'), dozen('New Look', 'Mens T-Shirt')], [2.5, 3, 3, 4.5, 2.5, 5, 4, 3]);
});

test('days off: a Sunday is off until it is opened, a floor only for itself', () => {
  const sunday = '2027-01-10', open = workDayChange({ holidays: [], floorDays: [] }, [sunday], 'OT'), floor = workDayChange({ holidays: [], floorDays: [] }, [sunday], 'GENERAL', 'Sewing 1');
  assert.equal(offDays([])(sunday), true); assert.equal(offDays(open.holidays)(sunday), false); assert.equal(isOffDay(sunday, closedSet(open.holidays)), false);
  assert.equal(offDays(holidaysOn(floor.floorDays, 'Sewing 1'))(sunday), false); assert.equal(offDays(holidaysOn(floor.floorDays, 'Sewing 2'))(sunday), true);
  assert.deepEqual(workDayChange(open, [sunday], 'OFF').holidays, []); // back to a plain Sunday
  assert.equal(workDayChange({ holidays: [], floorDays: [] }, ['2027-01-11'], 'OFF').holidays[0].factor, 0);
});
test('floor limit: the highest machines of a floor on one day, lines added up, a changeover counted once', () => {
  const find = (factory?: string, line?: string) => (line ? { floor: line.startsWith('X') ? 'Sewing-02' : 'Sewing-01', key: `${factory}|${line}`, line } : null);
  const job = (id: string, lineCode: string, startDate: string, finishDate: string, n: number, more = {}) => floorJobs(id, { factoryCode: 'NFL', lineCode, startDate, finishDate, ...more }, n, find);
  const before = [...job('a', 'A', '2027-01-04', '2027-01-08', 30), ...job('b', 'B', '2027-01-04', '2027-01-08', 25)], max = { 'NFL|Sewing-01': 60 };
  const over = (after: ReturnType<typeof job>, had = before) => floorOver(had, [...had, ...after], new Set(after.map((j) => j.id)), max);
  assert.equal(over(job('c', 'C', '2027-01-08', '2027-01-12', 6)), 'NFL Sewing 1: 61 machines on 08-Jan-27, the floor can run 60');
  assert.equal(over(job('c', 'C', '2027-01-08', '2027-01-12', 5)), ''); assert.equal(over(job('c', 'C', '2027-01-09', '2027-01-12', 60)), '');
  assert.equal(over(job('c', 'X1', '2027-01-04', '2027-01-08', 500)), ''); // a floor without a figure is never refused
  assert.equal(over(job('c', 'A', '2027-01-08', '2027-01-12', 35)), ''); // the last day of a, the first of c: one set of machines
  assert.match(over(job('c', 'C', '2027-01-04', '2027-01-05', 12, { splitPlan: [{ lineCode: 'X1', pct: 50 }] })), /61 machines/);
  assert.equal(job('c', 'C', '2027-01-04', '2027-01-05', 12, { planningStatus: 'COMPLETED' }).length, 0);
  const full = [...before, ...job('d', 'D', '2027-01-04', '2027-01-08', 20)]; // 75, over already
  assert.equal(floorOver(full, [...before, ...job('d', 'D', '2027-01-04', '2027-01-08', 10)], new Set(['d']), max), ''); // better than it was
  assert.equal(floorUsed(floorTable(before), 'NFL|Sewing-01', '2027-01-05', 'NFL|A', 40), 65);
});
test('an opened Sunday counts for its hours, and closing it gives the old dates back', () => {
  const sunday = '2027-01-10', day = (d: Date) => d.toISOString().slice(0, 10), start = new Date('2027-01-07'); // Thursday
  const days = (hours?: number, job = 8) => { const c = workDayChange({ holidays: [], floorDays: [] }, [sunday], 'OT', 'F', hours); return holidaysOn([...c.holidays, ...c.floorDays], 'F', job); };
  assert.equal(day(addWorkingDays(start, 5)), '2027-01-12'); assert.equal(day(addWorkingDays(start, 5, days(8))), '2027-01-11');
  assert.equal(day(addWorkingDays(start, 5, days(4))), '2027-01-12'); assert.equal(day(addWorkingDays(start, 4, days(8, 16))), '2027-01-11'); // half a day of a line in two shifts
  for (const hours of [2, 4, 5, 8, 10]) for (let n = 1; n < 30; n++) { const open = addWorkingDays(start, n, days(hours)); assert.equal(workingDays(start, open, days(hours)), n); assert.equal(day(addWorkingDays(start, workingDays(start, open, days(hours)))), day(addWorkingDays(start, n))); }
});
