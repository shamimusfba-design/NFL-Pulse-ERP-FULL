// Rebuilds data/trims-consolidated-default.json from the store's consolidated CSV:
//   npx tsx apps/web/scripts/build-trims-default.ts <file.csv>
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import * as XLSX from 'xlsx';
import { parseTrimsWorkbook } from '../lib/trims-workbook-parser';
import { computeJobStatus } from '../lib/trims-store';

const csv = process.argv[2];
if (!csv) throw new Error('Usage: build-trims-default.ts <file.csv>');
const text = readFileSync(csv, 'utf8').replace(/^\uFEFF/, '');
const result = parseTrimsWorkbook(XLSX.read(text, { type: 'string', raw: true }), XLSX.utils);
const jobs = result.jobs.map((j) => ({ ...j, presentStatus: computeJobStatus(j) }));
const out = {
  sourceFile: basename(csv),
  totalJobs: jobs.length,
  totalItems: result.totalItems,
  skippedBlankJobRows: result.skippedBlankJobRows,
  inferredItemRows: result.inferredItemRows,
  jobs,
};
writeFileSync(join(import.meta.dirname, '../data/trims-consolidated-default.json'), JSON.stringify(out, null, 2) + '\n');
console.log(`${out.totalJobs} jobs, ${out.totalItems} items`);
