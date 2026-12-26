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
    const score = gap + (same ? 0 : aside + 60);
    if (score < low) { low = score; best = i; }
  });
  return best;
}
