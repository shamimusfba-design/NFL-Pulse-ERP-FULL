/**
 * Loads October 2026 of the "Garments Sample Production & Delivery Schedule" (sheets SMS, PPS, Others; report date 09.10.26).
 * Safe to run again: lines that are already there are left alone. Later months come in through Sample Room > Monthly schedule > Import Excel.
 *   npm run prisma:sample-schedule-seed -w @nfl/api
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { scheduleLines } from '../src/samples/schedule.rules';

export async function seedSampleSchedule(prisma: any, file = join(__dirname, 'sample-schedule-2026-10.json')) {
  const { lines, errors } = scheduleLines(JSON.parse(readFileSync(file, 'utf8')));
  if (errors.length) throw new Error(errors.slice(0, 5).join('\n'));
  return (await prisma.sampleScheduleLine.createMany({ data: lines.map((l) => ({ ...l, month: '2026-10' })), skipDuplicates: true })).count;
}

if (require.main === module) {
  const prisma = new PrismaClient();
  seedSampleSchedule(prisma).then((n) => console.log(`Sample schedule: ${n} lines loaded`)).catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
}
