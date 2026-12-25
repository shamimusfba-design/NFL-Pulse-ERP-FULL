// esbuild settings shared by the browser build and the sample data builder.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

export const here = path.dirname(fileURLToPath(import.meta.url));
const at = (file) => path.join(here, file);
const replaced = {
  '@nestjs/common': at('nest.ts'), '@nestjs/core': at('nest.ts'), '@nestjs/config': at('nest.ts'), '@nestjs/jwt': at('nest.ts'), '@nestjs/platform-express': at('nest.ts'),
  '@prisma/client': at('prisma-client.ts'), crypto: at('node-shims.ts'), fs: at('node-shims.ts'), path: at('node-shims.ts'),
};

/** The real start data has real names in it. A line that no longer looks as expected stops the build, so none can slip through. */
const swap = (text, pairs) => pairs.reduce((t, [from, to]) => {
  const out = t.replace(from, to);
  if (out === t) throw new Error(`The start data changed: ${from} was not found. Check demo-site/bundle.mjs.`);
  return out;
}, text);
const PEOPLE = ['Demo Karim', 'Demo Rahim', 'Demo Salma', 'Demo Nadia', 'Demo Hasan', 'Demo Farid', 'Demo Lipi', 'Demo Jamal'];
const seeds = {
  'seed.ts': (t) => {
    let n = 0;
    return swap(t, [
      [/\['[^'@.]+\.[^'@.]+@nflbd\.com','[^']+','\w+'\],?\s*/g, ''], // people (first.last@), not the logins of a section
      [/personName:'[^']*'/g, () => `personName:'${PEOPLE[n++ % PEOPLE.length]}'`],
      [/for \(const name of \['Name It'[^\]]*\]\)/, 'for (const name of [] as string[])'],
      [/main\(\)\.finally\([\s\S]*$/, 'export default main;'],
    ]);
  },
  'demo-data.ts': (t) => swap(t, [
    [/ONLY:'ONL', NAMEIT:'NMT', ONLYSONS:'ONS', OVS:'OVS', UTG:'UTG'/, "MARLOWE:'MRL', NORDEN:'NRD', KESTREL:'KST', VERANO:'VRN', TIDEWAY:'TDW'"],
    [/\{ code: 'ONLY',.*\n.*\n.*\n.*\n.*\n/, `{ code: 'MARLOWE', name: 'Marlowe Women', baseStyle: 'MW-1001', item: 'Ladies long sleeve top', qty: 42000, fob: 4 },
  { code: 'NORDEN', name: 'Norden Kids', baseStyle: 'NK-2001', item: 'Kids jersey set', qty: 18000, fob: 3 },
  { code: 'KESTREL', name: 'Kestrel Men', baseStyle: 'KM-3001', item: 'Mens crew neck T-shirt', qty: 22000, fob: 5 },
  { code: 'VERANO', name: 'Verano Casa', baseStyle: 'VC-4001', item: 'Short pyjama set', qty: 36000, fob: 3.5 },
  { code: 'TIDEWAY', name: 'Tideway', baseStyle: 'TW-5001', item: 'Kids sweat hoodie', qty: 9000, fob: 4.5 },\n`],
    [/'NOF4754793'/, "'PO-700101'"], [/'OVS-6084236-L1'/, "'PO-700104'"], [/'PO2356063C'/, "'PO-700105'"],
    [/'OVS'/g, "'VERANO'"], [/'OVS Market Mix'/, "'Mixed markets'"], [/'NAMEIT'/g, "'NORDEN'"], [/'ONLYSONS'/g, "'KESTREL'"], [/'ONLY'/g, "'MARLOWE'"], [/'UTG'/g, "'TIDEWAY'"],
    [/new Date\('2026-09-23T00:00:00\.000Z'\)/, "new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z')"],
  ]),
};

export const bundle = (entry, outfile, extra = {}) => build({
  entryPoints: [at(entry)], outfile, bundle: true, minify: true, sourcemap: false, target: 'es2022', logLevel: 'warning',
  // class-validator and the API look at class names
  keepNames: true,
  define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
  inject: [at('globals.ts')],
  ...extra,
  plugins: [{
    name: 'demo',
    setup(b) {
      b.onResolve({ filter: /^(@nestjs\/|@prisma\/client$|(node:)?(crypto|fs|path)$)/ }, (a) => (/apps\/api\/(dist|prisma|src)\//.test(a.importer) ? { path: replaced[a.path.replace(/^node:/, '')] ?? at('missing') } : undefined));
      // Prisma's query compiler: the web assembly file is loaded from the site, see wasm.ts
      b.onResolve({ filter: /query_compiler_bg\.wasm/ }, () => ({ path: at('wasm.ts') }));
      // The API's own "load demo data" button must load the made-up version too
      b.onResolve({ filter: /prisma\/demo-data$/ }, () => ({ path: path.join(here, '../apps/api/prisma/demo-data.ts') }));
      b.onLoad({ filter: /apps\/api\/prisma\/(seed|demo-data)\.ts$/ }, (a) => ({ loader: 'ts', contents: seeds[path.basename(a.path)](fs.readFileSync(a.path, 'utf8')) }));
      b.onResolve({ filter: /^pdf-parse$/ }, () => ({ path: at('pdf-parse.ts') }));
      // pdf.js picks its files while it runs, which a bundle cannot follow; it needs no network and no zlib to read a text
      b.onLoad({ filter: /pdf-parse\/lib\/pdf-parse\.js$/ }, (a) => ({ loader: 'js', contents: swap(fs.readFileSync(a.path, 'utf8'), [[/require\(`[^`]*`\)/, "require('./pdf.js/v1.10.100/build/pdf.js')"]]) }));
      b.onLoad({ filter: /v1\.10\.100\/build\/pdf\.js$/ }, (a) => ({ loader: 'js', contents: swap(fs.readFileSync(a.path, 'utf8'), [
        [/if \(typeof require\.ensure === 'undefined'\) \{\s*require\.ensure = require\('node-ensure'\);\s*\}/, ''], [/require\.ensure\(\[\], function \(\) \{/, '[0].forEach(function () {'], [/require\('(zlib|fs|http|https|url)'\)/g, '{}'],
      ]) }));
    },
  }],
});
