import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OvsParser } from './ovs.parser';
import { UtgParser } from './utg.parser';

// Made-up sheets in the layout of the buyers' PDFs (">" is a tab). No real order.
const t = (s: string) => s.replace(/>/g, '\t');

const utg = t(`Production Card>1. March 2030
UTG>Page   1
No.>10001
Order No.>BAD0001X
Item No.>900001>TEST DRESS
Tariff No.>6109100010
Customers Order No. PO0000001
Planned Start>02.03.30
Planned End>10.05.30
Expected Date>20.05.30>Price>1,10 USD
Pcs.>200
>XS>S>M>L>XL
1000/9000 White/Black 11-0000>TT1>20>40>60>50>30
>Expected
Type Pos No.>Description>Date>Pcs. Unit
Item 1>9999RA-YD>1x1 rib 95/5% cotton/elastan 240>02.03.30 METER
g/m2
Bangladesh
>1000/9000 White/Black 11-0000>200
Item 2>SHOULDERB Shoulderband  6 mm>02.03.30 METER
AND 6 MM
>1000 White>67,2
Item 3>ZA-XX-ML>Example woven label>02.03.30>PCS
LABEL
>9000 Black>210
Item 4>ZA-X-TSL>Example sizelabel>02.03.30>44/46   48/50>XS>S
For all brands
>21,00   42,0   63,0   52,5
>XL    XXL>M/L
>31,5
Item 5>ZA-XX-HT->Example hangtag>02.03.30>420 Pcs
HANGTAG
Production Card>1. March 2030
UTG>Page   2`);

test('UTG: fabric, trims with their quantity, price and CCD come from the production card', () => {
  const s = new UtgParser().parse(utg, 'made-up.pdf').styles[0], sheet = s.metadata!.sheet as any;
  assert.equal(s.orderReferences[0].ccd, '2030-05-20');
  assert.equal(s.metadata!.pricePerItem, 1.1);
  assert.equal(sheet.hsCode, '6109100010');
  assert.deepEqual(sheet.fabrics, [{ part: 'Body', fabric: '1x1 rib', composition: '95/5% cotton/elastan', gsm: 240, note: '1000/9000 White/Black 11-0000' }]);
  assert.deepEqual(sheet.trims, [{ name: 'Shoulderband 6 mm', ref: '1000 White', qty: 67.2, unit: 'METER' }, { name: 'Example woven label', ref: '9000 Black', qty: 210, unit: 'PCS' }, { name: 'Example sizelabel', qty: 210, unit: 'PCS' }, { name: 'Example hangtag', qty: 420, unit: 'PCS' }]);
});

const ovs = t(`Style Code: 000PJA000-1>Style Description: TEST SET>Creation Season: 20301
PM: X>Commodity: 90 PYJAMAS>Buying O ce: OVS BD
Department: 903 NIGHTWEAR WOMAN>Theme: X>Main Supplier: 1 NORTHERN FASHION LTD.
>Supplier Style Description: TEST SET>Main Composition: 100% COTTON
Year Period: 20301>Supply Lot: 1>Shipment Date: 14 Dec 2030>Status: 160>Style Coll Id: 1
Supplier Agreed Date: 14 Dec 2030>Del Terms: FOB>W/H Arrival Date: 02 Mar 2031>Net Cost (Local Currency): 1,11 $
Total Quantity: 100>Means of Transport: SEA>In Store Date: 15 Mar 2031
Initial agreed cost: 1,20 $>Departure port: CHITTAGONG>Comm Date: 15 Mar 2031
Total quantities per color size
1111 11-0000 TCX TEST BLUE>TEST BLUE>1234567>20>20>20>20>20>100>100>0>0>0>0>0
TECHNICAL OPTIONS
1>TEST BLUE>1111 11-0000 TCX TEST BLUE>TEST BLUE
BILL OF MATERIAL
90>INTERNAL ELASTIC
100 MAIN
10>1 Fabric>K0XXX00001 JERSEY 140>100% ORGANIC COTTON>Organic Cotton>GOTS (Example)
FABRIC
150>1 Fabric>K0XXX00002 RIB 1X1 160>COLLAR
PARTS
Colourways
90>INTERNAL ELASTIC
10>1 Fabric>K0XXX00001 JERSEY 140
20>3 Label>L1XXX00003 HT1 HEAT TRANSFER>TOP
30>4 Ticket>C1XXX00004 TO100 MAIN TAG
TECHNICAL INFORMATIONS
HEADING : 1 OVS ITALY>YEAR PERIOD :>20301
Delivery/color>Net Cost>Means of Transport>Shipment Date>In Store Date>Packing Type
TEST BLUE>1,11 $>SEA>10 Dec 2030>15 Mar 2031>Kit
>1,00 €>018 CHITTAGONG>14 Dec 2030>15 Mar 2031
>Delivery Terms>Hanging / Flat>W/A Date>20>20>20>20>20>100`);

test('OVS: bill of material, price and the dates of each market come along', () => {
  const p = new OvsParser().parse(ovs, 'made-up.pdf'), s = p.styles[0], sheet = s.metadata!.sheet as any, m = s.orderReferences[0];
  assert.deepEqual(p.warnings, []);
  assert.deepEqual([s.metadata!.pricePerItem, s.metadata!.currency, s.metadata!.departurePort], [1.11, 'USD', 'CHITTAGONG']);
  assert.deepEqual(sheet.fabrics, [{ part: 'Main fabric', fabric: 'JERSEY', gsm: 140, composition: '100% ORGANIC COTTON', note: 'GOTS (Example)' }, { part: 'COLLAR', fabric: 'RIB 1X1', gsm: 160 }]);
  assert.deepEqual(sheet.trims, [{ name: 'INTERNAL ELASTIC' }, { name: 'HT1 HEAT TRANSFER', ref: 'L1XXX00003, TOP' }, { name: 'TO100 MAIN TAG', ref: 'C1XXX00004' }]);
  assert.deepEqual([m.reference, m.ccd, (m.metadata!.sheet as any).inStoreDate, (m.metadata!.sheet as any).transport, (m.metadata!.sheet as any).port], ['ITALY', '2030-12-10', '2031-03-15', 'SEA', 'CHITTAGONG']);
});
