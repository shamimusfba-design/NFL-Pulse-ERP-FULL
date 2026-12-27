/**
 * Process loss from knitting to finished fabric, by the factory's matrix (Section Wise Matrix of Excess Requirement, 04-Aug-22, part A).
 * The one place that holds these figures; the web uses this file too. No database here: figures that the factory changed come in as `set`.
 * Greige = finished ÷ (1 − loss). The losses of the steps are added together, then the quantity of the colour is looked at.
 */
export type LossRow = { key: string; name: string; /** white, average and black shade; one figure where the shade makes no difference */ pct: [number, number, number] | [number] };
/** The column "with enzyme" where the matrix has one, else the one without. */
export const LOSS_ROWS: LossRow[] = [
  { key: 'COMBED', name: 'Cotton combed', pct: [12, 12, 8] }, { key: 'CARDED', name: 'Cotton carded', pct: [12, 12, 9] }, { key: 'OPEN_END', name: 'Cotton open end', pct: [10, 9, 5] },
  { key: 'COMPACT', name: 'Compact cotton', pct: [10, 10, 6] }, { key: 'RIB', name: 'Cotton rib', pct: [10, 9, 6] }, { key: 'GREY_MELANGE', name: 'Grey melange', pct: [11] },
  { key: 'COTTON_MELANGE', name: 'Cotton melange', pct: [8] }, { key: 'BINDING', name: 'Cotton, polyester binding', pct: [8, 8, 7] }, { key: 'CVC', name: 'CVC', pct: [6, 6, 5] }, { key: 'PC', name: 'PC', pct: [6, 6, 5] },
  { key: 'POLYESTER', name: 'Polyester', pct: [3, 3, 2] }, { key: 'VISCOSE', name: 'Viscose', pct: [10, 10, 7] }, { key: 'COTTON_MODAL', name: 'Cotton modal', pct: [12, 11, 8] }, { key: 'MODAL', name: 'Modal, Tencel, lyocell', pct: [6] },
  { key: 'PV', name: 'PV', pct: [5, 5, 4] }, { key: 'VP', name: 'VP', pct: [5, 5, 3] }, { key: 'YARN_DYED', name: 'Yarn dyed', pct: [4] }, { key: 'YARN_DYED_VISCOSE', name: 'Yarn dyed viscose', pct: [7] },
  { key: 'GARMENT_DYE', name: 'RFD for garment dyeing', pct: [4] }, { key: 'COLLAR', name: 'Collar and cuff', pct: [2] },
];
/** Added to the loss of the fabric, or taken off it. */
export const LOSS_EXTRAS: { key: string; name: string; pct: number }[] = [
  { key: 'PEACH', name: 'Peach', pct: 3 }, { key: 'BRUSH', name: 'Brush', pct: 4 }, { key: 'PEACH_BRUSH', name: 'Peach and brush', pct: 6 }, { key: 'SPANDEX', name: 'Spandex', pct: 1 },
  { key: 'SMALL', name: 'Colour below 200 kg', pct: 3 }, { key: 'MID', name: 'Colour 1,500 to 3,000 kg', pct: -1 }, { key: 'BIG', name: 'Colour above 3,000 kg', pct: -1.5 },
];
export type LossSet = Record<string, number>;
export type LossInput = {
  /** what is known of the fabric: name, composition, yarn count */ fabric: string; composition?: string | null; count?: string | null; /** Body, Rib, Collar */ part?: string | null; colour?: string | null;
  /** AOP, Peach Finish, Brush, Y/D as the order names them */ finishing?: string | string[] | null; yarnDyed?: boolean;
  /** finished kg of the colour in the whole order; without it the quantity changes nothing */ colourKg?: number | null;
};
export type Loss = { pct: number; row: string; /** what makes up the %, for people to read */ parts: { name: string; pct: number }[]; /** false: nothing in the text tells what fabric it is */ known: boolean; /** taken for granted because the text does not say it */ assumed: string[] };

const ELASTIC = /spandex|elast|lycra|elasthan|\bsp\b|\b[fh]fl\b|(^|[\s/.])l\//i;
const SHADES = ['white', 'average', 'black'];
/** 0 white, 1 average, 2 black. */
export const lossShade = (colour?: string | null) => { const c = String(colour || ''); return /\bblack\b/i.test(c) ? 2 : /white|\begret\b|\becru\b|cloud dancer|\bsnow|\brfd\b/i.test(c) ? 0 : 1; };

/** The percentages of a composition, with the elastic yarn left out. */
function mix(t: string) {
  const m = { cotton: 0, poly: 0, viscose: 0, modal: 0 }, KIND: [keyof typeof m, RegExp][] = [['modal', /modal|tencel|lyocell/i], ['viscose', /vis/i], ['poly', /poly|pes/i], ['cotton', /cott|ctn|co\b/i]];
  for (const [, pct, word] of t.matchAll(/(\d{1,3}(?:\.\d+)?)\s*%\s*((?:[a-z.-]+\s+){0,2}?(?:cotton|ctn|poly\w*|viscose|vis|modal|tencel|lyocell))/gi)) { const k = KIND.find(([, re]) => re.test(word)); if (k) m[k[0]] += Number(pct); }
  return m;
}
function rowOf(x: LossInput): { key: string; known: boolean; assumed: string[] } {
  const t = [x.fabric, x.composition, x.count].filter(Boolean).join(' '), fin = [x.finishing || ''].flat().join(' '), all = `${t} ${fin}`, m = mix(t), got = (key: string) => ({ key, known: true, assumed: [] as string[] });
  if (/collar|cuff|flat ?knit/i.test(`${x.part || ''} ${t}`)) return got('COLLAR');
  const viscose = m.viscose > 0 || /\bvis(cose)?\b/i.test(t), modal = m.modal > 0 || /modal|tencel|lyocell/i.test(t), poly = m.poly > 0 || /polyester|\bpoly\b/i.test(t);
  if (x.yarnDyed || /\by\s*\/\s*d\b|yarn[ -]?dye/i.test(all)) return got(viscose ? 'YARN_DYED_VISCOSE' : 'YARN_DYED');
  if (/\brfd\b|(gmt|garment) ?dy/i.test(`${all} ${x.colour || ''}`)) return got('GARMENT_DYE');
  if (/top c(tn|otton)|binding/i.test(t)) return got('BINDING');
  if (/\bpv\b/i.test(t) || (viscose && m.poly >= 50)) return got('PV');
  if (/\bvp\b/i.test(t) || (m.viscose >= 50 && m.poly > 0)) return got('VP');
  if (/\bcm\b/i.test(t) || (modal && (m.cotton > 0 || /cotton|\bctn\b/i.test(t)))) return got('COTTON_MODAL');
  if (modal) return got('MODAL');
  if (/\bcvc\b/i.test(t) || (m.poly > 0 && m.cotton >= 50)) return got('CVC');
  if (/\bpc\b/i.test(t) || (m.poly > 0 && m.cotton > 0)) return got('PC');
  if (/gr[ea]y mel/i.test(`${t} ${x.colour || ''}`)) return got('GREY_MELANGE');
  if (viscose && !m.cotton) return got('VISCOSE');
  if (poly && !m.cotton && !/cotton|\bctn\b/i.test(t)) return got('POLYESTER');
  if (/mel+ange/i.test(`${t} ${x.colour || ''}`)) return got('COTTON_MELANGE');
  // Cotton. The reports name only the structure when it is plain cotton.
  const cotton = m.cotton > 0 || /cotton|\bctn\b|\bcb\b|\bcd\b|comb|card|organic|\borg\b|\bbci\b/i.test(t), structure = /rib|jersey|\/\s*j\b|\bj\b|terry|fleece|interlock|pique|\bpk\b|lacost|lacust|waffle|seersucker|slub|ottoman|jac/i.test(`${t} ${x.part || ''}`), assumed = cotton ? [] : ['100% cotton'];
  const cot = (key: string) => ({ key, known: cotton || structure, assumed });
  if (/\brib\b/i.test(`${t} ${x.part || ''}`)) return cot('RIB');
  if (/compact/i.test(t)) return cot('COMPACT');
  if (/open ?end|\bo\/?e\b|rotor/i.test(t)) return cot('OPEN_END');
  if (/comb|\bcb\b/i.test(t)) return cot('COMBED');
  if (/card|\bcd\b/i.test(t)) return cot('CARDED');
  return { ...cot('COMBED'), assumed: [...assumed, 'combed'] };
}

/** Loss % of one colour of one fabric. */
export function fabricLoss(x: LossInput, set: LossSet = {}): Loss {
  const { key, known, assumed } = rowOf(x), row = LOSS_ROWS.find((r) => r.key === key)!, i = row.pct.length > 1 ? lossShade(x.colour) : 0;
  const parts = [{ name: row.pct.length > 1 ? `${row.name}, ${SHADES[i]}` : row.name, pct: set[lossKey(key, i)] ?? row.pct[i]! }];
  const extra = (k: string) => { const e = LOSS_EXTRAS.find((r) => r.key === k)!; parts.push({ name: e.name, pct: set[k] ?? e.pct }); };
  const yd = key.startsWith('YARN_DYED');
  if (key !== 'COLLAR') {
    const text = [x.fabric, x.composition, x.count, x.finishing || ''].flat().filter(Boolean).join(' '), peach = !yd && /peach|carbon|sueded/i.test(text), brush = /brush/i.test(text); // yarn dyed fabric needs nothing more for peach
    if (peach && brush) extra('PEACH_BRUSH'); else if (peach) extra('PEACH'); else if (brush) extra('BRUSH');
    // The rows of yarn dyed fabric hold their own figure for spandex and for a small colour.
    if (!yd && ELASTIC.test(text)) extra('SPANDEX');
    const kg = Number(x.colourKg) || 0; if (!yd && kg > 0) { if (kg < 200) extra('SMALL'); else if (kg > 3000) extra('BIG'); else if (kg >= 1500) extra('MID'); }
    if (ENZYME.has(key)) assumed.push('with enzyme');
  }
  return { pct: Math.max(0, Math.round(parts.reduce((a, p) => a + p.pct, 0) * 100) / 100), row: key, parts, known, assumed };
}
/** Rows where the matrix has another figure without enzyme. No sheet says which orders are washed with enzyme; the factory's own knitting orders fit "with". */
const ENZYME = new Set(['COMBED', 'CARDED', 'GREY_MELANGE', 'COTTON_MELANGE', 'COMPACT']);
/** Under which name a changed figure is kept. */
export const lossKey = (row: string, shade: number) => { const r = LOSS_ROWS.find((l) => l.key === row); return r && r.pct.length > 1 ? `${row}:${shade}` : row; };

/** Whole kg to knit or to dye for a finished quantity. */
export function greigeKg(finishKg: number, lossPct: number) {
  if (lossPct < 0 || lossPct >= 100) throw new Error('Loss % must be between 0 and 99.9');
  return Math.ceil(finishKg / (1 - lossPct / 100) - 1e-9);
}
