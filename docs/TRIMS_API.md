# Trims & Accessories Store API

The store PC, the TV and every other computer share one Trims Store in PostgreSQL. Rules: `apps/api/src/trims/trims.rules.ts`.

| Call | Who | What |
|---|---|---|
| `GET /api/trims/changes?since=<revision>` | every signed-in user | What changed after that revision; the whole store for `0` |
| `POST /api/trims/changes` | `TRIMS_STORE`, `TRIMS_HEAD`, `ADMIN` | One save, all of it or nothing |
| `GET /api/trims/imports/<id>` | `TRIMS_STORE`, `TRIMS_HEAD`, `ADMIN` | The jobs of an Excel import before and after it |
| `GET /api/trims/buyer-items` | every signed-in user | The lists of common items that the store changed |
| `GET /api/trims/loans` | every signed-in user | The open loans, with the jobs and items on both sides |
| `GET /api/trims/orders?job=<id>` | every signed-in user | When the items of a job were ordered, from the merchandiser's list |

- Every save gets the next **revision** (`TrimsChange`). Screens ask for changes every 5 seconds.
- A save names the revision it was made on (`base`). If someone else changed the same job or rack after it, the answer is `409`; the screen loads the change and applies its own again. Work on different jobs never collides.
- `clientRef` is unique per save, so a save sent twice after a lost connection is stored once.
- Stock changes only with ledger lines (`TrimsMovement`) that add up to the change. Failed goods cannot be issued. A gate pass must match its issue lines. Time and user come from the server.
- An issue line may name the receipt the goods were taken from (`lotId`: the id of that movement, or `OPENING` for stock of the Excel sheet, which has no receipt date). Issues of one item from two receipts are two lines on one gate pass. Lines without `lotId` are counted from the oldest receipt (`apps/web/lib/trims-lots.ts`).
- A failed item needs its reason (`failRemarks`); goods without a result count as passed.
- A `RECEIVE` movement needs its challan number in `ref`; without it the save is refused. Receipts saved before keep what they have.
- `places` (`TrimsBuyerPlaces`): the fixed rack and shelf of items, one list per buyer, `buyer` empty for all buyers. `item` is a name or a type such as `type:LABEL`. An emptied list stays, so that every screen hears of it.
- Item fields: `colour`, `size` (measurement), `perPiece` (on one garment, in the item's unit; empty for cones and rolls), `pieces` (garments the item is for, empty for the whole order), `requiredQty` (before the extra), `wastagePct`, `totalOrderQty` (Required) and `imported`.
- `kind`: `CHANGE` is normal work. `IMPORT` (Excel) may raise received stock without ledger lines, never the issued. `RESTORE` replaces the whole store: the store may do it once to start an empty database, later only an admin.

- `DELIVERED` (Delivery all) takes out goods that had left before issues were entered here: no gate pass, and not an issue of today. A positive line undoes it.
- What was issued goes down again with `LINE_RETURN` (goods back from the line) or `CANCEL` (a wrong gate pass, sent in `cancelledPasses` with a reason). The gate pass stays in the list as cancelled. Goods back from the line count as free for another job (`leftoverQty`).
- `loans` (`TrimsLoan`): goods one job lent to another. `LOAN` is a minus on the giver and a plus on the taker, `LOAN_RETURN` the other way round; `loanQty` of an item is borrowed minus lent and must match its loans. A loan goes only between items of the same unit. `settledDay` ends it without a return.
- **Corrections.** A wrong line is never changed: a new line with the opposite quantity names it in `reversesId`, with the reason in its note. A line is taken back once, in full, and a receipt only while its goods are still there. A receipt on the wrong job is taken back there and entered on the right one in the same save.
- `edits` (`TrimsEdit`): old and new value of a changed field, with the reason where one was asked. A deleted job leaves its line here.
- `imported` keeps the jobs of an Excel import as they were (`TrimsImport`, rows for the last 10). `takeBack` puts the newest one back; jobs that were worked on since stay and are named in `kept`.
- Closing: `closedAt`, `closedBy` (from the server) and `closing` (the final account as it was confirmed). After it only `TRANSFER` and `LOAN_RETURN` change the stock. `DAMAGE` needs a note. Reopening needs `TRIMS_HEAD` or `ADMIN`. Both are in the audit log.

## Common items of a buyer

A new job, and a merchandiser's new trims list, start with the items that the buyer's jobs always have (`apps/web/lib/trims-common-items.ts`). The order is: the list the store saved (`TrimsBuyerItems`, sent as `buyerItems` in a save), the list from the November and December 2026 sheets, what at least 70% of the buyer's jobs share, and last a general list. An item without quantity stays in the job as "Quantity missing"; it is not counted as due. A checklist counts as received only with at least one quantity.

## Trims list of merchandising

`trims.link.ts`. Merchandising and the store share one list per job; received quantities are kept in the store only.

- When Planning approves the list, the store gets the job under **New Checklists** and a task. If the store already entered that job number itself, the list goes onto that job: items with the same name keep their stock and shelf.
- **Accept** puts the items on their shelves. **Return** needs a reason; the merchandiser gets a task, can edit the list again (also ordered lines) and submits it to Planning once more. A line with received goods cannot be removed.
- Bulk Merchandising and Job 360 read received quantities from the store, also for jobs the store entered itself.
- Lists approved before the store was started arrive when it starts. A job that came from merchandising cannot be deleted in the store.

## First start on a server

1. Set `NEST_API_URL` for the web app. Without it a server that is down looks like the online preview, which keeps data in the browser.
2. `npx prisma migrate deploy`, then the normal seed (adds the user `trims@nfl.local`).
3. Sign in as the trims store **on the computer that has the store's data** and open the Trims Store. Choose the data on that computer, or the store workbook. This is asked once, while the database has no trims data.

## Tests

`npm run test:trims` (rules) and `npm run test:trims:db` (PostgreSQL) in `apps/api`. The database test needs an empty database and refuses to run on one that has trims data.
