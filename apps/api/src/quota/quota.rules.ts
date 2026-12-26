import { buyerName } from '../buyer-name';

/**
 * Quota of the sub-brands. No figures and no people are written here: the lines come from the factory's quota file or the Quota page.
 * One order belongs to one line. The line is read from the names the reports use ("BS-ONLY- (Express)", "ONL-JRSY Kids", "OVS - Girls-222"),
 * and what the names do not say is learned from the merchandiser's other jobs or picked by hand.
 */
export type Line = { id: string; team: string; leader: string; name: string; buyers: string[]; monthQty: number | null; devQuota: number | null; smsQuota: number | null; otherQuota: number | null; position: number; active: boolean };
export type SampleGroup = 'dev' | 'sms' | 'other';

const BUYERS: [string, RegExp][] = [
  ['Only & Sons', /only\s*(&|and)\s*son|\bons\b/i], ['Name It', /name\s*it\b|\bnmt\b/i], ['ONLY', /\bonly\b|\bonl\b/i], ['OVS', /\bovs\b|\bupiu?m\b/i], ['UTG', /\butg\b/i],
  ['New Look', /new\s*look/i], ["Sainsbury's", /sai?n?s?b[ur]+[yr]/i], ['T.M Lewin', /lewin/i], ['Maurices', /mauric/i], ['Guess', /\bguess\b/i], ['Miss Selfridge', /miss?[\s-]*s[eh]*l?[a-z]*ridge/i], ["Anthony's", /anthony/i], ['Stylent Global', /styll?ent/i],
];
/** Every buyer a text names. A line may serve several: "New Look, Sainsbury's, T.M. Lewin". */
export function buyersIn(text: string): string[] {
  let t = String(text || ''); const out: string[] = [];
  for (const [name, r] of BUYERS) if (r.test(t)) { out.push(name); if (name === 'Only & Sons') t = t.replace(/only\s*(&|and)\s*son\w*/gi, ' '); }
  // Lines of ONLY that the sample room writes without the buyer.
  if (!out.length && /carm[ao]koma|maternity|\bosb\b/i.test(t)) out.push('ONLY');
  return out;
}

/** What makes a line itself: a strong word names it, a weak one only decides between lines that are equal so far. */
const WORDS: [string, number, RegExp][] = [
  ['osb', 3, /\bosb\b/i], ['play', 3, /\bplay\b/i], ['carmakoma', 3, /carm[ao]koma/i], ['maternity', 3, /maternity/i], ['kids', 3, /\bkids?\b/i], ['noos', 3, /\bnoos\b/i], ['vd', 3, /\bvd\b/i], ['license', 3, /licen[sc]e/i], ['d2d', 3, /\bd2d\b/i],
  ['express', 3, /\bexp(ress)?\b|\bcs\b/i], ['junior', 3, /junn?i[eo]r/i], ['baby', 3, /\bbaby\b/i], ['guppy', 3, /guppy/i], ['basic', 3, /\bbasics?\b/i], ['campaign', 3, /\bcamp(aign)?\b/i], ['limited', 3, /\blmtd\b|\blimited\b/i],
  ['evenodd', 3, /even\s*(&|and)\s*odd|\be\s*&\s*o\b/i], ['bonprix', 3, /bonprix/i], ['annafield', 3, /anna\s*field|\baf\b/i], ['zalando', 3, /zalando|\bzign\b/i], ['hummel', 3, /hummel/i],
  ['main', 1, /\bmain\b/i], ['jersey', 1, /jersey|\bjrsy\b/i], ['sweat', 1, /\bsweat\b|\bswt\b/i], ['boy', 1, /\bboys?\b/i], ['girl', 1, /\bgirls?\b/i],
];
export function wordsOf(text: string): Map<string, number> {
  const t = String(text || ''), out = new Map<string, number>(); for (const [tag, weight, r] of WORDS) if (r.test(t)) out.set(tag, weight);
  // "Mini + Kids - Girl" of a children's brand is about the girl, not a line "kids".
  if (/\bmini\b/i.test(t) && (out.has('girl') || out.has('boy'))) out.delete('kids');
  // Department numbers of OVS: 222, 6153. "71" is one too when it stands in such a list.
  const depts = t.match(/\b\d{3,4}\b/g) || []; for (const d of [...depts, ...(depts.length ? t.match(/\b\d{2}\b/g) || [] : [])]) out.set(`#${d}`, 3);
  return out;
}

/** The one line whose words fit best. Two that fit equally well are no answer. */
export function lineByWords(lines: Line[], text: string, buyer?: string): Line | null {
  const named = buyersIn(text), of = buyer ? [buyer] : named.length ? named : [], list = of.length ? lines.filter((l) => l.buyers.some((b) => of.includes(b))) : [];
  if (list.length <= 1) return list[0] || null;
  const words = wordsOf(text), score = list.map((l) => { let s = 0; const own = wordsOf(l.name); for (const [w, n] of words) if (own.has(w)) s += n; return { l, s }; }).sort((x, y) => y.s - x.s);
  return score[0].s > 0 && score[0].s > score[1].s ? score[0].l : null;
}

const key = (v: unknown) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
export type Ask = { job?: string; buyer?: string; texts: (string | null | undefined)[]; merchandiser?: string | null; /** a heading was given: when it names no line, that speaks against guessing */ told?: boolean };
export const jobAlias = (job: string) => `job:${key(job)}`, groupAlias = (buyer: string, merchandiser: string) => `${key(buyer)}|${key(merchandiser)}`, textAlias = (buyer: string, text: string) => `${key(buyer)}=${key(text)}`;
export type How = 'name' | 'job' | 'report' | 'picked' | 'merchandiser' | '';

/** Finds the line of an order or a sample. learn: pools of work whose line the names tell, the surer pool first, so that a merchandiser of one line brings the others along. */
export function lineFinder(all: Line[], aliases: Map<string, string>, learn: Ask[][] = []) {
  const lines = all.filter((l) => l.active), byId = new Map(lines.map((l) => [l.id, l])), byName = new Map(lines.map((l) => [key(l.name), l]));
  const picked = (k: string) => byId.get(aliases.get(k) || '') || null;
  const own = (x: Ask) => { for (const t of x.texts) if (t) { const l = lineByWords(lines, t, x.buyer); if (l) return l; } return null; };
  /** Clear only when nearly all that is known of a merchandiser is of one line, and there is some of it. */
  const learned = new Map<string, string>();
  for (const pool of learn) {
    const seen = new Map<string, Map<string, number>>();
    for (const x of pool) { if (!x.buyer || !x.merchandiser) continue; const id = own(x)?.id || ''; if (!id && !x.told) continue; const k = groupAlias(x.buyer, x.merchandiser), m = seen.get(k) || new Map(); m.set(id, (m.get(id) || 0) + 1); seen.set(k, m); }
    for (const [k, m] of seen) if (!learned.has(k)) { const n = [...m.values()].reduce((a, b) => a + b, 0), [id, most] = [...m].sort((a, b) => b[1] - a[1])[0]; learned.set(k, n >= 3 && most / n >= 0.85 ? id : ''); }
  }
  return (x: Ask): { line: Line | null; how: How } => {
    for (const t of x.texts) { const l = t && byName.get(key(t)); if (l) return { line: l, how: 'name' }; }
    let l = x.job ? picked(jobAlias(x.job)) : null; if (l) return { line: l, how: 'job' };
    l = own(x); if (l) return { line: l, how: 'report' };
    if (x.buyer && x.merchandiser) { l = picked(groupAlias(x.buyer, x.merchandiser)); if (l) return { line: l, how: 'picked' }; }
    for (const t of x.texts) if (x.buyer && t) { l = picked(textAlias(x.buyer, t)); if (l) return { line: l, how: 'picked' }; }
    if (x.buyer && x.merchandiser) { l = byId.get(learned.get(groupAlias(x.buyer, x.merchandiser)) || '') || null; if (l) return { line: l, how: 'merchandiser' }; }
    return { line: null, how: '' };
  };
}
/** Buyer of a sample or a row of Planning's summary: the one its text names, by the one rule of the ERP. */
export const askBuyer = (text: string) => buyersIn(text)[0] || buyerName(text);

/** The quota of a month follows the factory's sales target of that month; without a target the quota of the file stands. */
export function monthQuota(line: { monthQty: number | null }, all: { monthQty: number | null; active: boolean }[], target?: number | null) {
  if (line.monthQty === null) return null; const sum = all.reduce((a, l) => a + (l.active ? l.monthQty || 0 : 0), 0);
  return target && sum ? Math.round((line.monthQty * target) / sum) : line.monthQty;
}

const DEV = ['offer', 'development', 'proto'], SMS = ['sms', 'salesman'];
/** Which quota a sample type counts on: Offer/Development, SMS, or Others (PP, Fit, Photo, BPS, Test …). */
export const sampleGroup = (type: string): SampleGroup => { const t = key(type); return DEV.includes(t) ? 'dev' : SMS.includes(t) ? 'sms' : 'other'; };
export const groupsOf = (types: string[]) => [...new Set(types.map((t) => t.trim()).filter(Boolean).map(sampleGroup))];
/** "PP + Photo" of an order sheet. */
export const typesOf = (text: string) => text.split(/[+,]/).map((t) => t.trim()).filter(Boolean);

export type Limit = { used: number; adding: number; after: number; quota: number | null; left: number | null; over: boolean };
/** null = no limit was set, 0 = nothing is allowed. */
export function limitOf(used: number, quota: number | null | undefined, adding = 0): Limit {
  const q = quota ?? null, after = used + adding; return { used, adding, after, quota: q, left: q === null ? null : q - after, over: q !== null && after > q };
}
export type Level = 'none' | 'free' | 'near' | 'full' | 'over';
/** Colour of a row: over the quota, used up, nearly used up, or room left. */
export const levelOf = (used: number, quota: number | null): Level => (quota === null ? 'none' : used > quota ? 'over' : quota === 0 ? 'none' : used === quota ? 'full' : used >= quota * 0.85 ? 'near' : 'free');
