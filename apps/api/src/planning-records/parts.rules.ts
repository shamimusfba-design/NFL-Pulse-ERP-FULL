// The same file is apps/api/src/planning-records/parts.rules.ts and apps/web/lib/garment-parts.ts; a test compares them.
/** Parts of a garment, and the print and embroidery on them. The words are those of the factory's T&A reports, written out. */
export type PartKind = 'PRINT' | 'EMB';
/** One print or embroidery on one part. No colours = every colour of the job. */
export type PartRow = { kind: PartKind; part: string; type: string; /** number of colours in the artwork */ clr: number | null; colors: string[]; note: string; /** pieces with it, when not every piece of its colours */ pcs?: number | null };
/** Processes that Planning chooses for a job. Singeing has no line on the T&A paper. */
export const PROCESSES: [key: string, name: string][] = [['YD', 'Yarn dyeing'], ['AOP', 'AOP'], ['BRUSH', 'Brush'], ['PEACH', 'Peach finish'], ['SINGEING', 'Singeing'], ['STONE', 'Stone attach'], ['WASH', 'Garment wash']];

const SLEEVES = ['Both sleeves', 'One sleeve'], LEGS = ['Thigh', 'One leg', 'Both legs', 'Leg panel'];
const TOP = ['Chest', 'Front', 'Back', 'Neck', ...SLEEVES, 'Pocket', 'Bottom'], TANK = ['Chest', 'Front', 'Back', 'Neck', 'Bottom'], PANT = ['Waist', ...LEGS, 'Front', 'Back', 'Pocket', 'Bottom'];
/** Item type → the parts where it usually has print or embroidery, the usual one first. */
export const ITEM_PARTS: Record<string, string[]> = {
  'T-shirt': TOP, 'Tank top': TANK, Polo: TOP, Shirt: TOP, 'Sweat shirt': TOP, Hoody: ['Chest', 'Front', 'Back', 'Hood', ...SLEEVES, 'Neck', 'Pocket', 'Bottom'], Cardigan: TOP, Jacket: ['Chest', 'Front', 'Back', 'Hood', ...SLEEVES, 'Neck', 'Pocket'], Blazer: TOP, Vest: TANK, Body: ['Neck', 'Chest', 'Front', 'Back', ...SLEEVES],
  Dress: ['Neck', 'Chest', 'Front', 'Back', ...SLEEVES, 'Pocket', 'Bottom'], Romper: ['Neck', 'Chest', 'Front', 'Back', ...SLEEVES, ...LEGS], Overall: ['Neck', 'Chest', 'Front', 'Back', ...LEGS, 'Pocket'],
  Pant: PANT, Trouser: PANT, Legging: ['Waist', ...LEGS, 'Back', 'Bottom'], Shorts: PANT, Plazo: PANT, Skirt: ['Waist', 'Front', 'Back', 'Pocket', 'Bottom'],
  'Top & bottom': [...TOP, 'Waist', ...LEGS], Suit: ['Neck', 'Chest', 'Front', 'Back', ...SLEEVES, 'Waist', ...LEGS], Hat: ['Front', 'Back', 'Panel'], Headband: ['Front', 'Panel'],
};
export const ITEMS = Object.keys(ITEM_PARTS);
export const PARTS = [...new Set([...Object.values(ITEM_PARTS).flat(), 'Panel', 'Patch', 'All over'])];
export const TYPES: Record<PartKind, string[]> = {
  PRINT: ['Rubber', 'Pigment', 'High density', 'Puff', 'Foil', 'Glitter', 'Flock', 'Gel', 'Metallic', 'Photo', 'Label', 'Logo', 'Stone', 'Stud', 'Heat press', 'Sublimation', 'Digital', 'DTF', 'Discharge', 'Reactive', 'Water base', 'Plastisol', 'Silicone', 'Crack', 'Burnout', 'Emboss', 'Suede', 'Reflective', 'Glow in the dark', 'Other'],
  EMB: ['Flat', 'All over flat', 'Sequin', 'Patch attach', 'Applique', 'Hand sewing', 'Hand sewn beads', 'Pearl', 'Terry', 'Chenille', '3D puff', 'Heavy', 'Lurex', 'Tapping', 'Cord', 'Chain stitch', 'Cross stitch', 'Crochet', 'Eyelet', 'Cut out', 'Laser cut', 'Other'],
};

const ITEM_WORDS: [RegExp, string][] = [
  [/top.{0,6}(btm|bottom)|\bset\b/, 'Top & bottom'], [/\bsuit/, 'Suit'], [/\bhood(y|ie)/, 'Hoody'], [/sw(ea)?t ?shirt/, 'Sweat shirt'], [/cardigan/, 'Cardigan'], [/jacket/, 'Jacket'], [/blazer/, 'Blazer'], [/polo/, 'Polo'], [/tank/, 'Tank top'], [/romper/, 'Romper'], [/overall/, 'Overall'], [/dress/, 'Dress'], [/bod(y|ie)/, 'Body'],
  [/legg?ing/, 'Legging'], [/trouser|jogger/, 'Trouser'], [/\bshorts?\b(?! sl)/, 'Shorts'], [/pla[zs]+o/, 'Plazo'], [/\bpants?\b/, 'Pant'], [/skirt/, 'Skirt'], [/vest/, 'Vest'], [/\bts\b|t-? ?shirt|\btee\b|\btop\b/, 'T-shirt'], [/shirt/, 'Shirt'], [/head ?band/, 'Headband'], [/\bhat\b|\bcap\b/, 'Hat'],
];
/** The item type that Planning wrote (TS, Swt Shirt, Top & BTM ...), else the one its description tells; empty when neither says it. */
export function itemOf(item?: string | null, desc?: string | null): string {
  for (const text of [item, desc]) { const t = String(text || '').toLowerCase(); const hit = ITEMS.find((x) => x.toLowerCase() === t.trim()) || ITEM_WORDS.find(([re]) => re.test(t))?.[1]; if (hit) return hit; }
  return '';
}

const PART_WORDS: [RegExp, string][] = [
  [/both sl(ee)?ve?s?\b/, 'Both sleeves'], [/(one|1|left|right) sl(ee)?ve?\b/, 'One sleeve'], [/\bsl(ee)?ve?s?\b/, 'Both sleeves'], [/both legs?\b/, 'Both legs'], [/leg panel/, 'Leg panel'], [/(one |at |1 |left |right )*\bleg\b/, 'One leg'], [/\bthi(gh)?\b/, 'Thigh'], [/\bchest\b/, 'Chest'], [/\b(fr|frt|frnt|front)\b/, 'Front'], [/\b(bk|back)\b/, 'Back'], [/\b(nk|neck|nkline)\b/, 'Neck'], [/\bwaist\b/, 'Waist'], [/\b(pkt|pocket)\b/, 'Pocket'], [/\bhood\b/, 'Hood'], [/\b(btm|bottom)\b/, 'Bottom'], [/\bpanel\b/, 'Panel'], [/\baoe\b/, 'All over'],
];
const TYPE_WORDS: [RegExp, PartKind, string][] = [
  [/flat all ?over( emb)?|all ?over( \d+ ?clr)? flat( emb)?/, 'EMB', 'All over flat'], [/hand (sewn|sewing|sew) (beads?|pearls?)( patch)?|beads?/, 'EMB', 'Hand sewn beads'], [/hand (sewn|sewing|sew|emb)( emb)?/, 'EMB', 'Hand sewing'], [/3 ?d( puff)? emb/, 'EMB', '3D puff'], [/chenille?( emb)?/, 'EMB', 'Chenille'], [/cord(ing)? emb/, 'EMB', 'Cord'], [/cross sti?ch/, 'EMB', 'Cross stitch'], [/eyelets?( emb)?/, 'EMB', 'Eyelet'], [/seq(uin|uins)?\b( emb)?/, 'EMB', 'Sequin'], [/terry( emb)?/, 'EMB', 'Terry'], [/appl(ique|c|iq)\b( emb)?( patch)?/, 'EMB', 'Applique'], [/(emb )?patch( emb)?/, 'EMB', 'Patch attach'], [/lurex( \w+)?( emb)?/, 'EMB', 'Lurex'], [/heavy( emb)?/, 'EMB', 'Heavy'], [/tapp?ing( emb)?/, 'EMB', 'Tapping'], [/crochet/, 'EMB', 'Crochet'], [/ch(ai|ia)n sti?ch/, 'EMB', 'Chain stitch'], [/cut ?out( emb)?/, 'EMB', 'Cut out'], [/pearls?/, 'EMB', 'Pearl'], [/flat( \w+)? emb|flat\b/, 'EMB', 'Flat'],
  [/label( print)?/, 'PRINT', 'Label'], [/(cmyk )?photo(graphic)?( print)?|cmyk/, 'PRINT', 'Photo'], [/puff/, 'PRINT', 'Puff'], [/\bhd\b|high density/, 'PRINT', 'High density'], [/gltr|glitte?r/, 'PRINT', 'Glitter'], [/foil|foyl/, 'PRINT', 'Foil'], [/flock/, 'PRINT', 'Flock'], [/\bgel\b/, 'PRINT', 'Gel'], [/metall?ic/, 'PRINT', 'Metallic'], [/sublim\w*/, 'PRINT', 'Sublimation'], [/digital/, 'PRINT', 'Digital'], [/(?<!\bno )(stones?\b|rhinestone)/, 'PRINT', 'Stone'], [/\bhp\b|heat ?(press|seal)/, 'PRINT', 'Heat press'], [/\brub(ber)?\b/, 'PRINT', 'Rubber'], [/\b(pig|pigme?nt|pgmnt)\b/, 'PRINT', 'Pigment'], [/discharge/, 'PRINT', 'Discharge'], [/plastisol/, 'PRINT', 'Plastisol'], [/silicone?/, 'PRINT', 'Silicone'], [/crack/, 'PRINT', 'Crack'], [/\bdtf\b/, 'PRINT', 'DTF'], [/reflective/, 'PRINT', 'Reflective'], [/logo/, 'PRINT', 'Logo'],
];
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Two words for one place: the chest is on the front. */
const near = (part: string) => (part === 'Chest' ? 'Front' : /sleeve/.test(part) ? 'Sleeve' : /leg/i.test(part) ? 'Leg' : part);
const same = (a: PartRow, b: PartRow) => a.kind === b.kind && a.part === b.part && a.type === b.type && a.clr === b.clr && a.note === b.note;

/** The parts in a position of the T&A report: "Fr,Bk,Nk & Slv". */
export function partsOf(position?: string | null): string[] {
  return [...new Set(String(position || '').toLowerCase().split(/[,&+/]/).flatMap((x) => PART_WORDS.find(([re]) => re.test(x))?.[1] || []))];
}

/**
 * Reads the words Planning typed: "black-2634 pcs frt 2 clr rub 1 clr gltr both slve 1 clr rub,, white-700 pcs no print".
 * Only a proposal: Planning sees it beside its own text and saves it. What is not clear stays empty and has to be chosen.
 */
export function readParts(text: string, positions: Record<PartKind, string[]>, colours: string[]): PartRow[] {
  const rows: PartRow[] = [], t = String(text || '').toLowerCase().replace(/pc?s?\b\.?/g, (m) => (m.startsWith('pc') ? 'pcs' : m)); let waiting: string[] = [];
  // Without a part in the text it is the one place of the report that is not the neck: the neck has the label.
  const usual = (kind: PartKind) => { const l = positions[kind].filter((p) => p !== 'Neck'); return l.length === 1 ? l : !l.length && positions[kind].length ? positions[kind] : ['']; };
  const colourOf = (name: string) => { const p = plain(name); return p.length > 2 ? colours.filter((c) => plain(c).startsWith(p) || p.startsWith(plain(c))) : []; };
  const add = (r: PartRow) => { const old = rows.find((x) => same(x, r)); if (!old) rows.push(r); else if (!r.colors.length || !old.colors.length) old.colors = []; else old.colors = [...new Set([...old.colors, ...r.colors])]; };
  for (const segment of t.split(/,+|\.\.+|;/)) {
    const head = segment.match(/^\s*(.*?)\s*-?\s*\d+\s*pcs/), name = head?.[1] || '', body = head ? segment.slice(head[0].length) : segment, every = /\ball (combo|clr|colou?r)/.test(body), both = /\bboth (combo|clr|colou?r)/.test(body);
    if (name) waiting.push(name);
    const found: { at: number; part?: string; kind?: PartKind; type?: string; clr?: number }[] = []; let left = body.replace(/(both|all) combo/g, (m) => ' '.repeat(m.length));
    // Longer words are taken out first, so that "flat emb" is not read twice.
    for (const [re, kind, type] of TYPE_WORDS) for (let m = left.match(re); m; m = left.match(re)) { const at = m.index!, clr = left.slice(0, at).match(/(\d+)(?:-\d+)? ?clr\s+(?:(?!and\b|w\b|nk\b|fr|bk\b|back\b|at\b|label)[a-z]+\s+)?$/)?.[1]; found.push({ at, kind, type, clr: clr ? Number(clr) : undefined }); left = left.slice(0, at) + '#'.repeat(m[0].length) + left.slice(at + m[0].length); }
    for (const [re, part] of PART_WORDS) for (let m = left.match(re); m; m = left.match(re)) { found.push({ at: m.index!, part }); left = left.slice(0, m.index!) + '#'.repeat(m[0].length) + left.slice(m.index! + m[0].length); }
    if (!found.some((f) => f.type)) { if (/no (print|prnt|emb)/.test(body)) waiting = []; continue; }
    const names = waiting; waiting = [];
    const matched = names.flatMap(colourOf), whole = every || !names.length || (both && names.length >= colours.length) || new Set(matched).size === colours.length, colors = whole ? [] : [...new Set(matched)], unknown = names.filter((n) => !colourOf(n).length), note = whole || colors.length || !unknown.length || colours.length < 2 ? '' : unknown.join(', ');
    const combo = body.match(/(\d+) combo/)?.[1]; let part: string[] = [], fresh = true;
    for (const f of found.sort((a, b) => a.at - b.at)) {
      if (f.part) { part = fresh ? [...part, f.part] : [f.part]; fresh = true; continue; }
      fresh = false;
      const at = part.length ? part : f.type === 'Label' && positions.PRINT.includes('Neck') ? ['Neck'] : usual(f.kind!);
      for (const p of at) add({ kind: f.kind!, part: p, type: p === 'All over' && f.type === 'All over flat' ? 'Flat' : f.type!, clr: f.clr || null, colors, note: [note, combo && f.type === 'Label' ? `${combo} combo` : ''].filter(Boolean).join(', ') });
    }
  }
  // A position that the text says nothing about still needs its row. At the neck that is the label.
  for (const kind of ['PRINT', 'EMB'] as PartKind[]) for (const part of positions[kind]) if (!rows.some((r) => r.kind === kind && (part === 'All over' || near(r.part) === near(part)))) rows.push({ kind, part, type: kind === 'PRINT' && part === 'Neck' ? 'Label' : '', clr: null, colors: [], note: '' });
  return rows;
}

export const positionText = (rows: PartRow[], kind: PartKind) => [...new Set(rows.filter((r) => r.kind === kind).map((r) => r.part))].join(', ');
/** One line for the lists and prints: "Black: Front 2 clr Rub, 1 clr Glitter print; Chest 1 clr Flat emb". */
export function describe(rows: PartRow[], kind?: PartKind): string {
  const groups = new Map<string, PartRow[]>();
  for (const r of rows) if (!kind || r.kind === kind) { const k = `${r.colors.join(', ')}|${r.kind}|${r.part}`; groups.set(k, [...(groups.get(k) || []), r]); }
  return [...groups.values()].map((l) => `${l[0].colors.length ? `${l[0].colors.join(', ')}: ` : ''}${l[0].part} ${l.map((r) => [r.pcs && `${r.pcs} pcs`, r.clr && `${r.clr} clr`, r.type, r.note && `(${r.note})`].filter(Boolean).join(' ')).join(', ')} ${l[0].kind === 'PRINT' ? 'print' : 'emb'}`).join('; ');
}
export type Garment = { item: string; rows: PartRow[]; by?: string; at?: string };
/** What Planning saved for a job (style.sourceMetadata.garment); null before that. */
export const garmentOf = (meta: any): Garment | null => (Array.isArray(meta?.garment?.rows) ? meta.garment : null);
/** The word that the order, cutting, printing and embroidery read. */
export const typeOf = (rows: PartRow[]) => [rows.some((r) => r.kind === 'PRINT') && 'Print', rows.some((r) => r.kind === 'EMB') && 'Embroidery'].filter(Boolean).join(' + ') || 'None';
const marked = (type: string | null | undefined, kind: PartKind) => (kind === 'PRINT' ? /print/i : /emb/i).test(type || '');
/** Merchandising only marks that a job has print or embroidery. What the mark says and no row holds yet is an empty row, for Planning to choose. */
export const withMarked = (rows: PartRow[], type?: string | null): PartRow[] => [...rows, ...(['PRINT', 'EMB'] as PartKind[]).filter((kind) => marked(type, kind) && !rows.some((r) => r.kind === kind)).map((kind) => ({ kind, part: '', type: '', clr: null, colors: [], note: '' }))];
export type PartState = 'DUE' | 'CHECK' | 'DONE' | 'NONE' | 'OPEN';
/** DUE: marked, and a part or type is still missing. CHECK: a full proposal from the T&A report. OPEN: nobody has said yet whether there is any. */
export function partState(job?: { saved: boolean; type: string | null; rows: PartRow[] }): PartState {
  if (!job) return 'OPEN';
  if (job.saved) return job.rows.length ? 'DONE' : 'NONE';
  if (job.type === 'None') return 'NONE';
  if (job.rows.some((r) => !r.part || !r.type)) return 'DUE';
  return job.rows.length ? 'CHECK' : 'OPEN';
}
