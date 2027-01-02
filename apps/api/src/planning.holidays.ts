import type { HolidayEntry } from './planning.rules';

const run = (from: string, to: string, name: string): HolidayEntry[] => { const out: HolidayEntry[] = []; for (let t = Date.parse(from); t <= Date.parse(to); t += 864e5) out.push({ date: new Date(t).toISOString().slice(0, 10), name, factor: 0 }); return out; };
/** Government holidays (2027: notification of November 2026; both Eids by the moon). Planning changes them in Capacity > Settings > Closed days. */
export const PUBLIC_HOLIDAYS: HolidayEntry[] = [
  ...[['02-21', 'Language Day'], ['03-26', 'Independence Day'], ['04-14', 'Pohela Boishakh'], ['05-01', 'May Day'], ['08-05', 'July Uprising Day'], ['12-16', 'Victory Day'], ['12-25', 'Christmas']].flatMap(([d, name]) => ['2026', '2027'].map((y) => ({ date: `${y}-${d}`, name, factor: 0 }))),
  { date: '2027-03-05', name: "Jumu'atul Bida", factor: 0 }, ...run('2027-03-08', '2027-03-12', 'Eid-ul-Fitr'), ...run('2027-05-15', '2027-05-20', 'Eid-ul-Azha'), { date: '2027-08-25', name: 'Janmashtami', factor: 0 },
].sort((a, b) => a.date.localeCompare(b.date));
/** A saved list counts for the years it holds; a year it does not hold yet, or only with opened days, takes the government's list. */
export function closedDays(saved: unknown): HolidayEntry[] {
  const own = (Array.isArray(saved) ? saved : []).filter((h) => h?.date) as HolidayEntry[], days = new Set(own.map((h) => String(h.date).slice(0, 10))), years = new Set(own.filter((h) => !h.work).map((h) => String(h.date).slice(0, 4)));
  return [...own, ...PUBLIC_HOLIDAYS.filter((h) => !years.has(h.date.slice(0, 4)) && !days.has(h.date))].sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

/** The lists after days are opened (general duty or overtime) or closed again. Closing gives a government holiday back its name; an ordinary Sunday needs no line in the list. */
export function workDayChange(p: { holidays: HolidayEntry[]; floorDays: HolidayEntry[] }, dates: string[], work: 'GENERAL' | 'OT' | 'OFF', floor?: string, hours?: number) {
  const open = { factor: hours ? Math.min(1, hours / 8) : 1, ...(hours ? { hours } : {}) };
  const is = (h: HolidayEntry) => dates.includes(String(h.date).slice(0, 10)), order = (l: HolidayEntry[]) => l.sort((a, b) => a.date.localeCompare(b.date));
  if (floor) return { holidays: p.holidays, floorDays: order([...p.floorDays.filter((h) => !(is(h) && h.floor === floor)), ...(work === 'OFF' ? [] : dates.map((date) => ({ date, name: '', ...open, work: work as 'GENERAL' | 'OT', floor })))]) };
  const now = dates.flatMap((date): HolidayEntry[] => {
    const had = p.holidays.find((h) => String(h.date).slice(0, 10) === date), name = had?.name || PUBLIC_HOLIDAYS.find((h) => h.date === date)?.name || '';
    return work !== 'OFF' ? [{ date, name, ...open, work }] : name || new Date(date).getUTCDay() !== 0 ? [{ date, name, factor: 0 }] : [];
  });
  return { holidays: order([...p.holidays.filter((h) => !is(h)), ...now]), floorDays: p.floorDays };
}
