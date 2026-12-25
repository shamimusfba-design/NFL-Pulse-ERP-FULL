import * as XLSX from 'xlsx';
import { classify } from './library.rules';

/** One garment of the CM chart. CM is US$ a dozen; `Bulk` is the price from `bulkFrom` pieces a style. */
/** Cutting and packing minutes of a garment. The chart counts them in its SMV, the bulletin of the sewing line does not. */
export type CutPack = { cutting: number; packing: number };
export type CmRow = { no: string; garment: string; smv: number; child: number | null; childBulk: number | null; adult: number | null; adultBulk: number | null; cutPack?: Partial<Record<Wear, CutPack>> };
/** What is added a dozen for long sleeve, cut and sew, washing and so on. */
export type CmExtra = { name: string; from: number; to: number };
export type CmChart = { date: string | null; bulkFrom: number; rows: CmRow[]; extras: CmExtra[] };
export type Wear = 'CHILD' | 'ADULT';
/** What IE or merchandising chose for a job; without it the ERP chooses the garment and the wear. */
export type CmChoice = { garment?: string; wear?: Wear; extras?: { name: string; cm: number }[] };

const text = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const num = (v: unknown) => { const n = typeof v === 'number' ? v : Number(text(v).replace(/[$,]/g, '') || NaN); return Number.isFinite(n) && n > 0 ? n : null; };
const cents = (v: number) => Math.round(v * 100) / 100;

function chartDate(rows: unknown[][]) {
  for (const cell of rows.slice(0, 6).flat()) {
    const m = text(cell).match(/date\W*(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/i); if (!m) continue;
    const iso = `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; if (!Number.isNaN(Date.parse(iso))) return iso;
  }
  return null;
}
/** "A: For LS add $ 0.60/Dz", "B: For Cut & Sew add $ 1.20 to $2.40/Dz depending on complication" */
function extraOf(cell: string): CmExtra | null {
  const m = cell.match(/^[A-Z]\s*[:.)]\s*For (.+?)\s*(?:both\s*)?(?:add\s*)?\$\s*(\d*\.?\d+)(?:\s*(?:to|-)\s*\$?\s*(\d*\.?\d+))?\s*\/\s*dz/i); if (!m) return null;
  const from = Number(m[2]); return { name: text(m[1]).replace(/\s+,/g, ','), from, to: m[3] ? Number(m[3]) : from };
}

/** The factory's "Style Wise Garment SMV & CM" sheet. Of two price blocks the first is used: the second is the old one. */
export function readCmChart(book: XLSX.WorkBook): (CmChart & { sheet: string; skipped: number }) | null {
  const parts = readCutPack(book);
  for (const sheet of open(book)) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[sheet], { header: 1, raw: true, defval: '' });
    const top = rows.findIndex((r) => r.some((c) => /garment description/i.test(text(c))) && r.some((c) => /^smv\b/i.test(text(c)))); if (top < 0) continue;
    const head = rows[top].map(text), name = head.findIndex((h) => /garment description/i.test(h)), smv = head.findIndex((h) => /^smv\b/i.test(h));
    const at: Partial<Record<'child' | 'childBulk' | 'adult' | 'adultBulk', number>> = {}; let last: 'child' | 'adult' | null = null, bulkFrom = 0;
    head.forEach((h, i) => {
      if (i <= smv || !h) return;
      const bulk = /order quantity/i.test(h) ? Number((h.replace(/[,\s]/g, '').match(/\d+/) || [])[0]) : 0;
      if (/order quantity/i.test(h)) { if (last && at[`${last}Bulk`] === undefined) at[`${last}Bulk`] = i; if (bulk) bulkFrom ||= bulk; last = null; return; }
      const kind = /child|kid/i.test(h) ? 'child' : /\bmen|women|adult/i.test(h) ? 'adult' : null; last = null;
      if (kind && at[kind] === undefined) { at[kind] = i; last = kind; }
    });
    if (at.child === undefined && at.adult === undefined) continue;
    const list: CmRow[] = [], extras: CmExtra[] = []; let skipped = 0;
    for (const r of rows.slice(top + 1)) {
      const extra = r.map((c) => extraOf(text(c))).find(Boolean); if (extra) { extras.push(extra); continue; }
      const garment = text(r[name]), minutes = num(r[smv]), get = (k: keyof typeof at) => (at[k] === undefined ? null : num(r[at[k]!])); if (!garment || !num(r[name - 1])) continue;
      const row = { no: text(r[name - 1]), garment: garment.slice(0, 160), smv: minutes || 0, child: get('child'), childBulk: get('childBulk'), adult: get('adult'), adultBulk: get('adultBulk') };
      if (!minutes || (!row.child && !row.adult) || list.some((x) => x.garment === row.garment)) skipped++; else { const cutPack = parts?.rows.get(row.no); list.push({ ...row, smv: cents(minutes), ...(cutPack && { cutPack }) }); }
    }
    if (list.length) return { sheet, date: chartDate(rows), bulkFrom, rows: list, extras, skipped };
  }
  return null;
}

/** Sheets that Excel shows: the factory hides its old charts in the same file. */
const open = (book: XLSX.WorkBook) => book.SheetNames.filter((_, i) => !book.Workbook?.Sheets?.[i]?.Hidden);
/** "Revised Cutting & Finishing SMV": cutting, sewing and packing minutes by garment for men, women and children. It has no prices. */
export function readCutPack(book: XLSX.WorkBook): { sheet: string; date: string | null; rows: Map<string, NonNullable<CmRow['cutPack']>> } | null {
  for (const sheet of open(book)) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[sheet], { header: 1, raw: true, defval: '' }), top = rows.findIndex((r) => r.some((c) => /garment description/i.test(text(c))) && r.some((c) => /smv\W*cutting/i.test(text(c)))); if (top < 0) continue;
    const head = rows[top].map(text), name = head.findIndex((h) => /garment description/i.test(h)), at = head.flatMap((h, i) => (/smv\W*cutting/i.test(h) ? [{ child: /child|kid/i.test(h), cut: i, pack: head.findIndex((x, k) => k > i && /^packing/i.test(x)) }] : [])).filter((x) => x.pack > 0), out = new Map<string, NonNullable<CmRow['cutPack']>>();
    for (const r of rows.slice(top + 1)) {
      const no = text(r[name - 1]); if (!text(r[name]) || !num(r[name - 1])) continue;
      // Men and women have one price in the chart: the minutes of the first of the two that is filled count.
      const of = (child: boolean) => { const a = at.find((x) => x.child === child && num(r[x.cut])); return a && { cutting: num(r[a.cut])!, packing: num(r[a.pack]) || 0 }; }, CHILD = of(true), ADULT = of(false);
      if (CHILD || ADULT) out.set(no, { ...(CHILD && { CHILD }), ...(ADULT && { ADULT }) });
    }
    if (out.size) return { sheet, date: chartDate(rows), rows: out };
  }
  return null;
}

/** Children's wear by the words of the buyer and the garment. */
export const wearOf = (...words: (string | null | undefined)[]): Wear => (/\b(kids?|child(ren)?s?|girls?|boys?|baby|babies|infants?|toddlers?|newborn|name ?it|n[bkm][fmnu][a-z]*|nl[fm][a-z]*|k[mo]g[a-z]*|g[bkm][mf][a-z]*|mini)\b/i.test(words.filter(Boolean).join(' ')) ? 'CHILD' : 'ADULT');
/** The garment of the chart for a job: the same item first, then the same sleeve, then the nearest SMV. */
export function chartRow(rows: CmRow[], smv: number, garment: string): { row: CmRow; sameItem: boolean } | null {
  if (!rows.length || !(smv > 0)) return null;
  const kind = (g: string) => { const c = classify(g); return c.itemGroup === 'Sunsuit / Romper' ? { ...c, itemGroup: 'Bodysuit' } : c; }, want = kind(garment), sleeve = (s: string) => (s.match(/^(LS|SS|Sleeveless|Cap sleeve)\b/) || [''])[0], same = want.itemGroup && want.itemGroup !== 'Other' ? rows.filter((r) => kind(r.garment).itemGroup === want.itemGroup) : [];
  const arm = same.filter((r) => sleeve(kind(r.garment).subItem) === sleeve(want.subItem)), from = arm.length ? arm : same.length ? same : rows;
  return { row: from.reduce((a, r) => (Math.abs(r.smv - smv) < Math.abs(a.smv - smv) ? r : a)), sameItem: same.length > 0 };
}
export type CmResult = { garment: string; chartSmv: number; chartCm: number; wear: Wear; bulk: boolean; perMinute: number; /** cutting and packing minutes that are added to the bulletin */ added: number; cm: number; extras: { name: string; cm: number }[]; chosen: boolean; sameItem: boolean };
/** CM of the chart, moved from the chart's SMV to the SMV of the job, plus the extras. The chart's SMV holds cutting and packing, so they are added to the sewing SMV of the bulletin. */
export function cmOf(chart: CmChart, job: { smv: number; qty: number; buyer: string; garment: string }, choice: CmChoice = {}): CmResult | null {
  const picked = choice.garment ? chart.rows.find((r) => r.garment === choice.garment) : undefined, near = picked ? { row: picked, sameItem: true } : chartRow(chart.rows, job.smv, job.garment); if (!near || !(job.smv > 0)) return null;
  const { row } = near, wear = choice.wear || wearOf(job.buyer, job.garment), bulk = chart.bulkFrom > 0 && job.qty >= chart.bulkFrom, normal = wear === 'CHILD' ? row.child : row.adult, price = (bulk && (wear === 'CHILD' ? row.childBulk : row.adultBulk)) || normal; if (!price) return null;
  const extras = choice.extras || [], perMinute = price / row.smv, own = row.cutPack?.[wear], added = own ? cents(own.cutting + own.packing) : 0;
  return { garment: row.garment, chartSmv: row.smv, chartCm: price, wear, bulk, perMinute, added, cm: cents(perMinute * (job.smv + added) + extras.reduce((a, e) => a + e.cm, 0)), extras, chosen: !!(picked || choice.wear || extras.length), sameItem: near.sameItem };
}
/** The sewing SMV that a CM of the cost sheet pays for, with the same garment, wear and extras. */
export const smvPaid = (cm: number, r: CmResult) => cents(Math.max(0, (cm - r.extras.reduce((a, e) => a + e.cm, 0)) / r.perMinute - r.added));

export type MonthJob = { qty: number; buyer: string; factory: string; smv: number | null; /** $ a dozen */ cm: number | null; ship: string | null; sew: string | null; sewn: number; shipped: number };
export type MonthRow = { month: string; factory: string; jobs: number; pcs: number; /** not shipped, or not sewn in the table by sewing month */ left: number; /** sewing hours of the pieces left */ hours: number; /** $ */ cm: number; cmLeft: number; /** pieces whose CM is the average of the buyer */ guessed: number };
/** Orders added up by month and factory. A job without SMV gets the average CM and SMV of its buyer, or of all jobs. */
export function cmMonths(jobs: MonthJob[]): { ship: MonthRow[]; sew: MonthRow[] } {
  const known = new Map<string, { pcs: number; cm: number; smv: number }>();
  for (const j of jobs) if (j.cm && j.smv) for (const k of [j.buyer, '']) { const x = known.get(k) || { pcs: 0, cm: 0, smv: 0 }; known.set(k, x); x.pcs += j.qty; x.cm += j.cm * j.qty; x.smv += j.smv * j.qty; }
  const table = (monthOf: (j: MonthJob) => string | null, doneOf: (j: MonthJob) => number) => {
    const out = new Map<string, MonthRow>();
    for (const j of jobs) {
      const month = monthOf(j); if (!month || !j.qty) continue;
      const key = `${month}|${j.factory}`, x = out.get(key) || { month, factory: j.factory, jobs: 0, pcs: 0, left: 0, hours: 0, cm: 0, cmLeft: 0, guessed: 0 }, avg = known.get(j.buyer) || known.get(''), left = Math.max(0, j.qty - doneOf(j));
      const cm = j.cm || (avg ? avg.cm / avg.pcs : 0), smv = j.smv || (avg ? avg.smv / avg.pcs : 0); out.set(key, x);
      x.jobs++; x.pcs += j.qty; x.left += left; x.hours += (left * smv) / 60; x.cm += (cm * j.qty) / 12; x.cmLeft += (cm * left) / 12; if (!j.cm) x.guessed += j.qty;
    }
    return [...out.values()].map((x) => ({ ...x, hours: Math.round(x.hours), cm: Math.round(x.cm), cmLeft: Math.round(x.cmLeft) })).sort((a, b) => a.month.localeCompare(b.month) || a.factory.localeCompare(b.factory));
  };
  return { ship: table((j) => j.ship, (j) => j.shipped), sew: table((j) => j.sew || j.ship, (j) => j.sewn) };
}
