// Opens every page of the built demo site, and the panels behind its buttons and rows, and presses the real arrow keys (docs/UX-STANDARD.md, "Keyboard").
//   npm run build && node scripts/prepare-hosting.js && node demo-site/build.mjs && node apps/web/scripts/check-keyboard.mjs
//   ... check-keyboard.mjs "modules/cutting|modules/sewing"   only these pages
// Fails when a box or button cannot be left with the arrows, a small screen has one that they do not reach, a panel opens without the cursor, or Esc does not close it.
// Needs playwright, which is not a dependency of the ERP: npm install --no-save playwright && npx playwright install chromium
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('../../..', import.meta.url)), site = path.join(root, '.firebase/nfl-erp/hosting'), only = process.argv[2] || '.', SIDE = 4;

/** The site as Firebase shows it. */
const { rewrites } = JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8')).hosting;
const TYPE = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', wasm: 'application/wasm', rsc: 'text/x-component' };
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  const file = [u, `${u}.html`, rewrites.find((w) => !/\.\w+$|^\/api\//.test(u) && (w.source === '**' || u.startsWith(w.source.slice(0, -2))))?.destination].map((f) => f && path.join(site, f)).find((f) => f?.startsWith(site) && fs.statSync(f, { throwIfNoEntry: false })?.isFile());
  r.writeHead(file ? 200 : 404, file ? { 'content-type': TYPE[path.extname(file).slice(1)] || 'application/octet-stream' } : {});
  if (file) fs.createReadStream(file).pipe(r); else r.end();
}).listen(0);
const base = `http://localhost:${server.address().port}`;

/** The menu knows the pages; pages that open from another page are read from the folders. A page with [name] in its address needs a record. */
const menu = [...fs.readFileSync(path.join(root, 'apps/web/lib/navigation.ts'), 'utf8').matchAll(/href: '([^']+)'/g)].map((m) => m[1]);
const folders = fs.readdirSync(path.join(root, 'apps/web/app'), { recursive: true }).map((f) => `/${f.split(path.sep).join('/')}`).filter((f) => f.endsWith('/page.tsx') && !/\[|\/print\//.test(f)).map((f) => f.slice(0, -9) || '/');
const pages = [...new Set([...menu, ...folders])].filter((p) => !/^\/(nfl-live|floor-display|login|buyer)$/.test(p) && new RegExp(only).test(p));
const bad = [];
let screens = 0, pressed = 0;

/** Runs in the page. */
function tools() {
  const STOP = 'input:not([type=hidden]),select,textarea,button,summary,a[href],[tabindex]:not([tabindex="-1"],svg,svg *),tr[tabindex]', BOX = 'input,select,textarea';
  const seen = (e) => e.getClientRects().length && e.checkVisibility({ visibilityProperty: true }) && !e.closest('[aria-hidden=true],[inert]');
  const area = () => [...document.querySelectorAll('[role=dialog][aria-modal=true],dialog[open]')].filter(seen).pop() || document.querySelector('.page') || document.body;
  const name = (e) => `${e.tagName.toLowerCase()} "${(e.getAttribute('aria-label') || e.closest('label')?.innerText || e.innerText || e.placeholder || '').replace(/\s+/g, ' ').slice(0, 50)}"`;
  const text = (e) => (e.innerText || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const some = (l, n) => (l.length <= n ? l : l.filter((_, i) => i % Math.ceil(l.length / n) === 0));
  let list = [], whole = true;
  const all = () => [...area().querySelectorAll(STOP)].filter((e) => seen(e) && !e.disabled && !e.readOnly && !e.closest('.flt-pop,.is-full'));
  window.kb = {
    panel: () => area().matches('[role=dialog],dialog'),
    cursorIn: () => area().contains(document.activeElement),
    pick: () => { const l = all(); whole = l.length <= 60; list = whole ? l : [...some(l.filter((e) => e.matches(BOX)), 40), ...some(l.filter((e) => !e.matches(BOX)), 20)]; return list.length; },
    focus: (i) => { const e = list[i]; if (!e?.isConnected) return false; e.focus(); e.select?.(); return document.activeElement === e; },
    /** the place in the list where the keyboard is now; -1 outside of the list, null when it did not move */
    now: (i) => (document.activeElement === list[i] || document.activeElement === document.body ? null : list.indexOf(document.activeElement)),
    height: () => { let n = scrollY; for (let p = document.activeElement; p; p = p.parentElement) n += p.scrollTop; return n; },
    box: (i) => list[i].matches(BOX),
    name: (i) => name(list[i]),
    /** what no arrow comes to, from the first box on */
    missed: (ways) => { if (!whole || !list.length) return []; const from = Math.max(0, list.findIndex((e) => e.matches(BOX))), got = new Set([from]), go = [from]; while (go.length) for (const n of ways[go.pop()] || []) if (n >= 0 && !got.has(n)) { got.add(n); go.push(n); } return list.filter((e, i) => e.isConnected && !got.has(i) && !e.matches('.nos-dg-top')).map(name); },
    openers: () => [...new Set(all().filter((e) => e.matches('button') && /^(\+|new|add|entry|edit|enter|receive|issue|create|request|plan|book|set|change|import|record|target|assign|send|move|submit|settings|print)/i.test(text(e))).map(text))].slice(0, 8),
    open: (t) => { const e = t ? all().find((x) => x.matches('button') && text(x) === t) : document.querySelector('.page tbody tr[tabindex]'); e?.focus({ preventScroll: true }); e?.click(); return !!e; },
  };
}

async function look(page, where) {
  const call = (f, ...a) => page.evaluate(([n, args]) => window.kb[n](...args), [f, a]);
  const count = await call('pick'), ways = {}; screens += 1;
  if (await call('panel') && !(await call('cursorIn'))) bad.push(`${where}: the panel opens without the cursor`);
  for (let i = 0; i < count; i++) {
    ways[i] = []; let there = false; const box = await call('box', i);
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) {
      if (!(await call('focus', i))) break;
      there = true; let to = null;
      // While the next stop is far away the arrow rolls the page: pressed on, it gets there
      for (let n = 0, was = -1, is = await call('height'); to === null && is !== was && n < 25; n++) { was = is; await page.keyboard.press(key); to = await call('now', i); if (to === null) { if (box) break; await page.waitForTimeout(80); is = await call('height'); } } if (to !== null) ways[i].push(to);
    }
    if (there) { pressed += 1; if (!ways[i].length && count > 1) bad.push(`${where}: no arrow leaves ${await call('name', i)}`); }
  }
  for (const name of await call('missed', ways)) bad.push(`${where}: the arrows do not reach ${name}`);
}

async function walk(ctx, todo) {
  const page = await ctx.newPage(); page.on('dialog', (d) => d.dismiss().catch(() => {})); await page.addInitScript(tools);
  const go = async (p) => { await page.goto(base + p, { timeout: 60_000 }); await page.waitForTimeout(2500); await page.waitForFunction(() => !document.querySelector('[aria-busy=true],.nos-sk'), null, { timeout: 15_000 }).catch(() => {}); await page.waitForTimeout(500); };
  const panel = () => page.evaluate(() => window.kb.panel());
  for (let p; (p = todo.shift());) {
    try {
      await go(p); await look(page, p);
      for (const t of [...await page.evaluate(() => window.kb.openers()), '']) {
        if (page.url() !== base + p || (await panel())) await go(p);
        const at = page.url(); if (!(await page.evaluate((x) => window.kb.open(x), t))) continue;
        await page.waitForTimeout(900); if (page.url() !== at) await page.waitForTimeout(2000);
        const opened = await panel(); if (!t && !opened && page.url() === at) continue;
        await look(page, `${p} > ${t || 'first row'}`);
        if (opened) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); if (await panel()) bad.push(`${p} > ${t || 'first row'}: Esc does not close the panel`); }
      }
    } catch (e) { bad.push(`${p}: ${String(e).split('\n')[0]}`); }
    console.log(`${p} (${todo.length} pages left)`);
  }
}

const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
// Signed in with the keyboard too
const first = await ctx.newPage(); await first.goto(`${base}/login`); await first.waitForTimeout(3000);
await first.focus('#login-email'); await first.keyboard.type('admin@nflbd.com'); await first.keyboard.press('ArrowDown'); await first.keyboard.type('x'); await first.keyboard.press('Enter');
await first.waitForURL((u) => !/login/.test(u.pathname), { timeout: 120_000 }); await first.waitForFunction(() => (document.querySelector('.page')?.innerText.length || 0) > 200, null, { timeout: 120_000 }); await first.close();
const todo = [...pages]; await Promise.all(Array.from({ length: Math.min(SIDE, pages.length) }, () => walk(ctx, todo)));
await browser.close(); server.close();
console.log(`\n[keyboard] ${pages.length} pages, ${screens} screens, ${pressed} boxes and buttons tried with the arrows`);
if (bad.length || !pressed) { console.error(`${bad.length} place(s) do not work by keyboard:\n  - ${bad.join('\n  - ')}`); process.exit(1); }
console.log('Everything can be reached and left with the arrows.');
