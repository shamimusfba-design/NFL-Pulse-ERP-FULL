import type { Track } from '../../lib/sample-track';
import type { StatusMap } from '../fabric/kit';

export type ScheduleRow = {
  id: string; month: string; category: string; buyer: string; brand: string | null; merchandiser: string | null; styleNo: string; types: string[]; color: string; coll: string | null; finish: string | null; qty: number; receivedOn: string | null; dyeClose: string | null; sewStart: string | null; sewClose: string | null; dueOn: string | null;
  sewnQty: number; sewnOn: string | null; deliveredQty: number; deliveredOn: string | null; stage: string; place: string | null; delayReason: string | null; note: string | null; track?: Track | null; delivery: string; updatedByName: string | null; editedAt: string | null;
  /** set on a sample that is ordered in the ERP: it is changed on the Samples page */ sampleStyleId?: string | null; sheetNo?: string;
};
export const DELIVERY: StatusMap = { LATE: ['Late', 'red'], PENDING: ['Pending', 'blue'], PARTLY: ['Part delivered', 'amber'], DELIVERED: ['Delivered', 'green'], CLOSED: ['Approved / in stock', 'green'], CANCELLED: ['Cancelled', null] };
export const CATEGORY: Record<string, string> = { SMS: 'SMS', PP: 'PP', OTHERS: 'Others' };
export const STAGES = ['Pattern due', 'Fabric due', 'Trims due', 'Fabric ok', 'Need cut', 'Print / Emb due', 'Print / Emb out', 'Ready for sewing', 'Sewing running', 'Sewing ok', 'Comments due', 'Approved', 'Revised', 'In stock', 'Cancelled'];
export const MAKE_STAGES = STAGES.slice(0, 10);
export const REASONS = ['Fabric Delay', 'Trims Delay', 'Pattern Delay', 'Cutting Delay', 'Print Delay', 'Sewing Delay', 'Cmmts Delay', 'Lace Delay', 'Import Fabric Delay'];
export const SAMPLE_TYPES: Record<string, string[]> = { SMS: ['SMS'], PP: ['PP', 'Size set'], OTHERS: ['Development', 'Proto', 'Fit', 'Offer', 'Photo', 'APP', 'Size set'] };
export const PLACES = ['Sample room', 'Line', 'Line B', 'NCL'];

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const txt = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'number' ? String(Number.isInteger(v) ? v : Math.trunc(v)) : String(v).trim());
const int = (v: unknown) => { const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };

/** Excel date, or a day written as 28.09 or 28.09.26. A day without a year belongs to the schedule's year; a month half a year away belongs to the next or last one. */
export function sheetDate(v: unknown, month: string): string | null {
  if (v instanceof Date) return Number.isNaN(+v) ? null : new Date(+v + 12 * 3600e3).toISOString().slice(0, 10);
  const m = txt(v).match(/(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?/); if (!m) return null;
  const d = Number(m[1]), mo = Number(m[2]); if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  let y = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : Number(month.slice(0, 4)); const gap = mo - Number(month.slice(5));
  if (!m[3]) y += gap > 6 ? -1 : gap < -6 ? 1 : 0;
  const s = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; return new Date(s).toISOString().slice(0, 10) === s ? s : null;
}
/** The sheet's own words for the present status, brought to one list. */
export function stageOf(raw: unknown) {
  const t = txt(raw).toLowerCase().split('/')[0].trim(), has = (...w: string[]) => w.some((x) => t.includes(x));
  if (has('cancel') || t.startsWith('no need')) return 'Cancelled';
  if (has('pattern due')) return 'Pattern due';
  if (has('trims due', 'rib due', 'woven due')) return 'Trims due';
  if (has('fabric due', 'need bulk fabric', 'fabric sent')) return 'Fabric due';
  if (has('fabric ok')) return 'Fabric ok';
  if (has('need cut', 'need re cut')) return 'Need cut';
  if (has('cut ok', 'ready for sewing')) return 'Ready for sewing';
  if (t.startsWith('p . s') || t.startsWith('emb') || has('print run')) return 'Print / Emb out';
  if (has('print due', 'emb due')) return 'Print / Emb due';
  if (has('sewing run')) return 'Sewing running';
  if (has('cmmts due')) return 'Comments due';
  if (has('revised')) return 'Revised';
  if (has('stock')) return 'In stock';
  if (has('pp ok', 'pp  ok', 'apv', 'fit ok', 'dev. ok', 'app ok', 'cmmts ok', 'fitting ok', 're ok', 're pp')) return 'Approved';
  return t ? 'Sewing ok' : 'Fabric due';
}
/** The dated notes beside the status: "Black Fok 28.07." is fabric in house, "Cut ok 30.06.", "P . S 02.08." sent to print, "Emb . S 17.07." sent to embroidery. The last day of a note counts; a mock-up is not the sample. */
export function trackOfNotes(notes: string[], month: string): Track {
  const t: Track = {}, KEYS: [keyof Track, RegExp][] = [['fabric', /\bfok\b|fabric ok/i], ['trims', /trims ok/i], ['cut', /\bcut ok/i], ['printOut', /\bp\s*\.\s*s\b/i], ['embOut', /\bemb\s*\.?\s*s\b/i]];
  for (const note of notes) {
    let key: keyof Track | undefined;
    for (const part of note.replace(/(ok)(?=\d)/gi, '$1 ').split('/')) {
      const hit = KEYS.find(([, r]) => r.test(part)), date = sheetDate(part, month);
      key = hit && !/\bm(ock\s?-?up|\.|\s)?\s*cut/i.test(part) ? hit[0] : /[a-z]/i.test(part) ? undefined : key;
      if (key && date && (!t[key] || date > t[key]!)) t[key] = date;
    }
  }
  return t;
}
const TYPES: Record<string, string> = { 'size set': 'Size set', 's/set': 'Size set', 'dev.': 'Development', 'dev.0': 'Development', dev: 'Development', offre: 'Offer', offer: 'Offer', fitting: 'Fit', fit: 'Fit', pp: 'PP', app: 'APP', photo: 'Photo', sms: 'SMS', proto: 'Proto' };
const typesOf = (v: unknown, category: string) => { const t = txt(v).replace(/s\/set/gi, 'Size set'); const l = !t || /^[\d.]+$/.test(t) || t.includes('#') ? [] : [...new Set(t.split(/[+/]/).map((x) => x.trim()).filter(Boolean).map((x) => TYPES[x.toLowerCase()] || x))]; return l.length ? l : [category === 'OTHERS' ? 'Development' : category]; };
const place = (s: string) => (/\(ncl\)/i.test(s) ? 'NCL' : /\(lineb\)/i.test(s) ? 'Line B' : /\(line\)/i.test(s) ? 'Line' : 'Sample room');

/** "SMS October-26 " → { month: '2026-10', category: 'SMS' } */
export function sheetName(name: string) {
  const m = name.trim().match(/^(sms|pps?|others?)\s+([a-z]+)[\s-]*(\d{2,4})$/i), i = m ? MONTHS.findIndex((x) => x.startsWith(m[2].toLowerCase().slice(0, 3))) : -1;
  return m && i >= 0 ? { month: `20${m[3].slice(-2)}-${String(i + 1).padStart(2, '0')}`, category: /^sms/i.test(m[1]) ? 'SMS' : /^pp/i.test(m[1]) ? 'PP' : 'OTHERS' } : null;
}
/** Reads one sheet of the "Garments Sample Production & Delivery Schedule" workbook. */
export function sheetRows(cells: unknown[][], category: string, month: string) {
  const top = cells.findIndex((r) => r?.some((c) => txt(c) === 'Buyer')); if (top < 0) return [];
  const names = cells[top].map((c) => txt(c).toLowerCase().replace(/\s+/g, ' ').replace(/ ?\/ ?/g, '/')), col = (...want: string[]) => { for (const w of want) { const i = names.lastIndexOf(w); if (i >= 0) return i; } return -1; };
  const at = { buyer: col('buyer'), qty: col('qty(pcs)', 'qty (pcs)'), style: col('style no.', 'style no'), type: col('sample type'), color: col('color/panton', 'color/pantone', 'color'), merch: col('merchandiser name', 'merchandiser'), coll: col('coll#', 'coll #'), rcvd: col('order sheet receive date'), dye: col('dyeing close date'), start: col('sewing start date'), close: col('sewing close date'), sewn: col('sewing complete qty (pcs)'), sewnOn: col('actual sewing complete date'), del: col('delivery qty (pcs)'), delOn: col('actual delivery date'), due: col('delivery date'), status: col('present status'), reason: col('remarks') };
  const finishAt = names.findIndex((n, i) => !n && cells.slice(top + 1, top + 200).some((r) => ['Print', 'Solid', 'Emb.', 'Print+Emb.'].includes(txt(r?.[i]))));
  return cells.slice(top + 1).flatMap((r) => {
    const v = (i: number) => (i < 0 ? null : r?.[i]), buyer = txt(v(at.buyer)), qty = int(v(at.qty)), status = txt(v(at.status));
    if (!buyer || /total$/i.test(buyer) || !qty) return [];
    const d = (i: number) => sheetDate(v(i), month), finish = txt(v(finishAt)), notes = at.status < 0 ? [] : names.slice(at.status + 1, at.reason > at.status ? at.reason : at.status + 1).map((_, i) => txt(v(at.status + 1 + i))).filter((x, i) => x && at.status + 1 + i !== finishAt), track = trackOfNotes([status, ...notes], month);
    return [{
      category, buyer, merchandiser: txt(v(at.merch)), styleNo: txt(v(at.style)), types: typesOf(v(at.type), category), color: txt(v(at.color)), coll: txt(v(at.coll)), finish: ['Print', 'Solid', 'Emb.', 'Print+Emb.'].includes(finish) ? finish : '', qty,
      receivedOn: d(at.rcvd), dyeClose: d(at.dye), sewStart: d(at.start), sewClose: d(at.close), dueOn: d(at.due) || d(at.close), sewnQty: int(v(at.sewn)), sewnOn: d(at.sewnOn), deliveredQty: int(v(at.del)), deliveredOn: d(at.delOn), stage: stageOf(status), place: place(status), delayReason: txt(v(at.reason)).replace(/^pass$|^fabric on time$/i, 'On time'), note: [status, ...notes].filter(Boolean).join(' · ').slice(0, 300), track,
    }];
  });
}
