import { addMonths, loadQuota, peopleOf, Quota, thisMonth } from '../quota/quota.data';
import type { PrismaService } from '../prisma.service';
import { MERCH_EDIT_ROLES } from './merch.rules';
import { leaderNames, loginOf, Person } from './team.rules';

/** Who can hold a job: a real merchandiser. A team leader, the head and a shared login ("Bulk Merchandising User") hold none (owner, 27 December 2026). */
export const holdersOf = (users: (Person & { head: boolean })[], leaders: string[]): Person[] => { const led = new Set(leaders.map((n) => loginOf(n, users))); return users.filter((u) => !u.head && !led.has(u.id) && !/merchandising/i.test(u.name)).map(({ id, name }) => ({ id, name })); };
/** The merchandiser of a sub-brand: the one who enters the job when it is theirs, else the one with most of its jobs. */
export const holderFor = (line: Person[] | undefined, own?: string) => line?.find((p) => p.id === own)?.id ?? line?.[0]?.id ?? own;

export async function jobHolders(prisma: PrismaService): Promise<Person[]> {
  const [users, lines] = await Promise.all([
    prisma.user.findMany({ where: { active: true, roles: { some: { role: { code: { in: MERCH_EDIT_ROLES } } } } }, select: { id: true, name: true, roles: { select: { role: { select: { code: true } } } } }, orderBy: { name: 'asc' } }),
    prisma.quotaLine.findMany({ where: { active: true }, select: { leader: true } }),
  ]);
  return holdersOf(users.map((u) => ({ id: u.id, name: u.name, head: u.roles.some((r) => r.role.code === 'MERCH_HEAD') })), lines.flatMap((l) => leaderNames(l.leader)));
}
/** Merchandisers of every sub-brand, most jobs first. Orders only: who makes the samples of a brand is often somebody else. */
export function holdersByLine(q: Quota, holders: Person[]) {
  const names = peopleOf({ bulk: q.bulk, samples: [] }, addMonths(thisMonth(), -2));
  return (lineId: string) => names(lineId).map((n) => loginOf(n, holders)).flatMap((id) => holders.filter((h) => h.id === id));
}
/** Orders that name no merchandiser get the one of their sub-brand. `own`: the merchandiser who enters them. */
export async function withMerchandiser<T extends { merchandiserId?: string; quotaLineId?: string }>(prisma: PrismaService, list: T[], own?: string): Promise<T[]> {
  if (list.every((d) => d.merchandiserId)) return list;
  const of = list.some((d) => !d.merchandiserId && d.quotaLineId) ? holdersByLine(await loadQuota(prisma), await jobHolders(prisma)) : () => [];
  return list.map((d) => (d.merchandiserId ? d : { ...d, merchandiserId: holderFor(d.quotaLineId ? of(d.quotaLineId) : undefined, own) }));
}
