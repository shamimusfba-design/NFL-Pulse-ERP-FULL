/** Team view: who leads which team, and who may see it. Teams, leaders and sub-brands are the quota lines (QuotaLine); nothing is kept twice. */
export type TeamLine = { id: string; team: string; leader: string; name: string };
export type Person = { id: string; name: string };
export type Team = { team: string; leaders: { name: string; userId: string | null }[]; lines: string[]; people: Person[] };

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** "Rahim, Karim" or "Rahim & Karim" on a quota line are two leaders. */
export const leaderNames = (text: string) => text.split(/[,;&/]|\band\b/i).map((s) => s.trim()).filter(Boolean);
/** The leader's name as the quota file writes it against a login's name: the same words, or a one-word name that is one of the words. */
export const sameName = (leader: string, user: string) => { const l = words(leader), u = words(user); return !!l.length && (l.join(' ') === u.join(' ') || (l.length === 1 && u.includes(l[0]))); };
/** The login of a leader. Two logins that fit the same name give none: another person's jobs are not opened on a guess. */
export const loginOf = (leader: string, users: Person[]) => { const fit = users.filter((u) => sameName(leader, u.name)); return fit.length === 1 ? fit[0].id : null; };

/** The teams with their leaders, sub-brands and merchandisers. `people` gives the merchandisers' names of a quota line. */
export function teamsOf(lines: TeamLine[], people: (lineId: string) => string[], users: Person[]): Team[] {
  // Two logins with one name: the jobs carry only the name, so neither is taken.
  const by = new Map<string, Team>(), id = new Map(users.filter((u) => users.filter((x) => x.name === u.name).length === 1).map((u) => [u.name, u.id]));
  for (const l of lines) {
    const key = l.team.trim() || l.leader.trim() || l.name, t = by.get(key) || { team: key, leaders: [], lines: [], people: [] }; by.set(key, t);
    t.lines.push(l.name);
    for (const n of leaderNames(l.leader)) if (!t.leaders.some((x) => x.name.toLowerCase() === n.toLowerCase())) t.leaders.push({ name: n, userId: loginOf(n, users) });
    for (const n of people(l.id)) if (id.has(n) && !t.people.some((p) => p.name === n)) t.people.push({ id: id.get(n)!, name: n });
  }
  // A leader follows the own jobs in the same list.
  for (const t of by.values()) for (const l of t.leaders) { const u = users.find((x) => x.id === l.userId); if (u && !t.people.some((p) => p.id === u.id)) t.people.unshift(u); }
  return [...by.values()];
}
/** The teams this person sees: all for the head, the management and the admin, the led ones for a team leader. */
export const teamsFor = (teams: Team[], userId: string, all: boolean) => (all ? teams : teams.filter((t) => t.leaders.some((l) => l.userId === userId)));
