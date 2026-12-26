import { BuyerPoParser, ImportedColor, ImportedDelivery, ImportedFabric, ImportedOrderReference, ImportedStyle, ImportedTrim, OrderImportPreview, PoSheet, StyleSheet } from './order-import.types';
import { aggregateColors, clean, normalizeSpace, parseDateToIso, toInt, validateImportedStyles } from './parser-utils';

type EanRow = { color: string; size: string; colorCode?: string; ean: string };
type Pack = { name: string; lines: number[]; rows: TableRow[] };
type TableRow = { color: string; model: string; cells: { size: string; qty: number }[]; total: number };
type ReadPo = { ref: ImportedOrderReference; styleNo: string; name: string; collection: string; sheet: StyleSheet; price?: number; currency?: string; brand: string; ean: string };

const PAGE = /^[\t ]*PURCHASE ORDER[\t ]*$/m;
const NUMBER = '\\d[\\d,]*';
const DAY = '\\d{4}-\\d{2}-\\d{2}';
const ONE = '[^\\n]+';
const first = (text: string, re: RegExp) => normalizeSpace(text.match(re)?.[1] || '');
const linesOf = (text: string) => text.split(/\r?\n/).filter((l) => l.trim());
const between = (text: string, from: RegExp, to: RegExp) => { const m = from.exec(text); if (!m) return ''; const rest = text.slice(m.index + m[0].length), end = rest.search(to); return end < 0 ? rest : rest.slice(0, end); };
const starts = (text: string, part: string) => text.toLowerCase().startsWith(part.toLowerCase());

/**
 * The purchase order of BESTSELLER, the group of ONLY, NAME IT and ONLY & SONS. One PDF holds many POs, a PO has several pages:
 * the garment (page 1), dates and transport per destination, the distribution (which box goes where), the ratio of each box, ORDER TOTAL and EAN.
 * Works on the text of layoutText: tabs between the columns, and the upright size names as one line "Size EU | XS | S".
 */
export class BestsellerParser implements BuyerPoParser {
  readonly family = 'BESTSELLER' as const;
  readonly version = '2.1.0-cloth-and-limits';

  canParse(text: string) {
    return /PURCHASE ORDER/i.test(text) && /Order no\./i.test(text) && (/BESTSELLER/i.test(text) || /Cargo closing date \(CCD\)/i.test(text));
  }

  parse(text: string, sourceFileName: string, buyerCode?: string): OrderImportPreview {
    const warnings: string[] = [], pos = this.pagesByPo(text);
    if (!pos.length) throw new Error('No Bestseller order numbers found');
    const read = pos.map(([no, pages]) => this.readPo(no, pages, warnings)), styles: ImportedStyle[] = [];
    for (const styleNo of new Set(read.map((r) => r.styleNo))) styles.push(this.styleOf(read.filter((r) => r.styleNo === styleNo), warnings));
    const brand = read.find((r) => r.brand)?.brand || '';
    if (brand && buyerCode && this.group(buyerCode) && brand !== this.group(buyerCode)) warnings.push(`This file is an order of ${brand}, not of ${buyerCode}`);
    return {
      buyerCode: brand || buyerCode, parserFamily: this.family, parserVersion: this.version, sourceFileName, styles, warnings,
      validation: validateImportedStyles(styles, warnings), sourceMetadata: { detectedPoCount: pos.length, breakdownScope: 'PO_AND_STYLE' },
    };
  }

  /** Every page names its PO. The head that is repeated on each page is left out, so a table that runs over two pages is one table. */
  private pagesByPo(text: string): [string, string[]][] {
    const by = new Map<string, string[]>();
    for (const page of text.split(PAGE).slice(1)) {
      const no = page.match(/Order no\.\s*((?=[A-Z0-9-]*\d)[A-Z0-9-]+)/i)?.[1]; if (!no) continue;
      const body = by.has(no) ? page.replace(/^(?:[^\n]*Print Date|[\t ]*Order no\.|[\t ]*Collection)\t[^\n]*$/gim, '').replace(/^[\t ]*Page[\t ]+Page \d+ of \d+[\t ]*$/gim, '') : page;
      by.set(no, [...(by.get(no) || []), body]);
    }
    return [...by.entries()];
  }

  private readPo(no: string, pages: string[], warnings: string[]): ReadPo {
    const head = pages[0], all = pages.join('\n'), say = (t: string) => warnings.push(`${no}: ${t}`);
    const styleNo = first(head, /Style Information[\s\S]{0,1400}?\bNo:\s*([A-Z0-9-]+)/i) || first(head, /\bNo:\s*([0-9]{5,})\s/i);
    if (!styleNo) say('style number could not be read');
    const qtyOnPaper = toInt(head.match(/Quantity:\s*([\d,]+)\s*PCS/i)?.[1]), money = head.match(/Price per item:\s*([\d,.]+)\s*([A-Z]{3})?/i), price = Number((money?.[1] || '').replace(/,/g, '')) || undefined;
    const eans = this.eans(all), colours = [...new Set(eans.map((e) => e.color))], sizesOf = (c: string) => eans.filter((e) => e.color === c).map((e) => e.size);
    const total = this.table(between(all, /^ORDER TOTAL\b/im, /^Total\b|^Colour\t|^Colour\s+Variant name/im), colours, sizesOf);
    const colors: ImportedColor[] = aggregateColors(total.map((r) => ({ color: r.color, colorCode: eans.find((e) => e.color === r.color)?.colorCode, totalQty: r.total, sizes: r.cells.map((c) => ({ ...c, ean: eans.find((e) => e.color === r.color && e.size === c.size)?.ean })) })));
    const sum = colors.reduce((n, c) => n + c.totalQty, 0), totalQty = qtyOnPaper || sum;
    if (!totalQty) say('PO quantity could not be read');
    if (!sum) say('colour and size could not be read'); else if (qtyOnPaper && sum !== qtyOnPaper) say(`colour and size add up to ${sum}, the PO has ${qtyOnPaper} pcs`);

    const deliveries = this.deliveries(all, colours, sizesOf, totalQty), sent = deliveries.reduce((n, d) => n + d.qty, 0);
    const days = (k: 'ccd' | 'cancelDate') => deliveries.map((d) => d[k]).filter(Boolean).sort()[0] || this.dates(all).map((d) => d[k]).filter(Boolean).sort()[0];
    if (sent && sent !== totalQty) say(`the destinations add up to ${sent}, the PO has ${totalQty} pcs`);
    if (!deliveries.length) say('destinations could not be read');
    else if (/^DISTRIBUTION\b/m.test(all)) {
      const unread = [...new Set(deliveries.filter((d) => !d.cells).map((d) => d.pack || `line ${d.lineNo}`))];
      if (unread.length) say(`box ratio could not be read: ${unread.slice(0, 3).join(', ')}`);
      else if (sum && !this.sameCells(deliveries, colors)) say('boxes and colour × size do not agree');
    }

    const over = normalizeSpace(all).match(/accept (\d+(?:\.\d+)?) ?% over ?shipment/i)?.[1];
    const header = head.split(/^Style Information/m)[0];
    const sheet: PoSheet = clean({
      orderType: first(header, new RegExp(`Order stat\\. type\\s+(${ONE})`, 'i')), issuer: first(header, /Issuer of the co\.\s+([\s\S]*?)\n[\t ]*Destination\b/i),
      orderDate: this.day(first(header, new RegExp(`Creation date\\s+(${ONE})`, 'i'))), changedDate: this.day(first(header, new RegExp(`Changed date\\s+(${ONE})`, 'i'))),
      payment: first(all, new RegExp(`TERMS OF PAYMENT:\\s*(${ONE})`, 'i')), polybag: first(header, new RegExp(`Poly bag status:\\s*\\n\\s*(${ONE})`, 'i')).replace(/^[^A-Za-z]+/, ''),
      overShip: over ? `max ${over}% per order line` : undefined,
      notes: this.notes(all),
    });
    const collection = first(header, new RegExp(`Collection\\s+(${ONE})`, 'i'));
    const models = Object.fromEntries(total.filter((r) => r.model).map((r) => [r.color, r.model]));
    const garment = this.garment(head), details = this.limits(all); if (details.length) garment.sheet.details = details;
    return {
      styleNo, name: garment.name, collection, sheet: garment.sheet, price, currency: money?.[2]?.toUpperCase(), brand: this.group(first(all, /Best regards,\s*\n[^\n]*,\s*([^\n,]+)/i)) || this.group(garment.name), ean: first(head, /\bEAN:\s*(\d{8,14})/i),
      ref: {
        reference: no, referenceType: 'PO', totalQty, ccd: days('ccd'), shipmentDate: days('ccd'), cancelDate: days('cancelDate'), destination: first(header, new RegExp(`^[^\\n]*?\\bDestination\\s+(${ONE})`, 'im')) || undefined,
        colors, ...(deliveries.length ? { deliveries } : {}),
        metadata: clean({ collection, orderType: sheet.orderType, pricePerItem: price, currency: money?.[2]?.toUpperCase(), models: Object.keys(models).length ? models : undefined, sheet }),
      },
    };
  }

  private styleOf(pos: ReadPo[], warnings: string[]): ImportedStyle {
    const a = pos[0], prices = [...new Set(pos.map((p) => p.price).filter(Boolean))];
    if (prices.length > 1) warnings.push(`${a.styleNo}: the price is not the same in every PO (${prices.join(', ')})`);
    const season = a.collection.match(/^(\d{4})\s+\d+_([A-Z0-9 ]+?)(?:\s*\(|$)/i), named = a.collection.match(/\b(SPRING|SUMMER|AUTUMN|FALL|WINTER)\s+(20\d\d)\b/i);
    return {
      styleNo: a.styleNo, styleDescription: a.name || undefined, collection: a.collection || undefined, season: season ? `${season[2]} ${season[1]}` : named ? `${named[1].toUpperCase()} ${named[2]}` : undefined,
      totalQty: pos.reduce((n, p) => n + p.ref.totalQty, 0), colors: aggregateColors(pos.flatMap((p) => p.ref.colors)), orderReferences: pos.map((p) => p.ref),
      metadata: clean({ pricePerItem: a.price, currency: a.currency, sourceStyleEan: a.ean, sheet: { ...a.sheet, trims: this.trimsOf(pos) } }),
    };
  }

  /** A trim that is not the same in every PO names the POs that differ. A name that one PO has several times ("Label/hangtag") is a trim for each number. */
  private trimsOf(pos: ReadPo[]): ImportedTrim[] {
    const names = [...new Set(pos.flatMap((p) => (p.sheet.trims || []).map((t) => t.name)))];
    return names.flatMap((name) => {
      const lists = pos.map((p) => (p.sheet.trims || []).filter((t) => t.name === name));
      if (lists.some((l) => l.length > 1)) return [...new Set(lists.flat().map((t) => t.ref || ''))].map((ref) => {
        const has = pos.filter((_, i) => lists[i].some((t) => (t.ref || '') === ref)), some = has.length < pos.length ? ` (PO ${has.map((p) => p.ref.reference).join(', ')})` : '';
        return clean({ name, ref: `${ref}${some}`, supplier: lists.flat().find((t) => (t.ref || '') === ref && t.supplier)?.supplier }) as ImportedTrim;
      });
      const by = new Map<string, string[]>(); let supplier: string | undefined;
      for (const p of pos) { const t = p.sheet.trims?.find((x) => x.name === name); if (!t) continue; supplier ||= t.supplier; by.set(t.ref || '', [...(by.get(t.ref || '') || []), p.ref.reference]); }
      const refs = [...by.entries()].sort((x, y) => y[1].length - x[1].length);
      return [clean({ name, ref: refs.map(([ref, l], i) => (i ? `${ref || 'none'} (PO ${l.join(', ')})` : ref)).filter(Boolean).join('; '), supplier }) as ImportedTrim];
    });
  }

  // ---------- page 1 ----------
  private garment(head: string): { name: string; sheet: StyleSheet } {
    const info = between(head, /Style Information[^\n]*\n/i, /^Quantity \/ Price/im), left: string[] = [], description: string[] = [];
    for (const line of linesOf(info)) {
      const [a, ...b] = line.split('\t'), right = normalizeSpace(b.join(' '));
      if (a.trim()) left.push(a.trim()); if (right && !/^(?:Style Type|HS Code):/i.test(right)) description.push(right);
    }
    const name = normalizeSpace(left.join('\n').match(/^Name:\s*([\s\S]*?)(?=\n(?:Gender|Category|No|EAN):|$(?![\s\S]))/im)?.[1] || '') || first(head, new RegExp(`Name:\\s*(${ONE})`, 'i'));
    const fabric = description.find((d) => /\d+\s*(?:GSM|g\/m)/i.test(d)), gsm = Number(fabric?.match(/(\d+(?:\.\d+)?)\s*(?:GSM|g\/m)/i)?.[1]) || undefined, build = normalizeSpace((fabric || '').replace(/[-,]?\s*\d+(?:\.\d+)?\s*(?:GSM|g\/m²?2?).*/i, ''));
    const quality = (what: string) => first(head, new RegExp(`(?:^|\\t)${what}: *([^\\t\\n]+)`, 'im'));
    const composition = linesOf(between(head, /^[\t ]*Extended Composition[^\n]*\n/im, /^[\t ]*Labels\b/im)).reduce<string[]>((l, line) => { if (/^[\t ]*[A-Za-z][A-Za-z0-9 /&-]*\s*:/.test(line) || !l.length) l.push(line); else l[l.length - 1] += ` ${line}`; return l; }, []);
    const fabrics: ImportedFabric[] = composition.map((l, i) => { const m = normalizeSpace(l).match(/^([^:%]+?)\s*:\s*(.+)$/); return clean({ part: m?.[1] || 'Shell', composition: m?.[2] || normalizeSpace(l), ...(i ? {} : { fabric: build || quality('Manufacture Detail'), gsm, note: description.find((d) => /^[^:%]{2,20}:\s*\d+(?:\.\d+)?\s*%/.test(d)) }) }) as ImportedFabric; });
    if (!fabrics.length) {
      // A style with its own bill of material names the cloth only here: "Composition: 80% Cotton, 20% ... - INTERLOCK GSM: 320".
      const said = normalizeSpace(description.join(' ')), cloth = said.match(/Composition:\s*(\d+(?:\.\d+)?\s*%.*?)(?=\s+GSM\b|\s+SAME\b|\s+QUALITY\b|$)/i)?.[1] || '', knit = cloth.match(/\s-\s([A-Z0-9][A-Z0-9 /]*)$/)?.[1];
      const f = clean({ part: 'Shell', fabric: knit || build, composition: knit ? cloth.slice(0, -knit.length).replace(/[\s-]+$/, '') : cloth, gsm: gsm || Number(said.match(/\bGSM:?\s*(\d{2,3})\b/i)?.[1]) || undefined, note: said.match(/\bQUALITY AS\s+[A-Z0-9-]+/i)?.[0] });
      if (f.fabric || f.composition || f.gsm) fabrics.push(f as ImportedFabric);
    }

    const labels: string[] = [], extras: string[] = [], add = (l: string[], t: string) => { const v = normalizeSpace(t); if (!v) return; if (/^\.?[^:]{2,40}:/.test(v) || !l.length) l.push(v); else l[l.length - 1] += ` ${v}`; };
    const small = /^[\t ]*If this order has an associated BOM[\s\S]*?final requirements\.?[\t ]*\n/im, under = (head.split(/^[\t ]*Labels\b[^\n]*\n/im)[1] || '').replace(small, '').split(/^[\t ]*(?:Changes since last order|Print date\b)/im)[0];
    for (const line of linesOf(under)) { const [a, ...b] = line.split('\t'); add(labels, a); add(extras, b.join(' ')); }
    const pair = (t: string) => { const m = t.match(/^\.?([^:]+):\s*(.*)$/); return { name: normalizeSpace(m?.[1] || t), value: normalizeSpace((m?.[2] || '').replace(/\s*:\s*[.-]?\s*$/, '').replace(/[\s:-]+$/, '')) }; };
    const both = labels.map(pair), more = [...labels.filter((l) => l.startsWith('.')), ...extras].map(pair), extra = (re: RegExp) => more.find((x) => re.test(x.name))?.value;
    const trims: ImportedTrim[] = both.filter((p, i) => !labels[i].startsWith('.') && !/ Supplier$/i.test(p.name)).map((p) => clean({ name: p.name, ref: p.value, supplier: both.find((s) => s.name.toLowerCase() === `${p.name} supplier`.toLowerCase())?.value }) as ImportedTrim);
    trims.push(...extras.filter((e) => !e.startsWith('.')).map(pair).map((p) => clean({ name: p.name, ref: p.value }) as ImportedTrim));
    return { name, sheet: clean({
      gender: quality('Gender'), category: quality('Category'), hsCode: /\d{4}/.test(quality('HS Code')) ? quality('HS Code') : undefined, knit: [quality('Manufacture'), quality('Manufacture Detail')].filter(Boolean).join(', '), yarnCount: extra(/YARN COUNT/i),
      certificate: extra(/FABRIC FAMILY/i), description: description.length ? description : undefined, fabrics: fabrics.length ? fabrics : undefined, trims: trims.length ? trims : undefined,
    }) };
  }

  /** What the garment must hold to after washing. */
  private limits(all: string) {
    const v = (re: RegExp) => all.match(re)?.[1], out: { name: string; value: string }[] = [], add = (name: string, value?: string | false) => { if (value) out.push({ name, value }); };
    const wash = v(/^[\t -]*Washing instruction:\s*(\d{2})\s*°?\s*C\b/im), shrink = v(/^[\t -]*Max\.? shrinkage:?\s*(\d+(?:\.\d+)?)\s*%/im), twist = v(/^[\t -]*Seam twist[^\n%]*?(\d+(?:\.\d+)?)\s*%/im);
    add('Wash', wash && `${wash} °C`); add('Shrinkage', shrink && `max ${shrink}%`); add('Seam twist', twist && `max ${twist}%`);
    return out;
  }

  // ---------- destinations and boxes ----------
  private dates(all: string) {
    const re = new RegExp(`^#\\s*(\\d+)\\s+(.+?)\\s+(${DAY})(?:[^\\n]*?(${DAY}))?`, 'gm'), out: { no: number; to: string; ccd?: string; cancelDate?: string }[] = [];
    for (const m of between(all, /^DATES\b/m, /^(?:PAYMENT|TERMS OF PAYMENT|SUMMING UP)/m).matchAll(re)) out.push({ no: Number(m[1]), to: normalizeSpace(m[2].replace(/Cargo closing date.*$/i, '')), ccd: m[3], cancelDate: m[4] });
    return out;
  }

  private deliveries(all: string, colours: string[], sizesOf: (c: string) => string[], poQty: number): ImportedDelivery[] {
    const dates = this.dates(all), packs = this.packs(all, colours, sizesOf);
    if (!/^DISTRIBUTION\b/m.test(all)) return dates.length === 1 ? [clean({ lineNo: dates[0].no, destination: dates[0].to, qty: poQty, ccd: dates[0].ccd, cancelDate: dates[0].cancelDate }) as ImportedDelivery] : [];
    const ways = new Map([...between(all, /^PAYMENT \/ TRANSPORTATION/m, /^POLYBAG PACKING|^DISTRIBUTION/m).matchAll(/^#\s*(\d+)\t([^\n]+)$/gm)].map((m) => {
      const cells = m[2].split('\t').map(normalizeSpace), by = cells.findIndex((c) => /^BY /i.test(c));
      return [Number(m[1]), by > 0 ? { port: by > 1 ? cells[by - 1] : undefined, transport: cells[by].replace(/^BY /i, ''), terms: cells.slice(by + 1).join(' ') } : {}] as const;
    }));
    const row = new RegExp(`^#\\s*(\\d+)\\s+(.*?)\\s+(YES|NO)\\s+(${NUMBER})\\s+(${NUMBER})\\s+(${NUMBER})\\s*$`, 'gm');
    return [...between(all, /^DISTRIBUTION\b/m, /^PACKING INFORMATION|^[\t ]*Ass\.:/m).matchAll(row)].map((m) => {
      const lineNo = Number(m[1]), day = dates.find((d) => d.no === lineNo), pack = packs.find((p) => p.lines.includes(lineNo)), boxes = toInt(m[4]), [to, name] = m[2].split('\t').map(normalizeSpace);
      // A ratio pack names the pieces of one box; a supply order (one size in a box) names the pieces of all its boxes.
      const qty = toInt(m[6]), times = pack?.rows.reduce((n, r) => n + r.total, 0) === qty ? 1 : boxes;
      const cells = pack?.rows.flatMap((r) => r.cells.filter((c) => c.qty).map((c) => ({ color: r.color, size: c.size, qty: c.qty * times })));
      const right = cells?.length && cells.reduce((n, c) => n + c.qty, 0) === qty;
      return clean({ lineNo, destination: day?.to || to, qty, ccd: day?.ccd, cancelDate: day?.cancelDate, ...ways.get(lineNo), pack: pack?.name || name, polybag: m[3] === 'YES', boxes, perBox: toInt(m[5]), cells: right ? cells : undefined }) as ImportedDelivery;
    });
  }

  private packs(all: string, colours: string[], sizesOf: (c: string) => string[]): Pack[] {
    return between(all, /^DISTRIBUTION\b/m, /^SUMMING UP/m).split(/^[\t ]*Ass\.:/m).slice(1).map((t) => {
      const head = t.split(/\|/)[0];
      return { name: normalizeSpace(t.match(/^\s*"([\s\S]*?)"\s*Size:/)?.[1] || ''), lines: [...head.split('\n').slice(1).join('\n').matchAll(/#\s*(\d+)/g)].map((m) => Number(m[1])), rows: this.table(t.replace(/^Total\b[\s\S]*/m, ''), colours, sizesOf) };
    });
  }

  /** Rows of "colour, model, a number per size, total" under a line with the size names. A row that does not add up is not used. */
  private table(text: string, colours: string[], sizesOf: (c: string) => string[]): TableRow[] {
    const lines = linesOf(text), top = lines.find((l) => l.includes(' | ')), head = top ? top.split('|').map(normalizeSpace).filter((s) => s && !/^size/i.test(s) && !/box(?:es)?$/i.test(s)) : [], out: TableRow[] = [];
    lines.forEach((line, i) => {
      const m = line.match(new RegExp(`^(.*?[^\\d\\s,].*?)((?:\\s+${NUMBER})+)\\s*$`)); if (!m || line.includes(' | ') || /^\s*(?:Total|No\.)\b/i.test(line)) return;
      // Trousers have the leg length in front of the colour.
      const length = m[1].match(/^\s*(\d{2})\t/)?.[1], label = length ? m[1].replace(/^\s*\d{2}\t/, '') : m[1];
      const own = normalizeSpace(label), cell = normalizeSpace(label.split('\t').find((c) => c.trim()) || ''), next = normalizeSpace(lines[i + 1] || ''), above = normalizeSpace(lines[i - 1] || '');
      // A long colour name is written over two lines: round the numbers, or running on in the next line.
      const round = colours.find((c) => c.toLowerCase() === `${above} ${next}`.toLowerCase());
      const color = round || [...colours].sort((a, b) => b.length - a.length).find((c) => starts(own, c)) || colours.find((c) => starts(c, cell) && next && c.toLowerCase().endsWith(next.split('\t')[0].toLowerCase())) || (colours.length ? '' : cell); if (!color) return;
      const known = sizesOf(color), named = length ? head.map((s) => `${s}/${length}`) : head;
      const nums = m[2].trim().split(/\s+/).map(toInt), total = nums.pop()!, fits = [named, known, named.filter((s) => known.includes(s))].find((s) => s.length && s.length === nums.length);
      if (!fits || nums.reduce((a, b) => a + b, 0) !== total) return;
      out.push({ color, model: round ? own : normalizeSpace(starts(own, color) ? own.slice(color.length) : own.slice(cell.length)), total, cells: fits.map((size, k) => ({ size, qty: nums[k] })) });
    });
    return out;
  }

  private eans(all: string): EanRow[] {
    const at = all.search(/^Colour\s+Variant name\s+Size\/Length/im); if (at < 0) return [];
    return linesOf(all.slice(at)).flatMap((line) => {
      const c = line.split('\t').map(normalizeSpace).filter(Boolean);
      if (c.length >= 4 && /^\d{8,14}$/.test(c[c.length - 1])) return [{ color: c.slice(0, -3).join(' '), size: c[c.length - 3].toUpperCase(), colorCode: c[c.length - 2], ean: c[c.length - 1] }];
      const m = normalizeSpace(line).match(/^(.+?) (ONE SIZE|\S+) (\d{2}-\d{4} T[A-Z]{2}|\S+) (\d{8,14})$/i);
      return m ? [{ color: m[1], size: m[2].toUpperCase(), colorCode: m[3], ean: m[4] }] : [];
    });
  }

  private sameCells(deliveries: ImportedDelivery[], colors: ImportedColor[]) {
    const left = new Map(colors.flatMap((c) => c.sizes.map((s) => [`${c.color}|${s.size}`, s.qty] as const)));
    for (const c of deliveries.flatMap((d) => d.cells!)) left.set(`${c.color}|${c.size}`, (left.get(`${c.color}|${c.size}`) || 0) - c.qty);
    return [...left.values()].every((v) => v === 0);
  }

  // ---------- small things ----------
  private notes(all: string) {
    const comments = between(all, /^COMMENTS\b/m, /^DATES\b/m), packing = between(all, /^PACKING[\t ]*$/m, /^DISTRIBUTION\b/m);
    return [comments, packing].map((t) => linesOf(t).map(normalizeSpace).join('\n')).filter(Boolean).join('\n\n').slice(0, 2000);
  }
  private day(v: string) { const d = v ? new Date(`${v} UTC`) : null; return d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : parseDateToIso(v); }
  /** The buyer: from the signature ("..., NAME IT") or the first letters of the style name (ONL, ONS, NMF, NKM, NBF). */
  private group(v: string) {
    if (/^\s*ONLY\s*(?:&|AND)\s*SONS|^\s*ONS[A-Z]/i.test(v)) return 'ONLY & SONS';
    if (/^\s*NAME\s*IT|^\s*N(?:M|K|B|L)(?:F|M|U|N)[A-Z]/i.test(v)) return 'NAME IT';
    return /^\s*ONLY(?:\s|$)|^\s*(?:ONL|CAR|KOG)[A-Z]/i.test(v) ? 'ONLY' : '';
  }
}
