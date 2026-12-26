/**
 * The columns of the factory's report "Finish Fabric Plan & Execution Status", for one program line:
 * what the last report says plus everything entered in the ERP since. Balances keep the sign of the report: minus is short.
 */
import { batchNo, LotEntry, madeOf, needOf, PARTS, partsNeeded, PartKg, partTotal } from './dye-lots';

type Row = Record<string, any>;
export type Step = { factory: string; sent: string | null; sentKg: number; back: string | null; backKg: number; balance: number };
export type Program = {
  need: PartKg; dyed: PartKg; gone: PartKg; challan: PartText; balance: PartKg;
  /** only the short parts together: more of one part never covers another */
  short: number; /** share of the order that is short, in % */ shortPct: number | null;
  batch: string; dyedOn: string | null; subSent: string | null; subKg: number; subBack: string | null;
  steps: Record<string, Step>;
  /** days since dyeing while less than 90% is delivered */
  pending: number | null; firstOut: string | null; lastOut: string | null;
};
type PartText = Record<keyof PartKg, string>;
export const STEPS: [key: string, name: string][] = [['aop', 'AOP'], ['peach', 'Peach'], ['brush', 'Brush'], ['shear', 'Shearing'], ['singe', 'Singeing'], ['fin', 'Finishing']];
const n = (v: unknown) => Number(v) || 0, r2 = (v: number) => Math.round(v * 100) / 100;
const first = (l: (string | null | undefined)[]) => (l.filter(Boolean) as string[]).sort()[0] || null, last = (l: (string | null | undefined)[]) => (l.filter(Boolean) as string[]).sort().pop() || null;
const add = (a: string, b?: string) => (!b || a.split(', ').includes(b) ? a : a ? `${a}, ${b}` : b);

/** The three challan columns. Older imports kept the numbers in one text: with as many numbers as delivered parts they are put back in order. */
function challans(r: Row): PartText {
  if (r.chb || r.chl || r.chs) return { body: r.chb || '', lrib: r.chl || '', sj: r.chs || '' };
  const all = String(r.ch || '').split(' / ').filter(Boolean), parts = PARTS.filter((p) => n(r[`v${p.col}`]) > 0), out: PartText = { body: '', lrib: '', sj: '' };
  if (all.length > 1 && all.length === parts.length) parts.forEach((p, i) => { out[p.id] = all[i]; }); else out[parts[0]?.id || 'body'] = all.join(' / ');
  return out;
}
export function programOf(r: Row, entries: (LotEntry & { k?: string; f?: string; ch?: string })[], today: string): Program {
  const need = needOf(r), one = partsNeeded(need), of = (...t: string[]) => entries.filter((e) => t.includes(e.t)), kg = (l: LotEntry[]) => l.reduce((s, e) => s + n(e.q), 0);
  /** Kg without a part belong to the only part of the line, else to the body. */
  const parts = (col: 'd' | 'v'): PartKg => { const m = madeOf(r, entries, col), out = { body: m.body, lrib: m.lrib, sj: m.sj }; out[one.length === 1 ? one[0].id : 'body'] += m.loose; return { body: r2(out.body), lrib: r2(out.lrib), sj: r2(out.sj) }; };
  const dyed = parts('d'), gone = parts('v'), required = partTotal(need), out = partTotal(gone), balance = Object.fromEntries(PARTS.map((p) => [p.id, r2(gone[p.id] - need[p.id])])) as PartKg;
  const short = r2(PARTS.reduce((s, p) => s + Math.min(0, balance[p.id]), 0)), challan = challans(r), steps: Program['steps'] = {};
  for (const e of of('dlv')) for (const p of PARTS) if (n(e[p.id]) > 0 || (!partTotal(e) && p.id === (one[0]?.id || 'body'))) challan[p.id] = add(challan[p.id], e.ch);
  for (const [k] of STEPS) {
    const s: any[] = Array.isArray(r[k]) ? r[k] : [], sends = of('psend').filter((e) => e.k === k), backs = of('prcv').filter((e) => e.k === k); if (!s.length && !sends.length && !backs.length) continue;
    const sentKg = r2(n(s[3]) + kg(sends)), backKg = r2(n(s[6]) + kg(backs));
    steps[k] = { factory: sends.reduce((a, e) => add(a, e.f), String(s[0] || '')), sent: s[1] || first(sends.map((e) => e.d)), sentKg, back: last([s[4], ...backs.map((e) => e.d)]), backKg, balance: r2(backKg - sentKg) };
  }
  const dyedOn = last([r.dd, ...of('dye').map((e) => e.d)]), day = dyedOn || last([r.rd, ...of('drcv').map((e) => e.d)]);
  return {
    need, dyed, gone, challan, balance, short, shortPct: required ? Math.round((short / required) * 1000) / 10 : null,
    batch: of('dye', 'drcv').reduce((a, e) => add(a, batchNo(e.b)), String(r.bn || '')), dyedOn, subSent: r.sd || first(of('gsub').map((e) => e.d)), subKg: r2(n(r.sq) + kg(of('gsub'))), subBack: last([r.rd, ...of('drcv').map((e) => e.d)]), steps,
    pending: day && required && out < required * 0.9 ? Math.max(0, Math.round((Date.parse(today) - Date.parse(day)) / 864e5)) : null,
    firstOut: r.as || first(of('dlv').map((e) => e.d)), lastOut: last([r.ae || r.as, ...of('dlv').map((e) => e.d)]),
  };
}
