# Trims & Accessories Store API

The store PC, the TV and every other computer share one Trims Store in PostgreSQL. Rules: `apps/api/src/trims/trims.rules.ts`.

| Call | Who | What |
|---|---|---|
| `GET /api/trims/changes?since=<revision>` | every signed-in user | What changed after that revision; the whole store for `0` |
| `POST /api/trims/changes` | `TRIMS_STORE`, `ADMIN` | One save, all of it or nothing |

- Every save gets the next **revision** (`TrimsChange`). Screens ask for changes every 5 seconds.
- A save names the revision it was made on (`base`). If someone else changed the same job or rack after it, the answer is `409`; the screen loads the change and applies its own again. Work on different jobs never collides.
- `clientRef` is unique per save, so a save sent twice after a lost connection is stored once.
- Stock changes only with ledger lines (`TrimsMovement`) that add up to the change. Failed goods cannot be issued. A gate pass must match its issue lines. Time and user come from the server.
- `kind`: `CHANGE` is normal work. `IMPORT` (Excel) may raise received stock without ledger lines, never the issued. `RESTORE` replaces the whole store: the store may do it once to start an empty database, later only an admin.

## First start on a server

1. Set `NEST_API_URL` for the web app. Without it a server that is down looks like the online preview, which keeps data in the browser.
2. `npx prisma migrate deploy`, then the normal seed (adds the user `trims@nfl.local`).
3. Sign in as the trims store **on the computer that has the store's data** and open the Trims Store. Choose the data on that computer, or the store workbook. This is asked once, while the database has no trims data.

## Tests

`npm run test:trims` (rules) and `npm run test:trims:db` (PostgreSQL) in `apps/api`. The database test needs an empty database and refuses to run on one that has trims data.
