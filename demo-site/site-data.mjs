// Before a release: does the site have the factory's own data? Then it is saved to a file and FACTORY_DATA is printed for the build.
//   node demo-site/site-data.mjs https://nfl-erp.web.app /tmp/site-data.bin
// An answer that is not understood stops the release: made-up data must never take the place of real data.
import fs from 'node:fs';

const [site, to] = process.argv.slice(2);
const about = await fetch(`${site}/demo/data.json`, { cache: 'no-store' });
if (about.status === 404) process.exit(0); // a site from before this file: made-up data
if (!about.ok) throw new Error(`${site}/demo/data.json: ${about.status}`);
const { file, real } = await about.json();
if (!real) process.exit(0);
const data = await fetch(`${site}${file}`);
if (!data.ok) throw new Error(`${site}${file}: ${data.status}`);
const bytes = Buffer.from(await data.arrayBuffer());
if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new Error(`${file} is not a database file`);
fs.writeFileSync(to, bytes);
console.log(`FACTORY_DATA=${to}`);
