import type { StatusMap } from '../fabric/kit';
import type { JobRow } from '../management/jobs';

export type PlanJob = JobRow & {
  merchandiser: string | null; ppMeeting: boolean; lineId: string | null; line: string | null; floor: string | null; factory: string | null; otherLines: string[]; start: string | null; finish: string | null; dailyTarget: number; rate: number | null;
  actualStart: string | null; lastInput: string | null; sewingWip: number; readyForInput: number; packedStock: number; sewingStatus: string; plannedToDate: number; behind: number; forecast: string | null;
};
export const SEWING: StatusMap = { LATE: ['Will miss CCD', 'red'], BEHIND: ['Behind', 'amber'], RUNNING: ['Running', 'blue'], TO_START: ['To start', null], NO_LINE: ['No line', 'amber'], DONE: ['Sewn', 'green'] };
export type LineDay = { lineId: string; line: string; output: number; target: number | null; hours: Record<string, number> };
/** Working hours of the sewing day shown on the boards; overtime hours appear when they have output. */
export const shownHours = (lines: LineDay[]) => Array.from({ length: Math.max(8, ...lines.flatMap((l) => Object.keys(l.hours).map(Number))) }, (_, i) => i + 1);
export const reached = (l: LineDay) => (l.target ? Math.round((l.output / l.target) * 100) : null);
/** Green from the full target, amber from 80 %, red below. */
export const toneOf = (pct: number | null) => (pct === null ? '' : pct >= 100 ? 'g' : pct >= 80 ? 'a' : 'r');
