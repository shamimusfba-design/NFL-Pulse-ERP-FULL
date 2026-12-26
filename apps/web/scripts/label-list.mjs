// Collects the words that Settings > Formats and labels can rename: table headings, status words, figures and titles, fields.
// Runs before every build (npm run labels), so a new screen is in the list without any extra work.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const web = join(import.meta.dirname, '..'), T = `'((?:[^'\\\\\\n]|\\\\.)+)'`, all = (d) => readdirSync(join(web, d), { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f) && !/\.test\.|label-list/.test(f)).map((f) => readFileSync(join(web, d, f), 'utf8')).join('\n');
const text = all('components') + all('lib'), found = { 'Table headings': [], 'Status words': [], 'Figures and titles': [], Fields: [] };
const take = (group, ...patterns) => { for (const p of patterns) for (const m of text.matchAll(new RegExp(p, 'g'))) found[group].push(m[1].replace(/\\(.)/g, '$1')); };
take('Table headings', `header: ${T}`, `\\b(?:\\w*[cC]ol|pcs|kg|num|n)\\('[\\w.]+', ${T}`, `\\[${T}, \\(i\\) => `);
take('Status words', `\\b[A-Z][A-Z0-9_]*: \\[${T}, (?:null|'(?:blue|green|amber|red)')`);
for (const m of text.matchAll(/(?:STAGE|STATE|STATUS|STEP)_?(?:NAME|WORD)?S?(?:: [^=\n]+)? = \{([^{}\n]+)\}/g)) for (const v of m[1].matchAll(new RegExp(`\\b\\w+: ${T}`, 'g'))) found['Status words'].push(v[1]);
take('Status words', `'([A-Z][^'\\n]+)': '(?:blue|green|amber|red|violet|teal)'`);
take('Figures and titles', `\\{ label: ${T}`, `<Card title="([^"\\n]+)"`);
take('Fields', `<Field label="([^"\\n]+)"`);
for (const m of text.matchAll(/<Facts rows=\{\[(.+)\]\} \/>/g)) for (const v of m[1].matchAll(new RegExp(`\\[${T}, `, 'g'))) found.Fields.push(v[1]);
const word = (s) => /[A-Za-z]{2}/.test(s) && s.length <= 60 && !/[{}<>=]|^[a-z]+[A-Z]|^#/.test(s);
const seen = new Set(), out = Object.fromEntries(Object.entries(found).map(([g, l]) => [g, [...new Set(l)].filter((s) => word(s) && !seen.has(s) && seen.add(s)).sort((a, b) => a.localeCompare(b))]));
writeFileSync(join(web, 'lib/label-list.ts'), `// Written by scripts/label-list.mjs before every build. Do not edit.\nexport const LABEL_LIST: Record<string, string[]> = ${JSON.stringify(out, null, 1)};\n`);
console.log(Object.entries(out).map(([g, l]) => `${g} ${l.length}`).join(', '));
