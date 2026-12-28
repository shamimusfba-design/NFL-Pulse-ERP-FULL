import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSampleOrder, readSampleOrders } from './sample-order.parser';

// A made-up sheet in the layout of the buyer's PDF (">" is a tab). No real order.
const t = (s: string) => s.replace(/>/g, '\t');
const top = (no: string, page: number) => `\n>SAMPLE ORDER\nTEST FACTORY LTD.>Print Date>May 2, 2030\n>Order no.>${no}\n>Collection>2031-2 SPRING ( 2031-2SPRI )\n>Page>Page ${page} of 2\n`;
const so = (no: string, sign: string) => t(`>SAMPLE ORDER
>Print date>May 2, 2030
TEST FACTORY LTD.
>Order no.>${no}
>Collection>2031-2 SPRING ( 2031-2SPRI )
>Creation date>May 1, 2030
>Portal date>May 2, 2030
BESTSELLER A/S
Style Information>Quality
No: 10000001>GSM: 170
>YARN DYED
Name: TESTNAME BOXY SS
TEE
Gender: Men
Category: T-shirt
Quantity / Price
Quantity: 90 PCS.
>Manufacture Detail: Single Jersey
Composition
100% Cotton
Labels
Main Label: TEST-1
Print date
COMMENTS
COL #4 AUTUMN 31 PLEASE SEND 50 PIECES IN TOTAL
DATES
# 1>Red Rock>20>Meeting sales sample>Test Office>2030-06-10
# 2>Red Rock>50>Sales sample>Test Office>2030-06-10
# 3>Sea>20>Sales sample>Test Office>2030-06-10
PACKING
ORDER TOTAL>Total
Size EU | M | L
Length>Color + variant name>Business Model
Red Rock Stripes:WHITE
>Collection>30>40>70
SAND/LONG NAME
Sea>Collection>0>20>20
Total>30>60>90
Colour>Variant name>Size/Length>Colour code>EAN-No.
Red Rock>Stripes:WHITE>M>11-1111 TCX>1000000000001
SAND/LONG NA
ME
Red Rock>Stripes:WHITE>L>11-1111 TCX>1000000000002
SAND/LONG NA
ME
${top(no, 2)}Sea>L>22-2222 TCX>1000000000003
Best regards,
Test Person, ${sign}`);

test('a sample order gives the work order its style, colours and pieces', () => {
  const text = so('SO1000001ONS', 'ONLY & SONS'); assert.ok(isSampleOrder(text)); const [o, ...more] = readSampleOrders(text); assert.equal(more.length, 0);
  assert.deepEqual([o.orderNo, o.buyer, o.styleNo, o.styleName, o.item, o.received, o.kind], ['SO1000001ONS', 'Only & Sons', '10000001', 'TESTNAME BOXY SS TEE', 'T-shirt', '2030-05-02', 'SMS']);
  assert.deepEqual([o.year, o.collNo, o.season], ['2031', '2', 'SPRING'], 'the head of the order counts, not the comments');
  assert.deepEqual([o.fabric, o.gsm, o.composition, o.trims], ['Single Jersey, yarn dyed', '170', '100% Cotton', 'Main Label: TEST-1']);
  assert.deepEqual(o.colours, [{ color: 'Red Rock Stripes:WHITE SAND/LONG NAME', code: '11-1111 TCX', size: 'M', qty: 30 }, { color: 'Red Rock Stripes:WHITE SAND/LONG NAME', code: '11-1111 TCX', size: 'L', qty: 40 }, { color: 'Sea', code: '22-2222 TCX', size: 'L', qty: 20 }]);
  assert.deepEqual([o.split, o.arrival], ['Meeting sales sample 20 pcs, Sales sample 70 pcs', ['2030-06-10']]);
  assert.equal(o.warnings.length, 2, o.warnings.join('; ')); assert.match(o.warnings.join(), /say 50 pcs, the order has 90.*collection 4/);
});
test('the three brands share the sheet, and pieces that do not add up are told', () => {
  assert.deepEqual([['SO1NMT', 'NAME IT'], ['SO2ONL', 'ONLY'], ['SO3ONS', 'x'], ['SO4', 'NAME IT']].map(([no, sign]) => readSampleOrders(so(no, sign))[0].buyer), ['Name It', 'ONLY', 'Only & Sons', 'Name It']);
  assert.match(readSampleOrders(so('SO1ONS', '').replace('Quantity: 90', 'Quantity: 95'))[0].warnings.join(), /add up to 90 pcs, the order has 95/);
  assert.equal(readSampleOrders(so('SO1ONS', '') + '\n' + so('SO2ONS', '')).length, 2);
  assert.equal(isSampleOrder('PURCHASE ORDER\nOrder no. 1 BESTSELLER'), false);
});
