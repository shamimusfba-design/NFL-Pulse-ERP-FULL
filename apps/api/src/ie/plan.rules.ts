import { addDays, HolidayEntry } from '../planning.rules';
import { machineKey } from '../maintenance/sheet.rules';

const iso = (d: Date) => d.toISOString().slice(0, 10), utc = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00.000Z`);
/** The working days of a job on its line with the pieces of each day: the plan's own days, else the day target until the quantity is reached. */
export function planDays(p: { start: string; finish: string; qty: number; dailyTarget: number; dayTargets?: number[] | null }, holidays: HolidayEntry[] = []): [string, number][] {
  const closed = new Set(holidays.filter((h) => (h.factor ?? 0) === 0).map((h) => h.date)), out: [string, number][] = [], end = utc(p.finish);
  let left = p.qty;
  for (let d = utc(p.start); d <= end && out.length < 400; d = addDays(d, 1)) {
    if (d.getUTCDay() === 0 || closed.has(iso(d))) continue;
    const own = p.dayTargets?.[out.length], pcs = Math.max(0, Math.min(left, own ?? p.dailyTarget)); left -= pcs; out.push([iso(d), Math.round(pcs)]);
  }
  return out;
}
/** Machine of a need, a stock row and a skill. The bulletin writes every overlock as O/L, so all overlocks are one kind here. */
export function kindOf(type: unknown): { key: string; name: string } {
  const key = machineKey(type), t = key.replace(/ /g, '');
  if (/overlock|^\dtol$|^ol$/.test(t)) return { key: 'overlock', name: 'Overlock' };
  if (key === 'snls' || /^plain/.test(t)) return { key: 'snls', name: 'Single needle' };
  if (/^button(stitch|attach|sew)/.test(t)) return { key: 'button attach', name: 'Button attach' };
  return { key, name: { flatlock: 'Flatlock', bartack: 'Bartack', buttonhole: 'Button hole', 'button attach': 'Button attach', kansai: 'Kansai', zigzag: 'Zigzag', 'feed off arm': 'Feed off the arm' }[key] || String(type ?? '').trim() };
}
export const baseJob = (jobNo: string) => jobNo.match(/^\d{4,8}/)?.[0] || jobNo;
