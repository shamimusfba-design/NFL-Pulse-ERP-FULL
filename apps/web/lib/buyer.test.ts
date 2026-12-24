import assert from 'node:assert/strict';
import test from 'node:test';
import { buyerName } from './buyer';

test('every spelling in the factory sheets gives one buyer', () => {
  const same: Record<string, string[]> = {
    ONLY: ['ONLY', 'Only', 'ONLY PLAY', 'ONLY-Play', 'Only Play', 'BS-ONL', 'BS-ONL-Main', 'BS-ONL-Sub', 'BS(Only)', 'BS(Only swt)', 'Bestseller (Only)', 'BS ONLY'], 'Only & Sons': ['BS-ONS', 'BS(Only & Sons)', 'Bestseller (Only & Sons)', 'Only& Sons', 'ONLY & SONS'], 'Name It': ['BS-NMT', 'Bs(Name it)', 'Besrseller (Name It)', 'Name IT', 'NAME IT'],
    OVS: ['OVS', 'OVS SPA'], UTG: ['UTG', 'UTG-AF', 'UTG-(Even & Odd)', 'United Textile (UTG)'], 'T.M Lewin': ['GBX T.M Lewin', 'GT-T.M Lewin', 'Fze T.M Lewin', 'GBX-TM Lewin'], "Anthony's": ['GBX Anthony,S', "GT-Anthony's"], "Sainsbury's": ["GBX -Sainsbury's", 'SAINSBURYS'], 'Miss Selfridge': ['Mis-Selfridge', 'GBX-Miss Shelfridge'],
  };
  for (const [name, list] of Object.entries(same)) for (const x of list) assert.equal(buyerName(x), name, x);
});
test('an unknown buyer keeps its own name', () => { assert.equal(buyerName(' New  Buyer '), 'New Buyer'); assert.equal(buyerName(null), ''); assert.equal(buyerName('Buyer 12'), 'Buyer 12'); });
