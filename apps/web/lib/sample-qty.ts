/** The samples by colour with their kg and pieces: Sample Knitting, Sample Dyeing, Cutting and the Follow-up of the sample room. The figures come from apps/api/src/merch/sample-tracking.controller.ts. */
import type { SampleData, SampleLine } from './sample-list';
import { byUrgency, Work, workOf } from './sample-work';

export type QtyKind = 'KNIT' | 'GREY' | 'DYE' | 'DELIVER' | 'CUT';
export type ColourLine = { key: string; row: SampleLine; color: string; qty: number; finishKg: number | null; knitKg: number | null; knit: number; /** knitted fabric given to dyeing */ grey: number; /** last day of dyeing */ dyedOn: string | null; info: Record<string, string>; dye: number; deliver: number; cut: number; priority: boolean; /** ticked as finished, or a later step is: nothing is left, whatever was entered */ full: QtyKind[] };
/** One line per colour of every sample in the works. The same colour on two lines of the report counts once; it stands where its first line stands. */
export function colourLines(rows: SampleLine[], tasks: SampleData['tasks']): ColourLine[] {
  const out = new Map<string, ColourLine>(), at = (k: string) => tasks.findIndex((t) => t.key === k), steps = ([['KNIT', 'knit'], ['DYE', 'dye'], ['DELIVER', 'fabric'], ['CUT', 'cut']] as const).map(([k, t]) => [k, at(t)] as const);
  for (const row of rows) {
    if (row.ended || (!row.sheetId && !row.lines.length)) continue;
    for (const c of row.colours) if (c.key) { const had = out.get(c.key); if (had) had.qty += c.qty; else out.set(c.key, { key: c.key, row, color: c.color, qty: c.qty, finishKg: c.finishKg ?? null, knitKg: c.knitKg ?? null, knit: c.knit || 0, grey: c.grey || 0, dyedOn: c.dyedOn || null, info: c.info || {}, dye: c.dye || 0, deliver: c.deliver || 0, cut: c.cut || 0, priority: !!c.priority, full: steps.filter(([, i]) => ['done', 'na'].includes(row.cells[i][0])).map(([k]) => k) }); }
  }
  return [...out.values()];
}
export const madeOf = (l: ColourLine, k: QtyKind) => ({ KNIT: l.knit, GREY: l.grey, DYE: l.dye, DELIVER: l.deliver, CUT: l.cut })[k];
export const needOf = (l: ColourLine, k: QtyKind) => (k === 'KNIT' || k === 'GREY' ? l.knitKg : k === 'CUT' ? l.qty : l.finishKg);
/** What is still to make; null when nobody wrote what is needed. More than needed leaves nothing. */
export const leftOf = (l: ColourLine, k: QtyKind) => { const n = needOf(l, k); return l.full.includes(k) ? 0 : n === null ? null : Math.max(0, Math.round((n - madeOf(l, k)) * 100) / 100); };

/** Slot of the month, by the last day of the T&A: 1 to 10, 11 to 20, the rest. */
export const slotOf = (day: string | null) => (day ? `${Math.min(3, Math.ceil(Number(day.slice(8)) / 10))}` : '');
/** Days since the dyeing while less than 90% is delivered, as in the factory's dyeing sheet. */
export const pendingDays = (l: ColourLine, today: string) => (l.dyedOn && l.finishKg && l.deliver < l.finishKg * 0.9 ? Math.round((Date.parse(today) - Date.parse(l.dyedOn)) / 864e5) : null);

export type Mode = 'knit' | 'dye' | 'cut';
/** The steps of Daily Work a page enters quantities for. */
export const MODES: Record<Mode, { queues: string[]; kinds: QtyKind[] }> = { knit: { queues: ['knit'], kinds: ['KNIT', 'GREY'] }, dye: { queues: ['dye', 'fabric'], kinds: ['DYE', 'DELIVER'] }, cut: { queues: ['cut'], kinds: ['CUT'] } };
export type QtyLine = ColourLine & { /** first and last day of the T&A */ start: string | null; end: string | null; state: Work['state']; due: string | null; est: boolean; late: boolean };
const TASK = { knit: 'Knitting', dye: 'Dyeing', cut: 'Cutting' } as const;
/** The T&A of one section for one colour: what the section wrote, else the T&A of the sample. */
export const tnaOf = (l: ColourLine, mode: Mode) => ({ start: l.info[`${mode}Start`] || l.row.tna?.[TASK[mode]]?.s || null, end: l.info[`${mode}End`] || l.row.tna?.[TASK[mode]]?.e || null });
/** The colours a section has to make, the most urgent first. */
export function qtyLines(d: Pick<SampleData, 'tasks' | 'today'>, rows: SampleLine[], mode: Mode): QtyLine[] {
  const { queues, kinds } = MODES[mode], by = new Map<string, Work[]>();
  for (const w of workOf(rows, d.tasks, d.today)) if (queues.includes(w.queue)) by.set(w.row.id, [...(by.get(w.row.id) || []), w]);
  return colourLines(rows, d.tasks).flatMap((l): QtyLine[] => {
    const work = by.get(l.row.id) || []; if (!work.some((w) => w.queue === queues[0]) && !kinds.some((k) => madeOf(l, k))) return []; // fabric that was there already is neither knitted nor dyed
    const at = work.find((w) => w.state === 'todo') || work.find((w) => w.state === 'coming') || work[0], give = mode === 'knit' && l.knit > 0 && l.grey < l.knit; // knitted, and still to be given to dyeing
    const { start, end } = tnaOf(l, mode), state = give ? 'todo' : at?.state || 'done', due = end || at?.due || null;
    return [{ ...l, start, end, state, due, est: !!at?.est && !l.info[`${mode}End`], late: state !== 'done' && !!due && due < d.today }];
  }).sort(byUrgency);
}
