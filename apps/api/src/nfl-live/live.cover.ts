import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../prisma.service';
import type { Tx } from '../merch/merch.common';
import { LIVE_KINDS, LIVE_NAME, LiveKind } from './live.rules';

/** Rows that came from NFL Live carry this instead of a user, and an id that starts with "live:". */
export const LIVE_USER = 'nfl-live', isLive = (id: string) => id.startsWith('live:');
/** Kinds that come from NFL Live now, with the first day. These are not typed in the ERP a second time. */
export async function liveSince(db: Tx | PrismaService): Promise<Partial<Record<LiveKind, string>>> {
  const f = await db.liveFeed.findUnique({ where: { id: 'NFL' }, select: { sections: true, off: true } }), off = new Set((f?.off as string[]) || []);
  return Object.fromEntries(Object.entries((f?.sections as Record<string, string>) || {}).filter(([k]) => (LIVE_KINDS as readonly string[]).includes(k) && !off.has(k)));
}
/** Refuses a second entry of what the floor already enters in NFL Live. */
export async function onlyOnce(db: Tx | PrismaService, kinds: { kind: LiveKind; date: string }[]) {
  if (!kinds.length) return; const since = await liveSince(db), hit = kinds.find((k) => since[k.kind] && k.date.slice(0, 10) >= since[k.kind]!);
  if (hit) throw new BadRequestException(`${LIVE_NAME[hit.kind]} comes from NFL Live. Enter it there, it is here a few minutes later`);
}
export function notLive(id: string) { if (isLive(id)) throw new BadRequestException('This entry came from NFL Live. Correct it there, the ERP follows'); }
