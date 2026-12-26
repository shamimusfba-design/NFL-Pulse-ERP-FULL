import { BuyerPoParser, ImportedColor, ImportedFabric, ImportedStyle, ImportedTrim, OrderImportPreview, StyleSheet } from './order-import.types';
import { clean, normalizeSpace, parseDateToIso, toInt, validateImportedStyles } from './parser-utils';

export class UtgParser implements BuyerPoParser {
  readonly family = 'UTG' as const;
  readonly version = '1.2.0-order-as-style';

  canParse(text: string) {
    return /Production Card/i.test(text) && /\bUTG\b/i.test(text) && /Order No\./i.test(text);
  }

  parse(text: string, sourceFileName: string): OrderImportPreview {
    const warnings: string[] = [];
    const productionCardNo = normalizeSpace(text.match(/^\s*No\.\s+([^\s]+)/mi)?.[1] || '');
    const orderNo = normalizeSpace(text.match(/^\s*Order No\.\s+([^\s]+)/mi)?.[1] || '');
    const customerOrderNo = normalizeSpace(text.match(/^\s*Customers? Order No\.\s+([^\s]+)/mi)?.[1] || '');
    const itemMatch = text.match(/^\s*Item No\.\s+(\S+)\s+(.+?)\s*$/mi);
    const itemNo = normalizeSpace(itemMatch?.[1] || '');
    const styleDescription = normalizeSpace(itemMatch?.[2] || '');
    // The factory calls a UTG style by its order number (BAD....); the item number of the buyer stays in the metadata.
    const styleNo = orderNo || itemNo || productionCardNo || '';
    const tariffNo = normalizeSpace(text.match(/^\s*Tariff No\.\s+([^\s]+)/mi)?.[1] || '');
    const plannedStart = parseDateToIso(text.match(/Planned Start\s+([0-9.\/-]+)/i)?.[1]);
    const plannedEnd = parseDateToIso(text.match(/Planned End\s+([0-9.\/-]+)/i)?.[1]);
    const expectedDate = parseDateToIso(text.match(/Expected Date\s+([0-9.\/-]+)/i)?.[1]);
    const totalQty = toInt(text.match(/^\s*Pcs\.\s+([\d,]+)/mi)?.[1]);
    const priceMatch = text.match(/Price\s+([\d,.]+)\s+([A-Z]{3})/i);
    const price = priceMatch ? Number(priceMatch[1].replace(',', '.')) : undefined;
    const currency = priceMatch?.[2]?.toUpperCase();

    const { sizes, colors } = this.parseColorSize(text);
    const parsedTotal = colors.reduce((s, c) => s + c.totalQty, 0);
    if (!colors.length) warnings.push('UTG Production Card color/size grid could not be parsed automatically.');
    if (totalQty && parsedTotal && totalQty !== parsedTotal) warnings.push(`UTG order ${orderNo || styleNo}: Pcs ${totalQty} differs from parsed color/size total ${parsedTotal}.`);
    const effectiveTotal = totalQty || parsedTotal;

    const orderRef = orderNo || customerOrderNo || productionCardNo || styleNo;
    const style: ImportedStyle = {
      styleNo,
      styleDescription: styleDescription || undefined,
      totalQty: effectiveTotal,
      colors,
      orderReferences: [{
        reference: orderRef,
        referenceType: 'ORDER',
        totalQty: effectiveTotal,
        shipmentDate: expectedDate,
        ccd: expectedDate,
        colors,
        metadata: {
          productionCardNo: productionCardNo || undefined,
          orderNo: orderNo || undefined,
          customerOrderNo: customerOrderNo || undefined,
          itemNo: itemNo || undefined,
          plannedStart,
          plannedEnd,
          expectedDate,
          tariffNo: tariffNo || undefined,
          price,
          currency,
          sizeColumns: sizes,
        },
      }],
      metadata: {
        productionCardNo: productionCardNo || undefined,
        orderNo: orderNo || undefined,
        customerOrderNo: customerOrderNo || undefined,
        itemNo: itemNo || undefined,
        plannedStart,
        plannedEnd,
        expectedDate,
        tariffNo: tariffNo || undefined,
        price,
        pricePerItem: price,
        currency,
        sheet: clean({ hsCode: tariffNo, forQty: effectiveTotal, ...this.items(text) }),
      },
    };
    const styles = [style];
    const validation = validateImportedStyles(styles, warnings);
    return {
      buyerCode: 'UTG',
      parserFamily: this.family,
      parserVersion: this.version,
      sourceFileName,
      styles,
      warnings,
      validation,
      sourceMetadata: { utgRule: 'Production Card Order No is the operational order/PO selector; Customers Order No is preserved as source metadata.' },
    };
  }

  /** The "Item 1, Item 2" lines: a cloth has its weight in g/m2; a trim has its quantity on its own line, per colour or per size. */
  private items(text: string): StyleSheet {
    const table = text.split(/^\s*Type\s+Pos[^\n]*$/mi).slice(1).join('\n').replace(/^Production Card[\s\S]*?(?=^Item \d|$(?![\s\S]))/gmi, ''), number = (v: string) => Number(v.replace(',', '.'));
    const fabrics: ImportedFabric[] = [], trims: ImportedTrim[] = [];
    for (const block of table.split(/^(?=Item \d+\t)/m).filter((b) => /^Item \d/.test(b))) {
      const [head, ...rest] = block.split(/\r?\n/).filter((l) => l.trim()), cells = head.split('\t').slice(1).map(normalizeSpace), at = cells.findIndex((c) => /^\d{2}\.\d{2}\.\d{2}\b/.test(c)); if (at < 1) continue;
      // The code and the description stand so close that they are sometimes one cell.
      const name = at > 1 ? cells.slice(1, at).join(' ') : cells[0].replace(/^(?:\d{4}\S*|[A-Z0-9]+-[A-Z0-9-]+|[A-Z]{8,})\s+/, ''), tail = cells.slice(at).join(' ');
      const colours = rest.map((l) => l.match(/^\t([^\t]*[A-Za-z][^\t]*)\t([\d.]+(?:,\d+)?)$/)).filter(Boolean).map((m) => ({ color: normalizeSpace(m![1]), qty: number(m![2]) }));
      const cloth = normalizeSpace(`${name} ${rest.filter((l) => !l.startsWith('\t')).join(' ')}`), gsm = cloth.match(/(\d{2,3})\s*g(?:\/m2|\b)/i);
      if (/METER|KG/i.test(tail) && gsm) {
        const before = normalizeSpace(cloth.slice(0, gsm.index)), pct = before.search(/\d{1,3}(?:\/\d{1,3})*\s*%/), print = /\bAOP\b/i.test(name) ? ' AOP' : '';
        fabrics.push(clean({ part: '', fabric: `${pct < 0 ? before : normalizeSpace(before.slice(0, pct))}${print}`, composition: pct < 0 ? '' : before.slice(pct), gsm: Number(gsm[1]), note: colours.map((c) => c.color).join(', ') }) as ImportedFabric);
        continue;
      }
      const own = tail.match(/^\S+\s+([\d.]+)\s+Pcs/i), perSize = rest.filter((l) => /^[\t ]*\d+,\d+(?:[\t ]+\d+(?:,\d+)?)*[\t ]*$/.test(l)).flatMap((l) => l.trim().split(/\s+/).map(number));
      const qty = own ? number(own[1]) : [...colours.map((c) => c.qty), ...perSize].reduce((a, b) => a + b, 0);
      trims.push(clean({ name, ref: colours.map((c) => c.color).join(', '), qty: Math.round(qty * 100) / 100 || undefined, unit: /METER/i.test(tail) ? 'METER' : 'PCS' }) as ImportedTrim);
    }
    fabrics.forEach((f, i) => { f.part = fabrics.length === 1 ? 'Body' : `Fabric ${i + 1}`; });
    return clean({ fabrics: fabrics.length ? fabrics : undefined, trims: trims.length ? trims : undefined });
  }

  private parseColorSize(text: string): { sizes: string[]; colors: ImportedColor[] } {
    const lines = text.split(/\r?\n/);
    const pcsIndex = lines.findIndex(line => /^\s*Pcs\.\s+/i.test(line));
    if (pcsIndex < 0) return { sizes: [], colors: [] };

    let sizes: string[] = [];
    let headerIndex = -1;
    for (let i = pcsIndex + 1; i < Math.min(lines.length, pcsIndex + 10); i++) {
      const tokens = lines[i].trim().split(/\s+/).filter(Boolean);
      const sizeTokens = tokens.filter(t => /^(?:XXXS|XXS|XS|S|M|L|XL|2XL|3XL|4XL|5XL|\d{2,3}\/\d{2,3}|\d+-\d+Y)$/i.test(t));
      if (sizeTokens.length >= 3) {
        sizes = sizeTokens.map(x => x.toUpperCase());
        headerIndex = i;
        break;
      }
    }
    if (!sizes.length || headerIndex < 0) return { sizes: [], colors: [] };

    const colors: ImportedColor[] = [];
    for (let i = headerIndex + 1; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*Expected\s*$/i.test(line) || /^\s*Type\s+Pos/i.test(line)) break;
      const trimmed = line.trim();
      if (!trimmed) continue;
      const first = trimmed.match(/^(\d{4}(?:\/\d{4})?)\s+(.+)$/);
      if (!first) continue;

      const restTokens = first[2].trim().split(/\s+/);
      const trailing: number[] = [];
      let idx = restTokens.length - 1;
      let internalRef = '';
      if (idx >= 0 && !/^\d+$/.test(restTokens[idx])) {
        internalRef = restTokens[idx];
        idx--;
      }
      while (idx >= 0 && /^\d+$/.test(restTokens[idx]) && trailing.length < sizes.length) {
        trailing.unshift(Number(restTokens[idx]));
        idx--;
      }
      if (!trailing.length) continue;
      const description = normalizeSpace(restTokens.slice(0, Math.max(0, idx + 1)).join(' '));
      const qtys = [...trailing, ...Array(Math.max(0, sizes.length - trailing.length)).fill(0)].slice(0, sizes.length);
      const total = qtys.reduce((s, n) => s + n, 0);
      colors.push({
        color: description || first[1],
        colorCode: first[1],
        totalQty: total,
        sizes: sizes.map((size, n) => ({ size, qty: qtys[n] || 0 })),
        metadata: { internalColorRef: internalRef || undefined },
      });
    }
    return { sizes, colors };
  }
}
