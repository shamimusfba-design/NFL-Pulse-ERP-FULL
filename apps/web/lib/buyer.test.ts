import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { buyerName } from './buyer';

test('every spelling in the factory sheets gives one buyer', () => {
  const same: Record<string, string[]> = {
    ONLY: ['ONLY', 'Only', 'ONLY PLAY', 'ONLY-Play', 'Only Play', 'BS-ONL', 'BS-ONL-Main', 'BS-ONL-Sub', 'BS(Only)', 'BS(Only swt)', 'Bestseller (Only)', 'BS ONLY', 'Only Sw', 'ONL-Play', 'ONL-JRSY Kids', 'ONL-SWT Exp.'], 'Only & Sons': ['BS-ONS', 'BS(Only & Sons)', 'Bestseller (Only & Sons)', 'Only& Sons', 'ONLY & SONS', 'ONS-Junior'], 'Name It': ['NMT-Baby', 'BS-NMT', 'Bs(Name it)', 'Besrseller (Name It)', 'Name IT', 'NAME IT'],
    OVS: ['OVS', 'OVS SPA'], UTG: ['UTG', 'UTG-AF', 'UTG-(Even & Odd)', 'United Textile (UTG)'], 'T.M Lewin': ['GBX T.M Lewin', 'GT-T.M Lewin', 'Fze T.M Lewin', 'GBX-TM Lewin'], "Anthony's": ['GBX Anthony,S', "GT-Anthony's"], "Sainsbury's": ["GBX -Sainsbury's", 'SAINSBURYS'], 'Miss Selfridge': ['Mis-Selfridge', 'GBX-Miss Shelfridge', 'Mis Serfridge', 'GBX ASSOS-MISS Selfridge'], 'New Look': ['GBX N.Look', 'GBX Trading (New Look)', 'GT-New Look'], Maurices: ['GBX Trading (Maurices)', 'MAURICES'],
  };
  for (const [name, list] of Object.entries(same)) for (const x of list) assert.equal(buyerName(x), name, x);
});
test('an unknown buyer keeps its own name', () => { assert.equal(buyerName(' New  Buyer '), 'New Buyer'); assert.equal(buyerName(null), ''); assert.equal(buyerName('Buyer 12'), 'Buyer 12'); assert.equal(buyerName('GBX'), 'GBX'); });
test('the server reads the names the same way', () => assert.equal(readFileSync(new URL('./buyer.ts', import.meta.url), 'utf8'), readFileSync(new URL('../../api/src/buyer-name.ts', import.meta.url), 'utf8')));
