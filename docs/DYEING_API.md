# Dyeing & Finishing desk (Finish Fabric Plan & Execution)

Page: `/modules/dyeing/entry` (Board, Day entry, Program, Machine loading, Work orders, Entries, Report) and the report dashboard `/modules/dyeing`.
API: NestJS `/api/dyeing` (login required). The web app forwards `/api/dyeing/*` to Nest (`NEST_API_URL`, default `http://127.0.0.1:4000/api`) — see `NEST_PREFIXES` in `apps/web/app/api/[...path]/route.ts`.

## Roles ("Logged in as" shows only the user's own desk roles; ADMIN sees all)
| Desk role | ERP role code |
|---|---|
| Dyeing Planner | `DYEING_PLANNER` (new) |
| Greige Store | `GREIGE_STORE` |
| Dyeing Production | `DYEING` |
| Planning & Control | `PLANNING` |
| Dyeing Lab | `DYEING_LAB` (new) |
| Testing Lab | `LAB` |
| Finishing QC | `FABRIC_FINISHING` |
| Merchandiser | `MERCH_SAMPLE`, `MERCH_BULK`, `MERCH_BOTH`, `MERCH_HEAD` |
| Management | `MANAGEMENT` (view; may write conditional release) |

Seed users (password `ChangeMe123!`): `dyeplan@`, `dyelab@`, `greige@`, `fabricqc@`, `management@` (new), plus existing `dyeing@`, `lab@`, `planning@`, `merch@` — all `@nfl.local`.

## Endpoints
| Method | Path | What it does |
|---|---|---|
| GET | `/dyeing/bootstrap` | user + desk roles, report date, machines, every Finish Fabric line, every working slice with its version, lab dips approved at SMS stage (`job|colour → Approved`) |
| GET | `/dyeing/state` | working slices only |
| PUT | `/dyeing/state` | `{ slices: { name: { version, data } } }` — only changed slices. Checked by `dyeing.rules.ts`; saved with compare-and-set on the version (409 if someone saved first) and written to `DyeingChange` |
| GET | `/dyeing/changes?limit=` | change log (who changed which slice, when) |
| POST | `/dyeing/entries` | the sheet of a day, all rows or none; the same `ref` is saved once; a delivery is put in the finished fabric store as a pending challan |
| POST | `/dyeing/entries/:id/reverse` | takes an entry (or all jobs of a batch) back with a reason |
| POST | `/dyeing/batches/:id/dyed`, `/cancel` | all jobs of a card dyed, with `split` for rib and single jersey per line; an issued card taken back before that |
| POST | `/dyeing/import` | a new Finish Fabric Plan & Execution report, read in the browser by `apps/web/lib/dyeing-import.ts` |

Slices: `ent` (daily entries per line), `hold`, `plan`, `edit`, `wos`, `woSeq`, `rowWo`, `labdip`, `tests`, `fqc`, `cond`, `rft`, `batches`, `bcSeq`, `shadeOv`, `set`, `mc` (machines), `rev` (reversed entries, server only), `rep` (last import, server only). Line-keyed slices use `DyeingLine.id`.

## Rules enforced on the server (`apps/api/src/dyeing/dyeing.rules.ts`)
- Entries belong to their section: greige receive / issue / subcontract / heat set → Greige Store; dyeing, subcontract receive, process send / receive, offer for QC, delivery → Dyeing Production (Dyeing Planner may enter any). Qty > 0, date required, factory for sends.
- **Loading gate:** a batch may hold a colour only when its lab dip is approved (dyeing lab, or SMS-stage approval from merchandising).
- **Delivery gate:** delivery to the finished fabric store needs testing lab Pass **and** final inspection Pass of that batch, or a written conditional release of it. Records in `tests`, `fqc` and `cond` are keyed `job|colour|batch` (`job|colour` for fabric without a batch no.) and carry `b` and the day `d`. An older record without `b` is for the whole colour, up to its day.
- Entries may carry `body`, `lrib`, `sj`; they must add up to `q`. `offer` and `dlv` carry the batch in `b` (`-` is the fabric without a batch no.).
- Batch kg ≤ machine capacity × safe load % (default 85). Issued batch cards cannot be changed or removed; they can be cancelled with a reason until they are dyed.
- A batch may carry `mw` (matching with), `rm` (remarks) and `cc` (CC date). A bulk shade check (`rft`) carries `b`, `res`, `rs`, `a` (topping / addition), `nl` (new lab / recipe) and, copied from the batch, `buyer`, `job`, `c`, `f`, `kg`, `m`.
- `data` keeps the challans of the parts in `chb`, `chl`, `chs` beside `ch`.
- Work orders: Dyeing Planner creates; Planning & Control (or Dyeing Planner) approves; approved work orders cannot be changed or cancelled. In-house = NFL; subcontract needs a factory.
- Tests / final inspection: not-Pass results need findings. Bulk RFT checks can only be added.

## Data
- `DyeingLine`: one row per job-colour line. `data` keeps the report columns (compact keys: `b` buyer, `j` job, `st` style, `c` colour, `f` fabric, `rb/rl/rs/rt` required body / L rib / S.jersey / total, `gb/gl/gs` greige received, `df` dyeing factory, `bn` batch, `dd` dyeing date, `sd/sq/rd` subcontract send date / kg / receive date, `db/dl/ds/dt` dyed, `aop/peach/brush/shear/singe/fin` = [factory, send date, raw, send kg, receive date, raw, receive kg, balance], `tps/tpe` T&A dyeing delivery, `as/ae` actual delivery, `vb/vl/vs/vt` delivered, `br` brand, `mr` merchandiser, `rm` remarks, `sl` slot, `m` month; items in yds/pcs: `it/iq/iu`).
- Loaded from the 29.09.26 report: `npm run prisma:dyeing-seed -w @nfl/api` (5,581 lines; safe to run again).
- `DyeingStateSlice`, `DyeingChange`: working records and change log.

## Setup on the VPS
1. `npx prisma migrate deploy` (adds migration `20261031090000_dyeing_workspace`)
2. `npm run prisma:seed -w @nfl/api` (adds the new roles and users)
3. `npm run prisma:dyeing-seed -w @nfl/api`
4. Web: set `NEST_API_URL` if the API is not on `127.0.0.1:4000`.

## Tests
- `npm run test:dyeing -w @nfl/api`: rules and import.
- `npm run test:dyeing:db -w @nfl/api` with `DATABASE_URL` of a disposable database: work order to delivery, day sheet, batch, import.
- `npm test` in `apps/web`: figures of the board, day sheet, report file.

## Not done yet
- Slices are stored as JSON documents with server checks; moving entries / work orders / batches into their own tables is the next step when reporting needs SQL queries.
