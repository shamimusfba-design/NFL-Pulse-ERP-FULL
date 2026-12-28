/** The samples by colour: Follow-up and Cutting of the sample room. The kg come from sample knitting and dyeing (lib/sample-fabric.ts), the pieces cut from the sample room itself. */
import type { SampleData, SampleLine } from './sample-list';
import { byUrgency, Work, workOf } from './sample-work';

export type Cloth = NonNullable<SampleLine['colours'][number]['cloth']>;
export type ColourLine = { key: string; row: SampleLine; color: string; qty: number; cut: number; priority: boolean; /** what sample knitting and dyeing wrote */ cloth: Cloth | null; /** ticked as cut, or a later step is */ done: boolean };
/** One line per colour of every sample in the works. The same colour on two lines of the report counts once; it stands where its first line stands. */
export function colourLines(rows: SampleLine[], tasks: SampleData['tasks']): ColourLine[] {
  const out = new Map<string, ColourLine>(), at = tasks.findIndex((t) => t.key === 'cut');
  for (const row of rows) {
    if (row.ended || (!row.sheetId && !row.lines.length)) continue;
    for (const c of row.colours) if (c.key) { const had = out.get(c.key); if (had) had.qty += c.qty; else out.set(c.key, { key: c.key, row, color: c.color, qty: c.qty, cut: c.cut || 0, priority: !!c.priority, cloth: c.cloth || null, done: ['done', 'na'].includes(row.cells[at][0]) }); }
  }
  return [...out.values()];
}
/** Pieces still to cut. More than needed leaves nothing. */
export const cutLeft = (l: ColourLine) => (l.done ? 0 : Math.max(0, l.qty - l.cut));
/** The T&A of knitting or dyeing for one colour: what the section wrote, else the T&A of the sample. */
export const tnaOf = (l: ColourLine, k: 'knit' | 'dye') => { const plan = l.row.tna?.[k === 'knit' ? 'Knitting' : 'Dyeing']; return { start: l.cloth?.[`${k}Start`] || plan?.s || null, end: l.cloth?.[`${k}End`] || plan?.e || null }; };
export type CutLine = ColourLine & { start: string | null; state: Work['state']; due: string | null; late: boolean };
/** The colours to cut, the most urgent first. */
export function cutLines(d: Pick<SampleData, 'tasks' | 'today'>, rows: SampleLine[]): CutLine[] {
  const by = new Map(workOf(rows, d.tasks, d.today).filter((w) => w.queue === 'cut').map((w) => [w.row.id, w]));
  return colourLines(rows, d.tasks).flatMap((l): CutLine[] => { const w = by.get(l.row.id); if (!w && !l.cut) return []; const state = w?.state || 'done', due = w?.due || null; return [{ ...l, start: l.row.tna?.Cutting?.s || null, state, due, late: state !== 'done' && !!due && due < d.today }]; }).sort(byUrgency);
}
