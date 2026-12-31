import type { Actor, Tx } from '../merch/merch.common';
import { writeSlice } from '../dyeing/dyeing.data';
import { DYE_ROLES, KNIT_ROLES } from '../samples/fabric.rules';
import type { UndoRules } from './undo';

/** The Excel imports that can be taken back. `roles` are those that may import; an administrator always may. */
export const KINDS: Record<string, { name: string; roles: string[]; rules?: UndoRules }> = {
  YARN: { name: 'Yarn stock', roles: [], rules: {
    // Goods of the lot were moved since: its opening stock stays, or the balance would be wrong.
    used: async (tx, items, since) => { const own = items.filter((i) => i.table === 'YarnLedger'), ids = own.map((i) => (i.after || i.before)!.lotId as string), busy = new Set((await tx.yarnLedger.findMany({ where: { lotId: { in: ids }, createdAt: { gt: since }, id: { notIn: own.map((i) => (i.after || i.before)!.id as string) } }, select: { lotId: true } })).map((r) => r.lotId)); return own.filter((i) => busy.has((i.after || i.before)!.lotId)); },
  } },
  KNIT_PROGRAM: { name: 'Knitting program', roles: [] },
  DYEING: { name: 'Fabric plan & execution', roles: ['DYEING_PLANNER'], rules: {
    skip: ['DyeingStateSlice'],
    used: async (tx, items) => {
      const st = await slices(tx), used = new Set<string>(['ent', 'rev', 'plan', 'rowWo', 'hold', 'edit'].flatMap((k) => Object.keys(st.get(k) || {}))); for (const b of st.get('batches') || []) for (const p of b.parts || []) used.add(p.i);
      return items.filter((i) => i.table === 'DyeingLine' && !i.before && used.has(i.after!.id));
    },
    // The entries that the report had counted are entries again, and the report before it is the last one.
    after: async (tx, a, items, since) => {
      const st = await slices(tx), rev: Record<string, any[]> = {}, ent: Record<string, any[]> = { ...(st.get('ent') || {}) }; let n = 0;
      for (const [id, l] of Object.entries((st.get('rev') || {}) as Record<string, any[]>)) { const mine = l.filter((e) => e.x?.inc && new Date(e.x.at) >= since), rest = l.filter((e) => !mine.includes(e)); if (rest.length) rev[id] = rest; if (mine.length) { n += mine.length; ent[id] = [...mine.map(({ x: _, ...e }) => e), ...(ent[id] || [])]; } }
      if (n) { await writeSlice(tx, 'ent', ent, a, `${n} entries count again: report taken back`); await writeSlice(tx, 'rev', rev, a, `${n} entries count again: report taken back`); }
      const rep = items.find((i) => i.table === 'DyeingStateSlice' && i.after?.slice === 'rep'); if (rep) await writeSlice(tx, 'rep', rep.before?.data || {}, a, 'Report taken back');
    },
  } },
  HR_ATTENDANCE: { name: 'Attendance', roles: ['HR'] },
  MACHINES: { name: 'Machine report', roles: ['MAINTENANCE'] },
  SMV_BANK: { name: 'SMV data bank', roles: ['IE'] },
  CM_CHART: { name: 'CM chart', roles: ['IE', 'MERCH_HEAD'] },
  IE_EXCEL: { name: 'IE workbook', roles: ['IE'] },
  SAMPLE_FABRIC: { name: 'Sample knitting & dyeing', roles: [...new Set([...KNIT_ROLES, ...DYE_ROLES])] },
  SAMPLE_SCHEDULE: { name: 'Sample schedule', roles: ['SAMPLE', 'MERCH_SAMPLE', 'MERCH_BOTH', 'MERCH_HEAD'] },
  SAMPLE_PRODUCTION: { name: 'Sample production', roles: ['SAMPLE', 'PLANNING'] },
  QUALITY: { name: 'Quality checks', roles: ['QUALITY', 'SEWING_QC'], rules: {
    // A check with a follow-up stays.
    used: async (tx, items) => { const own = items.filter((i) => i.table === 'QualityCheck' && i.after), refOf = (r: any) => (r.checkType === 'AUDIT' ? `AUDIT|${r.id}` : `LINE|${String(r.checkDate).slice(0, 10)}|${r.lineId}`), refs = new Set((await tx.qualityAction.findMany({ where: { refKey: { in: own.map((i) => refOf(i.after)) } }, select: { refKey: true } })).map((x) => x.refKey)); return own.filter((i) => refs.has(refOf(i.after))); },
  } },
  CARTON_PLAN: { name: 'Shipment schedule', roles: ['FINISHING', 'SHIPMENT', 'PLANNING'] },
  FACTORY: { name: 'Factory report', roles: ['PLANNING'] },
};
async function slices(tx: Tx) { return new Map<string, any>((await tx.dyeingStateSlice.findMany()).map((s) => [s.slice, s.data])); }
