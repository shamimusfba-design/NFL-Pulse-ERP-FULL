// NOS UX standard check (docs/UX-STANDARD.md) — runs before every build (warnings) and on demand:
//   npm run check:ux            -> warnings
//   node scripts/check-ux-standard.mjs --strict  -> exit 1 on problems
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('..', import.meta.url));
const strict = process.argv.includes('--strict');
const problems = [];
/** Rules that stop the build, also without --strict. */
const stops = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (['node_modules', '.next', 'public'].includes(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx|jsx)$/.test(name)) check(p);
  }
}

function check(file) {
  const raw = readFileSync(file, 'utf8');
  const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const rel = relative(root, file);
  if (rel.endsWith('.tsx')) keyboard(rel, raw);
  // 1. no Bengali text on screens (the Taka sign ৳ is allowed)
  const bn = code.match(/[\u0980-\u09F2\u09F4-\u09FF]+/g);
  if (bn) problems.push(`${rel}: Bengali text in UI (${bn.slice(0, 3).join(' ')})`);
  // 2. no second hamburger button inside the sidebar
  if (/sidebar-hamburger-btn/.test(code)) problems.push(`${rel}: sidebar hamburger button — only the header has a menu button`);
  // 3. demo / prototype wording on screens
  const demo = code.match(/>[^<{]*\b(prototype|lorem ipsum|dummy data)\b[^<]*</gi);
  if (demo) problems.push(`${rel}: demo/prototype text on screen: ${demo[0].slice(0, 60)}`);
}

// 5. nothing for the mouse alone (owner, 30 December 2026: everything by keyboard). The arrows find boxes, buttons, links and
//    everything with a tabIndex by themselves (components/shell/keyboard.ts); a click on anything else needs a tabIndex, or a button inside it.
const CONTROL = /^(button|a|input|select|textarea|summary|label|option|Button|Link|Text|Num|Pick|Choice|DateInput)$/;
/** The same choice has its own buttons beside the drawing: the legend and the heading of the table, the filter line above the chart. */
const DRAWINGS = ['components/ui/Shapes.tsx', 'components/ui/PickArea.tsx'];
function keyboard(rel, raw) {
  if (DRAWINGS.includes(rel.replaceAll('\\', '/'))) return;
  const file = ts.createSourceFile(rel, raw, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const holds = (n, test) => ts.forEachChild(n, (c) => test(c) || holds(c, test)) || false;
  const tag = (n) => (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n) ? n.tagName.getText() : '');
  (function look(n) {
    if (/^[a-z]/.test(tag(n)) && !CONTROL.test(tag(n))) {
      const props = n.attributes.properties, has = (k) => props.some((p) => p.name?.getText() === k), click = props.find((p) => /^on(Click|DoubleClick|MouseUp|PointerUp)$/.test(p.name?.getText() || ''));
      if (click && !props.some(ts.isJsxSpreadAttribute) && !has('tabIndex') && !has('aria-hidden') && !/HTMLInputElement/.test(click.getText()) /* a row that ticks its own box */ && !/=>\s*\w+\.stopPropagation\(\)\}$/.test(click.getText()) && !(ts.isJsxOpeningElement(n) && holds(n.parent, (c) => c !== n && CONTROL.test(tag(c)))))
        stops.push(`${rel}:${file.getLineAndCharacterOfPosition(n.getStart()).line + 1} <${tag(n)}> can only be clicked with the mouse: use a button, or give it tabIndex={0}`);
    }
    ts.forEachChild(n, look);
  })(file);
}

// 4. calm hover: CSS must not dim the other marks on hover
const css = ['app/globals.css', 'components/fx/fx.css', 'components/ui/tokens.css'].map((f) => readFileSync(join(root, f), 'utf8')).join('\n');
const dim = css.match(/:has\([^)]*:hover\)[^{]*:not\(:hover\)[^{]*\{[^}]*opacity/g);
if (dim) problems.push(`css: hover rule dims other marks (causes flicker): ${dim[0].slice(0, 80)}`);

walk(join(root, 'app'));
walk(join(root, 'components'));

if (stops.length) {
  console.error(`\n[keyboard] ${stops.length} place(s) that need the mouse (docs/UX-STANDARD.md, "Keyboard"):\n  - ${stops.join('\n  - ')}`);
  process.exit(1);
}
if (problems.length) {
  console.log(`\n[ux-standard] ${problems.length} item(s) not following docs/UX-STANDARD.md:`);
  for (const p of problems.slice(0, 40)) console.log('  - ' + p);
  if (strict) process.exit(1);
} else {
  console.log('[ux-standard] OK');
}
