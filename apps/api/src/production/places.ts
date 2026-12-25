import type { PrismaService } from '../prisma.service';

export const lineKey = (factory?: string | null, line?: string | null) => `${(factory || 'NFL').toUpperCase()}|${String(line || '').replace(/\s+/g, '').toUpperCase()}`;
/** The factory a job is planned in: NFL or NCL. Null while it has no line, floor or factory. */
export const planFactory = (g?: { factoryCode?: string | null; lineCode?: string | null; floorCode?: string | null } | null) => (g?.factoryCode || g?.lineCode || g?.floorCode ? String(g.factoryCode || 'NFL').trim().toUpperCase() : null);
export const group = <T>(rows: T[], key: (r: T) => string) => { const m = new Map<string, T[]>(); for (const r of rows) { const k = key(r), l = m.get(k); if (l) l.push(r); else m.set(k, [r]); } return m; };

/** Sewing lines, and the way from a planned line name to them. "A1A" and "A1B" are the two shifts of line A1. */
export async function sewingPlaces(prisma: Pick<PrismaService, 'line'>) {
  const rows = await prisma.line.findMany({ where: { active: true, floor: { section: { code: { not: 'SEW-TNA' } } } }, select: { id: true, name: true, floor: { select: { name: true, section: { select: { factory: { select: { code: true } } } } } } } });
  const by = new Map<string, { key: string; line: string; floor: string; factory: string; ids: string[] }>();
  for (const r of rows) { const factory = r.floor.section.factory.code, key = lineKey(factory, r.name), l = by.get(key); if (l) l.ids.push(r.id); else by.set(key, { key, line: r.name, floor: r.floor.name, factory, ids: [r.id] }); }
  const byId = new Map([...by.values()].flatMap((l) => l.ids.map((id) => [id, l] as const)));
  const find = (factory?: string, line?: string) => {
    const name = String(line || '').split('+')[0].replace(/[\s/]+/g, '').toUpperCase(); if (!name) return null;
    const one = by.get(lineKey(factory, name)) || by.get(lineKey(factory, name.replace(/[AB]$/, ''))); if (one) return { floor: one.floor, key: one.key as string | null, line: one.line };
    const floors = new Set([...by.values()].filter((l) => l.key.startsWith(lineKey(factory, name))).map((l) => l.floor)); // "K" = lines K1 and K2, on one floor
    return floors.size === 1 ? { floor: [...floors][0], key: null, line: name } : null;
  };
  return { by, byId, find };
}
export type Places = Awaited<ReturnType<typeof sewingPlaces>>;
