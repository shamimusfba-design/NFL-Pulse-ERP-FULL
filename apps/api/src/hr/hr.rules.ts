import { LIMIT } from '../settings/limits';
import { txt } from '../maintenance/sheet.rules';

export function attendanceProblem(r: { onRoll: number; present: number; leave: number; late?: number; otHours?: number }) {
  if (r.present + r.leave > r.onRoll) return `present and leave (${r.present + r.leave}) are more than the roll (${r.onRoll})`;
  if ((r.late || 0) > r.present) return `late (${r.late}) is more than present (${r.present})`;
  if ((r.otHours || 0) > r.present * 16) return `overtime (${r.otHours} hours) is too much for ${r.present} people. Write the hours of all people together`;
  return null;
}
/** A licence needs attention some days before it ends. */
export function expiryState(expiresOn: string | null, today: string): { daysLeft: number | null; state: 'NONE' | 'VALID' | 'SOON' | 'EXPIRED' } {
  if (!expiresOn) return { daysLeft: null, state: 'NONE' };
  const daysLeft = Math.round((Date.parse(expiresOn) - Date.parse(today)) / 864e5);
  return { daysLeft, state: daysLeft < 0 ? 'EXPIRED' : daysLeft <= LIMIT.licenceDays ? 'SOON' : 'VALID' };
}

export type SheetDay = { department: string; onRoll: number; present: number; leave: number; late: number; otHours: number; joined: number; quit: number; remarks: string };
const num = (v: unknown) => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? Math.max(0, n) : 0; };
/** Reads the daily attendance summary: departments in rows, roll, present, leave and so on in columns. Rows of one department, for example its lines, are added up. */
export function readAttendance(rows: unknown[][]): SheetDay[] {
  const plain = (v: unknown) => txt(v).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), TESTS: Record<string, RegExp> = {
    onRoll: /on ?roll|strength|total (man ?power|worker|employee|people)|enrol|head ?count/, present: /^(total )?present( (qty|people|worker|today))?$|^p$/, leave: /leave/, absent: /^(total )?absent( (qty|people|today))?$|^a$/, late: /^late/, otHours: /over ?time|^o ?t( |$)|ot h/, joined: /join|new (worker|people|recruit)/, quit: /resign|^left|quit|separat|drop ?out/, remarks: /remark|comment/,
  };
  for (let h = 0; h < Math.min(rows.length, 30); h++) {
    const head = (rows[h] || []).map(plain), col = Object.fromEntries(Object.entries(TESTS).map(([k, re]) => [k, head.findIndex((c) => re.test(c) && !/%|percent/.test(c) && !/%/.test(txt(rows[h][head.indexOf(c)])))])) as Record<string, number>;
    const name = [/^dep(t|artment)/, /section/, /^(name|floor|unit)/].map((re) => head.findIndex((c) => re.test(c))).find((i) => i >= 0) ?? -1;
    if (name < 0 || col.present < 0 || (col.onRoll < 0 && col.absent < 0)) continue;
    const out = new Map<string, SheetDay>(), at = (r: unknown[], k: string) => (col[k] >= 0 ? num(r[col[k]]) : 0); let last = '';
    for (const r of rows.slice(h + 1)) {
      const own = txt(r?.[name]); if (/total/i.test((r || []).slice(0, name + 2).map(txt).join(' '))) { last = ''; continue; }
      const department = own || last; if (!department || !/[A-Za-z]/.test(department) || ['onRoll', 'present', 'leave', 'absent'].every((k) => col[k] < 0 || txt(r[col[k]]) === '')) continue; last = department;
      const present = Math.round(at(r, 'present')), leave = Math.round(at(r, 'leave')), x: SheetDay = { department, onRoll: col.onRoll >= 0 ? Math.round(at(r, 'onRoll')) : present + leave + Math.round(at(r, 'absent')), present, leave, late: Math.round(at(r, 'late')), otHours: at(r, 'otHours'), joined: Math.round(at(r, 'joined')), quit: Math.round(at(r, 'quit')), remarks: col.remarks >= 0 ? txt(r[col.remarks]).slice(0, 200) : '' };
      const k = department.toLowerCase(), had = out.get(k); if (!had) { out.set(k, x); continue; }
      for (const f of ['onRoll', 'present', 'leave', 'late', 'otHours', 'joined', 'quit'] as const) had[f] += x[f]; had.remarks = [had.remarks, x.remarks].filter(Boolean).join(' · ').slice(0, 200);
    }
    if (out.size) return [...out.values()].map((x) => ({ ...x, otHours: Math.round(x.otHours * 100) / 100 }));
  }
  return [];
}
