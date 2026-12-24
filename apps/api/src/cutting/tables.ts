import type { PrismaService } from '../prisma.service';
import { DEFAULT_TABLES, tableOf } from './cutting.rules';

/** The cutting tables: the CUTTING_TABLE list in Masters, or the standard ones while that list is empty. */
export async function cuttingTables(prisma: Pick<PrismaService, 'referenceValue'>) {
  const rows = await prisma.referenceValue.findMany({ where: { category: 'CUTTING_TABLE', active: true }, orderBy: { value: 'asc' } });
  return rows.length ? rows.map((r) => tableOf(r.value)) : DEFAULT_TABLES;
}
