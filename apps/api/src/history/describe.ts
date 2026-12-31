/** Words for what is inside the working records of the dyeing desk and the fabric stores. A field that is not here is not told. */
const FIELD: Record<string, string> = { t: 'entry', q: 'kg', kg: 'kg', d: 'date', m: 'machine', st: 'status', n: 'note', ch: 'challan', lot: 'lot', no: 'no.', body: 'body kg', lrib: 'lycra rib kg', sj: 'single jersey kg', b: 'batch', card: 'card', fac: 'factory', route: 'route', rolls: 'rolls', res: 'result', rev: 'cancels', ref: 'for', dn: 'dyed on', gsm: 'GSM', dia: 'dia', from: 'from', to: 'to', job: 'job', why: 'reason', rs: 'reason', rej: 'reason' }; // the reason stands last: reasonIn reads it from the text
export const SLICE_NAME: Record<string, string> = {
  ent: 'Day entry', hold: 'Problem', plan: 'Dyeing plan', edit: 'Line changed', wos: 'Work order', rowWo: 'Work order of a line', labdip: 'Lab dip', tests: 'Lab test', fqc: 'Fabric inspection', cond: 'Conditional release', rft: 'Right first time', batches: 'Batch', shadeOv: 'Shade', set: 'Setting', mc: 'Machine', rev: 'Reversed entry', rep: 'Report',
  kdel: 'Challan received', ddel: 'Challan received', req: 'Request', giss: 'Issue to dyeing', cut: 'Issue to cutting', ret: 'Return from cutting', cutok: 'Cutting complete', reuse: 'Left over', fre: 'Sent to reuse', mv: 'Moved to a shelf', adj: 'Stock corrected', racks: 'Shelves', flags: 'Mark', resv: 'Reserved',
};
/** Numbering and other bookkeeping, nothing that a person entered. */
export const QUIET = new Set(['woSeq', 'bcSeq', 'gseq', 'cseq', 'dseq', 'fseq', 'rseq', 'demoSeeded']);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], day = (v: string) => { const m = /^\d\d(\d\d)-(\d\d)-(\d\d)$/.exec(v); return m ? `${m[3]}-${MONTHS[+m[2] - 1]}-${m[1]}` : v; };
const show = (v: unknown) => (v === null || v === undefined || v === '' ? 'none' : Array.isArray(v) ? `${v.length}` : typeof v === 'object' ? '' : day(String(v))), eq = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const facts = (r: any): string => (r === null || typeof r !== 'object' ? show(r) : Object.keys(FIELD).filter((k) => r[k] !== undefined && r[k] !== null && typeof r[k] !== 'object' && r[k] !== '').map((k) => `${FIELD[k]} ${show(r[k])}`).join(', '));
const flat = (r: any) => (r && typeof r === 'object' && r.acc ? { ...r, ...r.acc, acc: undefined } : r);

function change(a: any, b: any): string {
  if (a === undefined) return facts(flat(b)); if (b === undefined) return `removed (${facts(flat(a))})`;
  if (Array.isArray(a) && Array.isArray(b)) { const more = b.filter((x) => !a.some((y) => eq(x, y))), less = a.filter((x) => !b.some((y) => eq(x, y))); return [...more.map(facts), ...less.map((x) => `taken back: ${facts(x)}`)].join('; '); }
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return `${show(a)} → ${show(b)}`;
  const x = flat(a), y = flat(b); return Object.keys(FIELD).filter((k) => !eq(x[k], y[k]) && typeof (y[k] ?? x[k]) !== 'object').map((k) => `${FIELD[k]} ${show(x[k]) === 'none' ? '' : `${show(x[k])} → `}${show(y[k])}`).join(', ');
}
export const reasonIn = (text: string) => /\breason (.+?)(?= · |; |\)|$)/.exec(text)?.[1] || '';
/** What a save changed in one list of records: which line, from what to what, and the reason. */
export function describe(was: any, now: any, nameOf: (key: string, record: any) => string): string {
  if (typeof (now ?? was) !== 'object') return `${show(was)} → ${show(now)}`;
  const map = (v: any): Map<string, any> => (Array.isArray(v) ? new Map(v.map((x, i) => [String(x?.id ?? x?.no ?? i), x])) : new Map(Object.entries(v || {}))), a = map(was), b = map(now), keys = [...new Set([...a.keys(), ...b.keys()])].filter((k) => !eq(a.get(k), b.get(k)));
  const told = keys.slice(0, 10).map((k) => [nameOf(k, b.get(k) ?? a.get(k)), change(a.get(k), b.get(k)) || 'changed'].filter(Boolean).join(': '));
  return [...told, ...(keys.length > 10 ? [`and ${keys.length - 10} more`] : [])].join(' · ').slice(0, 2000);
}
