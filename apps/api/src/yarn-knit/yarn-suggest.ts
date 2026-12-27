import { countOf, parseCount } from './yk.rules';
/**
 * Which yarn a fabric is knitted from (pure functions, no database). A PO gives fabric, composition and GSM, never the count.
 * First the factory's own knitting programs: the count most jobs of the same fabric had at that GSM. Tested on 4,083 program lines of December 2026, each against the other jobs.
 * Without at least three such jobs, the published table below. It is a suggestion: the merchandiser confirms the count with knitting.
 */
export type Fabric = { fabric: string; composition?: string | null; gsm?: number | string | null };
export type Program = { job: string; fabric: string; gsm: string | null; yarn: string | null; code: string | null };
export type Suggestion = { /** the main yarn first; pct: its share where it is known */ yarns: { code: string; pct: number | null }[]; from: 'FACTORY' | 'STANDARD'; /** jobs it is taken from, and how many of them had this count */ jobs: number; same: number; /** the next most used count */ other: string | null };

/** "Relation between yarn count and fabric GSM", textilelearningplatform.blogspot.com, October 2016: up to this GSM, this count. */
const STANDARD: Record<string, [upTo: number, count: number][]> = {
  JERSEY: [[155, 30], [175, 26], [210, 24], [240, 20]], 'JERSEY+': [[165, 34], [195, 30], [215, 26], [240, 24]], RIB: [[175, 34], [205, 30], [227, 26], [250, 24], [270, 20]], PIQUE: [[175, 34], [205, 30], [227, 26], [250, 24], [270, 20]], INTERLOCK: [[225, 40], [245, 34], [260, 30], [275, 26]],
};
const FROM: Record<string, number> = { JERSEY: 130, 'JERSEY+': 150, RIB: 150, PIQUE: 150, INTERLOCK: 200 };
const num = (v: unknown) => { const m = String(v ?? '').trim().match(/^(\d{2,3})(?:\.\d+)?$/); return m ? Number(m[1]) : null; };

export const elasticPct = (t?: string | null) => { const m = String(t || '').match(/(\d{1,2}(?:\.\d+)?)\s*%\s*(?:[a-z-]+\s+)?(?:elast|spandex|lycra|ea\b)/i) || String(t || '').match(/\d{2,3}\s*\/\s*(\d{1,2})\s*%?\s*[a-z]+\s*\/\s*(?:elast|spandex|lycra)/i); return m ? Number(m[1]) : null; };
export function familyOf(x: Fabric) {
  const t = String(x.fabric || '').toUpperCase(), all = `${t} ${x.composition || ''}`, rib = /RIB/.test(t);
  const kind = rib ? 'RIB' : /FLEECE|TERRY|\bFLC\b|SWEAT|\bFT\b/.test(t) ? 'TERRY' : /INTER ?LOCK/.test(t) ? 'INTERLOCK' : /PIQUE|LACOST|LACUST|\bPK\b/.test(t) ? 'PIQUE' : /JERSEY|JRS|S\/J|\bS\.?J\b/.test(t) ? 'JERSEY' : t.trim();
  // The programs write full and half feeder: L/S/J and FFL, H/S/J and HFL. A PO says only that there is elastane.
  const feeder = /\bHFL\b|\bH\/S/.test(t) ? 'HALF' : /\bFFL\b|\bL\/|FULL FEED/.test(t) ? 'FULL' : '', lycra = !!feeder || /ELAST|SPANDEX|LYCRA/i.test(all);
  return { kind, lycra, feeder, rib: rib ? t.match(/(\d)\s*[X*]\s*(\d)/)?.slice(1).join('x') || '' : '' };
}
/** Cotton, viscose, melange or a blend: at one GSM each has its own counts. */
export function fibreOf(t?: string | null) {
  const s = String(t || '').split('+')[0], pct = (re: RegExp) => [...s.matchAll(/(\d{1,3}(?:\.\d+)?)\s*%\s*([^,;%]*)/g)].filter((m) => re.test(m[2])).reduce((a, m) => a + Number(m[1]), 0), cell = /visc|\bvis\b|\bve\b|modal|tencel|lyocell|vortex/i, poly = /polyes|\bpoly|\bpes\b/i;
  if (/mel+|\bgm\b/i.test(s)) return 'MELANGE'; if (/\bcvc\b|\bpc\b|\bpv\b|\bcv\b|\bcm\b/i.test(s)) return 'BLEND';
  const cotton = /cotton|\bctn\b|\bcb\b/i.test(s); if (cell.test(s)) return !cotton || pct(cell) >= 50 ? 'VISCOSE' : pct(cell) && pct(cell) <= 15 ? 'MELANGE' : 'BLEND';
  return poly.test(s) ? 'BLEND' : 'COTTON';
}
const tagOf = (t?: string | null) => (/organic|\borg\b|regen/i.test(String(t || '')) ? 'ORG' : /\bbci\b|better cotton/i.test(String(t || '')) ? 'BCI' : '');
const ne = (t?: string | null) => Number(String(t || '').match(/^\s*(\d{1,2})\s*\/\s*1/)?.[1]) || null;
const most = <T,>(l: T[], key: (x: T) => string | null | undefined, weight: (x: T) => number = () => 1) => { const m = new Map<string, number>(); for (const x of l) { const k = key(x); if (k) m.set(k, (m.get(k) || 0) + weight(x)); } return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k); };

/** The yarns of a program: "34/1 ORG CB+20D SP" with its count "34/1 ORG C" is that count and 20D. */
export function yarnsOf(yarn: string | null, code: string | null, codes: string[]): string[] {
  const [first, ...rest] = String(yarn || '').split('+').map((x) => x.trim()).filter(Boolean), main = code || (first && (countOf(codes, null, first) || first));
  return [...(main ? [main] : []), ...rest.map((x) => x.match(/^(\d+)\s*D\b/i)?.[1]).map((d, i) => (d ? `${d}D` : countOf(codes, null, rest[i]) || rest[i]))];
}
const isElastic = (code: string) => /^\d+D$/.test(code);
export function shares(yarns: string[], composition?: string | null) {
  const e = elasticPct(composition), main = yarns.filter((y) => !isElastic(y)), el = yarns.filter(isElastic);
  return yarns.map((code) => ({ code, pct: isElastic(code) ? (el.length === 1 ? e : null) : main.length === 1 ? (el.length ? (e === null ? null : 100 - e) : 100) : null }));
}

export function suggestYarn(x: Fabric, programs: Program[], codes: string[]): Suggestion | null {
  const gsm = num(x.gsm); if (!gsm) return null;
  const f = familyOf(x), fibre = fibreOf(x.composition), tag = tagOf(x.composition), seen = new Map<string, Program & { n: number; w: number }>();
  for (const p of programs) {
    const n = ne(p.yarn), g = num(p.gsm); if (!n || !g || Math.abs(g - gsm) > 10) continue;
    const pf = familyOf(p); if (pf.kind !== f.kind || pf.lycra !== f.lycra || (f.feeder && pf.feeder !== f.feeder) || fibreOf(p.yarn) !== fibre) continue;
    const w = (1 / (1 + Math.abs(g - gsm))) * (f.rib && pf.rib !== f.rib ? 0.3 : 1), k = `${p.job}|${n}`, had = seen.get(k); if (!had || had.w < w) seen.set(k, { ...p, n, w }); // a job counts once, whatever its number of colours
  }
  const near = [...seen.values()], exact = near.filter((p) => num(p.gsm) === gsm), /* the same GSM where enough jobs had it, else 10 GSM up and down */ list = new Set(exact.map((p) => p.job)).size >= 3 ? exact : near, jobs = new Set(list.map((p) => p.job)).size;
  if (jobs >= 3) {
    const [top, next] = most(list, (p) => String(p.n), (p) => p.w), same = list.filter((p) => String(p.n) === top), own = x.composition ? same.filter((p) => tagOf(p.yarn) === tag) : same, from = own.length ? own : same;
    // The main yarn by its count, the second yarn as most of these jobs had it.
    const best = most(from, (p) => yarnsOf(p.yarn, p.code, codes)[0], (p) => p.w)[0], rest = most(from, (p) => yarnsOf(p.yarn, p.code, codes).slice(1).join('+') || '-', (p) => p.w)[0];
    const main = own.length || !tag ? best : codes.find((c) => ne(c) === Number(top) && tagOf(c) === tag) || `${top}/1 ${tag}`; // organic is never answered with another cotton
    return { yarns: shares([main, ...(rest && rest !== '-' ? rest.split('+') : [])], x.composition), from: 'FACTORY', jobs, same: new Set(same.map((p) => p.job)).size, other: next ? `${next}/1` : null };
  }
  const key = f.kind === 'JERSEY' && f.lycra ? 'JERSEY+' : f.kind, n = fibre === 'COTTON' && gsm >= (FROM[key] || 1e9) ? STANDARD[key]?.find(([to]) => gsm <= to)?.[1] : null; if (!n) return null;
  const hits = codes.filter((c) => ne(c) === n && (tag ? tagOf(c) === tag : parseCount(c).composition === 'Cotton')), e = elasticPct(x.composition);
  return { yarns: [{ code: hits.length === 1 ? hits[0] : `${n}/1${tag ? ` ${tag}` : ''}`, pct: f.lycra ? (e === null ? null : 100 - e) : 100 }], from: 'STANDARD', jobs: 0, same: 0, other: null };
}
