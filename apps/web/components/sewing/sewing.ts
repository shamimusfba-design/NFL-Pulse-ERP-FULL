import type { StatusMap } from '../fabric/kit';
import type { JobRow } from '../management/jobs';

export type PlanJob = JobRow & {
  merchandiser: string | null; ppMeeting: boolean; lineId: string | null; line: string | null; floor: string | null; factory: string | null; otherLines: string[]; start: string | null; finish: string | null; dailyTarget: number; rate: number | null;
  actualStart: string | null; lastInput: string | null; sewingWip: number; readyForInput: number; packedStock: number; sewingStatus: string; plannedToDate: number; behind: number; forecast: string | null;
};
export const SEWING: StatusMap = { LATE: ['Will miss CCD', 'red'], BEHIND: ['Behind', 'amber'], RUNNING: ['Running', 'blue'], TO_START: ['To start', null], NO_LINE: ['No line', 'amber'], DONE: ['Sewn', 'green'] };
