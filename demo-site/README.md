# Demo on the free Firebase site

The free Firebase plan serves files only: no server, no database. So the site brings its own.

- `sw.ts` runs in the browser as a service worker and answers `/api/*`. It runs the real API of `apps/api` on PostgreSQL inside the browser (PGlite).
- `sample/` fills that database at build time with made-up orders, buyers and people. The build stops if a buyer, job or person from the factory's own files is in it.
- The factory's own data can take the place of the made-up data. `FACTORY_FILES=folder FACTORY_SHIPPED_TO=2026-12-19 FACTORY_PASSWORD=... node demo-site/build.mjs` reads the reports through the ERP's own import (`sample/real.ts`) and writes `data/factory.bin`, locked with the password (`lock.mjs`). A file `quota-picks.json` in that folder, `[{ "buyer", "merchandiser" or "text", "line" }]`, says whose work belongs to which sub-brand where the reports do not. Only that locked file goes into this public repository, never the reports or the password. `FACTORY_DATA=1` puts it on the site; the deploy does so. Each login has its own password for it: `FACTORY_LOGINS=file.json FACTORY_PASSWORD=...` with `{ "address": "password" }` writes them, locked, into `data/factory.json`; keep that file out of the repository. Signing in opens the data (`sw.ts`), there is no second question. A login made on the accounts page needs a line there too; keep the same password for newer data and nobody is asked again. Capitals, spaces and dashes in it do not count. A new password: lock the data without the old lock (`lock(password, data)`), then every device asks once more. Anybody can download the file and guess, so use four or more words picked by chance. The Trims Store works without it. Dates of real data are not moved, and the browser runs the migrations that are newer than the file.
- Entries stay in that one browser. Every page has a DEMO button at the bottom left: it says so, and it starts again with fresh sample data. A new release also starts fresh, but for what was set on the Settings pages: lists, buyers, colours, formats, labels and limits are kept in that browser (`settings.ts`).
- The Trims Store is not part of the demo. It shows the store's own jobs from the browser copy it has without a server, and what is entered or imported there stays in that browser, also after a new release and after a DEMO reset. The sample still has trims of its own for the other pages.
- NFL Live is not part of the demo either: `/nfl-live` shows the real site nfllive.web.app, which has its own sign-in and data.
- Any email and password open the made-up data. The factory's own data opens only for the logins in `data/factory.json`, each with its own password; an unknown address or a wrong password is refused. A department's address, such as `cutting@nflbd.com`, gives that department's rights; with the made-up data any other address gives the administrator's.
- A click on a link loads the next page only. Next.js needs a server for that, so `build.mjs` copies the page data of the build (`*.rsc`) and `sw.ts` hands it out. Without it, every click loads the full ERP again.
- A TV has 1 to 2 GB of memory and stops responding when it has to run the database. So `sw.ts` is small, signs people in by itself, and loads the big part (`heavy.ts`, the database) only when a page other than the Trims Store asks for data. On a TV the site opens the board of the store after signing in: the finished fabric store for its own login, else the Trims board.
- The finished fabric store on a TV reads `data/tv.bin`, a small file made from the same data and locked with the same password, so the database is not needed there. It is to look at only and shows the figures as they were published. `FACTORY_FILES` makes it together with `factory.bin`; `FACTORY_PASSWORD` alone makes it again, for example after a change of the store's API.
- A buyer's PDF is read in the browser too (`pdf.ts`, loaded with the first PDF). It is not sent anywhere.
- Nothing here is used by the local server or by a hosted server.

Build, after `npm run build` and `node scripts/prepare-hosting.js`:

    npm ci --prefix demo-site
    node demo-site/build.mjs

When an API change breaks the sample, the "Demo site" check of the pull request fails and names the request that was refused. Fix it in `sample/`.

**Answers that are kept** (`kept.ts`): the database runs in the browser and changes only by a save from that browser. So the answer to a page is kept, apart for each person, role and day, and shown at once the next time. Every save clears all of them, so nothing old is shown after an entry; a new release and a new day clear them too. While nobody waits, the pages a person will most likely open next are asked ahead. On the sign-in page the big files are already fetched and prepared (`DEMO_PREPARE`). Sign-in, files and the Trims Store are never kept.
