/** Figures of the HR department: attendance by department and day, papers with their expiry, and the open points of audits. */
import { group } from './ie';
import { QualityFilter, Tone } from './quality';
import { sum } from './yarn';

export type HrDay = { date: string; factory: string; department: string; onRoll: number; present: number; leave: number; late: number; otHours: number; joined: number; quit: number; remarks: string | null; by: string | null };
export type Point = { id: string; point: string; department: string; responsible: string | null; dueOn: string; doneOn: string | null; doneNote: string | null; doneByName: string | null };
export type Paper = { id: string; factoryCode: string; kind: string; name: string; authority: string | null; referenceNo: string | null; issuedOn: string | null; expiresOn: string | null; appliedOn: string | null; responsible: string | null; note: string | null; findings: Point[]; daysLeft: number | null; state: 'NONE' | 'VALID' | 'SOON' | 'EXPIRED' };
export type HrData = { today: string; from: string; to: string; can: boolean; factories: string[]; days: HrDay[]; lines: { date: string; factory: string; people: number }[]; records: Paper[] };

/** Absent people in percent of the roll: amber from, red from. Overtime hours a day for one person: red above. */
export const ABSENT = { amber: 5, red: 8 }, OT_LIMIT = 2;
export type Sums = { days: number; onRoll: number; present: number; leave: number; absent: number; late: number; ot: number; joined: number; quit: number; pct: number | null; absentPct: number | null; otEach: number | null };
const part = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);
/** People are averages of a day; late, overtime, joined and left are totals of the period. */
export function sums(l: HrDay[]): Sums {
  const days = new Set(l.map((x) => x.date)).size, day = (v: number) => (days ? Math.round(v / days) : 0), roll = sum(l, (x) => x.onRoll), here = sum(l, (x) => x.present), leave = sum(l, (x) => x.leave), ot = sum(l, (x) => x.otHours);
  return { days, onRoll: day(roll), present: day(here), leave: day(leave), absent: day(roll - here - leave), late: sum(l, (x) => x.late), ot: Math.round(ot), joined: sum(l, (x) => x.joined), quit: sum(l, (x) => x.quit), pct: part(here, roll), absentPct: part(roll - here - leave, roll), otEach: here ? ot / here : null };
}
export const absentTone = (v: number | null): Tone => (v === null ? '' : v >= ABSENT.red ? 'due' : v >= ABSENT.amber ? 'mid' : 'done');
export const isHoliday = (d: string) => new Date(d).getUTCDay() === 0;

export type Dept = Sums & { id: string; factory: string; name: string; roll: number; entered: boolean; last: string; remarks: string };
/** One row per department that has people. Its roll is the last one written, also when the period has no entry. */
export function deptRows(d: Pick<HrData, 'days' | 'from' | 'to'>): Dept[] {
  return [...group(d.days, (x) => `${x.factory}|${x.department}`)].map(([id, all]) => {
    const last = all.reduce((a, x) => (x.date > a.date ? x : a)), own = all.filter((x) => x.date >= d.from && x.date <= d.to);
    return { id, factory: last.factory, name: last.department, roll: last.onRoll, entered: last.date === d.to, last: last.date, remarks: own.map((x) => x.remarks).filter(Boolean).slice(-3).join(' · '), ...sums(own) };
  }).filter((x) => x.roll > 0 || x.onRoll > 0).sort((a, b) => (b.absentPct ?? -1) - (a.absentPct ?? -1) || b.roll - a.roll || a.name.localeCompare(b.name));
}

export type PaperState = Paper['state'] | 'APPLIED';
/** A paper that ends soon is less urgent once its renewal is asked for. An expired one stays expired. */
export const paperState = (p: Paper): PaperState => (p.state === 'SOON' && p.appliedOn ? 'APPLIED' : p.state);
export const paperTone = (p: Paper): Tone => ({ EXPIRED: 'due', SOON: 'mid', APPLIED: 'mid', VALID: 'done', NONE: 'done' } as const)[paperState(p)];
export type PointRow = Point & { paper: Paper; late: boolean };
export const pointRows = (l: Paper[], today: string): PointRow[] => l.flatMap((paper) => paper.findings.map((f) => ({ ...f, paper, late: !f.doneOn && f.dueOn < today }))).sort((a, b) => Number(!!a.doneOn) - Number(!!b.doneOn) || a.dueOn.localeCompare(b.dueOn));

/** The shared filter: "buyer" is the factory, "floor" the department. */
export function cutHr(d: HrData, f: QualityFilter) {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean), says = (...t: (string | null | undefined)[]) => { const s = t.filter(Boolean).join(' ').toLowerCase(); return words.every((w) => s.includes(w)); };
  const days = d.days.filter((x) => (!f.buyer || x.factory === f.buyer) && (!f.floor || x.department === f.floor) && says(x.factory, x.department));
  const papers = d.records.filter((p) => (!f.buyer || p.factoryCode === f.buyer) && (!f.floor || p.findings.some((x) => x.department === f.floor)) && says(p.name, p.authority, p.referenceNo, p.responsible, p.factoryCode, ...p.findings.map((x) => `${x.point} ${x.department} ${x.responsible || ''}`)));
  const points = pointRows(papers, d.today).filter((x) => (!f.floor || x.department === f.floor) && says(x.point, x.department, x.responsible, x.paper.name, x.paper.factoryCode, x.paper.authority, x.paper.referenceNo, x.paper.responsible));
  return { days, depts: deptRows({ ...d, days }), papers, points };
}

export type By = 'department' | 'factory' | 'day' | 'month';
export type Report = Sums & { id: string; turnover: number | null };
/** Left people in percent of the average roll. */
export const report = (l: HrDay[], by: By): Report[] => [...group(l, (x) => (by === 'day' ? x.date : by === 'month' ? x.date.slice(0, 7) : by === 'factory' ? x.factory : x.department))].map(([id, x]) => { const s = sums(x); return { id, ...s, turnover: part(s.quit, s.onRoll) }; }).sort((a, b) => (by === 'day' || by === 'month' ? a.id.localeCompare(b.id) : (b.absentPct ?? 0) - (a.absentPct ?? 0) || a.id.localeCompare(b.id)));
/** People on the sewing lines as IE counted them, next to the people HR counted in sewing. */
export function sewingCheck(d: HrData, factory: string) {
  const own = d.days.filter((x) => x.date === d.to && /sew/i.test(x.department) && (!factory || x.factory === factory)), ie = sum(d.lines.filter((x) => x.date === d.to && (!factory || x.factory === factory)), (x) => x.people);
  return own.length && ie ? { hr: sum(own, (x) => x.present), ie } : null;
}
