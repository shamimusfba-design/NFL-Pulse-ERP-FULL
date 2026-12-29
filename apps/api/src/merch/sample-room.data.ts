import type { Prisma } from '@prisma/client';
import { matchKey } from '../samples/fabric.rules';
import { approvalOf, duesOf, isCut, mainFabric, orderOf, presentOf, RoomRow, trimsOf, Unit } from '../samples/room.rules';
import type { RoomLine, Track } from '../samples/schedule.rules';
import { Details, fabricPieces } from '../samples/work-order.rules';
import { colourKey, isEnded, Line, PRESENT, statusOfLine } from './sample-list.rules';
import { colourLine } from './sample-step';
import type { Row } from './sample-tracking.controller';

type Sheet = Prisma.SampleOrderSheetGetPayload<{ include: { colors: true } }>;
type Plan = { work: string; key: string; day: Date; line: string };
export type RoomSource = { today: string; lines: Line[]; sheets: Sheet[]; plans: Plan[]; made: { key: string; day: Date; qty: number }[]; notes: Map<string, unknown>; styles: { key: string; image: string | null }[]; /** lines of sample knitting and dyeing */ cloths: { matchKey: string; fabric: string | null; gsm: string | null; orderKg: unknown }[] };
/** `ids`: the lines of the report, or the colours of the order sheet, that a change is written to. */
export type RoomUnit = RoomRow & { ids: string[]; stage: string };
const ymd = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null), last = (l: (string | null | undefined)[]) => l.filter(Boolean).sort().at(-1) || null, first = (l: (string | null | undefined)[]) => l.filter(Boolean).sort()[0] || null, words = (l: (string | null | undefined)[]) => [...new Set(l.filter(Boolean))].join(', ') || null;
const rank = (s: string) => (PRESENT as readonly string[]).indexOf(s), BEFORE = ['T&A pending', 'Returned by Planning', 'Dropped'];

/** Every colour of every sample on one line, whether it is ordered in the ERP or stands in the monthly report. */
export function roomRows(rows: Row[], x: RoomSource): RoomUnit[] {
  const line = new Map(x.lines.map((l) => [l.id, l])), sheet = new Map(x.sheets.map((s) => [s.id, s])), image = new Map(x.styles.map((s) => [s.key, s.image])), plan = new Map(x.plans.map((p) => [`${p.work}|${p.key}`, p])), sent = new Map<string, [string, number][]>();
  for (const m of [...x.made].sort((a, b) => +a.day - +b.day)) sent.set(m.key, [...(sent.get(m.key) || []), [ymd(m.day)!, m.qty]]);
  const cloths = new Map<string, RoomSource['cloths']>(), part = (key: string, n: number) => key.split('|')[n]; for (const c of x.cloths) cloths.set(part(c.matchKey, 0), [...(cloths.get(part(c.matchKey, 0)) || []), c]);
  // The work order names its fabric. The report does not: there it is the fabric of the colour, or else of the style, that knitting and dyeing wrote.
  const fabricOf = (s: Sheet | undefined, color: string, styleNo: string) => {
    if (s) return mainFabric(((s.fabric as string[][] | null) || []).map((f) => ({ fabric: [f[1], f[5]].filter(Boolean).join(' '), gsm: f[4] || null, kg: parseFloat(f[3]) || parseFloat(f[2]) || 0 })));
    const key = matchKey(styleNo, '', color), all = cloths.get(part(key, 0)) || [], same = all.filter((c) => part(c.matchKey, 2) === part(key, 2)); return mainFabric((same.length ? same : all).map((c) => ({ ...c, kg: Number(c.orderKg) })));
  };
  return rows.flatMap((r): RoomUnit[] => {
    const s = r.sheetId ? sheet.get(r.sheetId) : undefined, by = new Map<string, (Omit<RoomLine, 'track'> & { id: string; color: string; track: Track; sewnOn: string | null; deliveredOn: string | null; line?: Line })[]>(); if (!s && !r.lines.length) return [];
    const put = (color: string, u: Omit<RoomLine, 'track'> & { id: string; track: unknown; sewnOn: string | null; deliveredOn: string | null; line?: Line }) => { const key = colourKey(r.styleKey, r.kind, r.round, color); by.set(key, [...(by.get(key) || []), { ...u, color, track: (u.track as Track) || {} }]); };
    if (s) for (const c of s.colors) put(c.color, { id: c.id, ...colourLine(s, c), sewnOn: ymd(c.sewnOn), deliveredOn: ymd(s.sentAt) });
    else for (const id of r.lines) { const l = line.get(id); if (l) put(l.color, { ...l, stage: statusOfLine(l), line: l }); }
    const d = (s?.details as Details | null) || {}, approved = !['', 'TO_APPROVE'].includes(r.tnaState) || !!s?.approvedAt, began = !!s && (!!s.makeStage || !!s.track || s.sewnQty > 0 || !!s.sentAt), yes = (k: string) => r.answers[k as 'Sewing']?.status === 'ACCEPTED', accepted = !s || began || yes('Cutting') || yes('Sewing') || !(r.tna?.Cutting || r.tna?.Sewing);
    const notes = [...Object.entries((s?.notes || x.notes.get(r.id) || {}) as Record<string, string>), ...Object.entries(r.answers).flatMap(([k, v]): [string, string][] => (v?.note ? [[k, v.note]] : []))];
    return [...by].map(([key, all]): RoomUnit => {
      // A cancelled colour does not hold the others of the same name.
      const live = all.filter((u) => u.stage !== 'Cancelled'), of = live.length ? live : all, sum = (k: 'qty' | 'sewnQty' | 'deliveredQty') => of.reduce((n, u) => n + u[k], 0), track: Track = {}, rep = of.flatMap((u) => (u.line ? [u.line] : [])), cloth = r.colours.find((c) => c.color.trim().toUpperCase() === of[0].color.trim().toUpperCase())?.cloth;
      for (const k of new Set(of.flatMap((u) => Object.keys(u.track))) as Set<keyof Track>) { const v = of.map((u) => u.track[k]); if (k.endsWith('To') || k === 'dhl' || k === 'due') track[k] = words(v)!; else if (v.every(Boolean)) track[k] = last(v)!; }
      const stage = BEFORE.includes(r.status) ? r.status : of.map((u) => u.stage).reduce((a, b) => (rank(b) < rank(a) ? b : a)), finish = s ? d.finish || null : words(rep.map((l) => l.finish)), cut = plan.get(`CUT|${key}`), sew = plan.get(`SEW|${key}`);
      const u: Unit = { stage, track, finish, qty: sum('qty'), sewnQty: Math.max(sum('sewnQty'), stage === 'Sewing ok' ? sum('qty') : 0), deliveredQty: sum('deliveredQty'), kind: r.kind, round: r.round, erp: !!s, accepted, cloth: !!cloth?.fabric, trims: r.trims === 'NOT_STARTED' && !s ? 'NOT_STARTED' : r.trims, planned: { cut: !!cut, sew: !!sew } };
      const now = presentOf(u).sort((a, b) => orderOf(a) - orderOf(b)), result = s?.result || null, done = now[0] === 'Delivery Complete', expected = r.due, days = (sent.get(key) || []).filter(() => u.deliveredQty > 0), told = days.reduce((n, [, q]) => n + q, 0);
      const deliveries: RoomRow['deliveries'] = !u.deliveredQty ? [] : told > u.deliveredQty ? [[last(of.map((c) => c.deliveredOn)), u.deliveredQty]] : told < u.deliveredQty ? [[last(of.map((c) => c.deliveredOn)), u.deliveredQty - told], ...days] : days;
      const days2 = approved ? r.tna : null, ended = done || ['In Stock', 'Cancelled', 'Dropped'].includes(now[0]) || (isEnded(r.status) && !s && r.status !== 'Delivered' && now[0] === 'Delivery Complete');
      return {
        id: `${r.id}#${key.slice(key.lastIndexOf('#') + 1)}`, key, rowId: r.id, from: r.from, sheetId: r.sheetId, sheetNo: r.sheetNo, workOrderNo: s?.workOrderNo || null, sampleStyleId: r.sampleStyleId, styleKey: r.styleKey, buyer: r.buyer, brand: r.brand, styleNo: r.styleNo, styleName: r.styleName, image: image.get(r.styleKey) || null, item: d.item || r.styleName || '', coll: r.coll, kind: r.kind, group: r.group, round: r.round, month: r.month,
        color: of[0].color, finish, merchandiser: r.merchandiser, qty: u.qty, now, dues: now.some((w) => w.endsWith(' Due')) ? duesOf(u) : [], approval: approvalOf({ stage, kind: r.kind, qty: u.qty, deliveredQty: u.deliveredQty, result }), trims: trimsOf(u), needKg: cloth?.orderKg ?? null, dyedKg: cloth ? cloth.deliveredKg : null, knitKg: cloth ? cloth.knitKg : null, fabricLeft: cloth ? cloth.deliverLeft : null, pieces: fabricPieces(s?.fabric as string[][] | null), ...fabricOf(s, of[0].color, r.styleNo), sewn: u.sewnQty, sent: u.deliveredQty, sewnOn: last(of.map((c) => c.sewnOn)),
        received: first(rep.map((l) => l.receivedOn)) || r.received, dyeEnd: cloth?.dyeEnd || days2?.Dyeing?.e || last(rep.map((l) => l.dyeClose)), cutStart: days2?.Cutting?.s || null, sewStart: days2?.Sewing?.s || first(rep.map((l) => l.sewStart)), sewEnd: days2?.Sewing?.e || last(rep.map((l) => l.sewClose)), expected, deliveries, delayReason: s ? s.delayReason : words(rep.map((l) => l.delayReason)), note: s ? s.makeNote : words(rep.map((l) => l.note)),
        remarks: [...(cloth?.remarks ? [['Knitting and dyeing', cloth.remarks] as [string, string]] : []), ...notes], track, late: !!expected && expected < x.today && !ended, ended, result, resultOn: ymd(s?.resultAt), remakeReason: s?.remakeReason || null, comments: s?.comments || null, trimsList: d.trims || null, place: d.place || null, plan: { ...(cut && !isCut(u) && { CUT: { day: ymd(cut.day)!, line: cut.line } }), ...(sew && u.sewnQty < u.qty && { SEW: { day: ymd(sew.day)!, line: sew.line } }) },
        ids: of.map((c) => c.id), stage,
      };
    });
  });
}
