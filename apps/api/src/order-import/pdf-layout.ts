/**
 * One page of a PDF as lines of text, in reading order. A buyer's sheet is a set of tables, so the place of a word matters:
 * a wide gap becomes a tab, a line that starts well right of the margin starts with a tab,
 * and words that stand upright (the size names above a table) come as one line "Size EU | XS | S | M".
 */
export type PdfItem = { str?: string; width?: number; transform?: number[] };
type Word = { text: string; x: number; y: number; end: number; size: number };
const NEAR = 2, GAP = 9, RIGHT = 200;

/** Upright text comes letter by letter, from the bottom to the top. Letters above each other are one word. */
function uprightLines(items: PdfItem[]): Word[] {
  const letters = items.map((i) => ({ text: i.str || '', x: i.transform![4], y: i.transform![5], size: Math.abs(i.transform![1]), long: i.width || 0 })).filter((l) => l.text).sort((a, b) => (Math.abs(a.x - b.x) > 1 ? a.x - b.x : a.y - b.y));
  const words: (Word & { top: number })[] = [];
  for (const l of letters) {
    const w = words[words.length - 1];
    if (w && Math.abs(w.x - l.x) <= 1 && l.y >= w.top - 2 && l.y - w.top <= l.size) { w.text += l.text; w.top = l.y + l.long; } else words.push({ text: l.text, x: l.x, y: l.y, end: l.x, size: l.size, top: l.y + l.long });
  }
  const rows: Word[][] = [];
  for (const w of words.filter((x) => x.text.trim())) { const row = rows.find((r) => Math.abs(r[0].y - w.y) <= NEAR); if (row) row.push(w); else rows.push([w]); }
  return rows.map((r) => ({ ...r[0], x: 0, end: 0, text: r.map((w) => w.text.replace(/\s+/g, ' ').trim()).join(' | ') }));
}

export function layoutText(items: PdfItem[]): string {
  const placed = items.filter((i) => i.transform && i.str), upright = (i: PdfItem) => Math.abs(i.transform![0]) < 0.01 && Math.abs(i.transform![1]) > 0.01;
  const words: Word[] = placed.filter((i) => !upright(i) && i.str!.trim()).map((i) => { const x = i.transform![4]; return { text: i.str!.trim(), x, y: i.transform![5], end: x + (i.width || 0), size: Math.abs(i.transform![0]) || 9 }; });
  words.sort((a, b) => (Math.abs(b.y - a.y) > NEAR ? b.y - a.y : a.x - b.x));
  const lines: { y: number; words: Word[] }[] = [];
  for (const w of words) { const last = lines[lines.length - 1]; if (!last || Math.abs(last.y - w.y) > NEAR) lines.push({ y: w.y, words: [w] }); else last.words.push(w); }
  const out = lines.map((l) => {
    l.words.sort((a, b) => a.x - b.x);
    return { y: l.y, text: l.words.reduce((t, w, i) => t + (i ? (w.x - l.words[i - 1].end > GAP ? '\t' : ' ') : w.x > RIGHT ? '\t' : '') + w.text, '') };
  });
  for (const u of uprightLines(placed.filter(upright))) out.push({ y: u.y, text: u.text });
  return out.sort((a, b) => b.y - a.y).map((l) => l.text).join('\n');
}
