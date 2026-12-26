/** The picture of the garment in a buyer's PDF: the largest picture on the first page of the style that is not a logo or a strip. */
export type Raster = { width: number; height: number; data: ArrayLike<number> };
type Ops = { fnArray: number[]; argsArray: any[] };
type Matrix = [number, number, number, number, number, number];
const SAVE = 10, RESTORE = 11, TRANSFORM = 12, FORM = 74, FORM_END = 75, JPEG = 82, IMAGE = 85; // the operator numbers of pdf.js
const times = (a: Matrix, b: Matrix): Matrix => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];

/** Names of the pictures drawn on a page, the largest first. Points: 72 to an inch. */
export function drawn(ops: Ops): string[] {
  let at: Matrix = [1, 0, 0, 1, 0, 0]; const kept: Matrix[] = [], out = new Map<string, number>();
  ops.fnArray.forEach((fn, i) => {
    const args = ops.argsArray[i];
    if (fn === SAVE || fn === FORM) kept.push(at);
    if ((fn === RESTORE || fn === FORM_END) && kept.length) at = kept.pop()!;
    if (fn === TRANSFORM) at = times(at, args); else if (fn === FORM && args?.[0]) at = times(at, args[0]);
    if (fn !== IMAGE && fn !== JPEG) return;
    const w = Math.hypot(at[0], at[1]), h = Math.hypot(at[2], at[3]);
    if (Math.min(w, h) >= 45 && w / h < 2 && h / w < 4) out.set(args[0], Math.max(out.get(args[0]) || 0, w * h));
  });
  return [...out].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

/** Every browser reads a BMP, and it needs no packing: rows from the bottom up, blue first. What is see-through becomes white. */
export function toBmp({ width, height, data }: Raster): Buffer {
  const n = Math.round(data.length / (width * height)); if (n !== 3 && n !== 4) throw new Error('unknown picture');
  const row = Math.ceil((width * 3) / 4) * 4, out = Buffer.alloc(54 + row * height);
  out.write('BM', 0, 'latin1'); out.writeUInt32LE(out.length, 2); out.writeUInt32LE(54, 10); out.writeUInt32LE(40, 14); out.writeInt32LE(width, 18); out.writeInt32LE(height, 22); out.writeUInt16LE(1, 26); out.writeUInt16LE(24, 28);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const from = (y * width + x) * n, to = 54 + (height - 1 - y) * row + x * 3, a = n === 4 ? data[from + 3] / 255 : 1;
    for (let c = 0; c < 3; c++) out[to + 2 - c] = Math.round(data[from + c] * a + 255 * (1 - a));
  }
  return out;
}
/** Not more than `max` on the longer side: only every n-th point is kept. */
export function smaller({ width, height, data }: Raster, max = 900): Raster {
  const step = Math.ceil(Math.max(width, height) / max); if (step < 2) return { width, height, data };
  const n = Math.round(data.length / (width * height)), w = Math.floor(width / step), h = Math.floor(height / step), out = new Uint8Array(w * h * n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < n; c++) out[(y * w + x) * n + c] = data[(y * step * width + x * step) * n + c];
  return { width: w, height: h, data: out };
}

const bare = (s: string) => s.replace(/\s+/g, '').toUpperCase();
/** Picture of every style, as a data address. A picture that cannot be read is left out: it never stops the import. */
export async function stylePictures(buffer: Buffer, styleNos: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>(), wait = new Set(styleNos);
  try {
    // Without this pdf.js loads the fonts of the file into a web page. There is none here, and its error, thrown later, would stop the server.
    const g = globalThis as any; g.PDFJS = Object.assign(g.PDFJS || {}, { disableFontFace: true });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pdfParse = require('pdf-parse') as (source: unknown, options: Record<string, unknown>) => Promise<unknown>;
    const pagerender = async (page: any) => {
      if (!wait.size) return '';
      const text = bare((await page.getTextContent()).items.map((t: { str: string }) => t.str).join('')), styleNo = styleNos.length === 1 ? styleNos[0] : [...wait].find((s) => text.includes(bare(s)));
      if (!styleNo) return '';
      for (const name of drawn(await page.getOperatorList())) {
        const img: Raster | null = await new Promise((done) => page.objs.get(name, done));
        if (!img?.data || !img.width || !img.height || img.data.length < img.width * img.height * 3) continue;
        found.set(styleNo, `data:image/bmp;base64,${toBmp(smaller(img)).toString('base64')}`); wait.delete(styleNo); break;
      }
      return '';
    };
    await pdfParse({ data: new Uint8Array(buffer), nativeImageDecoderSupport: 'none' }, { pagerender });
  } catch { /* the order is read all the same */ }
  return found;
}
