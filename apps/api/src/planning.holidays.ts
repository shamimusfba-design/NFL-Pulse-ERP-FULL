import type { HolidayEntry } from './planning.rules';

const run = (from: string, to: string, name: string): HolidayEntry[] => { const out: HolidayEntry[] = []; for (let t = Date.parse(from); t <= Date.parse(to); t += 864e5) out.push({ date: new Date(t).toISOString().slice(0, 10), name, factor: 0 }); return out; };
/** Government holidays (2027: notification of November 2026; both Eids by the moon). Planning changes them in Capacity > Settings > Closed days. */
export const PUBLIC_HOLIDAYS: HolidayEntry[] = [
  ...[['02-21', 'Language Day'], ['03-26', 'Independence Day'], ['04-14', 'Pohela Boishakh'], ['05-01', 'May Day'], ['08-05', 'July Uprising Day'], ['12-16', 'Victory Day'], ['12-25', 'Christmas']].flatMap(([d, name]) => ['2026', '2027'].map((y) => ({ date: `${y}-${d}`, name, factor: 0 }))),
  { date: '2027-03-05', name: "Jumu'atul Bida", factor: 0 }, ...run('2027-03-08', '2027-03-12', 'Eid-ul-Fitr'), ...run('2027-05-15', '2027-05-20', 'Eid-ul-Azha'), { date: '2027-08-25', name: 'Janmashtami', factor: 0 },
].sort((a, b) => a.date.localeCompare(b.date));
/** A saved list counts for the years it holds; a year it does not hold yet takes the government's list. */
export function closedDays(saved: unknown): HolidayEntry[] {
  const own = (Array.isArray(saved) ? saved : []).filter((h) => h?.date) as HolidayEntry[], years = new Set(own.map((h) => String(h.date).slice(0, 4)));
  return [...own, ...PUBLIC_HOLIDAYS.filter((h) => !years.has(h.date.slice(0, 4)))].sort((a, b) => String(a.date).localeCompare(String(b.date)));
}
