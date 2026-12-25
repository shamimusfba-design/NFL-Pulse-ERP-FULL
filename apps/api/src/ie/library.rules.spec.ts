import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, titleOf } from './library.rules';

test('item and sub item come from the words of IE', () => {
  const of = (...w: string[]) => { const c = classify(...w); return `${c.itemGroup} · ${c.subItem}`; };
  assert.deepEqual(['SS TEE ( SS T Shirt Bk Tape ) Nk Rib Servicing', 'LS o nk TS', 'SS V Nk Top ( SS T Shirt )', 'SS TOP ( SS T Shirt ) Roll Sleeve', 'CAPSL TOP', 'SS TOP TEE FL NK 1st Shoulder', 'LS T shirt W Placket & Btn'].map((w) => of(w)),
    ['T-shirt · SS O-neck, rib servicing', 'T-shirt · LS O-neck', 'T-shirt · SS V-neck', 'T-shirt · SS roll sleeve', 'T-shirt · Cap sleeve O-neck', 'T-shirt · SS FL neck', 'T-shirt · LS placket']);
  assert.deepEqual(['LS Sweat Shirt W Cuff & Btm Rib Crew Nk', 'LS swt hoody w cuff btm rib', 'Hood Jacket With Zipper', 'SS Polo Shirt', 'SEERSUCKER SS SHIRT Collar', 'LS BODY BOX', 'SUNSUIT BOX', 'Tank Dress With Panel', 'Tank Top Kids', 'Lds Camisole W Strap'].map((w) => of(w)),
    ['Sweatshirt · LS O-neck', 'Hoodie / Jacket · LS pullover', 'Hoodie / Jacket · Zipper', 'Polo · SS', 'Shirt · SS', 'Bodysuit · LS O-neck', 'Sunsuit / Romper · Sunsuit', 'Dress · Tank basic', 'Tank top · Basic', 'Tank top · Strap']);
  assert.deepEqual(['SWEAT SHORTS Pant With Out Pocket Drawsting', 'swt pant w side pkt drawstring', 'HW Legging', 'elasted legging', 'MINI SKIRT Skort', 'SHORTS With Pocket Top & Bottom Set', ''].map((w) => of(w)),
    ['Shorts · Without pocket', 'Pant · With pocket', 'Legging · High waist', 'Legging · Basic', 'Skirt · Without pocket', 'Set · Top and shorts', ' · ']);
  assert.deepEqual(['NAMEONE NIGHT SUIT LS', 'HEADBAND With Bow', 'LS Cardigan w full placket btn', 'NAMEHOWELPANT BOX Coin Pocket', 'SWEAT PANT Leg Cuff SND Pocket', 'LS Tee Nk Rib Tuck Plazu Sleeve', 'SS TS and Swt shorts w drawstring', 'SS SMOCK DRESS', 'LS Hood Jacket W Kangaroo Pocket', 'SS Polo Band Collar Shel Fabric', 'SS Shirt Item Chest Pocket OL Collar', 'BOAT TEE With Out Sleeve', 'HALTER BIB NK TANK TOP'].map((w) => of(w)),
    ['Night suit · LS', 'Hat / Bib · Headband', 'Cardigan · LS button', 'Pant · With pocket', 'Pant · With cuff, with pocket', 'T-shirt · LS O-neck, rib tuck', 'Set · SS top and shorts', 'Dress · SS smock', 'Hoodie / Jacket · LS pullover', 'Polo · SS self fabric collar', 'Shirt · SS, pocket', 'T-shirt · Sleeveless O-neck', 'Tank top · Halter neck']);
});
test('the file name without job, style and ending', () => {
  assert.equal(titleOf('Jo  & Style # 91001 & TEE-77  NAME SS TEE ( Bk Tape ) - 7.48.xls'), 'NAME SS TEE ( Bk Tape ) - 7.48');
  assert.equal(titleOf('Job & Style #  & 1234567 NAME SS TEE 7.40 - 1.xls'), 'NAME SS TEE 7.40 - 1');
  assert.equal(titleOf('Style & Job # 91001 + 91002 &  111 + 222 NAME DRESS.xlsx'), 'NAME DRESS');
});
