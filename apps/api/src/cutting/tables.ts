import type { PrismaService } from '../prisma.service';
import { listValues } from '../settings/lists';
import { tableOf } from './cutting.rules';

/** The cutting tables of Settings > Lists. A code that is there twice counts once, with the floor that was saved last. */
export async function cuttingTables(prisma: Pick<PrismaService, 'referenceValue'>) {
  const rows = await prisma.referenceValue.findMany({ where: { category: 'CUTTING_TABLE' } });
  return [...new Map(listValues('CUTTING_TABLE', rows).map((v) => { const t = tableOf(v); return [t.code, t] as const; })).values()];
}
