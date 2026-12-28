/**
 * The SAMPLE ORDER (SO) of BESTSELLER, read for the sample work order. Works on the text of layoutText, as the purchase order does.
 * The pieces come from ORDER TOTAL only: the comments and the packing text are standard texts of the buyer and their quantities can be of another order.
 */
export type SampleOrder = {
  orderNo: string; buyer: string; styleNo: string; styleName: string; item: string; received: string; year: string; collNo: string; season: string; kind: string; qty: number;
  colours: { color: string; code: string; size: string; qty: number }[]; fabric: string; gsm: string; composition: string; trims: string; /** which samples, pcs */ split: string; /** the day the buyer expects them, not our delivery */ arrival: string[]; /** what has to be looked at */ warnings: string[];
};
const PAGE = /^[\t ]*SAMPLE ORDER[\t ]*$/m, squash = (t: string) => t.replace(/\s+/g, '').toUpperCase(), tidy = (t: string) => t.replace(/\s+/g, ' ').trim(), lines = (t: string) => t.split(/\r?\n/).filter((l) => l.trim()), int = (t: string) => Number(t.replace(/,/g, ''));
const between = (t: string, from: RegExp, to: RegExp) => { const m = from.exec(t); if (!m) return ''; const rest = t.slice(m.index + m[0].length), end = rest.search(to); return end < 0 ? rest : rest.slice(0, end); }, first = (t: string, re: RegExp) => tidy(re.exec(t)?.[1] || '');
const day = (t: string) => { const d = t ? new Date(`${t} UTC`) : null; return d && !Number.isNaN(+d) ? d.toISOString().slice(0, 10) : ''; };
const BUYERS: [RegExp, string][] = [[/ONS$|ONLY\s*(&|AND)\s*SONS/i, 'Only & Sons'], [/NMT$|NAME\s*IT/i, 'Name It'], [/ONL$|\bONLY\b/i, 'ONLY']];

export const isSampleOrder = (text: string) => PAGE.test(text) && /Order no\./i.test(text) && /BESTSELLER/i.test(text);
/** One PDF can hold several orders; every page names its own. */
export function readSampleOrders(text: string): SampleOrder[] {
  const by = new Map<string, string[]>();
  for (const page of text.split(PAGE).slice(1)) {
    const no = /Order no\.\s*((?=[A-Z0-9-]*\d)[A-Z0-9-]+)/i.exec(page)?.[1]; if (!no) continue;
    // the head stands on every page again; without it a table over two pages is one table
    by.set(no, [...(by.get(no) || []), by.has(no) ? page.replace(/^(?:[^\n]*Print Date|[\t ]*Order no\.|[\t ]*Collection(?=\t\d{4}\s*-))\t[^\n]*$/gim, '').replace(/^[\t ]*Page[\t ]+Page \d+ of \d+[\t ]*$/gim, '') : page]);
  }
  return [...by].map(([no, pages]) => readOne(no, pages[0], pages.join('\n')));
}

function readOne(orderNo: string, head: string, all: string): SampleOrder {
  const warnings: string[] = [], [top] = head.split(/^Style Information/m), left: string[] = [], right: string[] = [];
  for (const l of lines(between(head, /^Style Information[^\n]*\n/m, /^Quantity \/ Price/m))) { const [a, ...b] = l.split('\t'); if (a.trim()) left.push(a.trim()); if (tidy(b.join(' '))) right.push(tidy(b.join(' '))); }
  const info = left.join('\n'), said = right.join(' '), quality = (k: string) => first(head, new RegExp(`(?:^|\\t)${k}: *([^\\t\\n]+)`, 'im')), collection = first(top, /Collection\s+([^\n]+)/i), coll = /^(\d{4})\s*-\s*(\d+)\s+([^(]+)/.exec(collection), qty = int(/^Quantity:\s*([\d,]+)/m.exec(head)?.[1] || '0');
  const colours = coloursOf(all, warnings), sum = colours.reduce((n, c) => n + c.qty, 0);
  if (!colours.length) warnings.push('The colours could not be read'); else if (sum !== qty) warnings.push(`The colours add up to ${sum} pcs, the order has ${qty}`);
  // the buyer's standard text, compared with the order itself
  const comments = between(all, /^COMMENTS\b/m, /^DATES\b/m), asked = int(/SEND ([\d,]+) PIECES IN TOTAL/i.exec(comments)?.[1] || '0'), other = /COL(?:LECTION)?\s*#?\s*(\d+)\s+([A-Z][A-Z -]*?\d{2,4})\b/i.exec(comments);
  if (asked && qty && asked !== qty) warnings.push(`The comments of the buyer say ${asked} pcs, the order has ${qty}`);
  if (other && coll && +other[1] !== +coll[2]) warnings.push(`The comments of the buyer say collection ${other[1]} ${tidy(other[2])}, the order is ${tidy(coll[0])}`);
  const sent = new Map<string, number>(), arrive = new Set<string>();
  for (const m of between(all, /^DATES\b/m, /^(?:TRANSPORTATION|PACKING|PAYMENT)/m).matchAll(/^#\s*\d+\t[^\t\n]*\t([\d,]+)\t([^\t\n]+)\t.*?(\d{4}-\d{2}-\d{2})/gm)) { sent.set(tidy(m[2]), (sent.get(tidy(m[2])) || 0) + int(m[1])); arrive.add(m[3]); }
  const kinds = [...sent.keys()].join(' '), labels = lines(between(head, /^[\t ]*Labels\b[^\n]*\n/m, /^[\t ]*(?:Changes since|Print date)/im)).map(tidy).filter((l) => /^[^:]{2,40}:\s*\S/.test(l));
  return {
    orderNo, styleNo: first(info, /^No:\s*(\S+)/m), styleName: tidy(/^Name:\s*([\s\S]*?)(?=\n[A-Z][A-Za-z ]*:|$(?![\s\S]))/m.exec(info)?.[1] || ''), item: first(info, /^Category:\s*(.+)$/m), received: day(first(top, /Portal date\s+([^\n]+)/i)) || day(first(top, /Creation date\s+([^\n]+)/i)), qty, colours, warnings,
    buyer: (BUYERS.find(([re]) => re.test(orderNo)) || BUYERS.find(([re]) => re.test(first(all, /Best regards,\s*\n([^\n]+)/i))))?.[1] || '',
    year: coll?.[1] || '', collNo: coll ? String(+coll[2]) : '', season: tidy(coll?.[3] || ''), kind: !kinds || /sales|meeting/i.test(kinds) ? 'SMS' : /\bfit\b/i.test(kinds) ? 'Fit' : /proto/i.test(kinds) ? 'Proto' : /\bpp\b|pre.?production/i.test(kinds) ? 'PP' : '',
    fabric: [quality('Manufacture Detail') || quality('Manufacture'), /yarn[\s-]*dyed/i.test(said) ? 'yarn dyed' : ''].filter(Boolean).join(', '), gsm: /(\d{2,3})\s*GSM|GSM:?\s*(\d{2,3})/i.exec(said)?.slice(1).find(Boolean) || '',
    composition: lines(between(head, /^[\t ]*(?:Extended )?Composition[^\n]*\n/im, /^[\t ]*Labels\b/im)).map(tidy).join(', '), trims: labels.join(', '),
    split: [...sent].map(([k, n]) => `${k} ${n} pcs`).join(', '), arrival: [...arrive].sort(),
  };
}

/** Names, sizes and codes stand in the last table, the pieces in ORDER TOTAL. A long name goes over several lines in both, broken in other places, so it is compared without spaces. */
function coloursOf(all: string, warnings: string[]): SampleOrder['colours'] {
  const known: { key: string; code: string; sizes: string[] }[] = [], ends = /^(?:Best regards|This order is subject)/m; let last: { text: string; size: string; code: string } | null = null;
  const close = () => { if (!last) return; const key = squash(last.text), had = known.find((k) => k.key === key); if (had) had.sizes.push(last.size); else known.push({ key, code: last.code, sizes: [last.size] }); last = null; };
  for (const l of lines(between(all, /^Colour\tVariant name[^\n]*\n/m, ends))) {
    const c = l.split('\t').map(tidy).filter(Boolean);
    if (c.length >= 4 && /^\d{8,14}$/.test(c[c.length - 1])) { close(); last = { text: c.slice(0, -3).join(' '), size: c[c.length - 3], code: c[c.length - 2] }; } else if (last) last.text += ` ${c.join(' ')}`;
  }
  close();
  const table = between(all, /^ORDER TOTAL\b[^\n]*\n/m, /^Total\b/m), rows = lines(table), top = (rows.find((l) => l.includes(' | ')) || '').split('|').map(tidy).filter((s) => s && !/^size/i.test(s)), out: SampleOrder['colours'] = [];
  let words: string[] = [], found: { length: string; nums: number[] }[] = [];
  for (const l of rows) {
    if (l.includes(' | ') || /^\s*Length\b/i.test(l)) continue;
    const m = /^(.*?)((?:\t[\d,]+){2,})\s*$/.exec(l), length = /^(\d{2})\t/.exec(l)?.[1] || '', text = tidy((m ? m[1] : l).replace(/^\d{2}\t/, '').split('\t')[0]);
    if (text) words.push(text); if (m) found.push({ length, nums: m[2].trim().split('\t').map(int) });
    const name = words.join(' '), k = known.find((x) => x.key === squash(name)); if (!k || !found.length) continue;
    for (const { length: leg, nums } of found) {
      const total = nums.pop()!, named = leg ? top.map((s) => `${s}/${leg}`) : top, sizes = [named, k.sizes].find((s) => s.length === nums.length);
      if (sizes && nums.reduce((a, b) => a + b, 0) === total) sizes.forEach((size, i) => nums[i] && out.push({ color: name, code: k.code, size, qty: nums[i] }));
      else { out.push({ color: name, code: k.code, size: k.sizes.join(', '), qty: total }); warnings.push(`${name}: the pieces of each size could not be read`); }
    }
    words = []; found = [];
  }
  return out;
}
