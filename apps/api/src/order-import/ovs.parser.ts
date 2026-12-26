import { BuyerPoParser, ImportedColor, ImportedFabric, ImportedMeasures, ImportedOrderReference, ImportedStyle, ImportedTrim, OrderImportPreview, StyleSheet } from './order-import.types';
import { clean, escapeRegExp, normalizeSpace, parseDateToIso, toInt, validateImportedStyles } from './parser-utils';

interface OvsOption { colorId: string; color: string; colorCode: string }

export class OvsParser implements BuyerPoParser {
  readonly family = 'OVS' as const;
  readonly version = '2.4.0-measurements';

  canParse(text: string) {
    return /Style Code:/i.test(text) && /OVS BD/i.test(text) && /Main Supplier:/i.test(text);
  }

  parse(source: string, sourceFileName: string): OrderImportPreview {
    const text = source.replace(/\t/g, '  '), warnings: string[] = [];
    const cost = text.match(/Net Cost \(Local Currency\):\s*([\d.,]+)\s*([$€]|[A-Z]{3})/i);
    const styleNo = normalizeSpace(text.match(/Style Code:\s*([^\s]+)/i)?.[1] || '');
    const styleDescription = normalizeSpace(text.match(/Style Description:\s*(.*?)\s+Creation Season:/i)?.[1] || '');
    const season = normalizeSpace(text.match(/Creation Season:\s*([^\s]+)/i)?.[1] || '');
    const collectionStyle = normalizeSpace(text.match(/Style Coll Id:\s*(\d+)/i)?.[1] || text.match(/COLLECTION STYLE\s*:\s*(\d+)/i)?.[1] || '');
    const lot = normalizeSpace(text.match(/Supply Lot:\s*(\d+)/i)?.[1] || text.match(/LOT\s*:\s*(\d+)/i)?.[1] || '');
    const totalQty = toInt(text.match(/Total Quantity:\s*([\d,]+)/i)?.[1]);
    const shipmentDate = parseDateToIso(text.match(/Shipment Date:\s*([0-9]{1,2}\s+[A-Za-z]{3}\s+\d{4})/i)?.[1]);
    const inStoreDate = parseDateToIso(text.match(/In Store Date:\s*([0-9]{1,2}\s+[A-Za-z]{3}\s+\d{4})/i)?.[1]);
    const supplierAgreedDate = parseDateToIso(text.match(/Supplier Agreed Date:\s*([0-9]{1,2}\s+[A-Za-z]{3}\s+\d{4})/i)?.[1]);
    const meansOfTransport = normalizeSpace(text.match(/Means of Transport:\s*(SEA|AIR|TRUCK|ROAD|RAIL)/i)?.[1] || '');
    const departurePort = normalizeSpace(text.match(/Departure port:\s*(?:\d+\s+)?([A-Z ]+?)(?=\s{2,}|Comm Date:|$)/i)?.[1] || '');

    const options = this.parseTechnicalOptions(text);
    const colors = this.parseSummaryColors(text, options, warnings);
    const parsedTotal = colors.reduce((s, c) => s + c.totalQty, 0);
    const styleTotal = totalQty || parsedTotal;
    if (totalQty && parsedTotal && totalQty !== parsedTotal) warnings.push(`OVS style ${styleNo}: Total Quantity ${totalQty} differs from color total ${parsedTotal}.`);

    const markets = this.parseMarketAllocations(text, options, shipmentDate, colors, warnings);
    if (!markets.length) warnings.push('OVS Country/Market allocation could not be parsed; style total is available but market-wise selection needs review.');

    const marketTotal = markets.reduce((s, x) => s + x.totalQty, 0);
    if (marketTotal && styleTotal && marketTotal !== styleTotal) warnings.push(`OVS style ${styleNo}: Country/Market total ${marketTotal} differs from style total ${styleTotal}.`);

    const style: ImportedStyle = {
      styleNo,
      styleDescription: styleDescription || undefined,
      season: season || undefined,
      totalQty: styleTotal,
      colors,
      orderReferences: markets,
      metadata: {
        collectionStyle: collectionStyle || undefined,
        lot: lot || undefined,
        ovsPoRule: 'NO_TRADITIONAL_PO',
        allocationUnit: 'COUNTRY_MARKET',
        supplierAgreedDate,
        inStoreDate,
        meansOfTransport: meansOfTransport || undefined,
        departurePort: departurePort || undefined,
        pricePerItem: cost ? Number(cost[1].replace(',', '.')) : undefined,
        currency: cost ? ({ $: 'USD', '€': 'EUR' } as Record<string, string>)[cost[2]] || cost[2] : undefined,
        sheet: this.sheet(source),
      },
    };
    const styles = [style];
    const validation = validateImportedStyles(styles, warnings);
    return {
      buyerCode: 'OVS', parserFamily: this.family, parserVersion: this.version,
      sourceFileName, styles, warnings, validation,
      sourceMetadata: { ovsPoRule: 'Style Code is the style identifier. There is no traditional PO; Country/Market is the operational allocation selector.' },
    };
  }

  /** Fabrics come from the bill of material (it has the composition), labels and tags from the colourways page, where a name is on one line. */
  private sheet(text: string): StyleSheet {
    const part = (from: RegExp, to: RegExp) => { const rest = text.split(from)[1] || ''; return rest.split(to)[0].split(/\r?\n/).map((l) => l.match(/^\d+\t/) ? l.split('\t').map(normalizeSpace) : []).filter((c) => c.length > 1); };
    const say = (re: RegExp) => normalizeSpace(text.match(re)?.[1] || '') || undefined;
    const fabrics = part(/^BILL OF MATERIAL.*$/m, /^Colourways|^TECHNICAL INFORMATIONS/m).filter((c) => /Fabric$/i.test(c[1])).map((c) => {
      const m = (c[2] || '').match(/^(?:[A-Z0-9]{8,}\s+)?(.*?)(?:\s+(\d{2,3}))?$/)!, rest = c.slice(3), composition = rest.find((x) => /\d\s*%/.test(x));
      const use = rest[0] && rest[0] !== composition ? rest[0] : undefined;
      return clean({ part: use || 'Main fabric', fabric: m[1], gsm: Number(m[2]) || undefined, composition, note: composition ? rest.slice(rest.indexOf(composition) + 1).pop() : undefined }) as ImportedFabric;
    });
    const trims = part(/^Colourways.*$/m, /^TECHNICAL INFORMATIONS|^COMPOSITION/m).filter((c) => !/Fabric$/i.test(c[1])).map((c) => {
      const [name, place] = /^\d+ \w+$/.test(c[1]) ? [c[2] || c[1], c[3]] : [c[1], c[2]], m = name.match(/^((?=\D*\d)[A-Z0-9]{8,})\s+(.+)$/);
      return clean({ name: m?.[2] || name, ref: [m?.[1], place].filter(Boolean).join(', ') }) as ImportedTrim;
    });
    return clean({ category: say(/Commodity:\s*(?:\d+\s+)?([^\t\n]+)/i), set: /(?:^|\t)Style:[ \t]*[^\t\n]*\bSET\b|Pieces\/Set:[ \t]*[2-9]/im.test(text) || undefined, gender: say(/Department:\s*(?:\d+\s+)?([^\t\n]+)/i), fabrics: fabrics.length ? fabrics : undefined, trims: trims.length ? trims : undefined, ...this.garment(text) });
  }

  /** Fit, neck, sleeve and so on, and the measurement chart of every garment of the set. */
  private garment(text: string): Pick<StyleSheet, 'details' | 'measures'> {
    const name = (v: string) => v.charAt(0).toUpperCase() + v.slice(1).toLowerCase(), fit = normalizeSpace(text.match(/\bFit:[ \t]*([^\t\n:]+)(?=\t|\n|$)/i)?.[1] || '');
    const said = (text.match(/^TECHNICAL INFORMATIONS[\s\S]*?^Type\tValue[^\n]*\n([\s\S]*?)^Printed By/m)?.[1] || '').split(/\r?\n/).map((l) => l.split('\t').map(normalizeSpace)).filter((c) => c[0] && c[1] && !/^(?:no|title|text)$/i.test(c[1]));
    const details = [...(fit ? [{ name: 'Fit', value: fit }] : []), ...said.map((c) => ({ name: name(c[0]), value: c[1] }))];
    const measures = text.split(/^GRADING\t/m).slice(1).map((part): ImportedMeasures => {
      const lines = part.split(/^Printed By/m)[0].split(/\r?\n/).map((l) => l.split('\t').map(normalizeSpace).filter(Boolean)), at = lines.findIndex((c) => c[0] === 'POM'), sizes = at < 0 ? [] : lines[at].slice(lines[at].findIndex((c) => /^Tol/i.test(c)) + 1);
      const rows = !sizes.length ? [] : lines.slice(at + 1).flatMap((c) => {
        const cm = c.slice(-sizes.length).map((v) => (/^\d+(?:[.,]\d+)?$/.test(v) ? Number(v.replace(',', '.')) : NaN)), mid = c.slice(2, -sizes.length); if (c.length < sizes.length + 2 || cm.some(Number.isNaN)) return [];
        // Between the name and the sizes: a comment, the tolerance and the X of a revised point.
        const tol = mid.map((v) => v.match(/^(\d+(?:[.,]\d+)?)(?:\s*X)?$/)?.[1]).find(Boolean), comment = mid.find((v) => /[a-z]{2}/i.test(v));
        return [{ point: [`${c[0]} ${c[1]}`, comment].filter(Boolean).join(', ').slice(0, 80), ...(Number(tol) ? { tol: Number(tol!.replace(',', '.')) } : {}), spec: Object.fromEntries(sizes.map((s, i) => [s, cm[i]])) }];
      });
      return { garment: (lines.find((c) => /^\d+ [A-Z]/.test(c[0] || ''))?.[0] || '').replace(/^\d+\s+/, ''), rows };
    }).filter((m) => m.rows.length);
    return { details: details.length ? details : undefined, measures: measures.length ? measures : undefined };
  }

  private parseTechnicalOptions(text: string): OvsOption[] {
    const start = text.search(/TECHNICAL OPTIONS/i);
    if (start < 0) return [];
    const section = text.slice(start, Math.min(text.length, start + 9000));
    const re = /^\s*\d+\s+(.+?)\s+(\d{4})\s+(\d{2}-\d{4}\s+TCX)\s+/gmi;
    const options: OvsOption[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(section))) {
      const color = normalizeSpace(m[1]);
      if (!options.some(x => x.colorId === m![2])) options.push({ color, colorId: m[2], colorCode: `${m[2]} ${normalizeSpace(m[3])}` });
    }
    return options;
  }

  private parseSummaryColors(text: string, options: OvsOption[], warnings: string[]): ImportedColor[] {
    const pageOneEnd = text.indexOf('\f') >= 0 ? text.indexOf('\f') : Math.min(text.length, 16000);
    const firstPage = text.slice(0, pageOneEnd);
    const results: ImportedColor[] = [];
    const summaryStart = firstPage.search(/Total quantities per color size/i);
    const summarySection = summaryStart >= 0 ? firstPage.slice(summaryStart) : firstPage;

    for (const option of options) {
      const colorIdx = summarySection.search(new RegExp('\\b' + escapeRegExp(option.colorId) + '\\b'));
      if (colorIdx < 0) continue;
      const window = summarySection.slice(colorIdx, Math.min(summarySection.length, colorIdx + 1400));
      const itemCodeMatch = window.match(/\b(\d{7})\b/);
      if (!itemCodeMatch) {
        warnings.push('OVS ' + option.color + ': item code was not found in the page-1 summary.');
        continue;
      }

      const afterItem = window.slice((itemCodeMatch.index || 0) + itemCodeMatch[0].length);
      // Depending on the PDF extractor, table cells may be on one line or
      // emitted as separate lines. Read numeric cells until the next item code.
      const nextItemCode = afterItem.search(/\b\d{7}\b/);
      const rowText = nextItemCode >= 0 ? afterItem.slice(0, nextItemCode) : afterItem;
      const nums = (rowText.match(/\b\d+\b/g) || []).map(Number);
      if (nums.length < 12) {
        warnings.push('OVS ' + option.color + ': page-1 summary row is incomplete (expected size total and six market allocations).');
        continue;
      }

      const sizeValues = nums.slice(0, 5);
      const rowTotal = nums[5];
      if (sizeValues.reduce((sum, qty) => sum + qty, 0) !== rowTotal) {
        warnings.push('OVS ' + option.color + ': page-1 size quantities do not reconcile with color total.');
        continue;
      }
      results.push({
        color: option.color,
        colorCode: option.colorCode,
        totalQty: rowTotal,
        sizes: ['S', 'M', 'L', 'XL', 'XXL'].map((size, idx) => ({ size, qty: sizeValues[idx] || 0 })),
        metadata: { itemCode: itemCodeMatch[1], marketTotals: nums.slice(6, 12) },
      });
    }

    if (!results.length) warnings.push('OVS page-1 color/size summary could not be parsed automatically.');
    return results;
  }

  private parseMarketAllocations(text: string, options: OvsOption[], defaultShipmentDate: string | undefined, summaryColors: ImportedColor[], warnings: string[]): ImportedOrderReference[] {
    // pdf-parse layout extraction does not reliably preserve form-feed/page separators.
    // Segment by the OVS HEADING markers themselves instead of treating the whole
    // document as one page. This is important because a Product Brief can contain
    // OVS ITALY + WARM + INDIA + MIDDLE EAST + COLD + REPL. HUB DUBAI in one PDF.
    const sections = this.findMarketSections(text);
    const refs: ImportedOrderReference[] = [];

    for (const { market, section } of sections) {
      const colorMap = new Map<string, ImportedColor>();
      for (const option of options) {
        const colorLine = new RegExp(`^\\s*${escapeRegExp(option.color)}\\s+\\d+[,.]\\d+\\s+\\$.*$`, 'gmi');
        let m: RegExpExecArray | null;
        while ((m = colorLine.exec(section))) {
          const slice = section.slice(m.index, Math.min(section.length, m.index + 1800));
          let qtyValues: number[] | null = null;
          for (const line of slice.split(/\r?\n/)) {
            const all = (line.match(/\b\d+\b/g) || []).map(Number);
            if (all.length < 6) continue;
            const v = all.slice(-6);
            if (v.slice(0, 5).reduce((sum, n) => sum + n, 0) === v[5]) { qtyValues = v; break; }
          }
          if (!qtyValues) continue;
          const nums = qtyValues;
          const existing = colorMap.get(option.color) || {
            color: option.color,
            colorCode: option.colorCode,
            totalQty: 0,
            sizes: ['S','M','L','XL','XXL'].map(size => ({ size, qty: 0 })),
            metadata: {},
          };
          existing.sizes = existing.sizes.map((x, i) => ({ ...x, qty: x.qty + nums[i] }));
          existing.totalQty += nums[5];
          colorMap.set(option.color, existing);
        }
      }

      const colors = Array.from(colorMap.values()).filter(c => c.totalQty > 0);
      if (!colors.length) {
        warnings.push(`OVS ${market}: market heading found but Color × Size allocation could not be parsed.`);
        continue;
      }
      const day = '([0-9]{1,2}\\s+[A-Za-z]{3}\\s+\\d{4})', row = [...section.matchAll(new RegExp(`[$€]\\s+(SEA|AIR|TRUCK|ROAD|RAIL)\\s+${day}\\s+${day}`, 'gi'))];
      const earliest = (k: number) => row.map((r) => parseDateToIso(r[k])).filter(Boolean).sort()[0];
      const shipmentDate = earliest(2) || parseDateToIso(section.match(new RegExp(`Shipment Date\\s+${day}`, 'i'))?.[1]) || defaultShipmentDate;
      const marketInStoreDate = earliest(3) || parseDateToIso(section.match(new RegExp(`In Store Date\\s+${day}`, 'i'))?.[1]);
      const port = normalizeSpace(section.match(/[$€]\s+\d{3}\s+([A-Z][A-Z ]*?)\s+\d{1,2}\s/i)?.[1] || '');
      const price = Number(section.match(/\s(\d+[.,]\d+)\s+\$\s+(?:SEA|AIR|TRUCK|ROAD|RAIL)\b/i)?.[1].replace(',', '.')) || undefined, hangs = section.match(new RegExp(`\\b(FOB|FCA|CIF|DDP|CFR)\\s+[A-Z]+\\s+${day}`));
      const marketCommercialDate = parseDateToIso(section.match(/Commercial Date\s+([0-9]{1,2}\s+[A-Za-z]{3}\s+\d{4})/i)?.[1]);
      refs.push({
        reference: this.marketReferenceName(market),
        referenceType: 'MARKET',
        market: this.marketReferenceName(market),
        destination: this.marketReferenceName(market),
        totalQty: colors.reduce((s, c) => s + c.totalQty, 0),
        shipmentDate,
        ccd: shipmentDate,
        colors,
        metadata: { sourceRule: 'OVS Product Brief Country/Market allocation; not a traditional PO.', sourceMarketHeading: market, inStoreDate: marketInStoreDate, commercialDate: marketCommercialDate, pricePerItem: price, sheet: clean({ warehouseDate: parseDateToIso(hangs?.[2]), inStoreDate: marketInStoreDate, transport: row[0]?.[1]?.toUpperCase(), port, terms: hangs?.[1] }) },
      });
    }

    const marketOrder = ['OVS ITALY','OVS WARM','OVS INDIA','OVS MIDDLE EAST','OVS COLD','REPL. HUB DUBAI'];
    refs.sort((a, b) => marketOrder.indexOf(String((a.metadata as any)?.sourceMarketHeading || '')) - marketOrder.indexOf(String((b.metadata as any)?.sourceMarketHeading || '')));

    // Validate each parsed market total against the page-1 market columns when available.
    if (summaryColors.length) {
      const expected = new Map<string, number>();
      marketOrder.forEach((name, idx) => expected.set(name, summaryColors.reduce((sum, color) => sum + Number((color.metadata as any)?.marketTotals?.[idx] || 0), 0)));
      for (const ref of refs) {
        const sourceMarket = String((ref.metadata as any)?.sourceMarketHeading || '');
        const exp = expected.get(sourceMarket);
        if (exp !== undefined && exp !== ref.totalQty) warnings.push(`OVS ${ref.reference}: parsed market total ${ref.totalQty} differs from page-1 market total ${exp}.`);
      }
    }
    return refs;
  }

  private findMarketSections(text: string): Array<{ market: string; section: string }> {
    const matches: Array<{ market: string; start: number }> = [];
    const headingRe = /HEADING\s*:?\s*(?:\d+\s*)?(OVS\s+ITALY|OVS\s+WARM|OVS\s+INDIA|OVS\s+MIDDLE(?:\s+EAST)?|OVS\s+COLD|REPL\.?\s*HUB(?:\s+DUBAI)?)/gi;
    let match: RegExpExecArray | null;
    while ((match = headingRe.exec(text))) {
      let market = this.cleanMarketName(match[1]);
      if (/^OVS\s+MIDDLE\b/.test(market)) market = 'OVS MIDDLE EAST';
      if (/^REPL\.?\s*HUB\b/.test(market)) market = 'REPL. HUB DUBAI';
      if (!matches.some(x => x.market === market && Math.abs(x.start - match!.index) < 50)) matches.push({ market, start: match.index });
    }

    matches.sort((a, b) => a.start - b.start);
    return matches.map((x, i) => ({
      market: x.market,
      section: text.slice(x.start, i + 1 < matches.length ? matches[i + 1].start : text.length),
    }));
  }

  private marketReferenceName(market: string) {
    // OVS has no conventional PO number: use the country/market label in the
    // reference field and retain the original PDF heading in metadata.
    const names: Record<string, string> = {
      'OVS ITALY': 'ITALY',
      'OVS INDIA': 'INDIA',
      'OVS WARM': 'WARM',
      'OVS COLD': 'COLD',
      'OVS MIDDLE EAST': 'MIDDLE EAST',
      'REPL. HUB DUBAI': 'DUBAI',
    };
    return names[market] || market;
  }

  private cleanMarketName(value: string) {
    return normalizeSpace(value).replace(/^\d+\s*/, '').replace(/\s+/g, ' ').trim().toUpperCase();
  }
}
