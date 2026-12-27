import { mostDefective, type Stage } from '../../api/src/production/section.rules';
/** What the QC people enter on the floor, and how the entry screen names it. The rules live in the API (apps/api/src/production/section.rules.ts). */
export type SectionStage = Stage;
export type FormId = SectionStage | 'KNIT' | 'IN_LINE' | 'END_LINE' | 'FINAL';
export type EntryId = FormId | 'NEEDLE' | 'STOP' | 'CHANGE' | 'OUTPUT';
export type Forms = {
  today: string; me: string; limits: { dhu: number; oql: number }; garmentDefects: string[]; knitDefects: string[];
  stages: { id: SectionStage; name: string; unit: 'pcs' | 'kg'; line: boolean; limit: boolean; defects: string[]; can: boolean }[];
  can: { knit: boolean; line: boolean; final: boolean; needle: boolean; stop: boolean; change: boolean; output: boolean };
  lines: { id: string; key: string; line: string; floor: string }[];
};
/** The way of an order through the factory. */
export const ENTRY_GROUPS: { name: string; ids: EntryId[] }[] = [
  { name: 'Fabric', ids: ['KNIT', 'FABRIC'] },
  { name: 'Cutting, print and embroidery', ids: ['CUT_PANEL', 'PRINT_IN_LINE', 'PRINT', 'PRINT_AUDIT', 'EMB_IN_LINE', 'EMB', 'EMB_AUDIT'] },
  { name: 'Sewing lines', ids: ['SEW_EARLY', 'IN_LINE', 'END_LINE', 'BUYER_IN_LINE', 'LINE_AUDIT', 'CUT_FEEDBACK', 'NEEDLE'] },
  { name: 'Finishing and inspection', ids: ['FIN_EARLY', 'FINISHING', 'PACKING', 'PRE_FINAL', 'FINAL'] },
  { name: 'Line time and output', ids: ['STOP', 'CHANGE', 'OUTPUT'] },
];
export const ENTRY_NAME: Record<EntryId, string> = {
  KNIT: 'Knitting', FABRIC: 'Fabric inspection', CUT_PANEL: 'Cutting end line', PRINT: 'Print end line', EMB: 'Embroidery end line', PRINT_IN_LINE: 'Print in line', PRINT_AUDIT: 'Print audit', EMB_IN_LINE: 'Embroidery in line', EMB_AUDIT: 'Embroidery audit', SEW_EARLY: 'Sewing early audit', FIN_EARLY: 'Finishing early audit', PACKING: 'Packing', IN_LINE: 'In line', END_LINE: 'End line', BUYER_IN_LINE: 'In line by buyer', LINE_AUDIT: 'Line audit',
  CUT_FEEDBACK: 'Cutting faults', NEEDLE: 'Broken needle', FINISHING: 'Finishing', PRE_FINAL: 'Pre-final', FINAL: 'Final inspection', STOP: 'Line stoppage', CHANGE: 'Changeover', OUTPUT: 'Hourly output',
};
export function allowed(f: Forms, id: EntryId): boolean {
  if (id === 'KNIT') return f.can.knit;
  if (id === 'IN_LINE' || id === 'END_LINE') return f.can.line;
  if (id === 'FINAL') return f.can.final;
  if (id === 'NEEDLE') return f.can.needle;
  if (id === 'STOP') return f.can.stop;
  if (id === 'CHANGE') return f.can.change;
  if (id === 'OUTPUT') return f.can.output;
  return !!f.stages.find((s) => s.id === id)?.can;
}
export const myGroups = (f: Forms) => ENTRY_GROUPS.map((g) => ({ ...g, ids: g.ids.filter((id) => allowed(f, id)) })).filter((g) => g.ids.length);

export type FormRule = { id: FormId; unit: 'pcs' | 'kg'; line: boolean; limit: boolean; hour: boolean; defects: string[] };
/** The fields of one form, whichever screen of the server keeps it. */
export function formOf(f: Forms, id: FormId): FormRule {
  const s = f.stages.find((x) => x.id === id);
  if (s) return { id, unit: s.unit, line: s.line, limit: s.limit, hour: id !== 'FABRIC' && (!s.limit || s.line), defects: s.defects };
  return { id, unit: 'pcs', line: id !== 'FINAL', limit: id === 'FINAL', hour: id !== 'FINAL', defects: f.garmentDefects };
}
/** DHU for running checks, OQL for an inspection that passes or fails. */
export function rateOf(rule: FormRule, checked: number, defective: number, total: number): { name: 'DHU' | 'OQL' | 'Defect'; value: number | null } {
  const name = rule.unit === 'kg' ? 'Defect' : rule.limit ? 'OQL' : 'DHU', top = name === 'Defect' ? defective : total;
  return { name, value: checked > 0 ? Math.round((top / checked) * 1000) / 10 : null };
}
/** The most defective pieces an inspection may have and still pass, by the server's own tables: AQL 1.5 for a lot on the line, 2.5 for the pre-final and the final. */
export const mostFor = (id: FormId, checked: number) => mostDefective(checked, id === 'LINE_AUDIT' ? '1.5' : '2.5');
