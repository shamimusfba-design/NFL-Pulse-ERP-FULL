/**
 * One name for each buyer, whatever the sheet calls it. ONLY PLAY belongs to ONLY.
 * The server has the same list (BUYER_ALIASES in apps/api/src/master-cleaner.ts): change both together.
 */
const NAMES: [name: string, spellings: string[]][] = [
  ['ONLY', ['only', 'onl', 'onlyplay', 'onlyswt', 'onlonly']],
  ['Only & Sons', ['onlysons', 'onlyandsons', 'ons']],
  ['Name It', ['nameit', 'nmt']],
  ['OVS', ['ovs', 'ovsspa']],
  ['UTG', ['utg', 'utgaf', 'utgevenodd', 'utgbonprix', 'unitedtextileutg']],
  ['New Look', ['newlook']],
  ['T.M Lewin', ['tmlewin']],
  ['Maurices', ['maurices', 'maurice']],
  ['Miss Selfridge', ['missselfridge', 'misselfridge', 'missshelfridge']],
  ["Sainsbury's", ['sainsburys', 'sainsburrys', 'sainsburry', 'saisburry', 'sainsburrus']],
  ["Anthony's", ['anthonys']],
  ['Guess', ['guess']],
];
const BY = new Map(NAMES.flatMap(([name, list]) => list.map((s) => [s, name] as const)));
const letters = (v: string) => v.toLowerCase().replace(/[^a-z]/g, '');

/** "BS-ONL-Main", "BS(Only)", "Bestseller (Only)" and "ONLY PLAY" are all "ONLY". A name that is not in the list stays as it is. */
export function buyerName(raw: string | null | undefined): string {
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ');
  const k = letters(text), bare = letters(text.replace(/^(bs|gbx|gt|fze|bestseller|besrseller)(?=[\s(-])/i, '').replace(/-\s*(main|sub)$/i, ''));
  return BY.get(k) || BY.get(bare) || text;
}
