import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, titleOf } from './library.rules';

test('item and sub item come from the words of IE', () => {
  const of = (...w: string[]) => { const c = classify(...w); return `${c.itemGroup} · ${c.subItem}`; };
  assert.deepEqual(['SS TEE ( SS T Shirt Bk Tape ) Nk Rib Servicing', 'LS o nk TS', 'SS V Nk Top ( SS T Shirt )', 'SS TOP ( SS T Shirt ) Roll Sleeve', 'CAPSL TOP', 'SS TOP TEE FL NK 1st Shoulder', 'LS T shirt W Placket & Btn'].map((w) => of(w)),
    ['T-shirt · SS O-neck, rib servicing', 'T-shirt · LS O-neck', 'T-shirt · SS V-neck', 'T-shirt · SS roll sleeve', 'T-shirt · Cap sleeve O-neck', 'T-shirt · SS FL neck', 'T-shirt · LS placket']);
  assert.deepEqual(['LS Sweat Shirt W Cuff & Btm Rib Crew Nk', 'LS swt hoody w cuff btm rib', 'Hood Jacket With Zipper', 'SS Polo Shirt', 'SEERSUCKER SS SHIRT Collar', 'LS BODY BOX', 'SUNSUIT BOX', 'Tank Dress With Panel', 'Tank Top Kids', 'Lds Camisole W Strap'].map((w) => of(w)),
    ['Sweatshirt · LS O-neck', 'Hoodie / Jacket · LS pullover', 'Hoodie / Jacket · Zipper', 'Polo · SS', 'Shirt · SS', 'Bodysuit · LS O-neck', 'Sunsuit / Romper · ', 'Dress · Tank', 'Tank top · Basic', 'Tank top · Strap']);
  assert.deepEqual(['SWEAT SHORTS Pant With Out Pocket Drawsting', 'swt pant w side pkt drawstring', 'HW Legging', 'elasted legging', 'MINI SKIRT Skort', 'SHORTS With Pocket Top & Bottom Set', ''].map((w) => of(w)),
    ['Shorts · Without pocket', 'Pant · With pocket', 'Legging · High waist', 'Legging · Basic', 'Skirt · Basic', 'Set · ', ' · ']);
});
test('the file name without job, style and ending', () => {
  assert.equal(titleOf('Jo  & Style # 91001 & TEE-77  NAME SS TEE ( Bk Tape ) - 7.48.xls'), 'NAME SS TEE ( Bk Tape ) - 7.48');
  assert.equal(titleOf('Style & Job # 91001 + 91002 &  111 + 222 NAME DRESS.xlsx'), 'NAME DRESS');
});
