/** Tests of the fabric testing lab. A batch gets only those that apply to it; the names are kept with the results, so a name here is never changed. */
export type LabGroup = 'Physical' | 'Colour fastness' | 'Chemical' | 'Composition';
export const LAB_TESTS: { group: LabGroup; tests: string[] }[] = [
  { group: 'Physical', tests: ['Shrinkage', 'GSM', 'Spirality', 'Pilling', 'Bursting strength', 'Stretch recovery', 'Button pull', 'Snap pull', 'Zipper pull', 'Seam strength'] },
  { group: 'Colour fastness', tests: ['Wash fastness', 'Rubbing fastness', 'Rubbing fastness, wet', 'Perspiration fastness', 'Saliva fastness', 'Water fastness', 'Light fastness', 'Dye transfer in storage'] },
  { group: 'Chemical', tests: ['pH', 'Azo', 'Formaldehyde', 'Heavy metals', 'Nickel', 'Phthalates', 'APEO'] },
  { group: 'Composition', tests: ['Yarn composition'] },
];
const SHOWN: Record<string, string> = { Shrinkage: 'Dimensional stability (shrinkage)', 'Rubbing fastness': 'Rubbing fastness, dry' };
export const testName = (t: string) => SHOWN[t] || t;
export const groupOfTest = (t: string): LabGroup => LAB_TESTS.find((g) => g.tests.includes(t))?.group || 'Physical';

export type Value = { got?: string; need?: string };
type Tested = { colour: string; batch: string; test: { result: string | null; date: string | null; note: string | null; items: Record<string, string>; values: Record<string, Value> } | null };
export type TestRow = { colour: string; batch: string; test: string; got: string; need: string; result: string; date: string | null };
/** Every single test of a job, group by group. Not applicable ones are left out. */
export function testRows(colours: Tested[]): { group: LabGroup; rows: TestRow[] }[] {
  const all = colours.flatMap((c) => Object.entries(c.test?.items || {}).filter(([, v]) => v === 'Pass' || v === 'Fail').map(([test, result]): TestRow => ({ colour: c.colour, batch: c.batch, test, got: c.test!.values[test]?.got || '', need: c.test!.values[test]?.need || '', result, date: c.test!.date })));
  const order = LAB_TESTS.flatMap((g) => g.tests), at = (t: string) => { const i = order.indexOf(t); return i < 0 ? order.length : i; };
  return LAB_TESTS.map((g) => ({ group: g.group, rows: all.filter((r) => groupOfTest(r.test) === g.group).sort((a, b) => at(a.test) - at(b.test) || a.colour.localeCompare(b.colour) || a.batch.localeCompare(b.batch)) })).filter((g) => g.rows.length);
}
/** What a buyer asked for last time, test by test: the lab does not type it again. */
export function lastNeeds(tests: Record<string, { d?: string; v?: Record<string, Value> }> | undefined, mine: (key: string) => boolean): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, r] of Object.entries(tests || {}).filter(([k, r]) => r?.v && mine(k)).sort((a, b) => String(a[1].d || '').localeCompare(String(b[1].d || '')))) for (const [t, v] of Object.entries(r.v!)) if (v?.need) out[t] = v.need;
  return out;
}
