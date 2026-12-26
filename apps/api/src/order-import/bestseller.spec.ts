import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BestsellerParser } from './bestseller.parser';

// Made-up sheets in the layout of the group's PDF (">" is a tab). No real order.
const t = (s: string) => s.replace(/>/g, '\t');
const parse = (s: string, buyer?: string) => new BestsellerParser().parse(t(s), 'made-up.pdf', buyer);
const page = (no: string, n: number, body: string) => `PURCHASE ORDER\n\nNORTHERN FASHION LTD.>Print Date>March 2, 2030\n>Order no.>${no}\n>Collection>2030 5_SUMMER2 ( 2030 05-06 )\n>Page>Page ${n} of 3\n${body}\n`;
const front = (x: { style: string; name: string; qty: number; sizes?: string }) => `>Order stat. type>MAIN
>Creation date>March 1, 2030
>Changed date>March 2, 2030
>Issuer of the co.>Example A/S-DENMARK
>Destination>DENMARK
Poly bag status:
Not poly bagged
Style Information>Description
No: ${x.style}>JRS T-SHIRT
EAN: 5700000000001>SOLID COL
Name: ${x.name}
>1x1 RIB - 210 GSM
JRS NOOS>LGM: 90% Cotton, 10% Viscose
Gender: Female>Style Type:
Category: T-shirt>HS Code: 6109100010
Quantity / Price
Quantity: ${x.qty} PCS.
Price per item: 1.11 USD
Quality
Manufacture: Circular Knit>Manufacture Detail: Rib 1x1
Extended Composition
Shell : 95% Cotton - Organic, 5% Elastane
Rib: 100% Cotton
Labels>Accessories
Barcode Label: STICK00>Zipper: YK 5
Barcode Label Supplier: EXAMPLE LTD.>.YARN COUNT: 30/1
Main Label: MAIN-1>.DTF - FABRIC FAMILY: Example cotton
Main Label Supplier: ---`;
const ean = (rows: [string, string][]) => `Colour>Variant name>Size/Length>Colour code>EAN-No.\n${rows.map(([c, s], i) => `${c}>${s}>11-0000 TCX>57000000001${String(i).padStart(2, '0')}`).join('\n')}`;
const cross = (cs: string[], ss: string[]) => cs.flatMap((c) => ss.map((s) => [c, s] as [string, string]));

const two = page('NOF1000001', 1, front({ style: '15000001', name: 'ONLTEST O-NECK TOP', qty: 100 })) + page('NOF1000001', 2, `COMMENTS
Made in label in the neck
DATES
#1>WHS GERMANY>Cargo closing date (CCD)>2030-05-20>Cancel date>2030-06-03
#2>E-COM CENTRAL>Cargo closing date (CCD)>2030-05-06>Cancel date>2030-05-20
TERMS OF PAYMENT: Net 90 days
PAYMENT / TRANSPORTATION
#1>WHS>Chittagong>BY SEA>FREE CARRIER
#2>E-COM>Dhaka>BY AIR>FREE CARRIER
DISTRIBUTION
No.>Country>Assortment>Polybag>Boxes>Quantity / box>Quantity
#1>WHS>MIX 10>NO>6>10>60
GERMANY
#2>E-COM>NOOS 8>YES>5>8>40
PACKING INFORMATION
Ass.:"MIX 10" Size: 10>Total
No.  # 1
Size EU | S | M | L | 6 boxes
Length>Color + variant name>Model
Black>Basic NOOS>1>2>1>4
Balsam Green>Collection>2>2>2>6
Total
>3>4>3>10`) + page('NOF1000001', 3, `Ass.:"NOOS 8" Size: 8>Total
No.  # 2
Size EU | S | M | L | 5 boxes
Length>Color + variant name>Model
Light Grey
Basic NOOS>2>4>2>8
Melange
Total
>2>4>2>8
SUMMING UP THE PRODUCTION
ORDER TOTAL>Total
Size EU | S | M | L
Length>name>Model
Black>Basic NOOS>6>12>6>24
Balsam Green>Collection>12>12>12>36
Light Grey
Basic NOOS>10>20>10>40
Melange
Total>28>44>28>100
${ean(cross(['Black', 'Balsam Green', 'Light Grey Melange'], ['S', 'M', 'L']))}
Best regards,
A Person, ONLY`);

test('each destination comes with its own CCD, cancel date, transport, boxes and colour × size', () => {
  const p = parse(two), po = p.styles[0].orderReferences[0];
  assert.deepEqual(p.warnings, []);
  assert.equal(p.validation.status, 'VALIDATED');
  assert.equal(p.buyerCode, 'ONLY');
  assert.deepEqual(po.deliveries!.map((d) => [d.destination, d.qty, d.ccd, d.cancelDate, d.port, d.transport, d.polybag, d.boxes, d.perBox, d.pack]), [
    ['WHS GERMANY', 60, '2030-05-20', '2030-06-03', 'Chittagong', 'SEA', false, 6, 10, 'MIX 10'], ['E-COM CENTRAL', 40, '2030-05-06', '2030-05-20', 'Dhaka', 'AIR', true, 5, 8, 'NOOS 8']]);
  assert.deepEqual(po.deliveries![0].cells!.filter((c) => c.color === 'Balsam Green').map((c) => c.qty), [12, 12, 12]);
  assert.deepEqual([po.ccd, po.cancelDate], ['2030-05-06', '2030-05-20'], 'the PO is due when its first destination is due');
});

test('colour and size come from ORDER TOTAL, a colour name over two lines too', () => {
  const s = parse(two).styles[0];
  assert.deepEqual(s.colors.map((c) => [c.color, c.totalQty]), [['Black', 24], ['Balsam Green', 36], ['Light Grey Melange', 40]]);
  assert.deepEqual(s.colors[2].sizes.map((x) => [x.size, x.qty]), [['S', 10], ['M', 20], ['L', 10]]);
});

test('fabric, labels, accessories and the garment facts come along', () => {
  const s = parse(two).styles[0], sheet = s.metadata!.sheet as any;
  assert.equal(s.styleDescription, 'ONLTEST O-NECK TOP JRS NOOS');
  assert.deepEqual(sheet.description, ['JRS T-SHIRT', 'SOLID COL', '1x1 RIB - 210 GSM', 'LGM: 90% Cotton, 10% Viscose']);
  assert.deepEqual(sheet.fabrics, [{ part: 'Shell', composition: '95% Cotton - Organic, 5% Elastane', fabric: '1x1 RIB', gsm: 210, note: 'LGM: 90% Cotton, 10% Viscose' }, { part: 'Rib', composition: '100% Cotton' }]);
  assert.deepEqual(sheet.trims, [{ name: 'Barcode Label', ref: 'STICK00', supplier: 'EXAMPLE LTD.' }, { name: 'Main Label', ref: 'MAIN-1' }, { name: 'Zipper', ref: 'YK 5' }]);
  assert.deepEqual([sheet.gender, sheet.category, sheet.hsCode, sheet.knit, sheet.yarnCount, sheet.certificate], ['Female', 'T-shirt', '6109100010', 'Circular Knit, Rib 1x1', '30/1', 'Example cotton']);
  const po = s.orderReferences[0].metadata!.sheet as any;
  assert.deepEqual([po.orderDate, po.changedDate, po.issuer, po.payment, po.polybag], ['2030-03-01', '2030-03-02', 'Example A/S-DENMARK', 'Net 90 days', 'Not poly bagged']);
  assert.match(po.notes, /Made in label/);
});

const single = (no: string, name: string, sign: string, head: string, rows: string, colours: [string, string][], qty: number) => page(no, 1, front({ style: '13000001', name, qty })) + page(no, 2, `DATES
#1>WHS NORWAY>Cargo closing date (CCD)>2030-05-20>Cancel date>2030-06-03
DISTRIBUTION
#1>WHS NORWAY>SUPPLY>YES>4>5>${qty}
SUPPLEMENT PRODUCTION
Ass.:"SUPPLY W50 (#1)" Size: 5>Total
No.  # 1
Size EU | ${head} | 4 boxes
${rows}
SUMMING UP THE PRODUCTION
ORDER TOTAL>Total
Size EU | ${head}
${rows}
${ean(colours)}
Best regards,
A Person, ${sign}`);

test('NAME IT: sizes of children are read; a supply order names the pieces of all its boxes', () => {
  const sizes = ['80', '122/128', '12-18M'], p = parse(single('NIT2000001', 'NMFTEST TOP', 'NAME IT', sizes.join(' | '), 'Rose>Collection>5>10>5>20', cross(['Rose'], sizes), 20));
  assert.deepEqual([p.buyerCode, p.warnings.length, p.validation.status], ['NAME IT', 0, 'VALIDATED']);
  assert.deepEqual(p.styles[0].orderReferences[0].deliveries![0].cells, [{ color: 'Rose', size: '80', qty: 5 }, { color: 'Rose', size: '122/128', qty: 10 }, { color: 'Rose', size: '12-18M', qty: 5 }]);
});

test('ONLY & SONS: waist and length are one size', () => {
  const p = parse(single('ONS3000001', 'ONSTEST PANT', 'ONLY & SONS', '30 | 32', '32>Black>Basic>4>6>10\n34>Black>Basic>5>5>10', cross(['Black'], ['30/32', '32/32', '30/34', '32/34']), 20), 'ONLY & SONS');
  assert.equal(p.buyerCode, 'ONLY & SONS'); assert.deepEqual(p.warnings, []);
  assert.deepEqual(p.styles[0].colors[0].sizes.map((x) => [x.size, x.qty]).sort(), [['30/32', 4], ['30/34', 5], ['32/32', 6], ['32/34', 5]]);
});

test('what cannot be read or does not add up is said, never filled in', () => {
  assert.match(parse(two.replace('#2>E-COM>NOOS 8>YES>5>8>40', '#2>E-COM>NOOS 8>YES>4>8>32')).warnings.join(), /destinations add up to 92, the PO has 100/);
  assert.match(parse(two.replace('Black>Basic NOOS>6>12>6>24', 'Black>Basic NOOS>6>12>6>25')).warnings.join(), /colour and size add up to 76, the PO has 100/);
  assert.match(parse(two, 'NAME IT').warnings.join(), /order of ONLY, not of NAME IT/);
});

// The sheet of a style that has its own bill of material: the cloth is only in the description, and one label name stands there several times.
const kids = page('NOF4000001', 1, `>Order stat. type>MAIN
>Issuer of the co.>Example A/S-DENMARK
>Destination>DENMARK
>Poly bag status:
\u2709>Poly bagged - All pieces should be single poly bagged
Style Information>Description
No: 14000001>SPRING DAYS
>QUALITY AS 14000000; Composition: 80%
EAN: 5700000000002
>Cotton - Organic, 20% Cotton - Recycled -
Name: NKMTEST LS SWE
>INTERLOCK
Gender: Male
>GSM: 300
Category: Sweatshirt
Quantity / Price>Quality
Quantity: 20 PCS.>Gender: Male
Price per item: 1.11 USD>Manufacture: Circular Knit
>HS Code: Not ready for label
Composition
This order has a Bill Of Material. See BOM Order Print
Labels
If this order has an associated BOM, always follow the label specifications in the BOM. The label
information on this order print may not reflect the final requirements.
Care Label: CARE-1
Label/hangtag: INFO ORG COT: .
Label/hangtag: KID-CARE-MAIN: .
Print date: March 2, 2030`).replace('2030 5_SUMMER2 ( 2030 05-06 )', 'D2D 3 SUMMER 2030 ( D2D 3 2030 )') + page('NOF4000001', 2, `COMMENTS
Washing instruction: 40 C
Max shrinkage 5 %
Seam twist allowance: max 2 %
DATES
#1>NORWAY>2030-05-20>2030-06-03
PACKING
we would as a maximum accept 5% over shipment pr. order line.
DISTRIBUTION
#1>NORWAY>KA-10 Rose>YES>2>10>20
PACKING INFORMATION
Ass.:"KA-10 Rose" Size: 10>Total
No.  # 1
Size EU | 80 | 122/128 | 2 boxes
Rose>Collection>4>6>10
SUMMING UP THE PRODUCTION
ORDER TOTAL>Total
Size EU | 80 | 122/128
Rose>Collection>8>12>20
${ean(cross(['Rose'], ['80', '122/128']))}
Best regards,
A Person, NAME IT`);

test('NAME IT: the cloth is read from the description, and every label of the same name is kept', () => {
  const s = parse(kids).styles[0], sheet = s.metadata!.sheet as any;
  assert.deepEqual(sheet.fabrics, [{ part: 'Shell', fabric: 'INTERLOCK', composition: '80% Cotton - Organic, 20% Cotton - Recycled', gsm: 300, note: 'QUALITY AS 14000000' }]);
  assert.deepEqual(sheet.trims, [{ name: 'Care Label', ref: 'CARE-1' }, { name: 'Label/hangtag', ref: 'INFO ORG COT' }, { name: 'Label/hangtag', ref: 'KID-CARE-MAIN' }], 'no line of the small print');
  assert.deepEqual([sheet.hsCode, s.season], [undefined, 'SUMMER 2030']);
});
test('the limits that the buyer sets for wash, shrinkage, twist and over shipment are collected', () => {
  const s = parse(kids).styles[0], po = s.orderReferences[0].metadata!.sheet as any;
  assert.deepEqual((s.metadata!.sheet as any).details, [{ name: 'Wash', value: '40 °C' }, { name: 'Shrinkage', value: 'max 5%' }, { name: 'Seam twist', value: 'max 2%' }]);
  assert.deepEqual([po.overShip, po.polybag], ['max 5% per order line', 'Poly bagged - All pieces should be single poly bagged']);
});
