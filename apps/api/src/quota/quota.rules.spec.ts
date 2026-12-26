import test from 'node:test';
import assert from 'node:assert/strict';
import { askBuyer, buyersIn, groupAlias, groupsOf, jobAlias, levelOf, limitOf, Line, lineByWords, lineFinder, monthQuota, textAlias, typesOf } from './quota.rules';

/** Names of the kind the factory uses; the figures and teams are made up. */
const line = (id: string, name: string, buyers = buyersIn(name), monthQty: number | null = 100): Line => ({ id, team: 'Team 1', leader: '', name, buyers, monthQty, devQuota: null, smsQuota: null, otherQuota: null, position: 0, active: true });
const LINES = [
  line('carma', 'ONLY - Carmakoma , Maternity'), line('osb', 'ONLY-OSB'), line('play', 'ONLY-Play'), line('jersey', 'ONL-Jersey & Sweat'), line('onlnoos', 'ONLY - NOOS'), line('onlexp', 'ONLY- CS, Express'), line('onlkids', 'ONLY-KIDS'),
  line('utgeo', 'UTG-Even & Odd, Bonprix, Carmakoma, B. Young'), line('utgaf', 'UTG-Anna Field, Zalando, Hummel'),
  line('basic', 'Name It- Basic Needs'), line('boy', 'Name It- LMTD,Boy'), line('nmtexp', 'Name It- Express + Campaign'), line('nmtnoos', 'Name It-NOOS'), line('baby', 'Name It-Baby + Girl+Guppy'),
  line('onsnoos', 'Only&Sons -NOOS, VD, D2D, License'), line('onsmain', 'Only&Sons -Jersey/Sweat-Main+Express'), line('onsjr', 'Only&Sons Junior'),
  line('ovsw', 'OVS,(Woman Dept-6198,6140,6142,230)'), line('ovsg', 'Girl Dep-222,6154,6156', ['OVS']), line('ovs61', 'Woman Dept-6111,6084,6172,71', ['OVS']), line('upim', 'UPIM(Girl)-Dept-6153,6155 (Boy) 223,226'), line('ovs9', 'Woman-Dept-903,901, Girl-Dept-227, Boy-282', ['OVS']),
  line('look', "New Look-Womens&Girls Wear-915,Mens, Leggings,Dress,Sainbury's Womens,T.M. Lewin"), line('gbx', "GBX- Maurices,Guess-Women's"), line('miss', 'ASOS-Miss Selfridge'),
];

test('buyers are read from every spelling the reports use', () => {
  assert.deepEqual(buyersIn('Only&Sons Junior'), ['Only & Sons']);
  assert.deepEqual(buyersIn("New Look-Womens, Mens,Sainbury's Womens,T.M. Lewin"), ['New Look', "Sainsbury's", 'T.M Lewin']);
  assert.deepEqual(buyersIn('GBX- Miss Shelfridge'), ['Miss Selfridge']);
  assert.deepEqual(buyersIn("GBX- Sainsburry's"), ["Sainsbury's"]);
  assert.deepEqual(buyersIn('Carmokoma'), ['ONLY']);
  assert.equal(askBuyer('NMT-Baby'), 'Name It'); assert.equal(askBuyer('Somebody new'), 'Somebody new');
});

test('the names of the reports find their line', () => {
  const want: Record<string, string> = {
    'BS-Name It - Baby (Boy + Girl)': 'baby', 'BS-Name It - Mini+Kids- Girl': 'baby', 'BS-Name It - Mini+Kids- Boy': 'boy', 'BS-Name It - Basic Needs (Boy + Girl)': 'basic', 'BS-Name It - Guppy (Boy + Girl)': 'baby', 'BS-Name It - Camp + Express': 'nmtexp', 'BS- Name It - NOOS': 'nmtnoos',
    'BS-Only & Sons (NOOS, VD, License)': 'onsnoos', 'BS-Only & Sons (Main, Express)': 'onsmain', 'BS-ONLY & SONS- Junior': 'onsjr', 'Bestseller-ONS (Junnier)-Somebody': 'onsjr',
    'BS-ONLY- (Jersey)': 'jersey', 'BS-ONLY- (Sweat)': 'jersey', 'BS-ONLY- (Express)': 'onlexp', 'BS-ONLY- Kids': 'onlkids', 'BS-ONLY- Carmokoma ': 'carma', 'BS-ONLY- Maternity ': 'carma', 'Bestseller -(ONLY) Play- Somebody': 'play', 'Bestseller-ONLY (OSB)-Somebody': 'osb',
    'ONL-JRSY Exp.': 'onlexp', 'ONL-JRSY': 'jersey', 'ONL-SWT Kids': 'onlkids', 'NMT-Guppy': 'baby', 'NMT-Noos': 'nmtnoos', Carmakoma: 'carma',
    'UTG (Even & odd, Bonprix)': 'utgeo', 'UTG (Zalando/AF)- Somebody': 'utgaf', 'UTG-AF': 'utgaf', 'UTG (Anna Field, Zign, Hummel)': 'utgaf',
    'OVS-UPIM Womens (6111, 6116)': 'ovs61', 'OVS - Girls-222 & 6150': 'ovsg', 'OVS - Girls-222 & 230 -Somebody': 'ovsg', 'OVS-Boys,UPIM Girls (223,226,6153 & 6155)': 'upim', 'OVS-Womens & Girls (903 & 227)': 'ovs9', 'OVS-UPIM Womens, Girls, Boys (6198,6140 & 230)': 'ovsw',
    'Indochine (New Look) Mens': 'look', "Indochine (Sainsbury's) Womens": 'look', 'Indochine (T.M. Lewin) Mens': 'look', 'GBX (Guess) Womens': 'gbx', 'Indochine (Maurices) Womens & Girls': 'gbx', 'Indochine (ASOS-Miss Selfridge) Womens': 'miss',
  };
  for (const [text, id] of Object.entries(want)) assert.equal(lineByWords(LINES, text)?.id, id, text);
  for (const text of ['BS-ONL', 'BS-NMT', 'OVS SPA', "GBX- ANTHONY'S", 'OVS - Womens (65,71,6142 &, 903)-Somebody', 'Texella']) assert.equal(lineByWords(LINES, text), null, text);
});

test('what the names do not say is picked, or follows the merchandiser of one line', () => {
  const learn = [1, 2, 3].map(() => ({ buyer: 'ONLY', merchandiser: 'Anna', texts: ['Bestseller-ONLY (Noos)', 'BS-ONL'] })), two = ['ONLY-OSB', 'ONLY-Play', 'ONLY-OSB'].map((t) => ({ buyer: 'ONLY', merchandiser: 'Bela', texts: [t] }));
  const mixed = ['Only & Sons Junior', 'Only & Sons Junior', 'Only & Sons Junior', 'Bestseller (Only & Sons)'].map((t) => ({ buyer: 'Only & Sons', merchandiser: 'Dora', texts: [t], told: true }));
  const aliases = new Map([[groupAlias('Name It', 'Cora'), 'boy'], [jobAlias('50011'), 'basic'], [textAlias('OVS', 'OVS SPA'), 'ovsw']]), find = lineFinder(LINES, aliases, [[...learn, ...two, ...mixed]]);
  const of = (x: Parameters<typeof find>[0]) => { const r = find(x); return [r.line?.id || null, r.how]; };
  assert.deepEqual(of({ buyer: 'ONLY', merchandiser: 'anna', texts: ['BS-ONL'] }), ['onlnoos', 'merchandiser']);
  assert.deepEqual(of({ buyer: 'ONLY', merchandiser: 'Bela', texts: ['BS-ONL'] }), [null, '']);
  assert.deepEqual(of({ buyer: 'Only & Sons', merchandiser: 'Dora', texts: ['BS-ONS'] }), [null, ''], 'a heading that names no line speaks against it');
  assert.deepEqual(of({ buyer: 'Name It', merchandiser: 'Cora', texts: ['BS-NMT'] }), ['boy', 'picked']);
  assert.deepEqual(of({ job: '50011', buyer: 'Name It', merchandiser: 'Cora', texts: ['Name it (NOOS)'] }), ['basic', 'job']);
  assert.deepEqual(of({ buyer: 'OVS', texts: ['OVS SPA'] }), ['ovsw', 'picked']);
  assert.deepEqual(of({ buyer: 'ONLY', texts: ['ONLY-Play'] }), ['play', 'name']);
  assert.deepEqual(of({ buyer: 'Guess', texts: ['Guess'] }), ['gbx', 'report']);
  assert.equal(lineFinder(LINES.map((l) => ({ ...l, active: l.id !== 'play' })), new Map())({ buyer: 'ONLY', texts: ['ONLY-Play'] }).line, null);
});

test('quota of a month follows the sales target', () => {
  const all = [line('a', 'A', [], 300), line('b', 'B', [], 100), { ...line('c', 'C', [], 900), active: false }];
  assert.equal(monthQuota(all[0], all, 200), 150); assert.equal(monthQuota(all[0], all, null), 300); assert.equal(monthQuota({ monthQty: null }, all, 200), null);
});

test('limits: no limit is not the same as nothing allowed', () => {
  assert.equal(limitOf(50, null, 1).over, false); assert.equal(limitOf(0, 0, 1).over, true); assert.deepEqual(limitOf(9, 10, 1), { used: 9, adding: 1, after: 10, quota: 10, left: 0, over: false });
  assert.deepEqual([levelOf(5, null), levelOf(5, 10), levelOf(9, 10), levelOf(10, 10), levelOf(11, 10), levelOf(1, 0)], ['none', 'free', 'near', 'full', 'over', 'over']);
  assert.deepEqual(groupsOf(typesOf('Offer + Development + PP')), ['dev', 'other']); assert.deepEqual(groupsOf(['SMS']), ['sms']);
});
