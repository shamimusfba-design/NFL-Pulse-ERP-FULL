/** Execution summary of a section: every job against its T&A end date, pure rules. */
import { doneShare } from '../planning-records/actuals.rules';

export const SECTIONS = ['knitting', 'dyeing', 'cutting', 'printing', 'embroidery', 'input', 'sewing', 'finishing', 'shipment'] as const;
export type Section = (typeof SECTIONS)[number];
export type ExecRow = {
  id: string; jobNo: string; buyer: string; merchandiser: string | null; styleNo: string | null; color: string | null; item: string | null; factory: string | null; /** NFL or NCL, for the floor sections */ plant?: string | null;
  /** T&A end */ due: string | null; order: number; made: number; /** the day it was complete */ doneOn: string | null; done: boolean; /** made on the asked day, and in the seven days before it */ day: number; week: number;
};
export type Move = { date: string; qty: number };
/** What a job has made, and the first day after which it stayed complete. What a report had counted before the ERP has no day. */
export function progress(moves: Move[], order: number, opening = 0, on = '') {
  const need = order * doneShare(), since = on ? new Date(Date.parse(on) - 7 * 864e5).toISOString().slice(0, 10) : ''; let made = opening, doneOn: string | null = null, day = 0, week = 0;
  for (const m of [...moves].sort((a, b) => a.date.localeCompare(b.date))) {
    const before = made >= need; made += m.qty;
    if (m.date === on) day += m.qty; else if (m.date >= since && m.date < on) week += m.qty;
    if (need > 0 && made >= need) { if (!before) doneOn = m.date; } else doneOn = null; // a correction can open it again
  }
  return { made, doneOn, done: need > 0 && made >= need, day, week };
}
