/** Figures of the dyeing screens, worked out from the program lines, the batches and the entries. */
import { displayJobNo } from './display';
import { buyerOf, DyeRow, Machine, Batch } from '../components/fabric/desk';
import { group } from './ie';
import { Filterable, filterQuality, QualityFilter, Tone } from './quality';
import { sum } from './yarn';
import { LIMIT } from './limits';

type Row = Record<string, any>;
export type Entry = { id?: string; t: string; d: string; q: number; f?: string; k?: string; b?: string; bid?: string; ch?: string; by?: string; nm?: string; at?: string; x?: { by: string; at: string; rs: string; inc?: boolean } };
export type Job = { ship?: string; mr?: string; st?: string };
/** A program line with what the board needs on top: shipment, merchandiser and what is out of the house. */
export type Line = DyeRow & { ship: string | null; merch: string; held: number; /** most that may still come back from the factory */ subMax: number; since: string | null; out: { process: string; at: string; kg: number; since: string | null }[]; toDye: number; toOffer: number; toDeliver: number };
export const OPEN_STAGES = ['Plan pending', 'Loading pending', 'WO pending', 'WO approval', 'Not sent', 'Batched', 'At subcontract', 'In process', 'QC pending', 'Partly delivered'];
/** Stage names as people read them. */
export const STAGE: Record<string, string> = { 'WO pending': 'Work order pending', 'WO approval': 'Work order approval', 'QC pending': 'At QC' };
export const stageOf = (status: string) => STAGE[status] || status;
export const isOpen = (r: { status: string }) => OPEN_STAGES.includes(r.status);
const n = (v: unknown) => Number(v) || 0, round = (v: number) => Math.round(v * 100) / 100;
export const PROCESS_NAME: Record<string, string> = { heat: 'Heat set', aop: 'AOP', peach: 'Peach', brush: 'Brush', shear: 'Shearing', singe: 'Singeing', fin: 'Finishing' };
/** Weight goes up and down in a process: what is left below this share counts as back. */
const LOSS = 0.15;
const left = (sent: number, back: number) => (sent - back > sent * LOSS ? sent - back : 0);

export function linesOf(rows: DyeRow[], ent: Record<string, Entry[]>, jobs: Record<string, Job>): Line[] {
  return rows.map((r) => {
    const own = ent[r.id] || [], j = jobs[r.j], done = !isOpen(r), of = (t: string) => own.filter((e) => e.t === t), total = (t: string) => sum(of(t), (e) => n(e.q));
    const sent = n(r.sq) + total('gsub'), back = (r.df && r.df !== 'NFL' ? n(r.dt) : 0) + total('drcv'), out: Line['out'] = [];
    for (const k of Object.keys(PROCESS_NAME)) {
      const rep = Array.isArray(r[k]) ? r[k] : [], sends = own.filter((e) => e.t === 'psend' && e.k === k), kg = left(n(rep[3]) + sum(sends, (e) => n(e.q)), n(rep[6]) + sum(own.filter((e) => e.t === 'prcv' && e.k === k), (e) => n(e.q)));
      if (kg > 0.5 && !done) out.push({ process: k, at: sends[sends.length - 1]?.f || String(rep[0] || '') || 'Not given', kg, since: rep[1] || sends[0]?.d || null });
    }
    return { ...r, ship: r.ship || j?.ship || null, merch: r.mr || j?.mr || '', held: done ? 0 : left(sent, back), subMax: sent > 0 ? Math.max(0, sent * 1.1 + 5 - back) : 0, since: r.sd || of('gsub')[0]?.d || null, out, toDye: Math.max(0, r.required - r.dyed), toOffer: Math.max(0, round(r.dyed - r.delivered - r.offered)), toDeliver: Math.max(0, round(r.dyed - r.delivered)) } as Line;
  });
}
/** In these lists the "floor" of the shared filter is the dyeing factory and the "line" is the stage. */
const rowOf = (l: Line): Filterable & { row: Line } => ({ jobNo: displayJobNo(l.job, l.buyer), buyer: l.buyer, styleNo: l.st || '', ccd: l.ship, merchandiser: l.merch, floor: l.factory || 'Not planned', lineId: stageOf(l.status), lineName: stageOf(l.status), color: [l.colour, l.f, l.bn, l.factory].filter(Boolean).join(' '), row: l });
export const cutLines = (lines: Line[], f: QualityFilter) => filterQuality(lines.map(rowOf), f).map((x) => x.row);
export const dyeChoices = (lines: Line[]): Filterable[] => lines.filter(isOpen).map(rowOf);

export type Flow = { id: string; date: string; kind: 'dyed' | 'offered' | 'delivered'; kg: number; line: Line; onTime: boolean | null };
/** What was dyed, given to QC and delivered: the dates of the report, then the entries. */
export function flowOf(lines: Line[], ent: Record<string, Entry[]>): Flow[] {
  const out: Flow[] = [], KIND: Record<string, Flow['kind']> = { dye: 'dyed', drcv: 'dyed', offer: 'offered', dlv: 'delivered' };
  for (const line of lines) {
    if (line.it) continue;
    const add = (id: string, date: string, kind: Flow['kind'], kg: number) => out.push({ id: `${line.id}-${id}`, date, kind, kg, line, onTime: kind === 'delivered' && line.tpe ? date <= line.tpe : null });
    const dyed = line.dd || line.rd, gone = line.ae || line.as;
    if (n(line.dt) && dyed) add('r', dyed, 'dyed', n(line.dt)); if (n(line.vt) && gone) add('v', gone, 'delivered', n(line.vt));
    (ent[line.id] || []).forEach((e, i) => { if (KIND[e.t]) add(e.id || String(i), e.d, KIND[e.t], n(e.q)); });
  }
  return out;
}
export const within = (flow: Flow[], from: string, to: string) => flow.filter((x) => x.date >= from && x.date <= to);
export const kgOf = (flow: Flow[], kind: Flow['kind']) => sum(flow.filter((x) => x.kind === kind), (x) => x.kg);
export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
export const onTimePct = (flow: Flow[]) => { const l = flow.filter((x) => x.onTime !== null); return pct(sum(l.filter((x) => x.onTime), (x) => x.kg), sum(l, (x) => x.kg)); };

export type Rules = { maxl?: number; cyc?: number; minf?: number; allow?: number; days?: number; win?: number };
export type Card = Batch & { dn?: string };
export const isDyed = (b: Card, ent: Record<string, Entry[]>) => Boolean(b.dn) || (Boolean(b.card) && b.parts.some((p) => (ent[p.i] || []).some((e) => e.t === 'dye' && e.b === b.card)));
export type MachineTile = Machine & { off?: boolean; today: Card[]; late: Card[]; next: Card | null; kg: number; fill: number | null; dyed: number; tone: Tone; note: string };
/** Every dyeing machine on one day. Red: a batch of an earlier day is not dyed. Amber: the card is not issued yet. */
export function machineTiles(machines: (Machine & { off?: boolean })[], batches: Card[], ent: Record<string, Entry[]>, day: string, rules: Rules): MachineTile[] {
  const by = group(batches, (b) => b.m), cyc = n(rules.cyc) || 2;
  return machines.filter((m) => !m.off).map((m) => {
    const own = [...(by.get(m.id) || [])].sort((a, b) => a.d.localeCompare(b.d)), today = own.filter((b) => b.d === day), late = own.filter((b) => b.d < day && !isDyed(b, ent)), next = own.find((b) => b.d > day && !isDyed(b, ent)) || null, kg = sum(today, (b) => b.kg), dyed = sum(today.filter((b) => isDyed(b, ent)), (b) => b.kg);
    const [tone, note]: [Tone, string] = late.length ? ['due', `${late.length} not dyed`] : !today.length ? ['', 'No batch'] : dyed >= kg ? ['done', 'Dyed'] : today.some((b) => !b.conf) ? ['mid', 'Card not issued'] : ['done', 'Card issued'];
    return { ...m, today, late, next, kg, fill: pct(kg, m.cap * cyc), dyed, tone, note };
  });
}
/** Share of the safe load of all machines that is planned for a day. */
export const loadPct = (tiles: MachineTile[], rules: Rules) => pct(sum(tiles, (t) => t.kg), (sum(tiles, (t) => t.cap) * (n(rules.cyc) || 2) * (n(rules.maxl) || 85)) / 100);

export type Place = { key: string; name: string; what: string; kg: number; lines: Line[]; late: number; since: string | null };
const oldest = (d: (string | null)[]) => (d.filter(Boolean) as string[]).sort()[0] || null;
/** Fabric out of the house: greige at the subcontract dyeing factories, and dyed fabric at AOP, brush and the other processes. */
export function outside(lines: Line[]): Place[] {
  const at = lines.flatMap((l) => [...(l.held > 0.5 ? [{ name: l.factory || 'Not given', what: 'Dyeing', kg: l.held, since: l.since, l }] : []), ...l.out.map((o) => ({ name: o.at, what: PROCESS_NAME[o.process], kg: o.kg, since: o.since, l }))]);
  return [...group(at, (x) => `${x.what}|${x.name}`)].map(([key, l]) => ({ key, name: l[0].name, what: l[0].what, kg: sum(l, (x) => x.kg), lines: l.map((x) => x.l), late: l.filter((x) => x.l.late).length, since: oldest(l.map((x) => x.since)) })).sort((a, b) => Number(a.what !== 'Dyeing') - Number(b.what !== 'Dyeing') || b.kg - a.kg);
}
export const stages = (lines: Line[]) => OPEN_STAGES.map((status) => { const l = lines.filter((r) => r.status === status); return { status, lines: l.length, kg: sum(l, (r) => r.balance), late: l.filter((r) => r.late).length, lateKg: sum(l.filter((r) => r.late), (r) => r.balance) }; });

export type By = 'date' | 'factory' | 'buyer' | 'job' | 'shade' | 'merch';
export type Report = { id: string; date: string; name: string; dyed: number; offered: number; delivered: number; onTime: number | null };
export function reportOf(flow: Flow[], by: By): Report[] {
  const key = (x: Flow) => (by === 'date' ? x.date : by === 'job' ? displayJobNo(x.line.job, x.line.buyer) : String(x.line[by] || '—'));
  return [...group(flow, key)].map(([id, l]) => ({ id, date: l[0].date, name: id, dyed: Math.round(kgOf(l, 'dyed')), offered: Math.round(kgOf(l, 'offered')), delivered: Math.round(kgOf(l, 'delivered')), onTime: onTimePct(l) })).sort((a, b) => (by === 'date' ? b.date.localeCompare(a.date) : b.delivered - a.delivered || b.dyed - a.dyed));
}

export type EntryRow = Entry & { key: string; line: Line; state: 'SAVED' | 'REVERSED' | 'REPORT' };
export function entryRows(lines: Line[], ent: Record<string, Entry[]>, rev: Record<string, Entry[]>, from: string, to: string): EntryRow[] {
  const inside = (e: Entry) => e.d >= from && e.d <= to;
  return lines.flatMap((line) => [...(ent[line.id] || []).filter(inside).map((e, i) => ({ ...e, key: e.id || `${line.id}-${i}`, line, state: 'SAVED' as const })), ...(rev[line.id] || []).filter(inside).map((e, i) => ({ ...e, key: `${e.id || line.id}-x${i}`, line, state: e.x?.inc ? 'REPORT' as const : 'REVERSED' as const }))]).sort((a, b) => b.d.localeCompare(a.d) || (b.at || '').localeCompare(a.at || ''));
}

// ---------- the day on one sheet ----------
export type Typed = Record<string, Partial<Record<'dyed' | 'offered' | 'body' | 'lrib' | 'sj' | 'ch', string>>>;
export const num = (v?: string) => Math.max(0, round(Number(v) || 0));
export const released = (r: Line) => (r.test === 'Pass' && r.inspection === 'Pass') || r.release;
/** The same limits as on the server (dyeing.rules.ts), so a wrong figure is seen while typing. */
export function limitsOf(l: Line, t: Typed[string] = {}) {
  const dyed = num(t.dyed), offered = num(t.offered), sub = l.route === 'Subcontract';
  const most = l.required ? Math.max((l.required * LIMIT.dyeMost) / 100, l.greige * 1.05) + 5 - l.dyed : Infinity;
  return { dyed: round(Math.max(0, sub ? Math.min(most, l.subMax) : most)), offered: round(Math.max(0, (l.dyed + dyed) * 1.1 + 5 - l.delivered - l.offered)), delivered: released(l) ? round(Math.max(0, (l.dyed + dyed) * 1.1 + 5 - l.delivered)) : 0, more: offered };
}
export function sheetRows(lines: Line[], typed: Typed) {
  const rows: Row[] = [], wrong: string[] = [];
  for (const l of lines) {
    const t = typed[l.id]; if (!t) continue;
    const q = { dyed: num(t.dyed), offered: num(t.offered), body: num(t.body), lrib: num(t.lrib), sj: num(t.sj) }, out = round(q.body + q.lrib + q.sj), max = limitsOf(l, t), name = `${l.buyer} ${l.job} · ${l.colour}`;
    if (!q.dyed && !q.offered && !out) { if (t.ch?.trim()) wrong.push(`${name}: enter the kg of the challan`); continue; }
    if (q.dyed > max.dyed) wrong.push(`${name}: dyed is too much`); else if (q.offered > max.offered) wrong.push(`${name}: more to QC than is dyed`); else if (out && !released(l)) wrong.push(`${name}: not released by QC`); else if (out > max.delivered) wrong.push(`${name}: more delivered than is dyed`); else if (out && !t.ch?.trim()) wrong.push(`${name}: enter the challan no.`);
    if (q.dyed) rows.push({ lineId: l.id, t: l.route === 'Subcontract' ? 'drcv' : 'dye', q: q.dyed, ...(l.route === 'Subcontract' ? { f: l.factory } : {}) });
    if (q.offered) rows.push({ lineId: l.id, t: 'offer', q: q.offered }); if (out) rows.push({ lineId: l.id, t: 'dlv', q: out, ch: t.ch?.trim() || '', body: q.body, lrib: q.lrib, sj: q.sj });
  }
  return { rows, wrong };
}
export { buyerOf };
