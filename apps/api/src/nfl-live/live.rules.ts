/**
 * What the floor enters in NFL Live, turned into the ERP's own rows. Pure rules, no database.
 * NFL Live keeps one record per line and hour. The job of a check is not written in the record: it is the job that the line
 * sewed in that hour, or the one its target plan has for it.
 */
import { GARMENT_DEFECTS, lotResult } from '../production/section.rules';

export type Doc = { id: string; data: Record<string, any> };
export const COLLECTIONS = ['production_entries', 'quality_entries', 'daily_setups', 'factory_alerts'] as const;
export type Collection = (typeof COLLECTIONS)[number];

/** Every kind of work that can come from NFL Live. The names of the quality kinds are those of the quality centre. */
export const LIVE_KINDS = ['OUTPUT', 'IN_LINE', 'END_LINE', 'LINE_AUDIT', 'CUT_PANEL', 'PRINT', 'EMB', 'FINISHING', 'PRE_FINAL', 'STOP', 'PLAN'] as const;
export type LiveKind = (typeof LIVE_KINDS)[number];
export const LIVE_NAME: Record<LiveKind, string> = {
  OUTPUT: 'Hourly sewing output', IN_LINE: 'In line check', END_LINE: 'End line check', LINE_AUDIT: 'Line audit (OQL)', CUT_PANEL: 'Cutting end line check', PRINT: 'Print end line check', EMB: 'Embroidery end line check', FINISHING: 'Finishing check', PRE_FINAL: 'Pre-final inspection', STOP: 'Line stoppage', PLAN: 'Line people and target',
};

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; }, whole = (v: unknown) => Math.round(n(v)), s = (v: unknown) => String(v ?? '').trim();
export const dhakaDay = (ms: number) => new Date(ms + 6 * 3600_000).toISOString().slice(0, 10);

// ---------- where ----------
export type Section = 'SEW' | 'CUT_PANEL' | 'PRINT' | 'EMB' | 'FINISHING';
export function sectionOf(unit: string, floor: string): Section {
  if (/^CUT-/i.test(unit) || /^cut/i.test(floor)) return 'CUT_PANEL';
  if (/^PRT-/i.test(unit) || /^print/i.test(floor)) return 'PRINT';
  if (/^EMB-/i.test(unit) || /^emb/i.test(floor)) return 'EMB';
  return /^(IRON|PACK)-/i.test(unit) || /^finish/i.test(floor) ? 'FINISHING' : 'SEW';
}
/** "CUT-Table-3" is Table 3. */
export const unitName = (unit: string) => unit.replace(/^(CUT|PRT|EMB)-/i, '').replace(/^IRON-/i, 'Iron ').replace(/^PACK-/i, 'Packing ').replace(/-/g, ' ');

// ---------- when ----------
/** Lines whose name ends in A or B after another sign work in two shifts: A from 6, B from 15 o'clock. The others work from 8. */
const GENERAL = [8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23], FIRST = [6, 7, 8, 9, 10, 11, 13, 14], SECOND = [15, 16, 17, 18, 19, 20, 21, 22];
const PAIR = /^(F|Z?[A-Z]\d)([AB])$/;
export const shiftOf = (unit: string): 'A' | 'B' | null => { const m = unit.toUpperCase().match(PAIR); return m ? (m[2] as 'A' | 'B') : null; };
const clock = (unit: string) => { const x = shiftOf(unit); return x === 'A' ? FIRST : x === 'B' ? SECOND : GENERAL; };
/** Start and end of "08:00 - 09:00" or "8:00 AM - 9:00 AM" on the 24 hour clock. */
export function slot(text: unknown): [number, number] | null {
  const parts = s(text).split(/[-–]/); if (parts.length < 2) return null;
  const at = (t: string) => { const m = t.match(/\d+/); if (!m) return null; const h = Number(m[0]); return /pm/i.test(t) && h < 12 ? h + 12 : /am/i.test(t) && h === 12 ? 0 : h; };
  const a = at(parts[0]), b = at(parts[1]); return a === null || b === null ? null : [a, b];
}
/** Production hour of the day on the ERP line, 1 to 16. The second shift of a line follows the first, so its hours are 9 to 16. */
export function hourOf(unit: string, text: unknown): number | null {
  const t = slot(text), i = t ? clock(unit).indexOf(t[0]) : -1; return i < 0 ? null : i + 1 + (shiftOf(unit) === 'B' ? 8 : 0);
}
const HOUR = 3600_000;
/** Minutes a line stood inside its own working hours of the day on which it stopped. A record that was closed days later does not count the nights. */
export function stopMinutes(unit: string, date: string, from: number, to: number, hours: number): number {
  const midnight = Date.parse(`${date}T00:00:00+06:00`);
  return Math.round(clock(unit).slice(0, Math.max(1, Math.ceil(hours))).reduce((sum, h) => sum + Math.max(0, Math.min(to, midnight + (h + 1) * HOUR) - Math.max(from, midnight + h * HOUR)), 0) / 60_000);
}
const workHours = (unit: string) => clock(unit).length;

// ---------- one record ----------
/** What is needed of a record to store it: its day, its line and its kind. null: demo, deleted or empty. */
export function describe(collection: Collection, doc: Doc): { workDate: string; unit: string; kind: LiveKind | 'OTHER' } | null {
  const d = doc.data; if (d.isDeleted === true || d.isDemo === true || /^(inc-)?demo-/.test(doc.id)) return null;
  const unit = s(d.lineId), start = n(d.startTimeMillis), workDate = collection === 'factory_alerts' ? (start ? dhakaDay(start) : '') : s(d.date).slice(0, 10);
  if (!unit || !/^20\d\d-\d\d-\d\d$/.test(workDate) || Number.isNaN(Date.parse(workDate))) return null;
  const section = sectionOf(unit, s(d.floor)), sew = section === 'SEW', other = { workDate, unit, kind: 'OTHER' as const };
  if (collection === 'production_entries') return sew ? { workDate, unit, kind: 'OUTPUT' } : other;
  if (collection === 'daily_setups') return sew ? { workDate, unit, kind: 'PLAN' } : other;
  if (collection === 'factory_alerts') return sew ? { workDate, unit, kind: 'STOP' } : other;
  return { workDate, unit, kind: checkKind(d, section) };
}
function checkKind(d: Record<string, any>, section: Section): LiveKind {
  const type = s(d.entryType).toUpperCase().replace(/[^A-Z]+/g, '_'); if (/^PRE_?FINAL$/.test(type)) return 'PRE_FINAL';
  if (section !== 'SEW') return section;
  const t = slot(d.hourSlot);
  return type === 'INLINE' || type === 'IN_LINE' ? 'IN_LINE' : type === 'AUDIT' || (t && t[1] - t[0] === 2) ? 'LINE_AUDIT' : 'END_LINE'; // audits were once kept for two hours at a time
}

/** Entries that say a sewing line is entered in NFL Live. From its first one on the line shows no made-up figures: an hour without an entry is empty. */
export const SEWING_KINDS: LiveKind[] = ['OUTPUT', 'PLAN', 'STOP', 'IN_LINE', 'END_LINE', 'LINE_AUDIT'];

// ---------- the jobs of a line ----------
export type JobRef = { jobNo: string; styleNo: string };
type Planned = JobRef & { smv: number; hours: number; efficiency: number; operators: number; helpers: number; finishing: number; perHour: number; target: number };
const round = Math.round;
export function plannedJobs(d: Record<string, any>): Planned[] {
  const daily = whole(d.targetDailyPcs ?? d.dailyTargetPcs), list: Planned[] = (Array.isArray(d.jobs) ? d.jobs : []).map((j: any) => {
    const p = { jobNo: s(j?.jobNo), styleNo: s(j?.styleNo), smv: n(j?.smv), hours: n(j?.hours), efficiency: n(j?.targetPct), operators: whole(j?.operators), helpers: whole(j?.helpers), finishing: whole(j?.finishing) };
    const perHour = p.smv && p.efficiency ? round(((p.operators + p.helpers + p.finishing) * 60 * p.efficiency) / 100 / p.smv) : 0; return { ...p, perHour, target: round(perHour * p.hours) };
  });
  // The old phone app changes the totals and leaves the list as it was: then the totals are right.
  if (list.length && Math.abs(list.reduce((a, j) => a + j.target, 0) - daily) <= list.length) return list;
  const hours = n(d.totalShiftHours) || 8;
  return [{ jobNo: s(d.jobNo), styleNo: s(d.styleNo), smv: n(d.smv), hours, efficiency: n(d.targetEfficiencyPct), operators: whole(d.operatorsCount), helpers: whole(d.helpersCount), finishing: whole(d.finishingStaffCount), perHour: whole(d.targetHourlyPcs) || round(daily / hours), target: daily }];
}
const at = <T extends { hours: number }>(jobs: T[], hour: number): T | undefined => { let end = 0; return jobs.find((j) => hour <= (end += j.hours)) || jobs[jobs.length - 1]; };

// ---------- one line, one day ----------
export type Entry = { id: string; unit: string; kind: LiveKind; data: Record<string, any> };
export type Out = { src: string; hour: number | null; qty: number; job: JobRef; color: string; by: string };
export type Check = { src: string; kind: Exclude<LiveKind, 'OUTPUT' | 'STOP' | 'PLAN'>; hour: number | null; job: JobRef; color: string; checked: number; defective: number; total: number; defects: { name: string; qty: number }[]; lot: number | null; result: 'PASS' | 'FAIL' | null; place: string | null; remarks: string; by: string };
export type Stop = { src: string; hour: number | null; job: JobRef; type: string; minutes: number; people: number; machine: string; remarks: string; by: string };
export type Target = { src: string; job: JobRef; smv: number; hours: number; efficiency: number; people: number; perHour: number; target: number };
export type LineDay = { sew: Out[]; checks: Check[]; stops: Stop[]; targets: Target[]; people: { src: string; operators: number; helpers: number; finishing: number; late: number | null; secondShift: boolean } | null };

const NAMES = new Map([...GARMENT_DEFECTS.map((d) => [d.toLowerCase(), d] as const), ['chap tuck missing', 'Chap tack missing'], ['rawedge', 'Raw edge']]);
export const defectName = (v: unknown) => { const t = s(v).replace(/\s+/g, ' ').slice(0, 80); return NAMES.get(t.toLowerCase()) || t; };
/** The causes of NFL Live under the names of the factory's NPT sheet. A cause that is not here keeps its own words. */
const CAUSE: Record<string, string> = {
  MACHINE_BREAKDOWN: 'Machine breakdown', QUALITY_PROBLEM: 'Quality problem', LINE_BALANCING: 'Line balancing', INPUT_MATERIAL: 'Input shortage', LOW_PRODUCTION: 'Low production', MANPOWER_SHORTAGE: 'Absent operator', POWER_FAILURE: 'Power or air failure', CHANGEOVER: 'Style changeover', OTHER: 'Other',
};
export const causeName = (v: unknown) => { const t = s(v); if (CAUSE[t]) return CAUSE[t]; const w = t.replace(/_/g, ' ').toLowerCase(); return w ? w[0].toUpperCase() + w.slice(1) : 'Other'; };

/** Everything of one ERP line on one day. Two shifts of a line are two units in NFL Live and one line here. */
export function lineDayOf(date: string, entries: Entry[]): LineDay {
  const out: LineDay = { sew: [], checks: [], stops: [], targets: [], people: null }, crew: { b: boolean; operators: number; helpers: number; finishing: number; src: string }[] = [];
  for (const unit of [...new Set(entries.map((e) => e.unit))].sort()) {
    const own = entries.filter((e) => e.unit === unit), late = shiftOf(unit) === 'B', setup = own.find((e) => e.kind === 'PLAN'), jobs = setup ? plannedJobs(setup.data) : [], first = late ? 8 : 0;
    const said = (d: any): JobRef | null => (s(d.jobNo) ? { jobNo: s(d.jobNo), styleNo: s(d.styleNo) } : null);
    const sewn = new Map<number, JobRef>(); for (const e of own) { const h = e.kind === 'OUTPUT' ? hourOf(unit, e.data.hourSlot) : null, j = said(e.data); if (h && j) sewn.set(h, j); }
    const jobAt = (d: any, hour: number | null): JobRef => said(d) || (hour && sewn.get(hour)) || at(jobs, hour ? hour - first : 1) || { jobNo: '', styleNo: '' };
    const ref = (j: JobRef): JobRef => ({ jobNo: j.jobNo, styleNo: j.styleNo }), who = (d: any) => s(d.modifiedBy || d.reportedBy).slice(0, 80);
    let last = 0;
    for (const e of own) {
      const d = e.data;
      if (e.kind === 'OUTPUT') { const hour = hourOf(unit, d.hourSlot), qty = whole(d.outputQty ?? d.outputPcs); if (hour) last = Math.max(last, hour - first); if (qty) out.sew.push({ src: e.id, hour, qty, job: ref(jobAt(d, hour)), color: s(d.color), by: who(d) }); }
      else if (e.kind !== 'STOP' && e.kind !== 'PLAN') {
        // The numbers of an in line check stand in a part of their own, so that the old phone app does not add them up.
        const c = e.kind === 'IN_LINE' && d.inline ? d.inline : d, t = slot(c.hourSlot), hour = hourOf(unit, c.hourSlot), checked = whole(c.checkedGarments ?? c.checkedPcs); if (!checked) continue;
        const m = new Map<string, number>(); for (const x of Array.isArray(c.defects) ? c.defects : []) { const name = defectName(x?.defectType ?? x?.name), qty = whole(x?.count ?? x?.qty); if (name && qty) m.set(name, (m.get(name) || 0) + qty); }
        const defects = [...m].map(([name, qty]) => ({ name, qty })), found = defects.reduce((a, x) => a + x.qty, 0), total = Math.max(found, whole(c.totalDefects)), defective = Math.min(checked, whole(c.defectiveGarments));
        if (total > found) defects.push({ name: 'Others', qty: total - found });
        const audit = e.kind === 'LINE_AUDIT', given = d.auditResult === 'PASS' || d.auditResult === 'FAIL' ? d.auditResult : null;
        out.checks.push({ src: e.id, kind: e.kind, hour: hour ?? (t ? hourOf(unit, `${t[0]} - ${t[0] + 1}`) : null), job: ref(jobAt(d, hour)), color: s(d.color), checked, defective, total, defects, lot: whole(d.lotQty ?? d.lotSize) || null, result: audit || e.kind === 'PRE_FINAL' ? given || lotResult(checked, defective, audit ? '1.5' : '2.5') : null, place: sectionOf(unit, s(d.floor)) === 'SEW' ? null : unitName(unit), remarks: s(d.remarks).slice(0, 300), by: who(d) });
      }
    }
    const hours = Math.min(workHours(unit), Math.max(jobs.reduce((a, j) => a + j.hours, 0), last, 8));
    for (const e of own) if (e.kind === 'STOP') {
      const d = e.data, from = n(d.startTimeMillis), to = n(d.endTimeMillis), minutes = to > from ? stopMinutes(unit, date, from, to, hours) : 0; if (!minutes) continue; // counted when the line runs again
      const h = new Date(from + 6 * HOUR).getUTCHours(), hour = hourOf(unit, `${h} - ${h + 1}`);
      out.stops.push({ src: e.id, hour, job: ref(jobAt(d, hour)), type: causeName(d.category), minutes, people: Math.max(1, whole(d.affectedManpower)), machine: s(d.machineNumber || d.machineRef).slice(0, 80), remarks: [s(d.description), s(d.reportedCause), s(d.resolutionNote)].filter(Boolean).join(' · ').slice(0, 300), by: who(d) });
    }
    if (setup && jobs.length) {
      jobs.forEach((j) => { if (j.target) out.targets.push({ src: setup.id, job: ref(j), smv: j.smv, hours: j.hours, efficiency: j.efficiency, people: j.operators + j.helpers + j.finishing, perHour: j.perHour, target: j.target }); });
      const all = jobs.reduce((a, j) => a + j.hours, 0) || 1, mean = (f: (j: Planned) => number) => round(jobs.reduce((a, j) => a + f(j) * (j.hours || 1), 0) / all);
      crew.push({ b: late, src: setup.id, operators: mean((j) => j.operators), helpers: mean((j) => j.helpers), finishing: mean((j) => j.finishing) });
    }
  }
  const day = crew.find((c) => !c.b), night = crew.find((c) => c.b), one = day || night;
  // The people of the second shift are the people of the hours after the eighth.
  if (one) out.people = { src: one.src, operators: one.operators, helpers: one.helpers, finishing: one.finishing, late: night ? night.operators + night.helpers + night.finishing : null, secondShift: !!night };
  return out;
}

// ---------- entered in both places ----------
/** Something typed in the ERP that NFL Live may have too. Without an hour it is the figure of the whole day. */
export type Hand = { hour: number | null; styleId: string | null };
/**
 * NFL Live and the ERP's own forms are both open. The same line and hour in both is one figure: the one typed in the ERP counts.
 * Without an hour on either side, the same job on that line and day is one figure.
 */
export const inErp = (typed: Hand[], hour: number | null, styleId: string | null) => typed.some((h) => (h.hour && hour ? h.hour === hour : !!styleId && h.styleId === styleId));
/** Table names are free text in the ERP: "2", "T-2" and "Table 2" are one table, "Iron 1" and "Packing 1" are two. */
export function samePlace(a: string, b: string): boolean {
  const cut = (t: string) => { const x = t.toUpperCase().replace(/[^A-Z0-9]/g, ''); return { x, no: x.match(/\d+/)?.[0].replace(/^0+(?=\d)/, ''), first: x.match(/[A-Z]/)?.[0] }; }, p = cut(a), q = cut(b);
  return p.no && q.no ? p.no === q.no && (!p.first || !q.first || p.first === q.first) : p.x === q.x;
}

// ---------- the job in the ERP ----------
export type StyleRef = { id: string; styleNo: string; jobNo: string };
/** The running number of a job: "VRN 48515 1st" and "48515" are the same job. */
export const jobNumber = (v: string) => v.match(/\d{4,}/)?.[0] || v.replace(/[^a-z0-9]/gi, '').toUpperCase();
export const jobKey = (j: JobRef) => [j.jobNo, j.styleNo].map((x) => x.toUpperCase().replace(/\s+/g, ' ').trim()).join('|');
/** The style of a job, or null when none or more than one fits. A choice by hand comes first. */
export function matchJob(j: JobRef, styles: StyleRef[], chosen: Record<string, string>): string | null {
  if (!j.jobNo) return null; const hand = chosen[jobKey(j)] || chosen[jobKey({ jobNo: j.jobNo, styleNo: '' })]; if (hand) return hand;
  const same = (a: string, b: string) => a.toUpperCase().replace(/[^A-Z0-9]/g, '') === b.toUpperCase().replace(/[^A-Z0-9]/g, '');
  let l = styles.filter((x) => jobNumber(x.jobNo) === jobNumber(j.jobNo)); const exact = l.filter((x) => same(x.jobNo, j.jobNo)); if (exact.length) l = exact;
  if (l.length > 1 && j.styleNo) { const own = l.filter((x) => same(x.styleNo, j.styleNo)); if (own.length) l = own; }
  return l.length === 1 ? l[0].id : null;
}

// ---------- colours ----------
export type Waiting = { color: string; left: number };
/**
 * NFL Live counts pieces of a job without the colour. The pieces go to the colours in the order in which the line got them;
 * without an input to go by, to the colours with the most still to sew. The job total is always exact.
 */
export function takeColours(qty: number, onLine: Waiting[], order: Waiting[]): { color: string; qty: number }[] {
  const out = new Map<string, number>(); let left = qty;
  for (const w of [...onLine, ...[...order].sort((a, b) => b.left - a.left)]) {
    if (left <= 0) break; const take = Math.min(left, Math.max(0, w.left)); if (!take) continue;
    out.set(w.color, (out.get(w.color) || 0) + take); w.left -= take; left -= take;
    const twin = order.find((o) => o !== w && o.color === w.color); if (twin && onLine.includes(w)) twin.left -= take;
  }
  if (left > 0) { const c = [...out.keys()].pop() || order[0]?.color || onLine[0]?.color || 'All colours'; out.set(c, (out.get(c) || 0) + left); }
  return [...out].map(([color, q]) => ({ color, qty: q }));
}
