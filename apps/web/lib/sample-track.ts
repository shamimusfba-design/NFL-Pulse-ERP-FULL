/** The days of a sample's steps in the sample room, and the status they give. */
export const TRACK_DATES = ['knit', 'dye', 'pattern', 'fabric', 'trims', 'cut', 'printOut', 'printIn', 'embOut', 'embIn', 'sewStart', 'finish', 'handover'] as const;
export type TrackDate = (typeof TRACK_DATES)[number];
export type Track = Partial<Record<TrackDate | 'printTo' | 'embTo' | 'dhl', string>>;
export const TRACK_NAME: Record<TrackDate, string> = { knit: 'Knitting done', dye: 'Dyeing done', finish: 'Finishing done', handover: 'With the merchandiser', pattern: 'Pattern ready', fabric: 'Fabric received', trims: 'Trims received', cut: 'Cut', printOut: 'Sent to print', printIn: 'Back from print', embOut: 'Sent to embroidery', embIn: 'Back from embroidery', sewStart: 'Sewing started' };
const day = (s: string) => Date.parse(s);
export const hasPrint = (finish: string | null | undefined, t: Track) => /print/i.test(finish || '') || !!t.printOut, hasEmb = (finish: string | null | undefined, t: Track) => /emb/i.test(finish || '') || !!t.embOut;
/** Before the cutting only the fabric day decides; a pattern or trims that somebody marked as due stays due until its day is written. */
export function stageFrom(t: Track, stage: string, finish?: string | null): string {
  if (!TRACK_DATES.some((k) => t[k])) return stage;
  if (t.finish || t.handover) return 'Sewing ok';
  if (t.sewStart) return stage === 'Sewing ok' ? stage : 'Sewing running';
  if ((t.printOut && !t.printIn) || (t.embOut && !t.embIn)) return 'Print / Emb out';
  if (t.cut) return (hasPrint(finish, t) && !t.printOut) || (hasEmb(finish, t) && !t.embOut) ? 'Print / Emb due' : 'Ready for sewing';
  if (stage === 'Pattern due' && !t.pattern) return stage;
  if (!t.fabric) return 'Fabric due';
  return stage === 'Trims due' && !t.trims ? stage : 'Need cut';
}
/** Since when a sample is at print or embroidery, and where. */
export function outside(t: Track | null | undefined, today: string): { days: number; to: string } | null {
  if (!t) return null;
  const from = [t.printOut && !t.printIn ? { d: t.printOut, to: t.printTo } : null, t.embOut && !t.embIn ? { d: t.embOut, to: t.embTo } : null].filter((x) => x !== null).sort((a, b) => a.d.localeCompare(b.d))[0];
  return from ? { days: Math.max(0, Math.round((day(today) - day(from.d)) / 864e5)), to: from.to || '' } : null;
}
