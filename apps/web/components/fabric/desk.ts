/**
 * Working figures of the greige store, dyeing and finished fabric desks.
 * The factory report gives the opening figures of a line; the entries made in the ERP are added on top.
 * The server checks every save with the same formulas (apps/api/src/stores/stores.rules.ts, src/dyeing/dyeing.rules.ts).
 */
import { buyerName } from '../../lib/buyer';
import { fabricLoss, greigeKg } from '../../../api/src/fabric-loss';
import { gateOf, isComplete, isLeft, Lot, lotsOf, madeOf, needOf, PartKg, partTotal, shortOf, worstOf } from '../../lib/dye-lots';

type Row = Record<string, any>;
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
export const tri = (o: Row | undefined | null) => n(o?.body) + n(o?.lrib) + n(o?.sj);
const add = (m: Map<any, number>, k: any, v: number) => m.set(k, (m.get(k) || 0) + v);
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export const buyerOf = buyerName;

export const GREIGE_LOCATIONS = ['NCL-Main Building', 'Tin Shed', 'Store Building-1st'];
export const FINISHED_LOCATIONS = ['F.ST', 'NCL ST', 'Tin Shed'];

/** Differences found when the stock was counted. */
const countedKg = (s: Row) => { const m = new Map<number, number>(); for (const x of s.adj || []) add(m, x.i, n(x.kg)); return m; };

export function greigeRows(lines: Row[], s: Row, asOf: string, today: string) {
  const acc = new Map<number, number>(), hold = new Map<number, number>(), iss = new Map<number, number>(), last = new Map<number, string>();
  for (const d of s.kdel || []) if (d.st === 'Accepted' || d.st === 'QC pending') { add(acc, d.i, n(d.acc?.kg)); if (d.st === 'QC pending') add(hold, d.i, n(d.acc?.kg)); if (d.acc?.d && d.acc.d > (last.get(d.i) || '')) last.set(d.i, d.acc.d); }
  for (const x of s.giss || []) add(iss, x.i, n(x.kg));
  const counted = countedKg(s);
  return lines.map((r, i) => {
    const received = n(r.rq) + (acc.get(i) || 0), issued = n(r.iq) + (iss.get(i) || 0), stock = received - issued + (counted.get(i) || 0), qc = hold.get(i) || 0;
    const reuse = s.reuse?.[i]?.st === 'In reuse' ? n(s.reuse[i].kg) : 0, balance = Math.max(0, n(r.gq) - received);
    const seen = last.get(i) || r.rd || '';
    const age = stock > 0.5 && seen ? Math.max(0, dayDiff(seen, last.get(i) ? today : asOf)) : null; // the report is a snapshot of its own day
    const status = stock < -5 ? 'Negative' : qc > 0 ? 'QC hold' : stock > 0.5 && balance > 0.5 ? 'Partly received' : stock > 0.5 ? 'In stock' : balance > 0.5 && received > 0 ? 'Knitting balance' : received <= 0 ? 'Not received' : 'Issued';
    return { ...r, i, id: String(i), required: n(r.gq), received, issued, stock, qc, available: stock - qc - reuse, balance, age, status, left: s.reuse?.[i]?.st || '' } as Row;
  });
}
export const requestLeft = (q: Row, s: Row) => n(q.kg) - (s.giss || []).filter((x: Row) => x.req === q.id).reduce((a: number, x: Row) => a + n(x.kg), 0);

export function finishedRows(lines: Row[], s: Row) {
  const acc = new Map<number, number>(), cut = new Map<number, number>(), ret = new Map<number, number>();
  for (const d of s.ddel || []) if (d.st === 'Accepted') add(acc, d.i, tri(d.acc));
  for (const x of s.cut || []) add(cut, x.i, tri(x));
  for (const x of s.ret || []) add(ret, x.i, n(x.kg));
  const counted = countedKg(s);
  return lines.map((r, i) => {
    const required = n(r.rb) + n(r.rl) + n(r.rs), received = n(r.vb) + n(r.vl) + n(r.vs) + (acc.get(i) || 0), issued = cut.get(i) || 0, returned = ret.get(i) || 0, reuse = n(s.fre?.[i]?.kg);
    const stock = received - issued + returned - reuse + (counted.get(i) || 0), balance = Math.max(0, required - received);
    const status = s.fre?.[i] ? 'Sent to reuse' : received <= 0 ? 'Not received' : balance > required * 0.02 && stock > 0.5 ? 'Partly received' : stock > 0.5 ? 'In stock' : 'Issued';
    return { ...r, i, id: String(i), required, received, issued, returned, stock, balance, status, cuttingOk: Boolean(s.cutok?.[`${r.b}|${r.j}`]) } as Row;
  });
}

// ---------- dyeing ----------
export const PROCESSES: [string, string][] = [['heat', 'Heat set'], ['aop', 'AOP'], ['peach', 'Peach'], ['brush', 'Brush'], ['shear', 'Shearing'], ['singe', 'Singeing'], ['fin', 'Finishing']];
export const SHADES = ['White', 'Light', 'Medium', 'Dark', 'Black'];
export function shadeOf(colour: string): string {
  const c = (colour || '').toLowerCase();
  if (/black|jet|c-n10/.test(c)) return 'Black';
  if (/\b(white|optic|cloud dancer|snow|natural|ecru|ivory|off white)\b/.test(c) && !c.includes('+')) return 'White';
  if (/navy|dark|sapphire|olive|chocolate|plum|burgundy|brown|deep|night|forest|pine|charcoal|maroon|bottle|espresso|coffee|ink|blazer|wine/.test(c)) return 'Dark';
  if (/light|pale|ice|pastel|lilac|baby|sky|mist|cream|peach|lemon|mint|sand|beige|blush|dawn|soft|fairy|pink|orchid|tulle|winter pear/.test(c)) return 'Light';
  return 'Medium';
}
export type DyeRow = Row & { id: string; key: string; job: string; buyer: string; colour: string; required: number; greige: number; greigeIssued: number; dyed: number; offered: number; delivered: number; balance: number; factory: string; route: string; status: string; labdip: string; test: string; inspection: string; release: boolean; /** batches that are dyed, each with its own results */ lots: DyeLot[]; /** body, rib and single jersey: needed, still to deliver, still to dye */ need: PartKg; short: PartKg; undyed: PartKg; shade: string; allocated: number; late: number; reason: string; /** process loss % by the matrix */ loss: number };
export type DyeLot = Lot & { test: string; inspection: string; release: boolean; /** may be delivered */ ok: boolean; /** not delivered yet */ open: boolean };
/** Report line + ERP entries → what is dyed, offered and delivered, and which step the colour is waiting on. */
export function dyeingRows(lines: Row[], s: Row, sms: Record<string, string>, asOf: string): DyeRow[] {
  const allocated = new Map<string, number>(), confirmed = new Set<string>();
  for (const b of s.batches || []) for (const p of b.parts || []) { add(allocated, p.i, n(p.kg)); if (b.conf) confirmed.add(p.i); }
  const colourKg = new Map<string, number>(); for (const line of lines) { const r: Row = { ...line, ...(s.edit?.[line.id] || {}) }; if (!r.it) add(colourKg, `${r.j}|${r.c || ''}`, n(r.rb) + n(r.rl) + n(r.rs) || n(r.rt)); }
  const wo = new Map<string, Row>((s.wos || []).map((w: Row) => [w.no, w]));
  return lines.map((line) => {
    const r: Row = { ...line, ...(s.edit?.[line.id] || {}) };
    const key = `${r.j}|${r.c || r.it || ''}`;
    let greige = n(r.gb) + n(r.gl) + n(r.gs), gi = 0, sub = n(r.sq), dyed = n(r.dt), offered = 0, sent = 0, df = r.df || '', started = Boolean(r.bn || r.dd || r.rd), atSub = Boolean(r.sd);
    for (const e of s.ent?.[line.id] || []) {
      const q = n(e.q);
      if (e.t === 'grcv') greige += q; else if (e.t === 'giss') gi += q; else if (e.t === 'gsub') { sub += q; atSub = true; df = e.f || df; }
      else if (e.t === 'dye' || e.t === 'drcv') { dyed += q; started = true; } else if (e.t === 'offer') offered += q; else if (e.t === 'dlv') { sent += q; offered = Math.max(0, offered - q); }
    }
    const w = wo.get(s.rowWo?.[line.id]), p = s.plan?.[line.id];
    const factory = w?.fac || p?.fac || df;
    const required = n(r.rb) + n(r.rl) + n(r.rs) || n(r.rt), delivered = n(r.vt) + sent;
    const own = s.ent?.[line.id] || [], need = needOf(r), short = shortOf(need, madeOf(r, own, 'v')), undyed = shortOf(need, madeOf(r, own, 'd')), complete = isComplete(need, short);
    const lots: DyeLot[] = r.it ? [] : lotsOf(r, own, s.rev?.[line.id]).map((l) => { const g = gateOf(key, l, s); return { ...l, test: g.test || 'Not recorded', inspection: g.inspection || 'Not recorded', release: g.release, ok: g.ok, open: !complete && isLeft(l) }; });
    // The line shows one result: a pass only when every batch that still waits has passed.
    const wait = lots.filter((l) => l.open), seen = wait.length ? wait : lots, none = gateOf(key, { b: '', d: '' }, s), one = (f: 'test' | 'inspection') => (seen.length ? worstOf(seen.map((l) => l[f])) : none[f]) || 'Not recorded';
    const batched = Boolean(r.bn) || confirmed.has(line.id);
    let status: string;
    if (r.it) status = 'Item'; else if (!required && !dyed && !delivered) status = 'No quantity';
    else if (complete) status = 'Delivered'; else if (offered > 0) status = 'QC pending'; else if (delivered > 0) status = 'Partly delivered';
    else if (dyed || started && (r.dd || r.rd)) status = 'In process'; else if (atSub) status = 'At subcontract'; else if (batched) status = 'Batched';
    else if (!p && !w) status = 'Plan pending'; else if (p?.route === 'In-house' || w?.route === 'In-house') status = 'Loading pending';
    else if (!w) status = 'WO pending'; else if (w.st !== 'Approved') status = 'WO approval'; else status = 'Not sent';
    const late = !r.it && status !== 'Delivered' && status !== 'No quantity' && r.tpe && r.tpe < asOf ? dayDiff(r.tpe, asOf) : 0;
    return { ...r, id: line.id, key, job: r.j, buyer: buyerOf(r.b), colour: r.c || r.it || '', required, greige, greigeIssued: sub + (gi || (factory === 'NFL' ? dyed : 0)), dyed, offered, delivered, balance: partTotal(short), lots, need, short, undyed, factory, route: w?.route || p?.route || (df ? (df === 'NFL' ? 'In-house' : 'Subcontract') : ''), status,
      labdip: s.labdip?.[key]?.st || sms[key] || 'Not recorded', test: one('test'), inspection: one('inspection'), release: seen.length ? seen.every((l) => l.release) : none.release, shade: s.shadeOv?.[key] || shadeOf(r.c || ''), allocated: allocated.get(line.id) || 0, late, reason: s.hold?.[line.id]?.rs || r.rm || '', loss: fabricLoss({ fabric: r.f || '', colour: r.c, finishing: r.ap, colourKg: colourKg.get(key) }).pct } as DyeRow;
  });
}
/** Batches that may be delivered now. */
export const okLots = (r: DyeRow) => r.lots.filter((l) => l.open && l.ok);
/** Greige to dye: what is in store, or, when nothing is in store yet, the required finished quantity divided by what the process loss of the matrix leaves. */
export const greigeToDye = (r: DyeRow) => r.greige || greigeKg(r.required, r.loss);

export type Machine = { id: string; cap: number; brand: string };
export type Batch = { id: string; m: string; d: string; kg: number; shade: string; c: string; f: string; gsm: string; parts: { i: string; kg: number }[]; tpe: string; ok: boolean; conf: boolean; note: string; jobs: number; card?: string; /** of the machine schedule: the other fabric it must match, remarks, CC date */ mw?: string; rm?: string; cc?: string };
/** A colour that the buyer has not confirmed (TBC) cannot be dyed yet. */
export const colourKnown = (r: DyeRow) => !/^(tb[ac])?$/i.test(r.colour.trim());
const family = (b: string) => (/^BS-/.test(b) ? 'Bestseller' : b);
export const colourGroup = (r: DyeRow) => `${family(r.buyer)}|${r.colour.trim().toLowerCase().replace(/\s+/g, ' ')}`;
const addDays = (d: string, k: number) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);
export function makeBatch(m: string, d: string, parts: { i: string; kg: number }[], rows: Map<string, DyeRow>, id: string): Batch {
  const rs = parts.map((p) => rows.get(p.i)!), uniq = (a: string[]) => [...new Set(a.filter(Boolean))].sort();
  return { id, m, d, kg: Math.round(parts.reduce((a, p) => a + p.kg, 0) * 10) / 10, shade: rs[0].shade, c: rs[0].colour, f: uniq(rs.map((r) => r.f)).join(' + '), gsm: uniq(rs.map((r) => r.gsm)).join('/'), parts, tpe: uniq(rs.map((r) => r.tpe))[0] || '', ok: false, conf: false, note: '', jobs: new Set(rs.map((r) => r.job)).size };
}
/**
 * Fills the free machine slots: same buyer family and colour together, earliest T&A first, white before dark on a machine,
 * two batches a day per machine, never over the safe load. Only colours with an approved lab dip and greige in the store.
 */
export function suggestBatches(rows: DyeRow[], batches: Batch[], machines: Machine[], set: Row, today: string, id: () => string) {
  const days = n(set.days) || 7, maxl = (n(set.maxl) || 85) / 100, cyc = n(set.cyc) || 2, minf = (n(set.minf) || 60) / 100, win = n(set.win) || 7;
  const map = new Map(rows.map((r) => [r.id, r])), board = [...batches], made: Batch[] = [];
  const shadeNo = (x: string) => SHADES.indexOf(x);
  const groups = new Map<string, { r: DyeRow; left: number }[]>();
  for (const r of rows) if (r.status === 'Loading pending' && r.labdip === 'Approved' && r.greige > 0 && colourKnown(r)) { const left = r.greige - r.allocated; if (left > 0.5) groups.set(colourGroup(r), [...(groups.get(colourGroup(r)) || []), { r, left }]); }
  const waves: { first: string; lines: { r: DyeRow; left: number }[] }[] = [];
  for (const g of groups.values()) {
    g.sort((a, b) => (a.r.tpe || '9').localeCompare(b.r.tpe || '9'));
    let cur: (typeof waves)[number] | null = null;
    for (const x of g) { if (!cur || (x.r.tpe && cur.first && dayDiff(cur.first, x.r.tpe) > win)) { cur = { first: x.r.tpe || '', lines: [] }; waves.push(cur); } cur.lines.push(x); }
  }
  waves.sort((a, b) => (a.first || '9').localeCompare(b.first || '9'));
  const biggest = Math.max(...machines.map((m) => m.cap)) * maxl;
  let unplaced = 0;
  for (const w of waves) {
    const total = w.lines.reduce((a, x) => a + x.left, 0), count = Math.max(1, Math.ceil(total / biggest)), size = total / count;
    const queue = w.lines.map((x) => ({ ...x }));
    for (let k = 0; k < count; k++) {
      const parts: { i: string; kg: number }[] = []; let room = size;
      while (queue.length && room > 0.5) { const t = Math.min(queue[0].left, room); parts.push({ i: queue[0].r.id, kg: Math.round(t * 10) / 10 }); queue[0].left -= t; room -= t; if (queue[0].left <= 0.5) queue.shift(); }
      const load = parts.reduce((a, p) => a + p.kg, 0); if (!load) continue;
      const shade = map.get(parts[0].i)!.shade;
      const slots = machines.filter((m) => m.cap * maxl >= load - 0.5).flatMap((m) => {
        for (let off = 0; off < days; off++) {
          const d = addDays(today, off); if (board.filter((b) => b.m === m.id && b.d === d).length >= cyc) continue;
          const before = board.filter((b) => b.m === m.id && b.d <= d).sort((a, b) => a.d.localeCompare(b.d)).pop(), fill = load / m.cap;
          return [{ m, d, score: off * 10 + (fill < minf ? (minf - fill) * 120 : 0) + (before ? Math.abs(shadeNo(before.shade) - shadeNo(shade)) : 1) * 4 + (1 - fill) * 8 }];
        }
        return [];
      }).sort((a, b) => a.score - b.score);
      if (!slots.length) { unplaced += load; continue; }
      const b = makeBatch(slots[0].m.id, slots[0].d, parts, map, id()); board.push(b); made.push(b);
    }
  }
  return { made, unplaced };
}
