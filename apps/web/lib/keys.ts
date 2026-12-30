/** Which box the arrow keys go to, worked out from where the boxes stand on the screen. */
export type Box = { left: number; right: number; top: number; bottom: number };
export type Way = 'left' | 'right' | 'up' | 'down';
const shared = (a1: number, a2: number, b1: number, b2: number) => Math.min(a2, b2) - Math.max(a1, b1);

/** The index of the next box in a direction, or -1. Boxes on the same line (or under the same heading) come first; up and down fall back to the nearest line. */
export function nextBox(from: Box, boxes: Box[], way: Way): number {
  const across = way === 'left' || way === 'right';
  let best = -1, low = Infinity;
  boxes.forEach((b, i) => {
    const gap = way === 'right' ? b.left - from.right : way === 'left' ? from.left - b.right : way === 'down' ? b.top - from.bottom : from.top - b.bottom;
    if (gap < -2) return;
    const same = across ? shared(from.top, from.bottom, b.top, b.bottom) > 4 : shared(from.left, from.right, b.left, b.right) > 4;
    if (across && !same) return;
    const aside = across ? 0 : Math.abs((b.left + b.right) / 2 - (from.left + from.right) / 2);
    // Of two on the same line the one at the same height, so a high box does not send the arrow a line up or down
    const score = gap + (same ? 0 : aside + 60) + (across ? Math.abs((b.top + b.bottom) / 2 - (from.top + from.bottom) / 2) / 10 : 0);
    if (score < low) { low = score; best = i; }
  });
  return best;
}

/** The parts of a date or time box in the order of this computer, with the highest first digit that can still get a second one. */
function partsOf(type: string, locale?: string): number[] {
  if (type === 'month' || type === 'week') return [type === 'month' ? 1 : 5, 9];
  const f = new Intl.DateTimeFormat(locale, { ...(type !== 'time' && { year: 'numeric', month: '2-digit', day: '2-digit' }), ...(type !== 'date' && { hour: '2-digit', minute: '2-digit' }) });
  const most: Record<string, number> = { day: 3, month: 1, year: 9, hour: f.resolvedOptions().hour12 ? 1 : 2, minute: 5, dayPeriod: 9 };
  return f.formatToParts(new Date()).filter((p) => p.type in most).map((p) => most[p.type]);
}
/** Which part of a date box the cursor is in after these digits: the browser itself goes on when a part is full. */
export function partAfter(type: string, at: number, digits: string, locale?: string): { at: number; digits: string; parts: number } {
  const most = partsOf(type, locale), parts = most.length, full = most[at] !== 9 && (digits.length > 1 || Number(digits || 0) > most[at]);
  return full && at < parts - 1 ? { at: at + 1, digits: '', parts } : { at, digits, parts };
}
