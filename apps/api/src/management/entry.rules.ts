/** Entry status for MIS: which department wrote what, read from its own tables and from the audit log. */
export type Desk = { name: string; section: string; href: string; /** has something to enter every working day */ daily: boolean };
const d = (section: string, name: string, href: string, daily = false): Desk => ({ name, section, href, daily });
export const DESKS: Desk[] = [
  d('Orders', 'Merchandising', '/modules/merchandising-overview', true), d('Orders', 'Sample room', '/modules/sample-room/board', true), d('Orders', 'CAD', '/modules/cad'), d('Orders', 'Technical', '/modules/technical'), d('Orders', 'Planning', '/modules/central-planning'), d('Orders', 'IE', '/modules/ie-overview', true),
  d('Material', 'Yarn store and purchase', '/modules/yarn-store', true), d('Material', 'Knitting', '/modules/knitting', true), d('Material', 'Greige store', '/modules/greige-store', true), d('Material', 'Dyeing and lab', '/modules/dyeing/entry', true), d('Material', 'Finished fabric store', '/modules/finished-fabric/entry', true), d('Material', 'Trims store', '/modules/trims', true),
  d('Production', 'Cutting plan', '/modules/cutting'), d('Production', 'Cutting', '/modules/cutting', true), d('Production', 'Printing', '/modules/printing'), d('Production', 'Embroidery', '/modules/embroidery'), d('Production', 'Sewing input', '/modules/cutting', true), d('Production', 'Sewing output', '/modules/sewing/entry', true), d('Production', 'Finishing', '/modules/finishing', true), d('Production', 'Packing', '/modules/finishing', true), d('Production', 'Garments quality', '/quality', true), d('Production', 'Section quality', '/modules/floor-entry'), d('Production', 'Shipment', '/modules/shipment'),
  d('Support', 'Machine Engineering', '/modules/maintenance', true), d('Support', 'HR and compliance', '/modules/hr-admin-compliance', true), d('Support', 'Admin and masters', '/modules/admin-access'),
];
const PROCESS: Record<string, string> = { CUT: 'Cutting', INPUT: 'Sewing input', SEW: 'Sewing output', FINISH: 'Finishing', PACK: 'Packing', SHIP: 'Shipment', PRINT_SEND: 'Printing', PRINT_RECEIVE: 'Printing', EMB_SEND: 'Embroidery', EMB_RECEIVE: 'Embroidery' };
/** The first match counts, so the narrow ones stand first. */
const AUDIT: [RegExp, string][] = [
  [/^MERCH_STEP_CAD|^CAD/, 'CAD'], [/^MERCH_STEP_(IE|THREAD)|^IE_|^KAIZEN/, 'IE'], [/^MERCH_STEP_(SIZE_SET|PRE_PRODUCTION|PP_MEETING)|^MERCH_(SIZE_SET|PRE_PRODUCTION|PP_)|^BUYER_COMMENTS/, 'Technical'], [/^MERCH_STEP_PP_SAMPLE|^SAMPLE/, 'Sample room'],
  [/^MERCH_STEP_(TNA|FABRIC_SHEET)_DONE|^GANTT|^PLANNING|^TNA|^TA_/, 'Planning'], [/^MERCH|^COST|^ORDER/, 'Merchandising'], [/^YARN/, 'Yarn store and purchase'], [/^KNIT/, 'Knitting'], [/^CUTTING|^LAY/, 'Cutting plan'], [/^MACHINE|^LINE_MACHINES/, 'Machine Engineering'], [/^HR_|^COMPLIANCE/, 'HR and compliance'], [/^QUALITY_(ACTION|AUDIT)/, 'Garments quality'], [/^USER|^BUYER|^FLOOR|^LINE_ADDED|^LIST_VALUE|^QUALITY_(SETTING|ISSUE)/, 'Admin and masters'],
];
/** The department of a raw row, or null when the row is not an entry of a department (or is counted from its own table). */
export function deskOf(kind: string, what: string): string | null {
  if (kind === 'PROCESS') return PROCESS[what] || null;
  if (kind === 'DESK') return what;
  return AUDIT.find(([re]) => re.test(what))?.[1] || null;
}
export type Raw = { kind: string; what: string; d: Date; who: string | null; entries: number; last: Date };
const DAY = 864e5, ymd = (x: Date) => x.toISOString().slice(0, 10);
/** Per department: today, the last 7 days, the last entry, and the entries of each of the last 14 days. Per person: the same for the last 7 days. */
export function entryStatus(rows: Raw[], today: Date) {
  const list = rows.map((r) => ({ ...r, desk: deskOf(r.kind, r.what), entries: Number(r.entries) })).filter((r) => r.desk), ago = (r: { d: Date }) => Math.round((+today - +r.d) / DAY), count = (l: typeof list, days: number) => l.reduce((a, r) => a + (ago(r) < days ? r.entries : 0), 0);
  const desks = DESKS.map((k) => {
    const own = list.filter((r) => r.desk === k.name), last = own.reduce<(typeof own)[number] | null>((a, r) => (!a || +r.last > +a.last ? r : a), null);
    return { ...k, today: count(own, 1), week: count(own, 7), last: last?.last || null, by: last?.who || null, idleDays: last ? Math.max(0, ago(last)) : null, days: Array.from({ length: 14 }, (_, i) => { const day = +today - (13 - i) * DAY; return { date: ymd(new Date(day)), entries: own.reduce((a, r) => a + (+r.d === day ? r.entries : 0), 0) }; }) };
  });
  const people = new Map<string, typeof list>();
  for (const r of list) if (r.who && ago(r) < 7) { const k = `${r.who}|${r.desk}`, l = people.get(k); if (l) l.push(r); else people.set(k, [r]); }
  return { desks, people: [...people].map(([id, l]) => ({ id, name: l[0].who!, desk: l[0].desk!, section: DESKS.find((k) => k.name === l[0].desk)?.section || '', today: count(l, 1), week: count(l, 7), last: new Date(Math.max(...l.map((r) => +r.last))) })).sort((a, b) => +b.last - +a.last) };
}
