import { BadRequestException } from '@nestjs/common';
import { baseOf, lotName } from './order.rules';

type JobNumberInput = {
  jobType?: 'NEW' | 'REPEAT';
  repeatBaseJobNo?: string;
  repeatLotNo?: string;
};

const BUYER_SHORT_CODE: Record<string, string> = {
  ONLY: 'ONL',
  ONL: 'ONL',
  ONLYSONS: 'ONS',
  'ONLY&SONS': 'ONS',
  'ONLY & SONS': 'ONS',
  ONS: 'ONS',
  NAMEIT: 'NMT',
  'NAME IT': 'NMT',
  NMT: 'NMT',
  OVS: 'OVS',
  UTG: 'UTG',
};

export function buyerShortCode(value?: string | null) {
  const raw = String(value || '').trim().toUpperCase();
  const compact = raw.replace(/\s+/g, '');
  return BUYER_SHORT_CODE[raw] || BUYER_SHORT_CODE[compact] || raw.replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'JOB';
}

function numericBase(value: string) {
  const matches = String(value || '').match(/\d+/g);
  return matches?.length ? matches[matches.length - 1] : '';
}

export async function highestJob(tx: any): Promise<number> {
  const rows: { top: number | null }[] = await tx.$queryRaw`SELECT max((regexp_match("jobNo", '^(?:[A-Z]{2,5} )?([0-9]{4,6})(?: |$)'))[1]::int) AS top FROM "Order"`;
  return Number(rows[0]?.top) || 0;
}

export async function resolveJobNumber(tx: any, factoryId: string, input: JobNumberInput, buyerCode: string) {
  const shortCode = buyerShortCode(buyerCode);
  const jobType = input.jobType || 'NEW';
  if (jobType === 'REPEAT') {
    const typed = String(input.repeatBaseJobNo || '').trim(), base = baseOf(typed) || numericBase(typed);
    let lot = ''; try { lot = lotName(String(input.repeatLotNo || '')); } catch (e: any) { throw new BadRequestException(e.message); }
    if (!base) throw new BadRequestException('Enter the job number that is repeated, e.g. 47502');
    const jobNo = `${shortCode} ${base} ${lot}`;
    // Imported jobs have no buyer code in front ("47502 2nd"), so the number and the lot decide.
    const same = await tx.order.findMany({ where: { jobNo: { endsWith: `${base} ${lot}`, mode: 'insensitive' } }, select: { jobNo: true } });
    const exists = same.find((o: { jobNo: string }) => baseOf(o.jobNo) === base || o.jobNo === jobNo);
    if (exists) throw new BadRequestException(`Job ${exists.jobNo} already exists`);
    return { jobNo, baseJobNo: base, lotNo: lot, buyerShortCode: shortCode, jobType };
  }

  const year = 0; // one global running sequence; never resets by year or buyer
  let seq = await tx.jobSequence.upsert({
    where: { factoryId_year: { factoryId, year } },
    update: { lastValue: { increment: 1 } },
    create: { factoryId, year, lastValue: 1 },
  });
  // The factory has one running number. Jobs that came from Excel do not move the counter, so it starts after the highest of them.
  const top = await highestJob(tx);
  if (seq.lastValue <= top) seq = await tx.jobSequence.update({ where: { factoryId_year: { factoryId, year } }, data: { lastValue: top + 1 } });
  return { jobNo: `${shortCode} ${seq.lastValue}`, baseJobNo: String(seq.lastValue), lotNo: null, buyerShortCode: shortCode, jobType: 'NEW' as const };
}
