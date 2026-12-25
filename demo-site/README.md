# Demo on the free Firebase site

The free Firebase plan serves files only: no server, no database. So the site brings its own.

- `sw.ts` runs in the browser as a service worker and answers `/api/*`. It runs the real API of `apps/api` on PostgreSQL inside the browser (PGlite).
- `sample/` fills that database at build time with made-up orders, buyers and people. The build stops if a buyer, job or person from the factory's own files is in it.
- The factory's own reports can take the place of the made-up data (`sample/real.ts`). They are never in the repository: `FACTORY_FILES=folder` reads them through the ERP's own import, `FACTORY_DATA=file` takes the database file of an earlier build and adds only the tables that are new. Dates of real data are not moved. When the site has real data, each release of GitHub takes it over from the site (`site-data.mjs`); it stops when it cannot read it, so made-up data never takes its place.
- Entries stay in that one browser. Every page has a DEMO button at the bottom left: it says so, and it starts again with fresh sample data. A new release also starts fresh.
- The Trims Store is not part of the demo. It shows the store's own jobs from the browser copy it has without a server, and what is entered or imported there stays in that browser, also after a new release and after a DEMO reset. The sample still has trims of its own for the other pages.
- NFL Live is not part of the demo either: `/nfl-live` shows the real site nfllive.web.app, which has its own sign-in and data.
- Any email and password open the demo. A department's address, such as `cutting@nfl.local`, gives that department's rights; any other address gives the administrator's.
- A click on a link loads the next page only. Next.js needs a server for that, so `build.mjs` copies the page data of the build (`*.rsc`) and `sw.ts` hands it out. Without it, every click loads the full ERP again.
- A TV has 1 to 2 GB of memory and stops responding when it has to run the database. So `sw.ts` is small, signs people in by itself, and loads the big part (`heavy.ts`, the database) only when a page other than the Trims Store asks for data. On a TV the site opens the Trims board after signing in.
- A buyer's PDF is read in the browser too (`pdf.ts`, loaded with the first PDF). It is not sent anywhere.
- Nothing here is used by the local server or by a hosted server.

Build, after `npm run build` and `node scripts/prepare-hosting.js`:

    npm ci --prefix demo-site
    node demo-site/build.mjs

When an API change breaks the sample, the "Demo site" check of the pull request fails and names the request that was refused. Fix it in `sample/`.
