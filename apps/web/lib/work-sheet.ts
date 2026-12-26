// The work order sheet: which columns every kind has, how it is counted, and what is missing before it is given out.
// apps/api/src/work-orders/sheet.ts and apps/web/lib/work-sheet.ts are the same file; a test compares them.
export const KINDS = ['TRIMS', 'PRINTING', 'EMBROIDERY', 'DYEING', 'KNITTING', 'YARN_DYEING'] as const;
export type Kind = (typeof KINDS)[number];
export type Line = {
  styleId: string; job: string; item: string; colour: string; size: string; unit: string; /** yarn count, lot */ count: string; /** width, dia or GSM */ width: string; part: string;
  /** what is needed: pieces, cones, or grey kg */ qty: number; /** extra ordered above it, % */ extra: number; /** finished kg that has to come back */ finish: number; rolls: number; price: number; remarks: string;
  /** the merchandiser's trims list line */ checklistLineId?: string;
};
export type SheetJob = { styleId: string; job: string; buyer: string; style: string; name: string; collection: string; qty: number; merchandiser: string; pos: { po: string; qty: number; ship: string }[] };
export type Sheet = {
  issueDate: string; closeDate: string; supplier: string; address: string; contact: string; payment: string; /** where the goods go */ delivery: string; currency: 'BDT' | 'USD'; /** price of one piece or of a dozen */ per: 'pcs' | 'dz';
  item: string; notes: string; terms: string[]; jobs: SheetJob[]; lines: Line[];
};
export type Column = 'item' | 'colour' | 'size' | 'count' | 'width' | 'part' | 'qty' | 'extra' | 'order' | 'unit' | 'rolls' | 'finish';
type KindInfo = { name: string; title: string; prefix: string; columns: [Column, string][]; signs: [string, string][]; wide?: boolean };

const TRIMS_SIGNS: [string, string][] = [['Accepted by', 'Supplier'], ['Prepared by', 'Merchandising'], ['Checked by', 'Team Leader'], ['Approved by', 'DGM']];
export const KIND: Record<Kind, KindInfo> = {
  TRIMS: { name: 'Trims & accessories', title: 'Purchase / Work Order Sheet - Trims & Accessories', prefix: 'TR', signs: TRIMS_SIGNS, columns: [['item', 'Item description'], ['colour', 'Colour'], ['size', 'Size'], ['unit', 'Unit'], ['qty', 'Required'], ['extra', 'Extra %'], ['order', 'Order qty']] },
  PRINTING: { name: 'Printing', title: 'Work Order Sheet - Printing', prefix: 'PR', signs: TRIMS_SIGNS, columns: [['item', 'Print description'], ['part', 'Garment part'], ['colour', 'Colour'], ['qty', 'Pcs']] },
  EMBROIDERY: { name: 'Embroidery', title: 'Work Order Sheet - Embroidery', prefix: 'EM', signs: TRIMS_SIGNS, columns: [['item', 'Embroidery description'], ['part', 'Garment part'], ['count', 'Stitches'], ['colour', 'Colour'], ['qty', 'Pcs']] },
  DYEING: { name: 'Dyeing & finishing', title: 'Dyeing & Finishing Work Order', prefix: 'DY', wide: true, signs: [['Received & accepted by', 'Dyeing factory'], ['Prepared by', 'Planning & Control'], ['Checked by', 'Deputy Manager / Sr. Officer'], ['Authorized by', 'GM-Dyeing & Finishing']], columns: [['item', 'Fabric'], ['colour', 'Colour'], ['part', 'Part'], ['width', 'Finish width'], ['qty', 'Grey kg'], ['rolls', 'Rolls'], ['finish', 'Minimum finish kg']] },
  KNITTING: { name: 'Knitting', title: 'Work Order Sheet - Knitting', prefix: 'KN', wide: true, signs: [['Accepted by', 'Knitting factory'], ['Prepared by', 'Knitting'], ['Checked by', 'Deputy Manager'], ['Approved by', 'DGM / GM']], columns: [['item', 'Fabric'], ['colour', 'Colour'], ['count', 'Yarn count and lot'], ['width', 'Dia / GSM'], ['qty', 'Grey kg']] },
  YARN_DYEING: { name: 'Yarn dyeing', title: 'Purchase / Work Order Sheet - Yarn Dyeing', prefix: 'YD', signs: [['Accepted by', 'Manufacturer'], ['Prepared by', 'APO / PO / SPO'], ['Checked by', 'Deputy Manager'], ['Authorized by', 'Manager'], ['Approved by', 'DGM / GM / Director']], columns: [['count', 'Yarn count'], ['colour', 'Colour'], ['item', 'Approved shade / LD no.'], ['qty', 'Grey yarn kg']] },
};

/** The factory's address as the factory wrote it (2026-12-26): on top of every sheet, and where the goods go unless the sheet says otherwise. */
export const ADDRESS = 'Plot - 17, Dakhin Panishail, EPZ - Kaliakoir Road (P.O. # 1349), Zirani, Kashimpur, Gazipur';
export const DELIVERY = `Northern Fashions Ltd., Factory: ${ADDRESS}`;
export const PAYMENTS = ['LC', 'TT', 'Cheque', 'Cash/IOU'];

const GOODS = [
  'Quality should be as per approved specimen/sample.',
  'Supplier has to pay penalty for late delivery of the goods.',
  'Goods must be AZO, Chlorinated Benzenes and Toluenes, allergenic disperse dyes, heavy metal, Nickel, Lead, Carcinogenic dyes, PVC, PVDC, Phthalate, formaldehyde, DMF and APEO free. It must follow the Chemical Restriction Manual of the buyer, to avoid claim for hazardous chemicals.',
  'The supplier will be liable for any claim due to failure of the above-mentioned chemical test or quality problem.',
  'All goods must be produced according to Product Class-1, OEKOTEX 100.',
  'Supplier has to send the "Test Report" before delivery of the goods.',
];
/** The conditions of the factory's own sheets. Printing, embroidery and knitting have no sheet of their own yet. */
export const TERMS: Record<Kind, string[]> = {
  TRIMS: GOODS,
  PRINTING: ['Bulk starts only after the strike-off is approved and the wash test is passed.', ...GOODS, 'Rejected and missing panels are deducted from the bill.'],
  EMBROIDERY: ['Bulk starts only after the sample is approved.', ...GOODS, 'Rejected and missing panels are deducted from the bill.'],
  DYEING: ['Fabric shrinkage must be within 5%.', 'GSM has to be within tolerance (+/-5).', 'Fabric hand feel should be good.', 'Fabric twisting must be within 2%.', 'Colour fastness should be 4-5 (water, wash, perspiration, light, wet rub, dry rub, etc.).', 'Dyeing should be according to OEKO-TEX STD-100 Class 1. Dyed goods must be azo free.', 'AOP fabric finish with hydrophilic softener.', 'Finish fabric should be delivered as per our quality requirement.', 'Process loss should be as per our agreed matrix and allowances.', 'We provide greige on finish qty as per our agreed matrix and allowances.', 'Bill will be as per actual work quantity done.'],
  KNITTING: ['Yarn lots must not be mixed.', 'Dia, GSM and stitch length should be as per the approved sample.', 'Every roll must carry job, colour, yarn lot, machine and weight.', 'Fabric is accepted after 4-point inspection.', 'Unused yarn has to be returned with the last delivery.', 'Bill will be as per actual quantity received.'],
  YARN_DYEING: ['Colour fastness to washing/water should be 4-5 and cross staining should be grade 4-5.', 'Yarn quality should be as per approved swatches and lab dips.', 'Batch to batch colour matching should be 4-5.', 'Batch to batch "Shade Band Swatch" must be submitted for approval.', 'AZO and APEO free and free from allergenic disperse dyes.', 'PH value range should be 5 to 6.', 'Factory will be liable for any claim due to failure of the above instructions.'],
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const UNIT: Partial<Record<Kind, string>> = { PRINTING: 'pcs', EMBROIDERY: 'pcs', DYEING: 'kg', KNITTING: 'kg', YARN_DYEING: 'kg' };
export const unitOf = (kind: Kind, l: Pick<Line, 'unit'>) => UNIT[kind] || l.unit || 'pcs';
/** What is ordered: the need and the extra. Whole pieces and cones, never less than the need. */
export function orderQty(kind: Kind, l: Pick<Line, 'qty' | 'extra' | 'unit'>) {
  const n = kind === 'TRIMS' ? l.qty * (1 + l.extra / 100) : l.qty;
  return /^kgs?$/i.test(unitOf(kind, l)) ? round2(n) : Math.ceil(Math.round(n * 1e6) / 1e6);
}
export const amountOf = (kind: Kind, l: Line, per: Sheet['per'] = 'pcs') => round2((orderQty(kind, l) * l.price) / ((kind === 'PRINTING' || kind === 'EMBROIDERY') && per === 'dz' ? 12 : 1));
export function totals(kind: Kind, s: Pick<Sheet, 'lines' | 'per'>) {
  const add = (f: (l: Line) => number) => round2(s.lines.reduce((a, l) => a + f(l), 0)), units = [...new Set(s.lines.map((l) => unitOf(kind, l)))];
  // Cones and pieces are not one figure.
  return { qty: units.length > 1 ? null : add((l) => l.qty), order: units.length > 1 ? null : add((l) => orderQty(kind, l)), unit: units.length === 1 ? units[0] : '', finish: add((l) => l.finish), rolls: add((l) => l.rolls), amount: add((l) => amountOf(kind, l, s.per)) };
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'], TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function words(n: number, steps: [number, string][]): string {
  for (const [size, name] of steps) if (n >= size) return [words(Math.floor(n / size), steps), name, words(n % size, steps)].filter(Boolean).join(' ');
  return n < 20 ? ONES[n] : [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(' ');
}
/** Taka in crore and lac, dollars in million and thousand. */
export function inWords(amount: number, currency: Sheet['currency']) {
  const all = Math.round(amount * 100), whole = Math.floor(all / 100), part = all % 100;
  const say = (n: number) => words(n, currency === 'BDT' ? [[1e7, 'Crore'], [1e5, 'Lac'], [1000, 'Thousand'], [100, 'Hundred']] : [[1e9, 'Billion'], [1e6, 'Million'], [1000, 'Thousand'], [100, 'Hundred']]) || 'Zero';
  return currency === 'BDT' ? `${say(whole)} Taka${part ? ` and ${say(part)} Paisa` : ''} Only` : `US Dollar ${say(whole)}${part ? ` and Cents ${say(part)}` : ''} Only`;
}

/** What still has to be filled in before the sheet can be given to the supplier. */
export function missing(kind: Kind, s: Sheet): string {
  if (!s.supplier) return 'Supplier is required';
  if (!s.lines.length) return 'Add at least one line';
  const bad = s.lines.findIndex((l) => !(l.qty > 0)); if (bad >= 0) return `Line ${bad + 1} has no quantity`;
  if (kind !== 'YARN_DYEING') { const no = s.lines.findIndex((l) => !l.item); if (no >= 0) return `Line ${no + 1} has no description`; }
  if (!s.closeDate) return 'Delivery date is required';
  if (s.closeDate < s.issueDate) return 'Delivery date is before the issue date';
  return '';
}
