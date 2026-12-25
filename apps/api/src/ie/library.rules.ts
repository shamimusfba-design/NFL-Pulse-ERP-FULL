/** Item and sub item of a garment, read from the words that IE and the buyers write: "LS Sweat Shirt W Cuff & Btm Rib Crew Nk". Both can be changed on the bulletin. */
const BOTTOMS = String.raw`(?:shorts|short pant|\w*pants?|trousers?|leggings?|skirt|plazoo?|jogg?ers?)\b`;
const SET = new RegExp(String.raw`top *(?:and|&|\+) *(?:bottom|btm)|\bset\b(?! ?(?:in|slv|sleeve))|\btwo ?piece|\b(?:ts|tee|t ?-? ?shirt|top|vest|hood[yi]e?|swt shirt|sweat ?shirt|body)\b(?!.*\b(?:dress|sun ?suit)\b).*(?:\band\b|&|\+) *(?:\w+ ){0,3}${BOTTOMS}`);
const SHIRT = /(?<!t[ -]{0,3})(?<!tee )(?<!swt )(?<!sweat )(?<!sweat)(?<!polo )(?<!long t )\bshirts?\b(?! *\(?.*t[ -]*shirt)/;
const ITEMS: [string, RegExp][] = [
  ['Hat / Bib', /head ?band|\bhat\b(?!.*body)|\bbib\b(?! *(nk|neck))|\bcap$/], ['Night suit', /night ?(suit|wear|dress|set)|pyjama|pajama|sleep ?(suit|wear)/], ['Set', SET],
  ['Sunsuit / Romper', /sun ?suit|romper|overall|dungaree|jump ?suit|play ?suit|strap suit/], ['Bodysuit', /body ?suit|\b(ls|ss|sl|cap|capsl) body\b|\bbody (box|bk|w|with)\b|^body\b/],
  ['Dress', /dress|maxi/], ['Skirt', /skirt|skort/], ['Shorts', /shorts|short[ -]pant|(swt|sweat) short\b/], ['Pant', /pants?\b(?! *(slv|sleeve))|trouser|jogg?er|\bjog\b|plaz(o|oo|u)\b(?! *(slv|sleeve))|\btights\b/], ['Legging', /legg?g?ing/],
  ['Cardigan', /cardigan|\bcard\b/], ['Hoodie / Jacket', /hood|jacket/], ['Shirt', /\bshirt item\b/], ['Sweatshirt', /(sweat|swt) ?-?(shirt|ts\b)|\bsweat (unb|crew|bru|top)|crew ?nk swt|\b(sweat|swt)\b/], ['Polo', /\bpolo\b|henley/],
  ['Tank top', /tank|\bvest\b|cami\b|camisole|singlet|halter|strap top|spaghetti/], ['Shirt', SHIRT], ['T-shirt', /t ?-* ?shirts?\b|tee\b|ttee|\btops?\b|\bts\b/], ['Tank top', /shou?lde?r strap|shldr strap/], ['T-shirt', /\b(o|r|v|crew|boat|high)[ -]*(nk|neck)\b/],
];
export const ITEM_NAMES = ['T-shirt', 'Polo', 'Tank top', 'Shirt', 'Sweatshirt', 'Hoodie / Jacket', 'Cardigan', 'Pant', 'Shorts', 'Legging', 'Skirt', 'Dress', 'Bodysuit', 'Sunsuit / Romper', 'Night suit', 'Set', 'Hat / Bib', 'Other'];
const plain = (v: unknown) => String(v ?? '').toLowerCase().replace(/[_()]+/g, ' ').replace(/\s+/g, ' ').trim();
const SLEEVED = ['T-shirt', 'Sweatshirt', 'Polo', 'Bodysuit', 'Dress', 'Shirt', 'Hoodie / Jacket', 'Cardigan', 'Night suit'];
export function classify(...words: unknown[]): { itemGroup: string; subItem: string } {
  const t = plain(words.filter(Boolean).join(' ')); if (!t) return { itemGroup: '', subItem: '' };
  const has = (re: RegExp) => re.test(t), itemGroup = has(/legg?g?ing/) && !has(/short|\bset\b/) ? 'Legging' : ITEMS.find(([, re]) => re.test(t))?.[0] || 'Other', is = (...l: string[]) => l.includes(itemGroup), out: string[] = [], more: string[] = [];
  const none = /with ?out (\w+ ){0,2}(pocket|pkt)/, pocket = !has(none) && has(/pocket|poket|\bpkts?\b|\bpockt\b/), zip = /\bzip/;
  if (SLEEVED.includes(itemGroup)) {
    // Long and short sleeve come first: they are different bulletins of every item.
    const sleeve = has(/with ?out sleeve|sleeve ?less|\bsl\b/) ? 'Sleeveless' : has(/cap ?slv|\bcapsl\b|cap sleeve/) ? 'Cap sleeve' : has(/\bls\b|long (sleeve|slv)/) ? 'LS' : has(/\bss\b|short (sleeve|slv)|roll slv|\bbat (tee|top)/) ? 'SS' : '';
    if (is('Dress') && has(/tank|strap/)) out.push(has(/tank/) ? 'Tank' : 'Strap'); else if (sleeve) out.push(sleeve);
  }
  if (is('T-shirt', 'Sweatshirt', 'Tank top', 'Bodysuit')) {
    const neck = has(/placket|henley/) ? 'placket' : has(/\bv[ -]*(nk|neck)/) ? 'V-neck' : has(/boat ?-?(nk|neck)/) ? 'boat neck' : has(/high ?(nk|neck)|roll nk|turtle|mock/) ? 'high neck' : has(/halter/) ? 'halter neck' : has(/\bfl nk\b|fl neck|fl lock/) ? 'FL neck' : has(/roll (slv|sleeve)/) ? 'roll sleeve' : has(/\bbat (tee|top|slv|sleeve)\b/) && !is('Tank top') ? 'bat sleeve' : has(zip) ? 'zipper' : is('Tank top') ? (has(/strap|cami|spaghetti/) ? 'strap' : 'basic') : 'O-neck';
    // Most T-shirts are SS O-neck; how the neck rib is closed makes the difference in the processes.
    const close = !is('T-shirt') || neck !== 'O-neck' ? '' : has(/(?<!without (nk )?)(?<!without nk rib )stitch open/) ? 'stitch open' : has(/rib tuck/) ? 'rib tuck' : has(/rib servi/) ? 'rib servicing' : has(/blind stitch/) ? 'blind stitch' : '';
    out.push(neck); if (close) more.push(close); if (pocket) more.push('pocket');
  }
  if (is('Polo')) { if (has(/band collar|shell? fab|self fab/)) out.push('self fabric collar'); else if (has(/collar|rib polo/)) out.push('rib collar'); if (has(/double placket|dbl placket/)) more.push('double placket'); if (pocket) more.push('pocket'); }
  if (is('Shirt')) { if (pocket) more.push('pocket'); }
  if (is('Hoodie / Jacket')) out.push(has(zip) ? 'zipper' : !has(/hood/) ? 'jacket' : 'pullover');
  if (is('Cardigan')) out.push(has(zip) ? 'zipper' : has(/btn|button|placket/) ? 'button' : 'open');
  if (is('Dress')) { const kind = has(/smo[c]?k/) ? 'smock' : has(/nursing/) ? 'nursing' : has(/peplum|poplum/) ? 'peplum' : has(/frill|ruffle/) ? 'frill' : has(/waist (\w+ ){0,2}elastic|elastic (at )?waist/) ? 'waist elastic' : has(/collar|polo|shirt dress/) ? 'collar' : has(/maxi/) ? 'maxi' : has(/(swt|sweat|hood)/) ? 'sweat' : 'basic'; out.push(kind); }
  if (is('Shorts', 'Pant', 'Skirt')) {
    if (is('Pant') && has(/3 ?\/ ?4|3 by 4|3 quar?ter|capri/)) out.push('3/4');
    if (is('Pant') && has(/plaz(o|oo|u)\b|wide leg/)) out.push('wide leg'); if (is('Pant') && has(/\bcuff\b|jogg?er/)) out.push('with cuff');
    more.push(has(none) || !pocket ? 'without pocket' : has(/cargo|mobile pocket/) ? 'cargo pocket' : has(/zipp?e?r? pocket|(pocket|pkt) (w |with )?zip/) ? 'zipper pocket' : 'with pocket');
  }
  if (is('Legging')) out.push(has(/matern/) ? 'maternity' : has(/high (waist|hw)|\bhw\b/) ? 'high waist' : has(/mini/) ? 'mini' : has(/we?a?ist ?(belt|band)/) ? 'waist belt' : 'basic', ...(has(/3 ?\/ ?4|3 by 4|3 quar?ter|capri/) ? ['3/4'] : []));
  if (is('Sunsuit / Romper')) out.push(has(/sun ?suit/) ? 'sunsuit' : has(/romper/) ? 'romper' : has(/overall|dungaree/) ? 'overall' : 'playsuit');
  if (is('Hat / Bib')) out.push(has(/head ?band/) ? 'headband' : has(/bib/) ? 'bib' : 'hat');
  if (is('Set')) { const low = has(/shorts|short pant/) ? 'shorts' : has(/skirt/) ? 'skirt' : has(/legging/) ? 'legging' : has(/pants?\b|trouser|jogg?er|plaz/) ? 'pant' : '', up = has(/\bls\b/) ? 'LS top' : has(/\bss\b/) ? 'SS top' : has(/tank|\bsl\b|strap|vest/) ? 'sleeveless top' : 'top'; out.push(low ? `${up} and ${low}` : 'Top and bottom'); }
  const s = [out.join(' '), ...more].filter(Boolean).join(', '); return { itemGroup, subItem: s.charAt(0).toUpperCase() + s.slice(1) };
}
/** "Job & Style # 49001 & 1234567 ONLNAME SS TEE - 7.48.xls" without the numbers in front and the kind of file. A model bulletin has no job: "Style # & 1234567 ONLNAME". */
export const titleOf = (file: string) => file.replace(/\.(xlsx?|xlsm)$/i, '').replace(/^.*#\s*(?:[\w./+-]+(?:\s*\+\s*\w+)*)?\s*&\s*[\w./-]+(?:\s*\+\s*[\w-]+)*\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 200);
