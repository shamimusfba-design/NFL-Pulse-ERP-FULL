/**
 * One name for each buyer, whatever the sheet calls it. ONLY PLAY and the other ONLY lines belong to ONLY.
 * apps/web/lib/buyer.ts and apps/api/src/buyer-name.ts are the same file; a test fails when they differ.
 */
const NAMES: [name: string, spellings: string[]][] = [
  ['ONLY', ['only', 'onl', 'onlyplay', 'onlyswt', 'onlysw', 'onlonly']],
  ['Only & Sons', ['onlysons', 'onlyandsons', 'ons']],
  ['Name It', ['nameit', 'nmt']],
  ['OVS', ['ovs', 'ovsspa']],
  ['UTG', ['utg', 'utgaf', 'utgevenodd', 'utgbonprix', 'unitedtextileutg']],
  ['New Look', ['newlook', 'nlook']],
  ['T.M Lewin', ['tmlewin']],
  ['Maurices', ['maurices', 'maurice']],
  ['Miss Selfridge', ['missselfridge', 'misselfridge', 'missshelfridge', 'misserfridge', 'assosmissselfridge']],
  ["Sainsbury's", ['sainsburys', 'sainsburrys', 'sainsburry', 'saisburry', 'sainsburrus']],
  ["Anthony's", ['anthonys']],
  ['Guess', ['guess']],
];
const BY = new Map(NAMES.flatMap(([name, list]) => list.map((s) => [s, name] as const)));
const LINE: Record<string, string> = { onl: 'ONLY', ons: 'Only & Sons', nmt: 'Name It' };
const letters = (v: string) => v.toLowerCase().replace(/[^a-z]/g, '');

/** "BS-ONL-Main", "BS(Only)", "ONL-JRSY Kids" and "ONLY PLAY" are all "ONLY". A name that is not in the list stays as it is. */
export function buyerName(raw: string | null | undefined): string {
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ');
  const bare = text.replace(/^-+/, '').replace(/^(bs|gbx|gt|fze|bestseller|besrseller)(?=[\s(-])\s*(trading\b)?[\s(-]*/i, '').replace(/-\s*(main|sub)$/i, '');
  const line = bare.match(/^(onl|ons|nmt)\s*-/i);
  return BY.get(letters(text)) || BY.get(letters(bare)) || (line ? LINE[line[1].toLowerCase()] : '') || text;
}
