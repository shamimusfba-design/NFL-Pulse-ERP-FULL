import { readKnitBook } from '../fabric/knit-import';
import { readYarnBook } from '../fabric/yarn-import';

const back = (days: number) => new Date(Date.now() + 6 * 3600e3 - days * 864e5).toISOString().slice(0, 10);
/** Yarn stock and the knitting machine program: they are not kept by job, and their own pages have an import. Null: neither of the two. */
export async function readOther(file: File): Promise<{ name: string; path: string; body: unknown; rows: number; date: string } | null> {
  try {
    const { counts, lots } = await readYarnBook(file), asOf = lots.map((l) => l.receivedAt || '').filter((d) => d <= back(0)).sort().pop(); // the sheet has no date of its own: the day of its last receipt
    if (asOf) return { name: 'Yarn Stock', path: '/yarn/import', body: { asOf, counts, lots, file: file.name }, rows: lots.length, date: asOf };
  } catch { /* not the yarn stock */ }
  try {
    const { machines, program } = await readKnitBook(file), open = program.filter((r) => (r.ta || '') >= back(60)); // months-old lines stay in the factory's sheet, their knitting is over
    return { name: 'Machine wise Knitting Program', path: '/knitting/import', body: { machines, program: open, file: file.name }, rows: machines.length + open.length, date: program.map((r) => r.progRcv || '').filter((d) => d <= back(0)).sort().pop() || '' };
  } catch { return null; }
}
