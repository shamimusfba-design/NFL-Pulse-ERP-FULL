/** Item and sub item of a garment, read from the words that IE writes: "LS Sweat Shirt W Cuff & Btm Rib Crew Nk". Both can be changed on the bulletin. */
const ITEMS: [string, RegExp][] = [
  ['Set', /top (and|&|\+) bottom|\bset\b(?! ?(in|slv|sleeve))|\btwo ?piece|\b2 ?pcs? set/],
  ['Sunsuit / Romper', /sun ?suit|romper|overall|dungaree|jump ?suit/], ['Bodysuit', /body ?suit|\b(ls|ss|sl|cap|capsl) body\b|\bbody (box|bk|w|with)\b|^body\b/], ['Dress', /dress|maxi/], ['Skirt', /skirt|skort/],
  ['Legging', /legg?g?ing/], ['Shorts', /shorts|short pant|short-pant/], ['Pant', /\bpants?\b|trouser|jogg?er|\bjog\b|plazo|plazu|plazoo|\btights\b/],
  ['Hoodie / Jacket', /hood|jacket/], ['Sweatshirt', /(sweat|swt) ?-?shirt|\bsweat (unb|crew|bru|top)|crew ?nk swt|\b(sweat|swt)\b/], ['Polo', /\bpolo\b|henley/],
  ['Tank top', /tank|\bvest\b|cami\b|camisole|singlet|halter/], ['Shirt', /(?<!t[ -]{0,3})(?<!tee )\bshirts?\b(?! *\(?.*t[ -]*shirt)/], ['T-shirt', /t ?-+ ?shirt|\bt shirt|tee\b|ttee|\btop\b|\bts\b|tshirt/], ['Hat / Bib', /\bhat\b|\bbib\b|\bcap$/],
];
const plain = (v: unknown) => String(v ?? '').toLowerCase().replace(/[_()]+/g, ' ').replace(/\s+/g, ' ').trim();
const TOPS = ['T-shirt', 'Sweatshirt', 'Polo', 'Bodysuit', 'Dress', 'Shirt', 'Hoodie / Jacket'];
export function classify(...words: unknown[]): { itemGroup: string; subItem: string } {
  const t = plain(words.filter(Boolean).join(' ')); if (!t) return { itemGroup: '', subItem: '' };
  const itemGroup = ITEMS.find(([, re]) => re.test(t))?.[0] || 'Other', has = (re: RegExp) => re.test(t), out: string[] = [];
  if (TOPS.includes(itemGroup)) {
    const sleeve = has(/without sleeve|with ?out sleeve|sleeve ?less|\bsl o|\bsl\b/) ? 'Sleeveless' : has(/cap ?slv|\bcapsl\b|cap sleeve/) ? 'Cap sleeve' : has(/\bls\b|long sleeve|long slv/) ? 'LS' : has(/\bss\b|short sleeve|roll slv|\bbat (tee|top)/) ? 'SS' : '';
    if (itemGroup === 'Dress' && has(/tank/)) out.push('Tank'); else if (sleeve) out.push(sleeve);
  }
  if (['T-shirt', 'Sweatshirt', 'Tank top', 'Bodysuit'].includes(itemGroup)) {
    const neck = has(/placket|henley/) ? 'placket' : has(/\bv[ -]*(nk|neck)/) ? 'V-neck' : has(/boat ?-?(nk|neck)/) ? 'boat neck' : has(/high (nk|neck)|roll nk|turtle|mock/) ? 'high neck' : has(/halter/) ? 'halter neck' : has(/\bfl nk\b|fl neck|fl lock/) ? 'FL neck' : has(/roll (slv|sleeve)/) ? 'roll sleeve' : has(/\bbat\b/) ? 'bat sleeve' : has(/zip/) ? 'zipper' : itemGroup === 'Tank top' ? (has(/strap|cami/) ? 'strap' : 'basic') : 'O-neck';
    out.push(neck);
    // Most T-shirts are SS O-neck; how the neck rib is closed makes the difference in the processes.
    if (neck === 'O-neck') { const close = has(/stitch open|top stitch open/) ? 'stitch open' : has(/rib tuck/) ? 'rib tuck' : has(/rib servi/) ? 'rib servicing' : has(/blind stitch/) ? 'blind stitch' : ''; if (close) out[out.length - 1] = `O-neck, ${close}`; }
  }
  if (itemGroup === 'Polo' && has(/collar/)) out.push('rib collar');
  if (itemGroup === 'Hoodie / Jacket') out.push(has(/zip|jacket/) ? 'zipper' : 'pullover');
  if (['Shorts', 'Pant', 'Skirt'].includes(itemGroup)) out.push(has(/with ?out pocket|without pkt/) ? 'without pocket' : has(/pocket|\bpkt\b/) ? 'with pocket' : has(/\bcuff\b/) ? 'with cuff' : 'basic');
  if (itemGroup === 'Legging') out.push(has(/matern/) ? 'maternity' : has(/high (waist|hw)|\bhw\b|high waist/) ? 'high waist' : has(/mini/) ? 'mini' : has(/waist belt|weist belt/) ? 'waist belt' : 'basic');
  const s = out.join(' '); return { itemGroup, subItem: s.charAt(0).toUpperCase() + s.slice(1) };
}
/** "Job & Style # 49001 & 1234567 ONLNAME SS TEE - 7.48.xls" without the numbers in front and the kind of file. */
export const titleOf = (file: string) => file.replace(/\.(xlsx?|xlsm)$/i, '').replace(/^.*#\s*[\w./+-]+(\s*\+\s*\w+)*\s*&\s*[\w./-]+(\s*\+\s*[\w-]+)*\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 200);
