/** Which department writes its data every day and which does not. */
import { Tone } from './quality';
import { LIMIT } from './limits';

export type Desk = { name: string; section: string; href: string; daily: boolean; today: number; week: number; last: string | null; by: string | null; idleDays: number | null; days: { date: string; entries: number }[] };
export type Person = { id: string; name: string; desk: string; section: string; today: number; week: number; last: string };
export type EntryData = { users: number; date: string; desks: Desk[]; people: Person[] };
export type State = 'TODAY' | 'OK' | 'IDLE' | 'NEVER';
export const STATE_NAME: Record<State, string> = { TODAY: 'Entered today', OK: 'Entered lately', IDLE: 'Behind', NEVER: 'No entry yet' };
/** A department with daily work is behind after two days without an entry, so that the weekly holiday does not count. The others after a week. */
export const limitOf = (d: Pick<Desk, 'daily'>) => (d.daily ? LIMIT.dailyBehind : LIMIT.otherBehind);
export const stateOf = (d: Desk): State => (d.idleDays === null ? 'NEVER' : d.today ? 'TODAY' : d.idleDays > limitOf(d) ? 'IDLE' : 'OK');
export const deskTone = (d: Desk): Tone => ({ TODAY: 'done', OK: 'mid', IDLE: 'due', NEVER: d.daily ? 'due' : '' } as const)[stateOf(d)];
export type Choice = { section: string; state: State | ''; q: string };
export const NO_PICK: Choice = { section: '', state: '', q: '' };
const has = (t: string, q: string) => q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => t.toLowerCase().includes(w));
export const cutDesks = (l: Desk[], p: Choice) => l.filter((d) => (!p.section || d.section === p.section) && (!p.state || stateOf(d) === p.state) && has(`${d.name} ${d.by || ''}`, p.q));
export const cutPeople = (l: Person[], desks: Desk[], p: Choice) => { const names = new Set(desks.filter((d) => (!p.section || d.section === p.section) && (!p.state || stateOf(d) === p.state)).map((d) => d.name)); return l.filter((x) => names.has(x.desk) && has(`${x.name} ${x.desk}`, p.q)); };
/** Behind first: never, then the longest idle. */
export const behind = (l: Desk[]) => l.filter((d) => deskTone(d) === 'due').sort((a, b) => (b.idleDays ?? 9999) - (a.idleDays ?? 9999) || a.name.localeCompare(b.name));
