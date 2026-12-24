import { buyerName } from '../lib/buyer';

/** Shelves on every rack. A shelf has only a number: any goods may be kept on any shelf. */
export const SHELVES_PER_RACK = 18;

/** Rack number and the buyer it is kept for, from the store's Master Tracking Board of 2026-11-16. */
export const masterRacks: [rackId: string, buyer: string][] = [
  ['RACK-01A', 'MAURICES'],
  ['RACK-01B', 'New Look'],
  ['RACK-02A', 'BS-ONLY'],
  ['RACK-02B', 'Asos / Miss Selfridge'],
  ['RACK-03A', 'BS-ONLY'],
  ['RACK-03B', 'BS-ONLY'],
  ['RACK-04A', 'BS-ONLY'],
  ['RACK-04B', 'BS-ONLY'],
  ['RACK-05A', 'BS-Name It'],
  ['RACK-05B', 'BS-ONLY'],
  ['RACK-06A', 'BS-Name It'],
  ['RACK-06B', 'BS-Name It'],
  ['RACK-07A', 'BS-Name It'],
  ['RACK-07B', 'BS-Name It'],
  ['RACK-08A', 'BS-Only & Sons'],
  ['RACK-08B', 'BS-Only & Sons'],
  ['RACK-09A', 'BS-ONLY'],
  ['RACK-09B', 'BS-Name It'],
  ['RACK-10A', 'BS-ONLY'],
  ['RACK-10B', 'BS-ONLY'],
  ['RACK-11A', 'OVS SPA'],
  ['RACK-11B', 'OVS SPA'],
  ['RACK-12A', 'OVS SPA'],
  ['RACK-12B', 'OVS SPA'],
  ['RACK-13A', 'UTG'],
  ['RACK-13B', 'OVS SPA'],
  ['RACK-14A', 'UTG'],
  ['RACK-14B', 'UTG'],
  ['RACK-15A', 'General'],
  ['RACK-15B', 'Gum Tape'],
  ['RACK-16A', 'General'],
  ['RACK-16B', 'BS-Name It'],
  ['RACK-17A', 'General'],
  ['RACK-17B', 'BS-Name It'],
  ['RACK-18A', 'General'],
  ['RACK-18B', 'OVS SPA'],
  ['RACK-19A', 'General'],
  ['RACK-19B', 'OVS SPA'],
  ['RACK-20A', 'General'],
  ['RACK-20B', 'OVS SPA'],
];

export function getMasterRackBuyerColor(buyer: string): string {
  const b = (buyer || '').toUpperCase();
  if (b.includes('ONLY & SONS') || b.includes('ONS')) return '#F59E0B';
  if (b.includes('ONLY')) return '#3B82F6';
  if (b.includes('OVS')) return '#8B5CF6';
  if (b.includes('NAME IT') || b.includes('NMT')) return '#EC4899';
  if (b.includes('UTG')) return '#10B981';
  if (b.includes('MAURICE')) return '#0EA5E9';
  if (b.includes('NEW LOOK')) return '#F43F5E';
  if (b.includes('ASOS') || b.includes('SELFRIDGE')) return '#14B8A6';
  if (b.includes('GUM TAPE')) return '#D97706';
  return '#64748B';
}

/** A rack may be kept for two buyers: "Asos / Miss Selfridge". */
export function doesBuyerMatchRack(jobBuyer: string, rackBuyer: string): boolean {
  const name = (v: string) => buyerName(v).toUpperCase();
  const buyer = name(jobBuyer || '');
  return buyer !== '' && [rackBuyer, ...rackBuyer.split('/')].some((r) => name(r) === buyer);
}

export function getRackSide(rackId: string): 'A' | 'B' {
  return rackId.toUpperCase().endsWith('B') ? 'B' : 'A';
}

export function getRackZone(rackId: string): string {
  const numMatch = rackId.match(/(\d+)/);
  const num = numMatch ? parseInt(numMatch[1], 10) : 1;
  const side = getRackSide(rackId);
  if (rackId === 'RACK-15B') return `Side B · Gum Tape Bay`;
  if (side === 'A' && num >= 15) return `Side A · General & Utility`;
  return `Side ${side} · Row ${String(num).padStart(2, '0')}`;
}
