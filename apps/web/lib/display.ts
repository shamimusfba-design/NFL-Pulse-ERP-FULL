import { fmtDate } from './format';
import { buyerName } from './buyer';

export function buyerShortCode(value?: string | null) {
  const raw = buyerName(value).toUpperCase();
  const compact = raw.replace(/\s+/g, '');
  const map: Record<string,string> = {
    ONLY:'ONL', ONL:'ONL', ONLYSONS:'ONS', 'ONLY & SONS':'ONS', ONS:'ONS',
    NAMEIT:'NMT', 'NAME IT':'NMT', NMT:'NMT', OVS:'OVS', UTG:'UTG', 'NEW LOOK':'NL', 'T.M LEWIN':'TML',
  };
  return map[raw] || map[compact] || raw.replace(/[^A-Z0-9]/g,'').slice(0,4) || 'JOB';
}

/** The buyer that some records hold in front of the number: "ONL 48460", "BS-NMT 45590 4th". "New ADV-375" is a name of its own. */
const BUYER_IN_FRONT = /^(?:[A-Z]{2,4}-)?[A-Z]{2,5}\s+(?=\d)/i;

/**
 * The job number alone, "48460 2nd". The buyer stands once on a screen, in its own column or field, never again in the number
 * (owner, 29 December 2026). Where no buyer stands beside the number, use `jobWithBuyer`.
 */
export function displayJobNo(jobNo: string | number | null | undefined) {
  const raw = String(jobNo ?? '').trim();
  return raw.replace(BUYER_IN_FRONT, '').replace(/(\d)(st|nd|rd|th)\b/gi, (_, n, lot) => n + lot.toLowerCase()) || '—';
}
type Buyer = string | null | undefined | { code?: string | null; name?: string | null; buyerCode?: string | null };
const nameOfBuyer = (b: Buyer) => buyerName(typeof b === 'string' ? b : b?.name || b?.code || b?.buyerCode);

/** "ONLY 48460", for a title, a chart or a message that shows no buyer beside the job. */
export const jobWithBuyer = (jobNo: string | number | null | undefined, buyer: Buyer) => `${nameOfBuyer(buyer)} ${displayJobNo(jobNo)}`.trim();

/** What a search box finds a job by: "48460", "ONL 48460" and "ONLY 48460". */
export const jobSearch = (jobNo: string | number | null | undefined, buyer: Buyer) => { if (!jobNo) return ''; const no = displayJobNo(jobNo), name = nameOfBuyer(buyer); return [jobNo, name && `${buyerShortCode(name)} ${no}`, name && `${name} ${no}`].filter(Boolean).join(' '); };

export function compactDate(value: any) {
  if (!value) return '—';
  return Number.isNaN(new Date(value).getTime()) ? String(value).slice(0,10) || '—' : fmtDate(value);
}

export function formatFloorLine(factory?: string | null, floor?: string | null, line?: string | null) {
  const fac = (factory || 'NFL').trim().toUpperCase();
  const flStr = String(floor || '').trim();
  let flNum = '1';
  if (flStr.includes('2') || flStr.includes('02')) flNum = '2';
  else if (flStr.includes('3') || flStr.includes('03')) flNum = '3';

  let lineStr = String(line || '1').trim();
  if (lineStr.startsWith('L-') || lineStr.startsWith('l-')) {
    lineStr = lineStr.slice(2).trim();
  }
  return `${fac}${flNum}- ${lineStr}`;
}
/** A sewing floor in words: NFL Sewing 1. */
export const floorText = (factory: string, floor: string) => `${factory} Sewing ${floor.match(/\d+/)?.[0].replace(/^0+/, '') || floor}`;
