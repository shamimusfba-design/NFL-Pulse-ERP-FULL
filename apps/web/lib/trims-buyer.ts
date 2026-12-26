import { buyerName } from './buyer';

/** One name per buyer, in capitals: "Bestseller (Name it)" becomes NAME IT, and ONLY PLAY belongs to ONLY. */
export function storeBuyer(raw: string): string {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
  const known = buyerName(text);
  if (known !== text) return known.toUpperCase();
  const name = (text.match(/\(([^)]+)\)/)?.[1] ?? text).replace(/[.]/g, ' ').replace(/\s+/g, ' ').trim();
  return (/^SAINS/i.test(name) ? "Sainsbury's" : /^OVS\b/i.test(name) ? 'OVS' : buyerName(name)).toUpperCase();
}

/** ONLY PLAY is counted under ONLY; its own name stays readable in the job's description. */
export function withPlay(rawBuyer: string, description: string): string {
  return /only?\W*play/i.test(rawBuyer) && !/only?\W*play/i.test(description) ? ['ONLY PLAY', description].filter(Boolean).join(' · ') : description;
}

/** The buyer of a rack as short as it is said, for the narrow racks of the TV: "BS-Only & Sons" is ONS. A rack kept for two buyers shows the first. */
export function rackBuyer(raw: string): string {
  const [first, ...more] = raw.split('/').map((part) => { const name = buyerName(part); return name === 'Only & Sons' ? 'ONS' : name; });
  return more.length ? `${first} +${more.length}` : first;
}
