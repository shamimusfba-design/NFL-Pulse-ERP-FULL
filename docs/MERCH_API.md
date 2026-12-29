# Merchandising API (Bulk + Sample)

Backend for the Bulk and Sample merchandising pages. NestJS + Prisma, same auth as the rest of the API (`Authorization: Bearer <token>`, global prefix `/api`).

## Status
Rules: `npm run test:merch`. On PostgreSQL: `npm run test:merch:db` (sample stage) and `npm run test:desk:db` (merchandiser's desk, sub-contract, monthly sample schedule, HR, reports). The web screens (`/order-workflow`, `/merchandising-bulk`, `/merchandising-sample`, `/modules/merchandising-overview`) use this API.

## Bulk merchandising — `/api/merch/bulk`
Workflow steps (stored in `MerchStep`): ORDER opens CAD, IE and PP_SAMPLE at once; CAD → FABRIC_SHEET; IE → THREAD; sheet sent + IE → TNA; sheet, TNA and PP_SAMPLE done → FILE_HANDOVER → PRE_PRODUCTION → SIZE_SET; SIZE_SET + THREAD → PP_MEETING → bulk cutting. The order is the `NEEDS` table in `merch.rules.ts`. Each step change writes `AuditLog`, opens the next steps, creates `Task`s for the owner role and completes the finished step's task.

| Method | Path | Role | Notes |
|---|---|---|---|
| GET | `/jobs?q&buyer&stage&month&page` | any | every signed-in user sees every job; `mine` marks the caller's own. Only the job merchandiser (or head / admin) changes a job |
| GET | `/merchandisers` | any | who can be given jobs |
| PUT | `/assign` | MERCH_HEAD | `{styleIds, merchandiserId}` |
| PUT | `/jobs/:styleId/breakdown` | job merchandiser | `{rows:[{color,colorCode,size,qty}]}`; total must equal the order quantity, a colour with production stays |
| GET | `/jobs/:styleId` | any | Opens the workflow on first view by a merchandiser |
| POST | `/jobs/:styleId/cad` | CAD | `{parts:[{part,fabric,gsm,comp,consKgDz}]}` → finish fabric kg |
| POST | `/jobs/:styleId/ie` | IE | `{smv,operations,machines,sampleCollected}` |
| POST | `/jobs/:styleId/thread` | IE | `{lines:[{name,metersPerPc}]}` |
| POST | `/jobs/:styleId/fabric-sheet` | job merchandiser | `{colorCodes:{colour:code},lossPct,instructions,finishing}` → grey kg |
| POST | `/jobs/:styleId/fabric-sheet/approve` | PLANNING | approved on its own, before the TNA if needed |
| POST | `/jobs/:styleId/tna/send` | job merchandiser | |
| POST | `/jobs/:styleId/tna/generate` | PLANNING | dates planned back from the CCD; the same T&A as the T&A screen |
| PUT | `/jobs/:styleId/tna` | PLANNING | `{rows}` edit dates |
| POST | `/jobs/:styleId/tna/approve` | PLANNING | releases the T&A and drafts the sewing line |
| POST | `/jobs/:styleId/pp-sample/waive` | MERCH_HEAD | `{reason}` |
| PUT | `/jobs/:styleId/descriptions` | PLANNING | item and print/emb description |
| POST | `/jobs/:styleId/file-handover` | job merchandiser | `{departments,documents,commentsDone}` |
| POST | `/jobs/:styleId/pre-production` | PLANNING | `{done:{dept:true}}`, done when all handed-over areas finish |
| POST | `/jobs/:styleId/size-set` | SAMPLE (technical) | `{checks,note}`; done when every check and the report are in |
| POST | `/jobs/:styleId/pp-meeting` | job merchandiser | `{date,time,note}` |
| PATCH | `/jobs/:styleId/fields` | job merchandiser | printEmbType, fob, packingListStatus, imageUrl |
| PATCH | `/jobs/:styleId/lab-dips/:color` | job merchandiser | rounds count up on each SUBMITTED |
| PUT | `/jobs/:styleId/checklist` | job merchandiser | trims & accessories checklist lines; required qty calculated |
| POST | `/jobs/:styleId/checklist/submit` | job merchandiser | to Planning; `planning/approvals/jobs/:styleId/checklist/approve` sends it to the Trims Store, `/return` back with a reason, see `TRIMS_API.md` |
| POST | `/jobs/:styleId/checklist/order-all` | job merchandiser | |
| PATCH | `/checklist-lines/:lineId/order` | job merchandiser | ORDERED / NOT_ORDERED |
| GET | `/order-value?month&buyer&merchandiserId` | any | totals, by month / merchandiser / buyer |

## Sample merchandising — `/api/merch/sample`
| Method | Path | Role |
|---|---|---|
| GET | `/sheets?status&buyer&q` | any (merchandisers see own) |
| POST | `/sheets` | MERCH_SAMPLE / BOTH / HEAD: shows the quota, `overQuota:true` to send anyway; tasks: Sample TNA (SAMPLE), lab dip, trims, and costing + yarn for SMS |
| PUT | `/sheets/:id` | owner — edit and resend a RETURNED sheet |
| POST | `/sheets/:id/tna` | SAMPLE — `{activities:{Knitting,Dyeing,AOP,Cutting,Print,Sewing:{s,e}},plannedDelivery}` |
| POST | `/sheets/:id/return` | SAMPLE — `{reason}` |
| PATCH | `/sheets/:id/follow` | owner — merchStatus, labDipStatus, trimsStatus |
| POST / GET | `/yarn-requisitions` | create: sample merchandisers → task for PROCUREMENT |
| PATCH | `/yarn-requisitions/:id/status` | PROCUREMENT |

## Sample stage — `/api/merch/samples`
Tech pack → design → proto → salesman sample → buyer's decision → PO → PP sample. Rules: `sample.rules.ts`; database test: `npm run test:merch:db`.

| Method | Path | Role |
|---|---|---|
| GET | `/`, `/:id` | any; `can` tells which forms the user may save |
| POST / PUT | `/`, `/:id` | merchandising — tech pack entry and edit |
| POST | `/:id/design` | SAMPLE or merchandising |
| POST | `/:id/orders` | style's merchandiser — `{kind,colors,fabric,requiredDate}` |
| POST | `/:id/send` | SAMPLE or merchandising — `{date,qty,reference}` |
| POST | `/:id/result` | style's merchandiser — `{result,date,comments}` |
| POST | `/:id/decision` | style's merchandiser — `{decision,date,qty,note}` |
| POST | `/:id/link` | style's merchandiser — joins a PO entered under another style no. |
| POST | `/jobs/:styleId` | merchandising — the sample row of a job |

Papers: `/api/merch/files` (POST, GET `/:id`, DELETE `/:id`), up to 25 MB, saved in `apps/api/uploads/docs`.

## Cost sheet — `/api/merch/cost`
| Method | Path | Role |
|---|---|---|
| GET / PUT | `/rates` | read: any · write: ADMIN (starts with the NMFLANA sheet rates) |
| GET / PUT | `/sheets/:entityType/:entityId` | entityType `STYLE` or `SAMPLE_SHEET`; FOB is always calculated on the server; `submit:true` marks DONE |

## Assumptions to confirm
1. Size set is marked by the `SAMPLE` role (no TECHNICAL role exists yet).
2. Quotas are kept per sub-brand: `apps/api/src/quota`, rules in CURRENT_AGREED_RULES.md, "Quota".
3. Sample planning = `SAMPLE` role (Central Sample Department).
4. Offer / Development / Proto count against the Offer/Development quota of the month, SMS against the SMS quota of the collection, every other type against the Others quota of the month.

## How to run
```bash
cd apps/api
npx prisma migrate deploy        # applies 20261029090000_merch_api
npm run test:merch               # rule + workflow tests
npm run start:dev
```
