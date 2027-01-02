# Current Agreed Business Rules — NFL Pulse ERP

This document captures the current confirmed design rules so future implementation does not drift back to generic garment-ERP assumptions.

## General
- Use actual factory fields/reports first; standard best practice should simplify and connect them, not invent unnecessary entry.
- One-time entry should flow downstream automatically.
- Same-type values should use searchable dropdown/master values instead of repeated free text where practical.
- Each functional area has Overview, My Pending Tasks, Entry/Follow-up and Reports as needed; do not add screens just for decoration.
- Green = OK/Done, amber = attention/pending, red = critical/overdue, grey = not started/N/A, blue = planned/informational.
- Every user sees a role-relevant interface. Edit rights also consider section/floor/job ownership.

## Merchandising
- Merchandiser Type: Sample, Bulk, Sample + Bulk.
- Bulk work begins with confirmed PO/Order Entry.
- Sample side owns Costing, Lab Dip, Sample Follow-up and sample approvals.
- Buyer and Brand are one master/field.
- No production Factory field in confirmed Order Entry.
- New and Repeat Job supported; live Job numbers use the factory's continuous numeric sequence. Repeat display example: `48515 1st`.
- Manual Order Entry uses style-level Color × Size. PO-level manual entry only needs PO No, PO Qty and CCD.
- Item Picture is uploaded by Merchandising. FOB is stored with the order/style data.
- Merchandising Follow-up is one sheet, combining checkpoints, approved planning dates and production quantity/status.
- Main ordering starts Buyer, Job, Style, Item Picture.
- File Handover Date, Trims In-house Date and Sewing Start Date come from approved Central Planning T&A.
- Merchandising checkpoints include Fabric Order Sheet, Lab Dip, Print Strike-off, Trims Ordering, File Handover and Work Order when outside processing requires it.
- Production columns include Fabric Required, Knitting Qty/Balance, Dyeing Qty/Balance, Cutting Qty/Balance, Print Qty/Balance, Embroidery Qty/Balance, Input Qty/Balance and Sewing Qty/Balance. Do not add Ready for Input to the Merchandising main sheet.
- Order Qty revision must preserve history and trigger CAD re-check rather than silently leaving downstream requirements stale.

## CAD / Sample / Technical
- CAD/Pattern/Technical belongs with the Sample/CAD/Technical family, not under IE or Central Planning.
- Confirmed Order creates a CAD consumption pending task.
- CAD sees order/style/item picture/color-size/qty/CCD, creates consumption and derives Fabric Requirement.
- Fabric Order Sheet is based on CAD consumption and color-wise order qty.
- Exact company print format will come from the factory Excel template.

## Industrial Production Engineering
- Industrial Production Engineering is a separate main category.
- Relevant sub-areas include IE Overview, IE/Operation Bulletin, Daily Target, NPT, Skill Matrix, Production Checkpoints (1st hour, 4th hour, 8th hour, OT) and IE Reports.
- Confirmed order creates Style-wise IE/Operation Bulletin pending work.
- IE sees Merchandising item picture; if necessary, physical sample collection can be recorded.

## Central Planning
- Main category name is Central Planning; do not nest another duplicate Central Planning item underneath it.
- The bulk T&A is made by the merchandiser and approved by Central Planning (told by the owner, 2026-12-25). Sample T&A is issued by Central Planning.
- Pending Jobs can be bulk auto-generated into T&A drafts; Planning reviews and manually edits suggested dates before final approval.
- T&A is calculated backward from the fixed Buyer CCD. Use job-specific lead time and applicable process steps; if a job has 60 days available rather than a 120-day standard, generate a compressed 60-day plan instead of blindly keeping 120 days.
- No newly generated process start date may be earlier than the T&A generation date. If the fixed CCD and minimum practical durations cannot both be met, retain the CCD, flag the schedule as infeasible / Planning Review Required, and do not silently show past process dates as a valid plan.
- **Auto T&A (told by the owner, 2026-12-26)**: Planning starts it on the T&A page for all jobs without dates, reviews every T&A and changes the dates that must move. Newest words: here Planning makes it; the merchandiser's own button stays. An approved T&A, a cancelled or shipped job and a job with cutting are never touched, nor one without a ship date.
  - Always counted back from the ship date. **Trims and accessories are in house before the PP meeting. All fabric is in house at least one week before the PP meeting.** Both hold even in the shortest plan; the "Lead times" table cannot be saved below them. A date typed by Planning that breaks them is shown as a warning.
  - After dyeing: fleece is brushed, some fabrics get peach finish, some AOP. Print, stone and embroidery stand between cutting and sewing. Which types are made in-house and which outside comes from the owner bit by bit; until then "Not set".
  - Days come from `apps/api/src/planning-records/lead.rules.ts`: medians of the factory's own T&A plans of 2026 by kg or pieces, "shortest" for a near ship date. Planning changes the days and the kg and pcs limits under T&A, Lead times. A changed table counts for the T&A made after it.
  - Too little time: first the spare days, then the shortest days; what is still missing is shown as "n days too short", never as a date in the past.
  - *Assumed, not confirmed*: size set 3 days before the PP meeting; brush and peach 2 days each; all fleece without AOP is brushed; the figures are planned days, the factory's fabric came in the median 7 days later than planned and this is not added.
- Slack/float is calculated from process dependencies and the critical path; do not add the same fixed buffer to every activity.
- Auto-generated T&A must be reviewed against capacity heatmaps before approval/release. Planning can manually edit dates and durations; the approved plan is the official baseline.
- The physical T&A Plan and Fabric Order Sheet are printed and signed outside the ERP. Record that the signed physical copy was received before final approval; an ERP approval click alone is not a substitute for the physical signature.
- Final approval releases the approved fabric requirement by colour, composition and construction to Knitting, Dyeing, Grey Fabric Store and Finished Fabric Store. These are requirement/expected-receipt records, not actual stock; actual stock changes only after physical receive/issue transactions.
- Approved T&A releases relevant dates to Merchandising and auto-loads a Sewing Gantt draft.
- Sewing Gantt is then independently reviewed/adjusted and approved by Central Planning as the official future plan.
- Line suggestions should rank prior same-item/style experience, compatible machine/operation capability, current line loading/capacity, required manpower and CCD risk. Suggestions are advisory; Planning selects the final line and approves the official Gantt.
- Gantt supports Job, Item, Present Status, Buyer, Style, Risk and Plan vs Actual views. Item view can show image. Status/risk colors should not be replaced with arbitrary Buyer/Job colors.

## Capacity
- Capacity policies must be editable/configurable; changes should not require source-code changes.
- Bulk Knitting: 23 hours/day; 2 shifts normally; Sunday one shift. Actual planning should consider machine dia, fabric category, yarn count and calendar.
- Sample Knitting practical capacity: around 300–350 kg/day and 30–40 colors/day; effective load uses the more constraining KG or color load.
- Sample Dyeing capacity is Batch/Color-based, not total KG. Current practical slot basis: All Sample 185 batches/slot, PP+Development 80, SMS 105.
- Sample Printing practical basis: about 50–60 style/sample per day and 700–800 pcs/day; effective load uses the more constraining measure.
- Sample Making practical 100% capacity: 800 styles/month.

## Yarn
- Keep the UI simple but connect Forecasting, Pipeline, Store and Yarn Dyeing.
- 750 ton is always in the store and 750 ton always in the pipeline (ordered, on the way), with or without orders; the two are separately visible (owner, 27 December 2026). The minimums per count add up to it.
- Safety/Base Replenishment and Merch Forecast Requisition are separate mandatory purchase-demand streams and should not be incorrectly netted into one another.
- Pipeline means ordered but not received; partial receive moves only the received quantity from pipeline to physical.
- Standard slots: 1–10, 11–20, 21–month-end.
- Physical, Reserved and Free stock are distinct.
- Yarn Planning and Knitting Production Planning have separate Pending Tasks.

## Quality
- Testing Lab reports are the regular structured quality source.
- Optional Job Quality History aggregates available test history plus section/floor root-level quality remarks.
- If work has been released to the next section, the previous stage can show released/pass automatically; responsible users mainly record exceptions, holds, rework and remarks rather than repeatedly typing Pass.
- Section/floor remark access is permission controlled.
- Planning only needs quality impact/release/delay; full defect detail belongs in Quality History.
- Garment quality (2026-12-24, `production/quality.rules.ts`): DHU = defects / checked from line checks only; OQL = **all defects** / audited, from final audits only (the factory's OQL Goal sheet, 2026-12-27). DHU stays below 4%, OQL has a goal of 4.5%. The goals are in Quality → Settings: the management changes them, Quality keeps the defect list.
- A line check has an hour. An audit passes by **AQL 2.5** on the defective pieces (125 pieces: at most 7, 200: 10, 315: 14), not by the OQL %. Above that it always fails; within it the auditor can still fail it with a remark.
- Every line-day at or above the DHU limit and every failed audit needs a cause, action, person and date (Follow-up).
- **Assumed, to confirm:** a colour whose last final audit failed cannot be shipped until a re-audit passes or Quality writes a release (who approved, and why). A colour with no audit can be shipped, with a warning. Amber starts at 75% of the DHU limit.

## Management
- Management Dashboard uses the chart/visual best suited to each metric: line for trends, bar for comparison, heatmap for capacity, Pareto for defects, Gantt for planning, etc.
- Job 360 is a key drill-down with order, production, test, quality, lead-time and pending-task context.
- Management is primarily a view/drilldown/escalation workspace, not a duplicate data-entry department.

## Buyer login (asked for by the owner, 2026-12-24)
- Admin Access Control → + User → "Buyer (read only)" and the buyer(s) it may see. A buyer login cannot also have a department. Deny by default: `JwtAuthGuard` refuses the role `BUYER` on every route that is not marked `@BuyerAllowed()`; marked are only the own profile, the own password and `GET /buyer/orders`. `test:buyer` fails when a route has no login or a new one is opened to buyers.
- It sees: job, style, item, PO, order quantity, colours and sizes, ship date, and pieces cut, sewn, finished, packed, shipped. Never prices, costing, quotas, merchandiser, suppliers, lines, fabric or another buyer.
- Where an ERP server is set, the old sample screens and `/data` files are not served, and the built-in sample data needs a staff login.
- **Open before a buyer gets the address on their own device:** some screens still carry old factory data inside the program files (`apps/web/data/*.json`, built into `/_next/static`). Anyone who can open the site can download those files without a login.

## Demo data
- Demo jobs use 990001–990050 and are tagged as demo data.
- Admin can load/reset or delete all demo jobs without targeting real orders.
- Demo mode (the owner's decision, 30 December 2026): real use has not started, so everything on the free site counts as demo. While it is on, every gap in the pages and reports is filled with made-up figures, sizes included. One small "Demo" at the bottom left says so; no figure has a mark of its own.
- Settings > My settings > Demo mode, administrator only, asks once. Off: the ERP is empty for real entry, Trims Store included. Lists stay (buyers, lines, floors, people, rules, settings). Nothing is deleted, entries of the two modes never mix, and switching back brings the demo back. On the free site the switch counts for that browser only.

## Fabric stores: greige and finished (2026-12-24)
- One order, typed once (`stores/fabric.link.ts`): releasing a job to knitting opens its colours in dyeing and in the finished fabric store ("to come"); the knitting plan opens the greige store lines. Fabric entered as delivered in the knitting report is a challan waiting in the greige store. Greige received and delivered by the store is written into the dyeing line. A line from the old report is matched only when job, colour and fabric point to one line.
- Shelves: a receipt, issue, return, move or stock count names the shelf (`10.3`). No shelf can go below zero, and what lies on shelves is never more than the line has in the store. Fabric without a shelf is shown as "No shelf".
- Entries are not changed or deleted. A wrong issue is cancelled by a second entry with a reason; a wrong receipt goes back to "To receive" with a reason. A stock count writes the difference with a reason.
- Shipment date and merchandiser in the filters come from the order with the same job number.
- Racks are the factory's own (told 2026-12-24: the racks, shelves and locations it has now are right). Finished store, read from its inventory of Jan-26: racks 1 to 12 and 14, and rack 13 with bays A to I, each with shelves 1 to 3, written `10.3` and `13C3`; NCL ST, CB and Tin Shed are places without racks. The greige store's data has three places and no racks. The store changes this in Layout → Racks.
- Stock count with Excel (`fabric/stock-count.ts`): the count sheet holds the lines the filter shows, one row per shelf. An empty "Counted" means not counted, or 0 kg when "Blank rows are no longer in the store" is ticked. A line on several shelves needs all its rows filled. A row with an unknown shelf or a changed job is refused, nothing is guessed.
- The figures of a store carry the day of its last entry (`asOfDay`), so stock age keeps growing once the store works in the ERP.
- Left-over fabric of the inventory is shown on the shelf written there. A shelf text that is not clear (`13.3`, `A7 UP/7 L3`) is not guessed.
- **Open:** the finished store's opening stock is what dyeing delivered in the report of 29.09.26. The report has no issues to cutting, so the stock is too high until the store marks the jobs that are cut (select lines → "No longer in the store") or counts.

## Order of work, tech pack to bulk cutting (told by the factory, 2026-12-24)
1. Tech pack received → design → **proto sample** (made again until the buyer approves) → **salesman sample** → the buyer orders or drops the style → PO.
2. PO entry or import opens three jobs at once: CAD (consumption), IE (collect the sample, operation breakdown) and the **PP sample**.
3. CAD done → merchandiser makes the fabric order sheet; nothing else is needed for it, and once Planning approves it knitting may start (owner, 27 December 2026). CAD, IE bulletin, thread consumption and, where the garment has lace, lace consumption done → merchandiser makes the T&A, with extra finishing (AOP, peach, brush). What is missing shows as "CAD pending", "IE bulletin pending" and so on; the merchandiser enters none of these figures. The yarn requisition stands before CAD and is ticked by sending it; the planning approval is ticked by Planning only. Both are printed and taken to Planning, who checks, corrects, approves or returns them, sets sewing line, floor and factory, and releases the fabric to knitting (changed by the owner, 2026-12-25).
4. Fabric order sheet, T&A and PP sample approved → file handover with measurement sheet and artwork, corrected by the buyer's comments.
5. Pre-production → size set (test cutting, print / embroidery, sewing, finishing, report) → PP meeting → bulk cutting.
- There is one T&A per style. The order workflow and the T&A screen show the same dates.
- Code: `sample.rules.ts` (samples), `NEEDS` in `merch.rules.ts` (order workflow).

Assumed, not confirmed yet: thread consumption follows the IE bulletin; knitting and dyeing may start before the PP meeting; every buyer has the same samples (each style can leave one out, the merchandising head can skip the PP sample); T&A dates are planned back from the shipment.

## Departments on the database (2026-12-24)
Confirmed: job list, samples and files are visible to all staff; changing stays with the job's merchandiser and the department.

Built this way, not confirmed by the factory yet:
- **Merchandiser of a job**: only the merchandising head or admin gives jobs. Imported jobs start without one.
- **Sub-contract**: print and embroidery quantities come only from the send / receive challans of the floor. A work order holds supplier, quantity and return date. Suppliers match on name without spaces, dots and capitals. Other processes are typed.
- **Cutting plan**: tables T1–T2 Sewing-03, T3–T4 Sewing-02, T5–T6 Sewing-01, 2,500 pcs a day each; change them in Settings > Lists > Cutting tables. Sundays and closed days are skipped.
- **Cutting matrix** (owner, 2026-12-27: "as per matrix"; `apps/api/src/cutting/extra-cut.rules.ts`, the only place of the figures, used by API and web):
  - To cut = order of the colour + the cutting % of the factory's sheet of 04-08-22. To input = the same less 3, because the sheet says that 3% of it is wastage and the rest extra input. 1,200 pcs with print: cut 1,308 (+9%), input 1,272 (+6%). The band goes by the pcs of the colour in the whole order.
  - *Assumed*: embroidery alone goes with print; an order without a print type counts as no print; AOP is read from the item and the fabric; fabric wash is ticked in the lay plan. The sheet's smaller "sewing input" table is not used: its purpose is not explained yet.
  - Left to cut (open jobs, day plan, automatic plan) goes up to To cut. It closes when the good cut pieces reach 99% of To input. A job past cutting (97% of the order is sent to print or embroidery, given to sewing or sewn, or the T&A report says Cut Ok) is only compared with the order, so it does not open again.
  - More cut than To cut gives a warning at the entry and in the day plan; it is not refused.
- **Lay plan**: the extra is the cutting matrix by colour (the planner can choose a %, pieces or none instead), 10–80 plies, up to 6 garments a marker, 1% over the matrix so that the plies come out even; approved by CUTTING.
- **Sewing forecast**: pieces left ÷ average daily output of the last 14 days (plan target when there is none). "Will miss CCD" when that date is after the CCD.
- **Line board**: green from 100% of target, amber from 80%, red below.
- **Sample schedule**: importing a month again adds and updates lines, but keeps lines changed in the ERP.
- **HR**: role `HR` enters attendance by department and licences; a licence warns 60 days before it ends.

| Area | Endpoints (`/api`) | Code |
|---|---|---|
| Users, masters | `/accounts/*` | `src/accounts` |
| Cutting and lay plan | `/production/cutting/*` | `src/cutting` |
| Sub-contract | `/planning/subcontract`, `/production/parties` | `src/planning-records/subcontract.ts` |
| Line plan, board | `/management/sewing-plan` | `src/management/sewing.rules.ts` |
| Reports, entry status | `/management/reports/*` | `src/management/reports.controller.ts` |
| Sample schedule | `/merch/sample-schedule` | `src/samples` |
| Attendance, licences | `/hr/*` | `src/hr` |

## IE: lines, targets, efficiency (2026-12-24)
Every figure comes from the hourly sewing entries, the day's people and the SMV. Code: `src/ie/floor.rules.ts`, `apps/web/lib/ie.ts`.
- **Efficiency** = earned minutes (pieces × SMV) ÷ available minutes (people × minutes worked). For several lines or days both sides are added first and divided once. A line-day without people or SMV is left out of both sides.
- **Target reached** = pieces ÷ target due up to now, only for lines with a target. No target shows "—", never 0% or 100%.
- **Target** = people × 60 × efficiency ÷ SMV × hours, not above the pieces left. The SMV of a day's plan stays with that day when the bulletin is revised.
- **Lost minutes** = minutes stopped × people waiting. The machine breakdown list of the NPT workbook is detail and is not added again.
- **Changeover** = last piece of the job before to the first good piece, against the standard for the SMV. A line that starts another job is listed under "To enter" by itself.
- **Bulletin**: a saved draft is not used for planning; a release raises the revision. An SMV that came with an imported job stays "Not confirmed" until IE releases it.
- **Bulletin from Excel** (one file per job): every process comes with code, machine, SMV and people. Machine rows count as operators, the manual table as helpers, IR, QI and H/W rows as finishing people. It is released at once and ends the IE work of the job; sent again it is the next revision. It goes to the style that merchandising has and changes neither quantity, buyer nor line. A set (Top and Bottom sheets) is added up; of other sheets of one job the revised one is used, else the newest, and the page names the others. A file whose name and sheet say different jobs is not saved.
- **Bulletin form**: the page, its print (one A4) and its Excel are the factory's own form with the same formulas (`apps/web/lib/bulletin.ts`). Pitch time = sewing SMV ÷ processes up to the quality check; No. of M/C and Required H/W = SMV ÷ pitch time; bundle time = 0.04 a process unless typed; UCL = pitch ÷ 0.85, LCL = 2 × pitch − UCL; hourly target = people × 60 ÷ SMV × efficiency. An SMV taken from the data bank is cut by 5.5% (their files use × 0.945; the percentage can be changed on the page).
- **Bulletin library** (`IeBulletinDoc`): every released or imported bulletin with item and sub item. A new one starts as a copy: buyer, then item, then sub item. The copied one stays as it was. A file of a job that is not in the ERP goes to the library only and creates no order.
- **Bulletin Preparation** (`/modules/ie-bulletin-prep`): the job is found and opened first; Item and Sub item are filled from its description (`classify` in `library.rules.ts`); Apply shows the bulletins of that kind and puts the best into the form, where processes are added, left out or changed before the release. When item and sub item are both the same, the bulletin is proposed by itself; when only the item fits, the nearest are listed and nothing is filled in. Order of the list: same sub item, first lot of a repeat, wear (children or men & women), words of the description, standard bulletin, buyer, newest. The fabric of the other job is not taken over.
- **Sub item** starts with the sleeve (LS, SS, Cap sleeve, Sleeveless), then neck or type, how the neck rib is closed, and the pocket. IE can write another one on the bulletin.
- **Standard bulletin**: a model of a CM chart garment (`IeBulletinDoc.standard` = its number in the chart). In the factory's file the number stands beside "Buyer", or the file has no job number. It goes to the library only: it releases nothing and never takes the place of a job's own bulletin.
- **Line & Machine Plan**: spread from the line plan and the released bulletins. Machines are those of the heaviest day of each week, two jobs on one line on one day share the machines; operators needed on a machine stand against the people of the line with skill level 3 and up. Without a machine list or skill entries nothing is called short. A repeat lot uses the bulletin of the first lot.
- **Best operators** (Skills tab): each seat of a job is filled from the people of its line with level 3 and up, everybody once: first who knows the operation (rare operations first, highest level wins), then who knows the machine.
- **SMV & CM**: SMV on the line = people-minutes used for one piece × planned efficiency; it stands against the bulletin SMV (green to 5% over, amber to 15%). The chart's SMV holds cutting and packing, the bulletin only sewing and finishing. CM by chart = CM of the chart ÷ its SMV × (bulletin SMV + cutting and packing SMV of the garment), plus the extras chosen for the job; from the chart's large quantity the lower price counts. SMV in the cost sheet = the SMV that its CM pays for.
- **CM chart** comes from the factory's Excel (IE or merchandising head; hidden sheets are old charts and are not read; the cutting and packing minutes come in their own sheet and join the garments by number) and stays in the database (`CostRateSet`, ids `CM_…`), the replaced one beside it. Prices are seen only by IE, merchandising and Management; they never go into the repository, the job's own data or the audit log.
- *Assumed*: garment of the chart = same item, then same sleeve, then nearest SMV; children's wear by the words of buyer and garment; extras such as LS or cut & sew are not added by themselves. All of it can be chosen per job.
- **SMV Data Bank**: one row per code. Hand work codes start with H, finishing codes with F, because the factory's three lists use the same numbers. "SMV in bulletins" is the average of the released bulletins with that code. An Excel sent again changes the codes in it; the others stay.
- *Assumed*: a process that passes less than 95% of the hourly target is named above the form; O/L in a bulletin is a 4-thread overlock in the machine list; day target of an imported bulletin is for 8 hours unless the bulletin already had other hours.
- **KPI**: a typed value wins, then the factory's 2026 KPI sheet, then the ERP's own value (dotted line).
- A wrong stoppage or changeover is cancelled with a reason, not deleted. The same Excel sent again replaces its own rows; typed rows stay.

Assumed, not confirmed by the factory: operators, helpers and finishing people all count as manpower (Management changes it in Settings); green from 100%, amber from 80%; short lots under 200 pcs use SMV × 2 (from the earlier screen); normal day 8 hours.

| Area | Endpoints (`/api`) | Code |
|---|---|---|
| Lines, targets, stoppages, changeovers, KPI values | `/ie-floor/*` | `src/ie/floor.controller.ts` |
| Bulletin | `/ie-bulletins` | `src/ie/bulletin.controller.ts` |
| Line & machine plan | `/ie-plan` | `src/ie/plan.controller.ts`, `apps/web/lib/ie-plan.ts` |
| SMV comparison, CM chart | `/ie-cm` | `src/ie/cm.controller.ts`, `src/ie/cm.rules.ts`, `apps/web/lib/cm.ts` |
| SMV data bank | `/ie-smv-bank` | `src/ie/smv-bank.controller.ts`, `src/ie/bulletin.sheet.ts` |
| Skill, responsible people, kaizen, typed KPI | `/ie-ops/*` | `src/ie/registers.controller.ts` |
| Daily MIS, NPT, changeover, people workbooks | `/ie-excel` | `src/ie/excel.rules.ts` |

## Cutting and input: plan, cut, input in hand (2026-12-24)
Code: `apps/api/src/cutting`, `apps/web/lib/cutting.ts`, `apps/web/components/cutting`.
- A cutting entry can carry its **table** and the **fabric laid (kg)**. Pieces with a table count for that table; pieces without one fill the plan of that job and day in order. Cut without a plan is shown, but does not raise "Plan reached" (sum of min(cut, plan) ÷ plan).
- "Planned" of a job is only what is still to be cut: pieces cut today are taken off today's plan, so the auto plan no longer plans too little.
- **Input in hand** of a sewing line = (input − sewn − sewing rejects on that line) ÷ day target. Target: IE's released target of today, else the running line plan, else the line's average output of the last 14 days. Red under 0.5 day, amber under 1 day: *assumed, not confirmed*.
- **Late to cut**: pieces left to cut while sewing has started or starts within 3 days. Print and embroidery outside more than 7 days is red (*assumed*); returns close the oldest challans first.
- Fabric against CAD: kg of the entries with a weight ÷ (CAD kg per dozen × their pieces ÷ 12).
- Not built: bundle cards.

## Print and embroidery: suppliers, challans, return dates (2026-12-24)
Code: `apps/api/src/production/outside.controller.ts`, `apps/web/lib/outside.ts`, `apps/web/components/outside`.
- A supplier returns only what it holds of that job and colour (sent − good − rejected). A send challan cannot be reversed after its pieces came back. The spelling of a supplier name does not matter. A challan number entered twice for the same job, colour and supplier gives a warning.
- **Due back** = return date of the open work order of that job and supplier, else challan date + 7 days: *assumed, not confirmed*. Late = due date passed with pieces still outside.
- **To send** = cut − sent, for jobs marked Print, Embroidery or both in the order. Red when sewing has started, amber when it starts within 3 days.
- Reject % = rejected ÷ (good + rejected) that came back; red above 2%: *assumed, not confirmed*.
- Days of work = pieces a supplier holds ÷ good pieces on its return days of the last 14 days (at least 3 such days).

## Planning: board, T&A against the floor, capacity (2026-12-24)
Code: `apps/api/src/planning-records`, `apps/web/lib/planning.ts`, `apps/web/components/planning`.
- **Actual dates come from the departments**: floor entries (cut, print and embroidery back, sewn, packed, shipped), fabric and trims stores, order workflow (file, size set, PP meeting) and the last passed audit. A date typed by Planning wins. A step is finished at 97% of the order: *assumed, not confirmed*. A finished step also finishes the steps before it.
- **Days over the ship date** (changed 2026-12-28): the open steps are counted back from the ship date, each with the shortest days of the lead time table and only for the part that is not finished; finished steps take none. The days that are missing are the delay, never more than the plan itself is late, and never less than the days since the ship date. So trims that are 30 days late on a job already cut do not move a shipment that still has time. *Late for shipment*: it does not fit even with the shortest days, or sewing at its present speed ends after the ship date. *Step late*: a step is late, the shipment still fits. *Assumed, not confirmed.*
- **Approval** needs the signed paper T&A. Changing a date of an approved T&A needs a reason and makes a new version; the first plan stays beside it.
- **Capacity**: a job is spread over the working days of its step in ten-day slots. Sewing follows the line plan, before that the T&A. Steps without a date are counted apart, work given outside loads nothing of ours (it has its own Outsource row). A T&A over the red limit is approved only with a reason.
  - (2026-12-28) From today on only what is still open counts, and of the running ten days only the days that are left. Open work whose last day has passed stands under **Behind**, in days of full work; it is in no period. A period that is over keeps the plan.
  - Knitting and dyeing load only the share of the job's kg that our own machines do (program lines in-house, dyeing lines of NFL).
  - Cutting, sewing and finishing without a figure from Planning use what the floor made a day in its best month of the last three full ones (at least 15 days with entries); an empty field in Settings means this. Before there is such a month: 60,000, 42,000 and 45,000 pcs. *Assumed, not confirmed.*
  - A T&A that has only the last day of finishing starts it with sewing. A period that is over no longer asks for a reason when a T&A is approved.
  - (owner, 2026-12-28; built 2026-12-29) **Outsource** stands as a row under knitting, dyeing, printing and embroidery, and under cutting, sewing and finishing when something is outside. A period that is over has no colour. Behind also says the day it is caught up beside the planned work. With a factory chosen, cutting, sewing and finishing show pieces only: there is no capacity per factory.
  - (owner) **Planning creates no work order and no PO.** Work outside is given by the planner of the section through the work order. Cancelling an order is for the merchandising head and management.
- **Days off** (owner, 2026-12-30): Sunday and every government holiday are off in the T&A, capacity, line plan and all Gantts (`planning.holidays.ts`; Knitting keeps its half Sunday). Planning changes the list in Capacity, Settings, Closed days; a year that is not in the saved list takes the government list. *Assumed*: all general holidays count, and the factory closes on the days of the government's Eid list.
- **Gantt** (owner, 2026-12-30): one page with Cutting, Print, Embroidery and Sewing, all planned by Central Planning.
  - Sewing: two jobs never share a cell. A job that ends on the day the next one starts stands before it in that day. Two shared days or more are marked with a red dot beside the line, with three ways out: one after the other, another line, or share the line 50% / 50%. A drop on other jobs asks before it is saved. Free days, the load of each shipment week and the item mix of each line are shown; a line plan is handed in per floor and each later one is a revision.
  - Lines are rated out of 100 (`line.rules.ts`): item 20, machines and sequence of the IE bulletin 20, skill 20, past performance 10, ship date 15, usual floor 15. What has no data is left out and says "No data". The usual floor of a buyer raises the rating, it is no rule. *Weights chosen by Claude.*
  - Cutting, Print and Embroidery: jobs stand one after another by the T&A date on a table or machine; red means it ends after sewing starts. Planning can place a job by hand (`sourceMetadata.planning.sectionPlan`). A job past its ship date is counted as "need a new ship date" and takes no table. *Assumed*: NCL has four cutting tables (owner), and the capacity of a section is shared equally by its tables or machines.
- **Pending Approval, Production** (owner, 2026-12-30, second review): the requests at the left, the job at the right in four steps, moved with "Next":
  1. *Job*: summary; which papers are done (fabric order sheet, trims checklist, CAD, IE, thread, lace); item, print and embroidery by part with type, pcs and colours; extra processes by button. "Singeing" is only noted, the T&A paper has no line for it. Changed processes make the T&A dates again.
  2. *Ship week load* of every floor, and the quota.
  3. *T&A*, made by itself in the lines and order of the factory's own "T&A Plan" paper: start, end, slack time, lead time, then the load of 3 slots before, its own slot and 3 slots after, in percent and as load / capacity (knitting and dyeing in ton, the rest in pieces), this job included. Buttons over the table show the sewing load of one floor: the jobs on its lines against the pieces it makes a day; a job without a line counts only under All. Print and embroidery without a date show the slot in which cutting ends, without this job. Slack time of a line: free days until the next dated line (0 when they overlap); the line "Slack Time": last fabric step to cutting. No line that the paper does not have. Planning can make the T&A itself as soon as the fabric order sheet and every consumption are there.
  4. *Line plan and release* together. The T&A is approved only here, after a sewing line is chosen. A missing paper stops Release, not Next*. "Release fabric only" stays for a job whose other papers are missing (fabric may go before the T&A, 27 December).
  Release records the signed papers, approves fabric order sheet, trims checklist and T&A, puts the job on the line and sends the fabric to knitting. Return needs a reason.
- **Capacity** (owner, 2026-12-30): one bar per section, in-house against outside, with the mark of our capacity, for a slot or a month. Work is in-house until it is really given outside (a work order, or goods sent); over 100% is shown as it is. Below it the factories outside with given, sent, received, at the factory and late; released fabric without a factory after 7 days is "Allocation pending".
- What a floor makes a day (`GET planning/floor-rates`): the mean day target of each of its lines, jobs that ended in the last three weeks or later.
- **Menu of Central Planning** (owner, 2026-12-30): Dashboard, Pending Approval, T&A, Capacity, Line Plan, Follow-up. The figures of the Execution Summary are printed from the Report button of the Dashboard (owner, 2027-01-01). The subcontract orders open from Capacity, the sample quota stands on the Dashboard, the bulk quota in step 2 of Pending Approval.
- **Planning Dashboard** (owner, 2026-12-30): Bulk and Sample apart, nothing of the approvals on it. Every figure follows the filters (month, week, slot, ship dates from and to, factory, floor, buyer, merchandiser) and a click on a card, a bar or a line.
  - No total value or total CM in Central Planning, averages only (owner, 2026-12-30). SMV and CM are weighted by pieces over the jobs that have them. Lead time: order date to ship date.
  - Floors (owner, 2026-12-30; it took the place of "Floor pace" and "Sewing load of the floors"): one line a floor for the jobs that the filters leave, those past their ship date included, and a line "No line". Load = shipped + closed short + balance. Shipped counts up to the order; what was shipped above it stands on the card. Closed short: a job that counts as shipped (97%) with less than the order.
  - **Cards on top** (owner, 2027-01-02): Knitting, Dyeing (kg), Cutting, Print, Emb, Sewing, Packing, Shipment (pcs), each with done (large), Req, Bal and Jobs (with something left). Req = done + Bal; pieces a job was closed without are not required. Work that is further on counts as done in the steps before, so done can differ from the entries of a section; cutting done = no fabric due. No data = open, not fully cut jobs without a kg figure; knitting of an advance booking without a job number is not in any job. Below them Trims Due, Reschedule, Air Risk, No Line, Avg Order. A click shows the jobs in the list; Trims Due and Reschedule show a short list of their own.
  - **Reschedule**: the ship date has passed and the job is not shipped (it took the place of "Late for shipment" on the Dashboard). The merchandiser gives the new date (PO change of the job, with a reason); Planning only sees the list and gets the task to check the T&A (chosen by Claude, 2 January 2027).
  - Balance of a section: order less what is done there, nothing for a shipped job; print and embroidery only where the job needs them. Pieces that are further on have passed the steps before. Insp Pass = inspection passed, Insp Ready = packed and not inspected, both as in the Finished Goods Warehouse. Fabric in kg, nothing once cutting is done. Trims due: jobs whose trims are not in house. "Not updated" is never zero.
  - The same table by Floor, Buyer or Merchandiser (owner, 2026-12-31); a click on a line leaves only its jobs. **Report** prints or exports what the filters leave: a summary, or the job list, by floor, buyer or merchandiser, each on its own page when wanted (`components/planning/PlanningReport.tsx`).
  - Present status: a job counts once, by the furthest step that runs. The job list stands under the floors with the same balances (`apps/web/lib/floor-state.ts`).
  - Sample types stand alone: a sample made as "PP + Photo" counts under both; the total counts it once.
- **Follow-up** opens with one list, "Jobs behind" (owner, 2027-01-01). The five views of 2026-12-30 stand behind the list beside it. Rules in apps/web/lib/follow-tabs.ts.
  - Before production: jobs not cut yet; ready for the PP meeting = PP sample approved, file given, trims in house, fabric 97% or more.
  - Running jobs: days on the line, average of its days with entries, target, need of a day; a late job gets a second line of the same factory that is free within two weeks, the same item first. Ten days without sewing = stopped.
  - Shipment: the former Production & Shipment Follow-up. Time taken: T&A days against real days, only of steps with a real last day.
  - Messages: T&A days that passed or come within three days, by person, to copy. The ERP sends nothing by itself: that needs a server and an SMS or WhatsApp service.
- **Samples in Central Planning** (owner, 2026-12-29; where marked *, chosen by Claude): the Dashboard has two views, Production and Sample. The Sample view shows:
  - what runs, in samples, styles and pcs; delayed; delivery today; on time %, RFT % and the target achieved of a month, the same figures as the Sample Room dashboard. Present status and delivery dates as buttons with the number of samples.
  - one load table by sample type, delivery date, week, ten days, month, merchandiser, team or buyer*. Team is the team of the sub-brand on the Quota page. A total counts the samples again, because a style can stand in two lines.
  - fabric in kg (required, knitted, dyeing delivery, still to come) and trims status of the running samples. A sample nobody has written on is "Not updated", never zero or "not in-house"*. A cloth used for two sample types of one style counts once.
  - on time % and RFT % are "–" where nothing was delivered or answered*. Production against target is of the whole room, because the production report names no buyer.
  - Pending Approval > Sample: the list shows the quota of the sub-brand and what is left after each sample. A sample work order is approved only with the tick that the signed paper is received. Approving many, each approval counts for the next one; over the quota a sample is opened by itself and needs a reason.
- Dates calculated from the ship date do not fall on Sundays or closed days (knitting runs on Sundays).
- **T&A pop-up** (asked for by the owner, 2026-12-26): the T&A button of a job in Bulk Merchandising opens only its T&A, to look at: the graph on top, under it start and end with the actual start and end beside them. Its lines are those of the factory's "T&A Plan" paper in their order (`lib/tna-view.ts`); the steps the job does not need stand together in one line below; a step only the ERP plans, such as the size set, is added when it has a date.
  - A bar fills with the finished share: pieces of the order, kg for knitting, dyed fabric that reached cutting, trims items in house. Nobody types it; where no section counts a step the share stays empty until it is done.
  - Every production step shows ordered, produced up to today and balance: pieces, or kg for knitting and dyeing (owner, 2026-12-26). The status uses the factory's own words (File Due, Cut Run, PPM Done). Trims say what the store has in house, or without a store list what the trims report says is due; "ok" there means in house.
  - Colours are those of the whole ERP: green done, blue running, amber behind, red past its end date, pale planned. Behind (*assumed*): the start day is over and nothing is entered, or it ends within the days of the setting "T&A step shows as due before" and less is finished than the days that are gone.
  - *Assumed*: Slack Time is the days between the last fabric step and the start of cutting; Total Production Time runs from the first planned day to ex-factory; Cartoning is the finishing step of the ERP.
- Everybody reads the board, T&A and capacity; only Planning changes them.
- Capacity a day before Planning sets its own: printing 58,500 pcs (machines and tables 20,500, manual 35,000, heat press 3,000) and embroidery 7,300 pcs, from the factory's Print & Emb Capacity file. The fabric of a job without a fabric sheet is estimated as in Planning's Order Summary, kg per dozen: 2.5, and 3 for UTG, OVS, Sainsbury's and New Look men, 4 for New Look women, 4.5 for Only & Sons, 5 for ONLY sweat.

## Process loss: greige from finished kg (2026-12-27)
- Knitting and dyeing both use the factory's matrix of process loss (`apps/api/src/fabric-loss.ts`): the loss of the fabric, yarn count and shade, plus spandex, viscose, peach, brush, enzyme and AOP, and the small quantity of a colour. **Greige = finished / (1 - loss)**, rounded up. The percentages can be changed under Knitting → Capacity.
- A fabric or count the matrix does not have takes the nearest row, and the screen says "assumed". Enzyme is always counted (*assumed*): with it the matrix fits the factory's own knitting orders of 669 jobs (+13.4% against +13.6%).

## Sewing: board, hourly entry, jobs (2026-12-24)
Code: `apps/api/src/production/sewing.controller.ts`, `line.load.ts`, `apps/web/lib/sewing.ts`, `apps/web/components/sewing`.
- **Target of a line**: IE's released target, with the hours due so far (same figure as the IE screen). Where IE released none, the running line plan: day target ÷ normal hours × last hour entered, the full target on a past day. Two plans that meet on a day are one day of work (the larger target). No plan on Sundays and closed days.
- **Hours not entered**: gaps up to the last hour that any line has entered, at most the normal hours. A line with one figure for the whole day has none.
- **On the line** = input − sewn − rejects of that line, by job and colour. Input in hand uses the same limits as Cutting (red under half a day: *assumed, not confirmed*).
- Output on a line that did not get those pieces is saved with a warning. More than the pieces on the sewing floor is refused.
- A wrong hour is reversed with a reason; the hour is then empty and typed again.
- Reject % = rejected ÷ (good + rejected). DHU from line checks only, by the lines and jobs on the screen.
- **Late for shipment**: at the average output of the last 14 days (before that, the plan's target) sewing ends after the ship date. The board lists only jobs that are on the lines.

## Finishing, packing and shipment (2026-12-24)
Code: `apps/api/src/production/packing.controller.ts`, `packing.rules.ts`, `apps/web/lib/packing.ts`, `apps/web/components/packing`.
- **To pack = sewn − rejected in finishing or packing − packed** (owner, 2026-12-30: sewing output is counted after ironing, quality check and poly, so there is no separate "Finished" step; of old finishing entries only the rejects count); packed stock = packed − shipped. "Days here" follows first in, first out.
- **Purchase orders**: a shipment names the job and colour, not the PO. Shipped pieces fill the POs of the job by ship date, earliest first, unless the challan names the PO; packed for a PO = its packed pieces less its shipped ones. A PO counts as shipped at 97% of its quantity (same share as the T&A steps: *assumed, not confirmed*).
- **On time %** = pieces that left on or before the ship date of their PO ÷ shipped pieces with a ship date.
- **Final audit**: a failed audit stops the shipment until a passed re-audit or a written release by Quality. No audit gives a warning only. Goods with a failed audit do not count as packed for a PO.
- Colours: red = ship date passed or within 2 days, amber = within 7 days (*assumed, not confirmed*).
- **Packing is entered by purchase order, without size** (owner, 2026-12-30): one row per PO with the packed pieces; reject, carton numbers from-to, pieces per carton and block are optional and fill the Finished Goods Warehouse in the same entry. A correction takes the pieces and the cartons back together, unless the cartons were moved or loaded since.
- The colour is not asked. The server gives the pieces to the colours of the job: first what the PO still needs of each colour, then the others, never more than is sewn and not packed (*assumed, not confirmed*). Audit and shipment go on by colour.
- **Packed per PO** = what was entered under its number. Older pieces without a PO go to the POs by ship date, after what is known of each (its cartons, its shipments). Packing more than the PO is saved with a warning, more than is sewn is refused.
- New challan and the packing sheet save many rows together, or none. The Excel sheet of packing has the PO instead of the colour.
- PO numbers that the plan import made up (`REF-…`, `IMPORT-MASTER`) are not shown.
- Finished Goods Warehouse (2026-12-30): cartons are kept by purchase order as carton numbers from-to in a block. Blocks A to E are a list in Settings (Warehouse blocks). Entries are Put away, Move and Load; a row is cancelled with a reason, the newest first. A PO never gets more pieces into blocks than it has packed; a failed final audit stops the loading.
- Packing WIP = sewing output - packed. Sewing output is the good pieces of the lines without the rejects of finishing and packing. Ready for inspection = packed in full (share of a finished order) without a passed final audit.
- The board shows orders that ship this week or the next (Sunday to Saturday) and are not shipped, and everything that stands in a block. When all pieces of an order are shipped its cartons leave the blocks by themselves.
- PO numbers of the Bestseller brands (ONLY, ONLY & SONS, NAME IT) are NOF and 7 digits in the factory's shipment schedules; the made-up ones have 6.
- While Demo mode is on, the small label of the site (in full screen the end of the colour key), the location sheet and the bin cards say "Demo". No PO number does.
- Sewing floor: Overall or one floor for the whole page; it always opens on Sewing 2. The floors stand in a row of their own; figures shrink with their box, so seven digits fit (checked from 1024 px to a TV). Buyer boxes: ONLY, Name It, Only & Sons, OVS, UTG; the other buyers are in the totals and the Buyer filter. It is the floor that has sewn most of the job, before that the floor of its line plan.
- **Shipment schedule** (asked for by the owner, 30 December 2026): the button of the page reads the weekly Excel sheet of each NFL sewing floor (`apps/api/src/factory-files/ship-plan.ts`). PO, quantity, ship date, country, sewing and what is ready then come from the sheet, line by line; its hand-typed totals are not used. The newest sheet of a floor counts, an older one is refused, and entries made after it are added to it.
  - The board shows the orders of the sheet up to the end of next week, the late ones too. An order that is not in the sheet has left when its ship date is the day of the sheet or earlier.
  - "Ready for ship" is packed and passed, "Ready for inspection" is packed. Only the Sewing 3 sheet says this.
  - Where the sheet has no sewing figure, the sewing of the ERP goes to the orders of the job, first ship date first.
  - Jobs that the ERP does not know are named after the import and are not on the board.

## Yarn and knitting: stock, need, day sheet (2026-12-24)

- A program needs yarn for what is still to knit: `to knit − yarn given (net of returns)`. Yarn may go at most 10% over a program. Only a lot with QC passed and enough balance can be issued.
- A count has stock, reserved (what the programs still need) and free yarn. "Order for jobs" is what the programs lack after stock and orders on the way. "To buy for minimum" is what the two minimums lack (see "Yarn: minimum stock and requisitions of orders"). The two are shown apart and never cancel each other.
- A saved receipt, issue, return, production entry or inspection is not deleted: it is reversed with a reason and stays in the list. Production that the greige store has taken in cannot be reversed.
- A stock count sets the balance of a lot and needs a reason when it differs.
- Rejected kg cannot be delivered to the greige store. Production may go at most 10% over the program.
- Machine plan: programs of one machine follow each other by kg per day. On Sunday the knitting section runs one shift.
- Importing the knitting program again updates the lines that are there and adds the new ones; it reports open lines that the file does not have and leaves them alone.
- Dates are the factory's day (Dhaka); a date in the future is refused.
- Colours of a machine: red when a program ends after its T&A date or all of it is on hold, amber when it is free within 2 days, green otherwise, grey without a program.
- **Assumed, to be confirmed by the factory:** the 10% limits, one shift on Sunday, 2% reject as the red limit, 180 days as dead stock.

## Dyeing: board, day sheet, batches, report import (2026-12-24)

- The Finish Fabric Plan & Execution report gives the opening figures of a line; the entries of the ERP come on top. Importing a newer report updates the lines that are there and keeps their work orders, batches and results. Entries up to the report date are then in its figures and are not counted twice; an entry on or before that date is refused.
- An import removes lines that the factory took out of the report only when nobody worked on them here, and never more than 20% of the months in the file.
- A saved entry is not changed or deleted: it is reversed with a reason and stays in the list. A delivery can be reversed until the finished fabric store takes it in; dyeing only when nothing of it is delivered.
- Quantities that cannot be right are refused: dyed over 1.5 times the order (or over the greige received), more to QC or delivered than is dyed, more back than was sent. Weight changes in the process, so there is a margin of 10%.
- **Delivery is by batch (2026-12-25).** Each batch needs its own lab test pass and inspection pass, or a written release of that batch. A batch that passed never opens the next one of the same job and colour. With one batch waiting it is taken by itself; with more, the batch is chosen.
- A result covers only fabric that was dyed or received up to its day; the same batch dyed again needs a new check. Results of the whole colour from before this change still count for what was dyed up to their day. Entries that a newer report already has keep their batch.
- **Body, lycra rib and single jersey are counted apart.** The balance is the sum of the short parts, so more body never hides a short rib. A line is delivered when every part has 98% (of a small part, all but 2 kg). Kg saved without a part cover all parts alike. No more of a part is delivered than is dyed of it, with the margin of 10%.
- "Mark dyed" proposes the rib of a job as the order has it; it can be corrected before saving.
- `apps/api/src/dyeing/lots.ts` and `apps/web/lib/dye-lots.ts` are the same file; a test compares them.
- A delivery waits in the finished fabric store at once under its challan no.
- "Mark dyed" on a batch card books all its jobs. An issued card can be cancelled with a reason until it is dyed.
- Machine colours: red when a batch of an earlier day is not dyed, amber when a card of today is not issued, green when issued or dyed.
- "Late" is counted to the report date, or to the last entry when that is newer.
- **Program (2026-12-26)** has every column of the factory's "Finish Fabric Plan & Execution Status", figures of the report and entries of the ERP together (`lib/dyeing-program.ts`). Balance is minus where fabric is short; the total adds only the shortages. "Delivery pending" counts the days since dyeing while less than 90% of the order is delivered. What is still to do stands first, by its T&A end.
- Machine Loading has the factory's machine schedule as a table (one row per job of a batch). S.L: Plan, Run (card issued), OK (dyed). Assumed: "CC date" is a date typed on the batch.
- Report, Slot: required, delivered and balance per buyer in each slot of a program month. Report, Batch size: small to 300 kg, medium to 650, large above; several batch numbers in one cell of the report share its kg equally, one number on several jobs is a combined batch.
- **Assumed, to be confirmed by the factory:** the 1.5 times and 10% limits, 98% (or all but 2 kg) of every part as delivered, a rest under 3% of a batch as weight lost, 85% safe load, 2 batches a day per machine, 15% process loss before fabric counts as still at a subcontract factory, 90% / 70% as green / amber for deliveries in time.

## Orders: entry, POs, board (2026-12-24)
- An order needs buyer, style number and, for every PO, number, pcs and CCD. Nothing is filled in for the user and an incomplete order is refused (`order.rules.ts`; the form checks the same in `lib/order-entry.ts`). The style quantity is the sum of its POs.
- Colour × size may come later. When it is given it must be exactly the quantity, for the style or per PO; with a table for every PO, the style is their sum.
- A buyer's file (PDF, Excel, CSV) is only read into the form (`POST /orders/import/preview`); the user checks it and saves with the same `POST /orders`. After a file is read the page is a review (`OrderReview.tsx`, `lib/po-review.ts`), see "Jobs of an import" below. Fields open only with Edit. What the file does not say stays empty. The same file, or the same PO of the same style and buyer, is refused.
- What a buyer's PDF says is kept with the order (2026-12-25). Style and PO facts are in `sourceMetadata.sheet` (fabric, composition, GSM, labels and suppliers, payment, packing notes); every destination of a PO is a row of `PurchaseOrderDelivery` with its own pcs, CCD, cancel date, transport, boxes and colour × size. ONLY, NAME IT and ONLY & SONS share one reader (`bestseller.parser.ts`); OVS and UTG have their own. What cannot be read or does not add up is said, never filled in.
- The destinations must add up to the PO, and the CCD of the PO is the earliest of them. When the pcs of a PO change they are deleted, because the split is wrong; a new CCD moves the destinations that had the old one.
- Also collected since 2026-12-26: wash, shrinkage and seam twist limits, over shipment that the buyer takes, fit and style details, the measurement chart, warehouse date and the price of a PO or market where it differs. The measurement chart opens in the size set of Technical (nothing is saved there until Technical saves).
- CAD starts with the fabrics of the sheet (consumption stays empty) and the trims list with its label numbers, suppliers and quantities (`apps/web/lib/po-sheet.ts`), until the department saves its own.
- **Sub-brand and merchandiser** (owner, 27 December 2026): every job gets a sub-brand where its buyer has some, and the merchandiser follows from it; an import asks for no merchandiser. Typed by hand, the head and the admin may choose another one. The list holds only merchandisers who follow bulk jobs, no team leaders, no head and no department login (`merch/job-holders.ts`). ASSUMED: the merchandiser of a sub-brand is the one with most of its jobs of the last two months; who enters the order is taken when they are one of its people.
- **Size sets** (owner, 27 December 2026): the sizes of a typed order come from a set kept in Settings > Lists > Size sets ("OVS, age: 5-6, 6-7, 7-8"), and stand as the heading of the table; every size can still be changed.
- Order Entry opens with the buyer's file (choose or drop); typing by hand is behind a button (owner, 2026-12-26).
- **Pictures of the garment** (owner, 2026-12-26): the front is always needed, the back only when the garment has a print on its back ("Print on back"). A PDF gives the front by itself: the largest picture on the first page of the style (`order-import/pdf-pictures.ts`); it can be changed. An order is saved without them, but says which picture is due, also in the Picture column of Bulk Merchandising (`pictureOf` in `order.rules.ts`); jobs from the factory's reports are not asked for one. They are made small in the browser before they are sent, and are changed in the job panel (`PATCH /orders/styles/:id/pictures`). CAD and Technical see both.
- **One picture per job** (owner, 2026-12-26): the styles of a job are the same garment, so a job has one set of pictures, saved on all its styles (`jobPictures` in `lib/pictures.ts`). A "Top and bottom set" has pictures of the top and of the bottom (`topBottom`, `bottomImageUrl`, `bottomBackImageUrl`); the tick comes first and sets itself when the PO shows a set (OVS "Style: ... SET", or a top and a bottom in the name of the item, `isSet`; "btm" alone is the hem). Only the boxes that are needed are shown: the back with a print on it, the bottom in a set. The pcs of top and bottom are shown apart, each one per set. Quantities of a set are kept as the PO gives them, nothing is doubled: the factory's reports count a set as 2 pcs in one job (checked against a real PO). Which of the two the ERP should count is asked, not answered.
- **Jobs of an import** (owner, 2026-12-26): the style number is the buyer's, the job number the factory's own. Every style has a Job no. box with a suggestion; styles with the same number are one job (`lib/job-plan.ts`, server `order-jobs.ts`, `job-number.ts`). A style that was made before is offered as the next lot. The buyer comes from the file, never from the last order. An import that was not saved is offered, and a new file joins it only when the user says so. `POST /orders/jobs` saves all jobs of an import or none.
  - First page: per job the item with its picture, type, season, fabric, labels and trims; beside it the pcs of each colour, then pcs and shipment date of each PO. To the right: Colour and size, Shipment, Measurements, Buyer notes.
  - An order that is already a job is not saved again, also when that job came from the factory's reports (`knownJobs`). When earlier lots together have exactly the pcs of the file, the page asks if it is the same order.
  - The style number of UTG is its order number (BAD...), as in the factory's reports. Two such orders with one ship date are suggested as one job.
- **Print and embroidery** (owner, 2026-12-26): Order Entry says only whether there is a print and whether there is an embroidery. The type is Planning's, because the time depends on it.
- **Cutting by shipment date** (owner, 2026-12-26): the Shipment page, also in the job panel, adds the POs of the ticked dates together, colour by size, and prints it for Cutting (`lib/ship-cut.ts`, `ShipCut.tsx`). For every colour it shows Order, To cut and To input by the cutting matrix (see Lay plan). AOP and fabric wash can be ticked there.
- **Not settled, so not shown:** To cut = order + table B less the 3% that the sheet's note calls cutting wastage; To input = order + table C; embroidery alone counts like print (the sheet has no column for it).
- Real PO files and prices never go into the repository: tests use made-up sheets of the same layout.
- Job numbers are one running number. The next one starts after the highest job in the system, imported jobs included. A repeat is the same number with the next lot (2nd, 3rd).
- POs are added, changed or cancelled in the job panel with a reason (`PUT /orders/styles/:id/pos`); the history stays. A PO cannot go below its production lots, nor the style below the shipped pieces. A new quantity also changes the fabric need of the CAD step and the trims that are not ordered yet, and gives CAD a re-check task; a new first CCD gives Planning a T&A task. The trims store gets the list again.
- The board counts "still to ship" jobs in the work lists (45 days or less and not in production, lab dip, trims, missing data). Jobs whose ship date has passed are counted apart. A job is shipped at 97%.

## Sample room: board, progress, schedule (2026-12-24)
- One schedule holds the lines of the monthly Excel, the lines written by hand and the samples ordered in the ERP. A style and sample type that is in both the Excel and an ERP order of the same month is shown once, as the ERP order.
- "All open" is every undelivered sample plus what was delivered in the last 60 days. A line with status Approved or In stock is finished and never late (assumed).
- The sample room writes status, sewn quantity, place and delay reason of an ERP order in Daily Work or in the panel of the style; sending it to the buyer is a separate step. "Same for the other colours" changes all colours of a style; quantities follow only when the first colour is complete.
- The last step of a style (design, order, dates, sent, answer, decision) can be taken back with a reason by the department that saved it. The PP approval can be taken back until the file is handed over.
- Buyer limits are styles per month for development and SMS. An order above the limit is not refused: Sample Planning decides. Capacity on the board: 800 styles a month.
- Yarn for a sample goes to the yarn store as a normal requisition.
- Tables: `SampleOrderSheet` (makeStage, sewnQty and others), `SampleScheduleLine`. Code: `src/samples`, `src/merch/sample*`, `lib/sample-room.ts`.

### Sample Room: Dashboard, Daily Work, T&A (28 December 2026)
Asked by the owner as "sample and planning"; the design is Claude's. Rules: `apps/web/lib/sample-work.ts`, `apps/api/src/samples/schedule.rules.ts` (`roomStep`, `notYet`), `apps/api/src/merch/sample-step.ts`. Pages read the same samples as Merchandising > Sample.
- **Daily Work** (`/modules/sample-room`) has one list per step: pattern, knitting, dyeing, fabric in, trims in, cutting, print, embroidery, sewing, finishing, give to the merchandiser and send to buyer. To do: the steps before it are done. Coming: they are not. Done: the last seven days. Many samples are ticked at once with one day; print and embroidery also take the place, sending the DHL number.
- A tick saves the day of the step and moves the present status forward, never back. It is refused for a day in the future, and for goods that come back before they went out. A step is taken back only while no later step is saved. A sample that is ordered in the ERP and already sent is taken back in its own panel, with a reason.
- A colour is a line of its own in the monthly report, so colours that stand at different steps are separate lines in Daily Work. The cards of the Dashboard count samples, its table of sections counts the lines of Daily Work.
- **The status of the report wins over its days**: a sample "Fabric due" with a cutting day had its first pieces made before the rest. The steps after the status count as still to come.
- **Needed by** is the day of the T&A. While the T&A is not approved it is worked out from the lead times and marked "est.". Delayed: that day has passed, whether the step can be done now or still waits for the one before.
- The report says nothing about knitting, dyeing, pattern and trims. Knitting and dyeing are asked for SMS, PP and APP only, the other samples use fabric that is there (`SAMPLE_ROOM_MODULE.md`), unless Planning approved knitting days; they stand open until they are ticked or the fabric is in. A pattern is asked for only when the status is Pattern due, trims only for SMS and PP before the cutting or when somebody set them (assumed).
- Print or embroidery is asked for by what the report writes (Solid, Print, Emb., Print+Emb.), else by the T&A.
- Who ticks: the sample section and the admin. The bulk sections do not see these lists.

### Sample Knitting, Sample Dyeing, Cutting and Follow-up (28 December 2026)
Knitting and dyeing of samples are teams of their own; the sample section follows all of it in one place until the sample is ready (owner, 28 December 2026). The two teams share one sheet a month, the "Sample Fabric Production & Delivery Schedule", which the owner gave the same day. The ERP follows that sheet. Rules: `apps/api/src/samples/fabric.rules.ts`, `apps/web/lib/sample-fabric.ts`. The room pages were changed the same day, see the next heading: where the two differ, that one counts.
- **One line per style, sample type, colour and fabric**: body and rib are two lines. The kg are totals, as in the sheet. There is no "given to dyeing" (owner).
- **Sample types** have one name each, a list in Settings > Lists. Types made together are ticked in one drop-down and written with "+" ("Fit + PP"), always in the order they are made; the spellings of the sheets ("PPS", "Dev", "Fitting") become that name at import. The merchandiser can order Fit and PP as one sample: it is made, sent and answered once and counts for both steps.
- **Headings** are the same on every sample page: Fabric type, Sample type, Fabric required, Knitted, Dyed, Delivered, Balance (kg), T&A start, T&A end, Completed on, Subcontractor.
- **Balance**: knitting is order less production, dyeing is order less delivered; both against the one order quantity. A line whose batch or remarks begin with "Cancel" has no balance.
- **Dyed kg** is not in the sheet: what was knitted counts as dyed once a dyeing date, an outside factory or "Stock" stands there (assumed). A batch number alone is a plan.
- Tapes, collars and lace have yards or pieces and no kg. They have a list of their own, are never delayed and hold no step up, because the sheet mostly gives them no closing day.
- **T&A**: each section writes the start and the end of its own work, and its own end decides what is delayed. Knitting writes production, challan, closing day; dyeing writes batch, dyeing date, outside factory, delivered, AOP end, closing day. Order kg and remarks belong to both. Without a day, the day the last kg is written becomes the closing day.
- Refused: more delivered than knitted, finished work in the future, a T&A end before its start.
- **Excel import** ("Import Excel" on both pages): one month at a time, by the names of the sheets ("September-2026"). Importing again updates; a line changed in the ERP is kept. Text in a date cell ("ASAP", two days, a factory) stays as it is.
- An approved sample order sheet of the ERP gives its own lines, the kg by the pieces of the colours and the days from its T&A. A colour that is also in the imported sheet counts once.
- The kg reach the sample room by style, kind (SMS, PP, others) and colour, from the month before the sample was ordered on.
- Slot: what the sheet says, else by the T&A end (1 to 10, 11 to 20, the rest).
- Open: the machine schedule of sample dyeing.

### Sample Room and sample work orders, second round (owner, 28 December 2026)
Rules: `apps/api/src/samples/room.rules.ts`, `work-order.rules.ts`; the web reads the same files through `apps/web/lib/room.ts`. "Assumed" marks what the owner did not say.
- **Pages**: Dashboard, Work Order Requests (second, owner, 28 December 2026), Sample Follow-up, Daily Work (with Day plan and Target setting), Sample Quota, KPI, TV Board. No list stands on two pages, but the job list also stands at the bottom of the Dashboard, where it follows every filter (owner, 28 December 2026). The Dashboard's production comes from the factory's Production & Productivity report, imported there with the month targets of the KPI report: for a day in the report its figure wins over the sewing entries, and a target typed by Planning wins over the file. The report names no buyer, so these production figures are always those of the whole sample room. **Work Order Requests** is one page in the menu of Merchandising, Planning, Knitting, Dyeing, Printing, Embroidery and the Sample Room.
- **Work order**: the merchandiser makes one for many styles (their paper "Sample Fabric & Sample Garment Order Sheet"), Planning gives or accepts the automatic T&A and is the only one that approves in the ERP. Then Knitting, Dyeing, Print, Embroidery and the Sample Room accept it, one or all, or send it back with a reason. After one day without an answer it is red. Team leader and DGM sign the print by hand.
- **Expected delivery** is the first delivery date of the work order and never moves. The sample section writes the actual deliveries; there may be several, each with day and pcs. No DHL number.
- **Present status** stands per colour in one column and may be several words: Fabric Due, Comments Due, Pattern Due; then Need Cut; Print Send, Emb Send (solid skips them); Ready for Sewing; Sewing Running; Sewing Complete; Partial Delivery, Delivery Complete. "Cutting Plan" and "Sewing Plan" show what is in the plan of a day. Print and Embroidery mark their own ok on their page and the sample moves on.
- **Trims** have a column of their own, written by the Trims Store (its tab "Samples"). Any sample can have comments, so every ordered sample starts with Comments Due until it is ticked; a delivered salesman sample is not waited for, but its comments can be entered. Until all are in, a cut sample stays "Cut ok" or "Print / Emb. ok". A sample of the monthly report without any trims entry is not held up (assumed).
- **Daily Work**: stages and dates filter each other; earliest date first, on the same date PP first. Cutting is one tick, no pcs.
- **Day plan** (tab of Daily Work; owner, 28 December 2026): a graph of the days with styles and pcs; a click shows the jobs of that day. Only what is ready can be planned, for any day: Need Cut in the cutting plan, Ready for Sewing (and the rest of one that is running) in the sewing plan; the list shows nothing else and the server refuses it. A planned sample that goes back to an earlier status leaves the plan and its capacity, and stands in it again when it is ready (assumed). "Not planned" and the date are two separate choices. What was not done on its day stands under today. Every day, every line and all shown days together show their load: planned pcs / capacity, in %. Capacity is the target below. Sunday has none unless hours are typed for it. **Cutting** is planned the same way with its own capacity (owner, 28 December 2026; Target setting > Cutting capacity, the sample room can change every figure): PP, Fit and the other small samples count by style, 30 styles in 10 hours for Bestseller with 4 people and 10 for the other buyers with 2; salesman samples by pcs an hour: single jersey 50, viscose 40, sweat, terry and fleece 30, yarn dyed 25, cut and sew 25, cut by 4 people of their own. Styles and pcs are never added up: each sample counts with the time it takes, and the load is time needed / working hours. More people change the rate in proportion. Development, offer, size set, photo and test count like PP and Fit. Assumed: the pcs an hour are of the whole team. The kind of fabric comes from its name or a "Y/D" colour; otherwise from the GSM of the body fabric: up to 220 single jersey, above it sweat, terry, fleece (owner; that 220 itself is jersey is assumed). Without a GSM the item and the sub-brand tell, and else it is single jersey, and another rate can be chosen when the sample is planned. The columns follow their "Sample Sewing Plan" sheet.
- **Target** = rate x manpower x hours. Pcs per person per hour: Salesman 1.8, Salesman Line A 1.8, Line B 3.5, PP 0.6, Others 0.6, Others from NCL 0.6. One table, of sewing only (owner, 28 December 2026): it shows no production and nothing is entered there but manpower and overtime. Manpower is fixed: from the day it is typed until it is changed. Working hours are one field for all lines, 10 unless typed, valid from today on; one day can have its own hours, 0 closes it (owner, 28 December 2026). Cut ok and the sewn pcs are entered in the follow-up, for one sample or many ticked ones. The month target comes from Planning.
- **Buyer approval**: "Revised" orders the remake and counts against RFT; "PP ok" tells the merchandiser that the file can be handed over.
- **Picture**: given with the work order, right after the style number in the follow-up lists; until then a drawing of the kind of garment. A job shows its own picture first.
- The Sample Room changes only the T&A days of Cutting and Sewing.

## CAD: consumption, versions, board (2026-12-24)
- Consumption is given per style and part, in kg of finished fabric per dozen, either typed or worked out from the marker: length (m) × fabric width (inch × 0.0254) × GSM ÷ 1000 ÷ garments in the marker × 12. Wastage % is added on top. The server works out every figure again.
- A part may belong to some colours only. The kg of the order, the release to knitting and the printed sheet then count only those colours.
- **Lace** (owner, 27 December 2026): the merchandiser marks in Order Entry or in the job panel that a garment has lace. CAD then cannot confirm without the metres of lace per piece.
- There is one record. The CAD page and the job workflow save with the same function (`saveCad` in `src/merch/cad.link.ts`), which also fills the printed fabric order sheet and the fabric requirement that Planning reads.
- Each style is confirmed by itself. The CAD task of the job closes with its last style.
- A confirmed consumption is changed only with a reason. Every version is kept (`CadVersion`). When the fabric order sheet was already sent, the merchandiser and Planning get a task with the old and the new kg.
- A new order quantity opens a re-check of that style; the kg follow the quantity at once.
- Late: more than 2 days at CAD (assumed). Urgent: ships within 60 days (assumed). Cutting is over when it uses more than 2% above the consumption.
- Imported jobs that never went through the workflow are counted as "Old jobs", not as work to do. Saving a consumption for one opens its workflow.

## Technical: size set, PP meeting, points (2026-12-24)
- Pre-production: a department ticks that it has the file; Planning can tick for the others, but not for CAD (that tick is CAD's status of the job).
- Each check of the size set is OK or a problem. A problem needs a note, holds the size set open, and stays in the record with the day it was solved.
- Measurements are optional: sheet and garment per size with a tolerance. Outside the tolerance the size set ends only when it is written who accepted it.
- A PP meeting is called for a day and saved when it was held, with the departments that were there, the decisions and the points. A point has a department and a date, and is a task of that department: closing it on the task page or in the Technical panel is the same.
- A size set can be taken back with a reason until the meeting is held, the meeting until something is cut. Its open points are then cancelled.
- Urgent on the board: past the T&A date, or sewing within 7 days without a meeting (assumed). Held meetings stay 180 days for the report.
- Data: `MerchStep` (SIZE_SET, PP_MEETING) and `Task`; code in `src/technical`, `lib/technical.ts`.

## Buyer: one name, first column (2026-12-24)
- In every table that lists jobs, Buyer is the first column and Job the second. Sheets that are filled in per machine or sewing line keep that as their first column.
- ONLY PLAY and the other ONLY lines are the buyer ONLY. Every spelling in the factory's sheets ("BS-ONL-Main", "GBX T.M Lewin", "UTG-AF") is read as one name of the approved list. The list is `apps/web/lib/buyer.ts`; `apps/api/src/buyer-name.ts` is the same file and a test compares them.
- The migration `one_buyer_name` joins the double buyers of the orders. The name an order had stays in its `sourceMetadata.buyerBefore`, the other buyer rows are switched off, not deleted. A buyer that is only another spelling cannot be added again.
- The sample schedule shows the line ("ONL-JRSY Kids") as the brand. Monthly sample limits still go by line.

## Machines: list, need, breakdowns (2026-12-24)
- Per factory and machine type: own, rented and broken. The need of a day comes from the released IE bulletins, or the line plan, of the jobs sewing that day; short is looked at 7 days ahead (assumed).
- Anyone who works in production can report a broken machine. Maintenance starts and finishes the repair. Line-stop minutes × waiting people go to IE as lost time "Machine breakdown"; opening the repair again takes them back.
- Broken is the larger of the last daily report and the open reports (assumed). Red when a machine waits more than 30 minutes (assumed).
- The daily machine report Excel is read with a preview; the date in the sheet wins, and an older report does not change the quantity.
- Tables: `MaintenanceMachine`, `MachineBreakdown`; code in `src/maintenance`, `lib/machines.ts`.

## Job 360, entry status, reports (2026-12-24)
- Job 360 is `/jobs`: a board and a list of all jobs with stage, ship date, merchandiser, buyer and week filters. The old page with made-up jobs is gone; its address opens the real one.
- Entry status reads who saved what from each department's own tables and the change history. A department with daily work is behind after 2 days without an entry, the others after 7 (assumed).
- Reports can be cut by buyer and merchandiser. DHU and OQL are worked out again from the pieces of the chosen jobs.

## HR: attendance, licences, audits (2026-12-24)
- One sheet a day, all departments: roll, present, leave, late, overtime hours of all people together, joined, left. The roll comes from the last entry. A department saved with roll 0 is closed. The daily Excel is read with a preview, one sheet per day.
- Absent = roll − present − leave. Amber from 5%, red from 8% of the roll; overtime above 2 hours for one person is red (all assumed). Sunday is not counted as "not entered".
- People HR counted in sewing are shown next to the people IE counted on the lines.
- A licence is due 60 days before it ends; "Renewed" writes the new number and dates and keeps the old ones. An audit has points with a department and a date, open until what was done is written.
- Tables: `HrAttendance`, `ComplianceRecord`, `ComplianceFinding`; code in `src/hr`, `lib/hr.ts`. Everyone reads, role `HR` writes.

## Settings: limits and display (2026-12-24)
- The numbers called "assumed" in this document that decide colours, lists and limits are on Settings → Rules and limits: 33 of them, from the ship-date colours to absence. Everyone reads them; Management and the administrator change them. Quality and IE keep their own settings on their own pages.
- `apps/web/lib/limits.ts` holds names, units, defaults and borders; `apps/api/src/settings/limits.ts` is the same file and a test compares them. New code reads `LIMIT.x` when it needs the number, never a constant of its own.
- Only a value that differs from the default is stored (`FactoryLimit`). A page asks for the limits when it opens, at most every five minutes; the server reads them at start and with each request for them.
- Day or night, text size and the first page after sign-in belong to the user (`UserPreference`) and follow the user to every computer.
- Change history shows who changed limits, Quality and IE settings, lists, lines, buyers and users, with the values before and after.

## Settings: lists and theme (2026-12-26)
Asked for by the owner: buyers, suppliers of each section, items and more are added in Settings so that every drop-down has them; colours and theme can be chosen.
- **Settings → Lists** holds buyers, the suppliers of each section, forwarders, trims items, colours, reasons and places. Lists with a page of their own (lines, quality defects, trims items per buyer, SMV) are linked there, never copied.
- `apps/web/lib/lists.ts` names every list, who may change it (the department itself, Management, administrator) and its start values; `apps/api/src/settings/lists.ts` is the same file and a test compares them. Saved values are `ReferenceValue` rows. A new list: one line there, then `<Choice list="…">` for a text box (`cell` inside an entry sheet) or `useList('…')` for a `<select>`.
- `Choice` offers the list and names typed in saved records; any other name can still be typed. Who may change the list adds the typed name from the same box.
- Two spellings with the same letters are one value. A value is switched off, not deleted; a new name in the list does not change saved records. A few values the ERP itself reads (No defect, the sample places) cannot be changed.
- "Not in list" shows names that were typed in records, with how often, so they need not be written again. Lines of a pasted Excel column are added together.
- **Theme**: buttons and links, and the side menu, in a ready or any other colour; each user for themselves, Management for everyone. `lib/theme.ts` makes a chosen colour dark or light enough to read by day and by night. Status colours, TV boards and white prints never change.

## Tasks (2026-12-24)
- My Pending Work has the open tasks of the user and the department; everyone can look at all departments and the board. Only the owner, the department, who gave it or the administrator changes a task.
- A task that belongs to a step closes when the work is saved. The dated tasks of an approved T&A close from the entries of the floor and the stores at the share on Settings. Closing one of these by hand needs a reason, which is kept.
- **From section to section** (asked for by the owner, 2026-12-25): what one section has finished is pending at the next one, with the quantity, and nobody types it: yarn → knitting → greige store → dyeing → test and inspection → finished fabric store → cutting → print → embroidery → input → sewing → finishing → final inspection → shipment. An approved T&A puts the dates on all of them; until the section before delivers, the work is under "Coming" and is not counted.
- A task closes when the section has done its share. A corrected entry opens it again. Closed by hand it stays closed.
- A cancelled order has no pending work; opened again, the same tasks come back. Work somebody gave by hand stays open.
- Assumed, not confirmed: the trims list and the lab dips are merchandising's work from the day of the PO; input belongs to Cutting; shipment waits for a passed or released final inspection.
- Late: after its date, or without a date after 5 days; "do now" 2 days before, or after 2 days of waiting (both on Settings).
- Anyone can give a task to a department or a person, with a job and a date. "Open the work" opens the department's page with the job already searched: every page with filters reads `?q=` from the address.
- Code: `src/tasks`, `lib/tasks.ts`, `lib/task-modules.ts` (which page a task opens). The steps, their department and date are one table: `FLOW` in `src/tasks/flow.rules.ts`.

## Production Lots, Forms & Print, Excel Import, Sub-contract (2026-12-24)

- **Lots**: a job is divided by PO, colour and size; no piece goes into two lots. One lot has one ship date. Draft, approved, released; a cancelled lot gives its pieces back. Only the merchandiser of the job, the merchandising head or admin makes and moves lots.
- **Forms & Print** has no forms to fill in any more. Every paper (CAD consumption, fabric order sheet, T&A plan, size set and PP meeting, sample order sheet) is printed from the saved work, whole job or one lot. "Edit this print" changes only the paper, not the ERP. Papers saved in the old forms can still be opened.
- **Excel Import** knows four reports: order master, T&A plan and execution, cutting/print/input, IE bulletins. The Finish Fabric report is imported on the Dyeing page. Who may import: `IMPORT_ROLES` in `apps/api/src/imports.ts` (assumed: Planning and Management all; merchandising head the first two; Cutting and IE their own).
- A file is first read and checked: new jobs, jobs to update, rows left out. Saving is all or nothing, one import at a time. Orders made by an import belong to the user who saved it.
- **Taking an import back** puts back what it changed. A job that was changed or worked on afterwards stays as it is and is named; nobody's work is deleted.
- **Sub-contract** board: suppliers with the pieces they hold; red = past the return date, amber = due by tomorrow.

## Prints and TV boards (2026-12-24)

- **Every print** is black on white, also when the screen is in night mode. On top: logo, Northern Fashions Limited, kind of document with its number, print date and time (Dhaka), and the last update where the paper has one. The one head is `apps/web/components/print/PrintHead.tsx`; do not make a second one.
- A slip or report that opens from a screen uses `PrintView`. Papers under `/print/...` are always in day colours. A page printed straight from the screen (Print button or Ctrl+P) gets its head from `PagePrintHead` in `Shell.tsx`; menus, buttons and filters are left out, colour stays only in charts and bars, and pages are numbered.
- Company forms (fabric order, T&A, sample order) are A4 portrait, everything else A4 landscape. The sewing line Gantt prints only the lines with work, all shown days on one page width.
- **Department boards** use `components/tv/TvBoard.tsx`. Full screen fits every TV and Back on the remote leaves it; `?full=1` at the end of the address opens the board in full screen.
- **Trims Store, Receive & Issue** (2026-12-26): one page. A job shows its items once, with a box for what comes in and one for what goes out; one save books what was typed, the receipt first. Only what is already in stock can be issued. No receipt without a challan number (screen and server; receipts saved earlier stay). The + beside a challan opens the items of the job: the ticked ones get the same number. "Lot" gives an item one more receipt, each with its own date, challan and quantity. The issue has its own date, which cannot be before the goods came. "Issue all" takes all stock, the oldest receipt first; single quantities can be lowered before saving. Stock is a page of its own.
- **Trims item, colour, measurement** (2026-12-26): three columns everywhere in the Trims Store (`lib/trims-name.ts`): the width of an elastic, the thickness and metres per cone of a thread, the size of a carton. `itemName` stays stored as it was, because the ledger, gate passes and the next import find goods by it. On the TV, colour and measurement stand under the name.
- **Trims required quantity** (2026-12-26): Required = garment order quantity x per piece x (1 + extra %) (`lib/trims-need.ts`). An item for some colours only has its own order quantity. Pieces are rounded up; a gross is 144 pieces. Cones and rolls are entered as a quantity: what one of them holds belongs to Technical. Nobody's figure is guessed: without a number per piece the entered quantity stays. Balance with a plus is what came in above Required. An empty extra % is filled with the factory's figure from its matrix of 04-Aug-22 (`usualExtraPct`, the only place for it): sewing items 3% up to 1,200 pieces of the item's order quantity and 2% above, finishing and packing items 1%; it can be changed by hand.
- **Fixed racks and shelves** (2026-12-26, newer than "any item on any shelf"): Locations > Fixed places holds the rack and shelf of an item, or of a whole type such as "All labels", per buyer or for all buyers (`lib/trims-places.ts`). Receiving fills the place in and it can be changed from the drop-down. Goods nobody has placed yet are suggested there; a place a person gave is never moved. Without an entry the suggestion works as before.
- **Import items** (2026-12-26): goods from abroad carry the mark `imported` (job form, item panel, later the merchandiser's checklist). Jobs > Imported lists the jobs that have them.
- **Merchandiser's checklist (BOM)** (2026-12-26): made on Merchandising > Checklist (BOM), in the columns of the factory's "Accessories & Others Check List" (`components/merch/ChecklistForm.tsx`, `lib/checklist.ts`). It is the job's one trims list (`TrimsChecklist`): the job panel shows it, the store gets it, work orders are made from it. Nothing of the head is typed again.
  - Item, colour and measurement are columns of their own. An item may go on one garment colour only; "One row per colour" splits a row. Required = garments x per piece x (1 + extra %). Without a per piece figure (thread, cartons) the quantity is typed and stays when the order changes.
  - The extra % starts with the factory's matrix (`usualExtraPct` in `lib/trims-need.ts`), worked out for every colour by its own pieces, and can be changed. The Trims Store asks for the number of garment colours, because its order quantity is of all colours together.
  - Import item: goods from abroad. The mark goes to the store with the list. An Excel sheet marks them in a column "Import item", or with the word import in the item, supplier or remarks.
  - A start is the buyer's common items, a copy of another job, or the merchandiser's Excel sheet. Print and Excel have the factory's form; the store's Import Excel reads that Excel, which is the way to the store while the site has no server.
  - **Planning approves it before the store gets it** (2026-12-29): the merchandiser submits, the list stands in Central Planning > Pending Approval > Checklist, and Planning approves it (one or many) or returns it with a reason. Trims are ordered only from an approved list. A list changed while it is with Planning is taken back and must be submitted again.
- **New Checklists** (2026-12-29): the page after the Dashboard of the Trims Store holds the approved lists that the store has not accepted, with the number waiting beside its name. Cards (pending, ship date near, quantity missing, imported items, returned) and buyers with their numbers filter the list, both together. Accept puts the job in Jobs; Return needs a reason and goes to the merchandiser, whose corrected list passes Planning again. Until it is accepted a job is not counted in the store, unless goods have come in for it.
  - On the free site the store is kept in the browser, so a list approved there reaches the store in the same browser only (`lib/trims-arrival.ts`), and the store's Return does not reach merchandising. With the server both work between all computers.
- **Merchandising checklist (BOM) import** (2026-12-26): Trims Store > Jobs > Import Excel, or the link on Excel Import, reads the merchandisers' "Accessories & Others Check List" (`lib/trims-checklist.ts`): one sheet or hundreds, any number of rows, columns found by their headings. The review shows every job and item before anything is saved.
  - A line without quantity, colour, supplier or booking is not in that job and is left out. "As Per PO sheet" comes in as Quantity missing. Prices beside the table are not read, and receipts are entered in the store only.
  - Job numbers and item names follow the store ("BSONL90315-7th Lot" is 90315 7th, "Price Ticket" is Price Sticker). A job on several sheets counts with its newest one.
  - In a job that the store has, its items, stock and places stay. Missing items are added, and an item without quantity gets one. The same file again changes nothing; a newer checklist changes only items that came from a checklist.
  - New job > Import checklist (2026-12-29): the same reader fills the form (head and items) and nothing is saved before Save. A file with several jobs asks for the job. A job number that the store has opens that job with the checklist added, never a second one. The saved job is the one the import would make, so a corrected checklist finds its items again.
  - Old jobs are listed but not ticked: shipped, a month past the ship date, or unknown to the ERP with a sheet older than four months (*assumed*). The person can tick them all.
  - A list imported by the store itself comes in as received, without Planning's approval.
- **Quantity missing** (2026-12-29): the amber button on top of Trims Store > Jobs counts the jobs that have items without a required quantity; goods reused from another job do not count. It lists these items of all jobs, the next ship date on top and passed ones last; the quantity is typed there (order qty, per piece, quantity, extra %) and Enter saves all typed lines at once. Typed lines wait while another tab is open. A quantity entered by the store (`consumptionSource` STORE) stays when a checklist or a monthly sheet with a blank there, or without the item, is imported again.
- **Items ticked in Receive & Issue** (2026-12-29): Fill puts the balance or the stock into the ticked items only (without a tick into all), oldest receipt first and never above the stock. The total stands beside Save, and all of them go on one gate pass. Unticking clears the issue quantity.
- **Bin cards in one print** (2026-12-29): from the ticked items of a job, from ticked jobs, or with "Print bin cards" on Jobs, always over a list of all items of these jobs (`BinCardList.tsx`). What is not needed is unticked there; the total of cards and pages stands on top. The print goes job by job, inside a job by rack, 500 cards at most. Without ticked jobs the list opens with every job shown and nothing ticked.
- **History of the Trims Store** (2026-12-29): Receipt History (with the receipts of the Excel sheets), Delivery History (a cancelled gate pass did not happen) and All (every line of the ledger). Grouped by date, buyer, job, item, supplier or receiver; from and to; Excel and print. A job panel shows its own steps from the requisition to the closing. Quantities of different units are never added (`qtyText` in `lib/trims-history.ts`). Stock has the same groups; by supplier it starts with the goods that are due.
- **Closing a job in the Trims Store** (2026-12-29): the store closes alone. Received + borrowed - lent - issued + returned from the line = left. The store enters what it counted; a difference needs a reason and is booked as a stock count. The rest of each item goes to Reuse (default), back to the supplier, or is damage with a reason. Before the shipment is finished closing needs a reason; goods still due must be marked as not coming. Ready to close = accepted, not closed, and shipped by the orders of the ERP (97% of the quantity); for a job the ERP does not know, its ship date has passed (*assumed*). A closed job takes no more receipts or issues; its rest can still be moved to another job and a loan can still come back. Only the Trims Store Head or an administrator reopens it. A newer list approved by Planning reopens it by itself.
- **Reuse** (2026-12-29): what is left at closing, what came back from the line, and what came in above Required. Cards with the quantity per type filter the list. Goods go onto an item of the new job with the same unit, or become a new item there.
- **Loan between jobs** (2026-12-29): written once, both jobs show it (`lib/trims-loans.ts`). Stock goes down with the giver and up with the taker; Required and Received stay as they are on both. Part of a loan can be returned. Settle = no return: the goods then count as received by the taker, and the giver has them to buy again. Borrowed goods cannot be lent on. The screen warns when the giver needs the goods itself, and when labels, tags, poly or cartons go to another buyer's job. Reuse > Loans has open, older than 7 days (*assumed*), returned, settled, and given and taken per merchandiser; merchandisers see the open ones on Trims Order (BOM) > Loans.
- **TV of a store** (2026-12-26): on a TV the login of the Trims Store and of the Finished Fabric Store opens the store's board in full screen (`lib/tv.ts`). Back on the remote closes the search or panel first, then the full screen; then the menus are there. Opening Finished Fabric Store from the menu on a TV shows the board again. The board gets new figures every two minutes.
- **First page after sign-in** (owner, 30 December 2026): every login opens the dashboard of its own section, on a PC, a phone and a TV: Sewing the Sewing Lines, Finishing the Finished Goods Warehouse, Shipment the Shipment page, administrator and management the Executive Dashboard, the others the Dashboard or first page of their section (`homeOf` in `lib/navigation.ts`). Never the page of the person who used the browser before. A first page chosen in Settings goes before it. On a TV Sewing opens the floor board and Finishing the warehouse, both in full screen. A TV that is switched on goes straight to the board of the login it has, without the sign-in page (free site, `demo-site/page.js`).

## Follow-up, execution summary, ship date, sample steps (2026-12-25)

- **Follow-up, Shipment** (Central Planning): one line per job from fabric to shipment: balance, total and the pieces of one day at every stage, the stage it waits at, and the ship date.
- **Factory ship date**: the buyer's date stays on the PO. Planning, Shipment, the merchandising head and Management can give the factory's own date, with a reason; every change stays in the history. A revised date from the shipment meeting is saved as this date. (Assumed: who may change it.)
- **Cancelled order**: only before anything is shipped, with a reason. It leaves the planning board, capacity and shipment lists, stays in the follow-up under "Cancelled", and can be opened again.
- **Execution Summary**: every section against its T&A end date by slot (day 1 to 10, 11 to 20, the rest), month, buyer, merchandiser and factory or floor. Knitting and dyeing in kg per job, colour and fabric; the others in pcs per job. Balance adds only what is short; an excess never hides another job's shortage. T&A passed = complete on or before the date; failed = complete later, or open after the date. "Needed a day" is the balance due up to the end of the slot over the days that are left. Where most finished work has no day (totals from the reports, as in knitting and dyeing) no share "passed" is shown, only how many are late.
- **Shipment**: a challan names its mode (Sea, Air, Sea-Air, Road) and each row its PO. Pieces without a PO fill the POs by ship date, as before. The Challans tab is the daily export report; the Excel import reads "PO No" and "Mode".
- **Sample steps**: pattern, fabric, trims, cut, sent to and back from print and embroidery (and where), sewing start. The dates give the status; a status that a person picks afterwards stays. The schedule import reads the notes of the sheet: "Fok 28.07." fabric, "Cut ok 30.06." cut, "P . S 02.08." print, "Emb . S 17.07." embroidery; a mock-up is not counted.
- Code: `src/management/execution.*`, `src/planning-records/ship-plan.ts`, `lib/execution.ts`, `lib/follow-up.ts`, `lib/sample-track.ts`.

## Quality of every section, floor entry, report centre, Quality 360, Job 360 (2026-12-25)
- **Floor Entry** (`/modules/floor-entry`) is the page for the phone. A login sees only the forms of its section: Cutting QC, Print QC, Sewing QC and Finishing QC have their own roles; Quality enters everything; IE, Sewing and Maintenance enter stoppages. Everybody cancels only their own entries, with a reason; Quality can cancel any check.
- Every check is kept once, with the job (`SectionCheck`, `QualityCheck`, `KnitInspection`, `NeedleLog`): knitting, fabric, cut panels, print, embroidery, cutting faults found in sewing, in line, in line by buyer, end line, line audit, finishing, pre-final, final inspection, broken needles. All reports, Quality 360 and Job 360 read these; nothing is typed twice.
- The **line audit** (OQL on the line, per lot) is not the **final inspection**. Only the final inspection can stop a shipment. A lot of the line audit passes by AQL 1.5 (80 pieces: at most 3 defective), the rule that NFL Live already uses; pre-final and final inspection by AQL 2.5.
- DHU = defects / checked. OQL = all defects / checked. They are never mixed: DHU comes from running checks, OQL from inspections of a lot. The final fabric inspection entered on the phone also releases or holds the batch at the dyeing desk (the batch is chosen when more than one waits).
- Defect names and the 28 lost time reasons are those of the factory's own sheets. Lost minutes = minutes the line stood × people.
- **Reports** (`lib/report-center.ts`): one format for quality, IE and production: day, week (Monday to Sunday), month or year, the period before beside it, charts, table with totals, Excel and print with signatures. A new report is one function that returns figures, charts, columns and rows. Every rate is worked out from added-up pieces or minutes. A year is shown by month, and the running year is compared with the same part of the year before.
- **Quality 360** shows one job, quality only. **Job 360** shows everything of one job: order and POs, the T&A plan beside the real start and end of every step, production of every day, sewing lines with target, efficiency, lost time and changeovers, fabric by day, lab dip and test results, quality, trims and challans.
- **Summary** of Job 360 (owner, 2026-12-27) says what the order is: order, packed, shipped and balance to ship, ship date, buyer, brand, style, item, factory, merchandiser, POs, print, SMV, line, present status, the fabrics (type, composition, yarn, GSM, dia, kg), the picture of the job (of the order, else of its sample) and the order quantity by colour and size with the total below. Where the reports brought no sizes or colours it says "Sizes not entered" or "Colours not entered". How far the work is stands under Order completion, never here. No prices. The company on top of the page is Northern Fashions Ltd.; the factory of the job is always written with its name before it ("Factory NCL").
- **Job 360, order of the tabs** (owner, 27 December 2026, 22:37): Summary, Order completion, T&A, Garments Production Summary, Garments Performance, Knitting & Dyeing Status, Dyeing & Testing Lab, Quality. "Trims & samples" is gone; the check of the accessories stands under Quality. Old addresses (`?tab=sewing`, `?tab=materials`) still open.
  - **Summary:** the picture of the item first and large (to look at only here and in Pending Approval; it is added on the pages of Merchandising: owner, 31 December 2026), then the order; quantity by colour and size, and by PO, colour and size with the total of every PO; all papers and reports of the job, whichever section added them. MMC, artwork and PP comments are red while missing.
  - **Reports of the sections** are job files of their own kinds: test, lab dip, fabric, inspection, PP meeting and trims check report. The section that makes one may add it; everybody signed in may open it.
  - **Garments Production Summary:** extra cut = cut less order; input balance = cut less print and embroidery rejects less input. Print and embroidery columns only where the job has them.
  - **Cutting consumption:** actual kg a dozen = kg used ÷ pieces cut from fabric with an entered weight (rejects included) × 12, against the consumption of CAD. Excess ordered = fabric sheet less CAD consumption × pieces to cut with the extra cutting. The store keeps kg by job, so for a job of several styles its figures stand with the first.
  - **Sewing line performance:** line hours = person minutes ÷ people ÷ 60. Cost to sew = person minutes × cost per minute. CM taken = CM a dozen ÷ 12 × the same pieces; the CM is that of the cost sheet, else of the CM chart. Break-even efficiency = SMV × cost per minute ÷ CM of a piece; break-even output an hour = people × 60 × cost per minute ÷ CM of a piece. IE or Management enters the cost per minute (Tk, and Tk per dollar) under SMV & CM; nothing is assumed before that. Cost and CM show only to IE, Merchandising, Management and Admin.
  - **Knitting & Dyeing Status:** machines, batches, cutting lots; one shade check that is not right is one reprocess, also when it got only a topping.
  - **Dyeing & Testing Lab:** the dyeing lab enters Pantone, lab dip number and approved shade; submit and approval day come by themselves. The testing lab marks only the tests that apply (physical, colour fastness, chemical, composition), each with result and requirement; the requirement of the buyer's last test comes back by itself. A test without a mark is "N/A", never a pass.
  - **Quality** in two divisions, with the PP meeting and the accessories beside them. A check that is due and has no entry says "Not entered". New checks in Floor Entry: print and embroidery in line and audit, sewing and finishing early audit, packing. RFT = pieces without a defect ÷ checked at the end line. Early, print and embroidery audits pass by AQL 2.5 (assumed, not confirmed by the owner). Operators with defects, repair and spots come from the line entries of NFL Live.
- **Order completion** (asked for by the owner, 2026-12-27) is a view of its own in Job 360, one chart per style: sections downwards, time to the right, the finished part in % in every bar. Beside every section stand its T&A days, its actual days and the result: on time, days early, days late. A bar stands on the T&A days, on the real days where the T&A has none; the thin line under it is the actual, red from the day the T&A was over. Pieces are the real count against the order. Cutting, sewing, finishing and ex-factory always have a row; ex-factory without a T&A day stands on the CCD and says so. Under the mouse a row shows its pop-up: every colour with order, made, balance and present status; a click or a tap keeps it open, "Details" goes to the entries (`lib/tna-view.ts`, `components/management/OrderCompletion.tsx`, `StepPopup.tsx`).
- In the T&A list a date typed by Planning wins over the date from the entries. A step that is done without a known day shows no delay. The first plan stays visible, struck out, when an approved date was moved.
- Output from the MIS file is marked "MIS file" in Job 360 and does not count in "Production by day".
- **Cutting, print and embroidery** have one quality report each, their end line, in the shape of the sewing end line: table or machine, job, colour, checked, OK, defective, every defect in its column, DHU, and the hours of the day.
- **Defects by stage** in Quality 360 and Job 360: every defect of a job and the stage that found it. It stays after the shipment.

## NFL Live feeds the ERP, and both ways of entry are open (2026-12-25)
- The floor may enter in NFL Live or in the ERP's own section form, as it likes; every form of both stays open (the owner's decision of 2026-12-25). Nothing has to be entered twice. The server reads NFL Live every five minutes and writes it into the same tables as the ERP's own forms, so all daily, weekly, monthly and yearly reports, Quality 360 and Job 360 follow by themselves. Nothing is ever written to NFL Live.
- It is on when the server has a read-only key: the path of a Google service account file (role Cloud Datastore Viewer on the project of NFL Live) in `NFL_LIVE_KEY_FILE`. On the factory server the file `data\nfl-live-key.json` is enough (local-server/README.md). `NFL_LIVE_FROM` is the first day to read (default: first of this month). The key is never put in the repository. The free site has no server; it gets the entries another way (next point).
- **The free site, within seconds (yes of the owner on 2026-12-31):** NFL Live sends every saved entry itself, as locked text, to the Firebase Realtime Database of the site (`database.rules.json`, `live`), and every open page of the ERP and every TV takes it from there. The place and the key come from the factory's data; NFL Live gets them when its Admin opens it once inside the ERP. What an older phone did not send, another device with NFL Live open sends within a minute.
- **Real and demo figures do not mix on a line:** from the first entry of a sewing line in NFL Live on, that line shows only what was entered; an hour without an entry stays empty, a day without an entry says "No entry". Lines that are not entered there yet keep their demo figures. Pieces given to the line (input) still come from the ERP.
- A job chosen for an unknown job number counts on all computers.
- Only the server reads, and only what changed, because the whole factory shares the free 50,000 reads a day of that database.
- Hourly output, in line, end line, line audit, stoppages, targets, and cutting, print, embroidery, finishing and pre-final checks.
- What is in both places counts once, and the ERP entry is the one that counts:
  - Output and checks: the same line (or table) and hour. An ERP entry without an hour covers the whole day of that job on that line. The other hours still come from NFL Live.
  - Stoppages: the same line and hour; without an hour, the same reason. A stoppage file that was read in covers its line and day.
  - Target: a day plan given in the ERP covers that line and day. The same for the people of the line.
  - A cutting, print, embroidery, finishing or pre-final check without a table in the ERP covers that job on any table.
- It is counted anew when the ERP entry is saved, and when it is reversed or cancelled NFL Live's figure is back at once. **NFL Live Data** (under Settings and imports) shows how many entries are in both.
- An entry of NFL Live is corrected there and the ERP follows, or the right figure is entered in the ERP.
- A job number that the ERP does not know waits on NFL Live Data until somebody chooses the job; the reports say how many entries wait.
- NFL Live has no colour of the pieces: output goes to the colours of the job in the order of their input to the line. The total of the job is exact. When a record has `color`, that is used.
- Shift B of a line is hour 9 to 16 of the same ERP line; it is not overtime.
- Fields that a cutting, print or embroidery check in NFL Live (`quality_entries`) needs: `floor` (Cutting, Print or Embroidery), `lineId` (table or machine), `date`, `hourSlot`, `jobNo`, `checkedGarments`, `defectiveGarments`, `totalDefects`, `defects` (`defectType`, `count`), `timestamp`; helpful: `color`, `styleNo`, `lotQty`.
- Code: `apps/api/src/nfl-live`.

## Two factories: NFL and NCL (2026-12-25)
- NFL is Northern Fashions Limited, NCL is Northern Clothing Limited. Each has its own cutting, sewing and finishing, with what those need: quality, IE, print and embroidery follow-up, machines, attendance, production reports. Everything else (merchandising, samples, CAD, technical, yarn, knitting, dyeing, laboratory, stores) is central and works for both.
- Every page of those sections, and planning, shipment, follow-up, lead time, jobs and management, has the **Factory** filter (`components/ui/FactorySelect.tsx`), the first list before shipment week. Central pages do not have it.
- A row belongs to the factory of the line or floor where its pieces are; without one, to the factory of its line plan (`factoryOf` in `lib/quality.ts`, `planFactory` in the API). A job without a line plan has no factory yet and shows only under All factories.
- Another factory clears the chosen floor and line. The floor and line lists then hold only that factory's.
- The choice stays on the device from one floor page to the next. Planning, bulletins, jobs, lead time and management always open with All factories, so that a job still waiting for a plan is not hidden there.
- A floor TV keeps one factory with `/floor-display?factory=NCL`, one floor with `&floor=`.
- On the management dashboard the filter covers orders, floor, quality and production. Fabric stock and waiting tasks stay for both factories together.

## The factory's own reports fill every section (2026-12-25)
- **Factory Reports** (under Excel Import) takes the Excel reports that the sections keep, many files or a folder at once. A report is known by its form, not by its file name. **Update ERP** then joins all of them by job number and writes each part into its own section. Nothing is typed again.
- The same reports again, tomorrow or in two months, bring every section up to date. Nothing doubles: rows that came from reports are written new each time, what somebody entered in the ERP stays and counts once. A file that is older than the one that is here is not used.
- A job is taken when only one section has it. Lots are separate jobs, "50001 2nd".
- Quantities: cutting, print and input from the Cutting, Print & Input Summary; sewing by day and line from the MIS; shipment from the export report, what left before it from the execution summary. A job with input and no sewing figure counts as sewn, but for one day's work of its line. No step has more than the step before it. **Cutting's own count of the cut pieces is never raised** (2026-12-27): pieces sewn or exported above it are not taken. The one exception (2027-01-02): when the Cutting report lists less than 90% of the job's order and the other reports have more sewn than it has cut, a colour is missing in it. The pieces it leaves out then come from the execution report (or the MIS) as their own colour, "Not in Cutting report", and Job 360 shows *Check*. Input goes up to the sewn pieces when the input sheet is behind. An export finds its job by any name the style has in any report, also "BAD…mamaAJ" for "BAD…AJ" and a name with up to three signs more. What still finds no job, what is above the order or the cut pieces, and what two reports say differently is listed on the page under **Reports that differ**.
- Work from before the daily reports begin stands as one entry, "Brought forward from the reports", on the day of the T&A; without one, a few days before the next step.
- **Counted as shipped** (person, 2026-12-25): jobs with a ship date up to the day that is set on the page (now 19 December 2026, the end of week 51 in the T&A report) have left the factory. A job with an extension goes by its new date. A job on "Cut Ok" with no pieces at all and a ship date that is over was emptied in the T&A report because it is finished: shipped too. These shipments say "Assumed shipped"; an export report that has them takes their place. A job that is on a line on the last MIS day, or still in the line plan, is not counted (*assumed*).
- **Finishing and packing** are in no report. *Assumed:* a garment is packed the day after it is sewn, so the last day's sewing is the packing WIP and the rest waits packed for its shipment.
- When only the fabric plan has the colours of a job, its pieces are shared over them by kg.
- Merchandisers named in the reports become people of the ERP without a sign-in. Users & Masters can open it.
- **Backup & clear** (administrator): the backup is downloaded first, then the job data goes out and the reports come in again. Trims Store, yarn, HR, users and masters stay. The backup can be put back.
- Yarn stock, the knitting machine program and the CM chart are taken on the same page. A newer yarn stock corrects only lots without entries of their own.
- **SMV & CM, Months**: orders by month of shipment or sewing in pieces, sewing hours and CM by the chart. A job without SMV counts with the average of its buyer, and the share of those pieces is shown.
- Code: `apps/api/src/factory-files`.

## Dates, weeks, labels and the present status (person, 2026-12-26)
- Dates stand as **26-Dec-26** on every screen, print and Excel file. Tables sort them by the calendar.
- **T&A filter** (their wish of 26 December 2026) on every section page beside shipment month and week. The date is the last day of that section's own step: Cutting has the cutting end, Printing the printing end, and so on; Finishing the finishing end, Shipment the ex-factory date (without one the buyer's date), Quality the final inspection, Technical the PP meeting, CAD the file handover, IE the sewing end. Knitting, yarn, dyeing and the fabric stores take the date of each line. Planning, follow-up, merchandising and Job 360 take the first step that is still open.
- **The order of a page** (their wish of 26 December 2026): dashboard on top, under it the one-click buttons, then the filters, then the list.
- **One-click filter buttons** (their wish of 26 December 2026) above the lists of the sections, each with its count. Fabric counts as in from 97% of the need; "ships in 14 days" and "sewing in 7 days" count from today and leave out what is finished. Details: "One-click buttons" in docs/UX-STANDARD.md.
  - **T&A over**: the last day has passed and the step is not finished, the same "late" as in the Execution Summary (dyeing: as "Late" on the dyeing page). **No T&A date**: open work without a date.
  - **Slots**: day 1 to 10, 11 to 20 and the rest, written Jan S1, Jan S2, Jan S3, with the full dates on hover (owner, 2026-12-30). Past slots stand below the coming ones.
  - The Trims Store does not have it: its jobs only know their shipment date.
- Shipment weeks are **W1, W2, W3**, with the number of the T&A report (Excel WEEKNUM of the ship date): Sunday to Saturday, 1 January is always in W1. This also holds in the Trims Store filter. The weekly production reports keep Monday to Sunday.
- **Settings, Formats and labels**: management picks the date and week format and gives own names to table headings, status words, figures and fields, for the whole factory. The words to choose from are collected before each build (`apps/web/scripts/label-list.mjs`). Changes are in the change history.
- **Present Status** replaces "Waits at" in the follow-up and stands in the T&A list, the job lists and on the Gantt. The old Status column (ship date passed, late for shipment ...) is hidden there as Shipment Status, in Columns; its cards and filter stay. Nobody types it (`presentStatus` in `management.rules.ts`):
  - Bulk Merchandising shows it too, in place of the stage of the papers. On the Order board and in Order Workflow a job with cut pieces is In production and one that has left is Shipped, whatever papers are missing; lab dip and trims are asked only before cutting.
  - Before cutting it is the text of the T&A report (File Due, Need Test Cut, PPM Due...) until the file, size set or PP meeting step in the ERP is further.
  - After that it comes from the entries: Cut Run / Cut Ok, Print Run / Print Ok, Emb Run / Emb Ok, Sewing Running / Sewing Completed, Part Shipped, Shipped. Steps that run at the same time stand side by side, each in its own colour, with how far it is.
  - A step is complete at the share set in Rules and limits (97%). An order counts as shipped at the same share, on every page. Pieces that are on the line have passed the steps before it.
- **Order of the words** (person, 2026-12-26):
  - Papers: `File Due` for a new style, `Po Sheet Due` for a further lot (2nd, 3rd ...), which is handed over without measurement sheet and artwork.
  - Size set: `CAD` until CAD ticks the file; `Need Test Cut` CAD is ready, no fabric; `Ready Test Cut` fabric has arrived, not cut; `Size Set Run` with Print and Emb; `Size Set Sewing`; `Size Set Report Due`; `PPM Due` report ok, meeting due. These follow the checks of Technical and the finish fabric delivered to cutting.
  - A further lot has no new size set and goes direct to bulk: Technical ticks the report correction, then the PP meeting is held. Technical can choose the other way for any job. A further lot for which the T&A report names a size set stage has a size set.
  - Cutting: `Need Cut`; `Need Cut Fab Due` when no colour has fabric (`Need Cut FB` in the report); `Cut Run`; `Short Cutting Due` from 95% to under 99% of the pieces that sewing needs (To input of the cutting matrix, *assumed*); `Cut Ok` from 99%, when the T&A report says so, or when the job is past cutting.
  - Print: `Print Approval Due`, `Print Wash Test`, `Print Run`, `Print Ok`; approval and wash test come from the in-house printing pages. `Emb Run`, `Emb Ok`.
  - Sewing: `Sewing Running`; `Sewing Stop` when a job that has begun was sewn on neither of the factory's last two sewing days (assumed); `Sewing Completed`.
  - Inspection: `Ready for Inspection` when finishing has entered the packing (brought forward pieces do not count); `Inspection Pass` or `Inspection Fail` from the last audit in Quality; then `Shipped`.
  - **A section changes only its own status** (person, 2026-12-26; checked by the server, not only by the screen; the administrator may correct everything):
    - File or PO sheet: the job's own merchandiser. CAD: CAD. Size set and report correction: Technical, which has its own login (role TECHNICAL, technical@nflbd.com); the sample room works before the order and cannot tick them (person, 2026-12-26). PP meeting: the job's own merchandiser.
    - Cut and sewing input: Cutting. Print receive: Printing. Embroidery receive: Embroidery. Sewing output: Sewing. Finishing and packing: Finishing. Inspection: Quality. Shipment: Shipment.
    - Print send and embroidery send: Cutting hands over, or Printing / Embroidery sends to an outside house; each corrects only what it entered itself.
    - The status text of the T&A report comes only from imports of Planning, the merchandising head or management; the cutting and IE imports do not set it.
  - Notes of the size set report (Fabric Due, Rib Due, Report ok ...) are never shown; they only say how far the job is.

## Print and embroidery by part of the garment (person, 2026-12-26)
- **Planning** enters item type, item description, and every print and embroidery: part, type, number of colours, garment colours, description. Part, type and item are chosen from a list. Place: T&A Plan, view **Print and emb**; the same panel opens from the release to knitting in the order workflow. Everybody reads it; only Planning saves it.
- **Merchandising only marks** that a job has print and / or embroidery; which part and type is Planning's to enter, because the time depends on the type (person, 2026-12-26). A marked job whose part or type is missing stands as **Due** in the view, with an empty row waiting for each mark. A job that nobody marked is Not marked.
- **The item decides the parts** that stand first in the list; all other parts follow under Other parts. Lists: `ITEM_PARTS` in `apps/api/src/planning-records/parts.rules.ts` (= `apps/web/lib/garment-parts.ts`, a test compares them), made from the words of the factory's T&A reports. Parts and types start with `PARTS` and `TYPES` there; Planning changes them in Settings > Lists (`GARMENT_PART`, `PRINT_TYPE`, `EMB_TYPE`). A type that is switched off is no longer offered, but a proposal from the T&A report can still be saved with it.
- **A job has as many prints and embroideries as it needs** (person, 2026-12-26): one row each, also two on the same part (a back print and the neck label, or two prints on the front). Rows that read the same all stay. The lists hold all usual types, not only those of the reports.
- **To check**: a job from the reports has a proposal, read from the positions and the text of the T&A report (`readParts`). The text stands beside it. Nothing counts as entered until Planning saves. A neck position without a type is proposed as Label: *assumed, not confirmed*.
- Saving makes the job's Print / Embroidery mark and its description line. Printing sees its own rows, Embroidery its own. After that merchandising cannot change the mark, and a new import of the reports keeps what Planning entered.
- It is kept in `Style.sourceMetadata.garment`. CAD offers the fabric parts of the same item.
- Not built: fabric and dyeing colour by part, and sewing input held back by the part that is not back yet.

## Quota of the sub-brands (person, 2026-12-26)
- Every team has sub-brands, and every sub-brand its own quotas: bulk pieces a month, and samples in three groups: Offer / Development (with Proto) a month, SMS a collection, Others (PP, Fit, Photo, BPS, Test ...) a month. An empty quota means no limit, 0 means none allowed.
- **Before the yes the quota is looked at.** Planning approves the fabric order sheet of a bulk job, and Sample Planning the T&A of a sample, only with a sub-brand and with its quota in view. Over the quota the approval needs a written reason, which stays with the approval (assumed: a reason, not a hard stop).
- Page **Quota** (Central Planning; samples also in the Sample Room): quota, ordered, projected and left per sub-brand and month, all months side by side, the orders and samples behind each figure, and the sub-brands themselves. Planning, Sample Planning and the administrator can change it.
- A merchandiser sees the figures of every sub-brand, but only their own orders and samples behind them.
- An order counts in the month of the buyer's closing date, a sample in the month of its order. An order counts as soon as it is entered; an approval compares with what is accepted already.
- The bulk quota of a month follows the sales target of that month, as in Planning's Order Summary (quota x target / sum of quotas). Without a target the quota stands as it is.
- Projection is the promised quantity without a PO. It comes from the Order Summary, and Planning can type over it.
- The sub-brand of an order: a choice made for the job, then the heading or name in the reports, then the sub-brand the merchandiser's other jobs of that buyer have. What stays open is listed under Sub-brands; one choice for a merchandiser places all their work. A new order asks for the sub-brand.
- **Factory Reports** takes two more files: the buyer wise quota and the Order Summary. The same file is taken once, so later changes on the page stay. Figures and names are data and never stand in the code.
- Table for teams and sub-brands: `QuotaLine`; choices: `QuotaAlias`; projection: `QuotaMonth`; sales target: `QuotaTarget`. Code: `apps/api/src/quota`.

## Menu groups
- Yarn Store (with Yarn Purchasing) stands in **Stores**, Knitting in **Production** (owner, 28 December 2026). With them: greige, finished fabric and trims store in Stores; dyeing and dyeing lab in Production; testing lab and fabric quality in Quality & Engineering.

## Merchandising: menu, own jobs, prices, dashboard
Asked by the owner on 26 and 27 December 2026.
- Menu, in the order of the work (owner, 27 December 2026): Dashboard, Sample, Cost Sheet, Yarn Requisition, Order Entry, Fabric Order, Trims Order (BOM), Work Orders, T&A, Order Tracking, Production Status, with Submit Docs after Order Entry. The Report is the third view of the Dashboard. Fabric Order, Yarn Requisition and T&A are lists of the jobs with how that paper stands (`components/merch/MerchWork.tsx`); a yarn requisition opens with the fabrics, the suggested counts and the kg of the job.
- One page per kind of work. Order Tracking has two views, Tracking and Job list: the job list is the former Bulk Follow-up with every column, filter and button; the former Order Workflow opens from a job. Sample has two views, Tracking and Styles (the former Sample Follow-up). Production lots open from the job (`Lots` in the job panel) and are no menu entry. Old addresses lead to the new place.
- Cost Sheet (`/modules/cost-sheet`) lists every style: those with a job and those still at the sample stage. A style without a job has its own sheet (`CostSheet.entityType` `SAMPLE_STYLE`); when the order is entered the job's sheet starts from it, so nothing is typed twice. The figures go only to the style's own merchandiser, the admin and the management.
- Who makes the cost sheet (owner, 27 December 2026): for the Bestseller brands the sample merchandiser, for every other buyer the main merchandiser; it goes to the buyer before the order is confirmed. In the ERP the merchandiser who enters the style before the order owns its sheet, whatever the merchandising role. It is that merchandiser's work due until the sheet is submitted, which is when it goes to the buyer; a draft is still due. The submitted sheet of the style counts for its job too.
- Estimated yarn requisition: from the salesman sample on, and for a buyer without one as soon as the style is in the ERP, the merchandiser sends an estimate to the supply chain before the order. Yarn Requisition shows these styles under "Estimate, no job yet"; the requisition is saved with basis `PROJECTED`, buyer and style, and the first job of that style shows it as done; a later lot needs its own.
- A merchandiser sees only the jobs that are theirs (given to them, or entered by them and given to no one): Order Tracking, the follow-up lists, the dashboard. The merchandising head, management, admin and the other sections see all (`seesAllJobs` in `merch.common.ts`).
- FOB and order value go only to the job's own merchandiser, the admin and the management (`seesMoney`). Everyone else gets `hasFob` (a price is entered or not) and no figure. ASSUMED: the merchandising head does not see the prices of other people's jobs.
- Dashboard: orders in hand, own work due, delayed at other sections, waiting for the buyer, shipments in 45 days; jobs by stage; delayed jobs by section; orders received and shipments due by month, from January of this year. A job counts in the stage where it is delayed, else where work is open.

## Order tracking (Merchandising)
Asked by the owner on 27 December 2026, design approved the same day. Page: Merchandising > Order Tracking. Rules: `apps/api/src/merch/tracking.rules.ts`.
- One row per open job. Three stages (cut down by the owner the same evening): Order (yarn requisition, CAD, IE bulletin, fabric order sheet, T&A, planning approval, trims BOM), Approval (one lab dip, strike-off sent and approved, PP sample sent, PP comments, file handover), Production. The steps before the order stand on the Sample page. A stage opens into one column per task; a job opens into all its tasks with the section that owns each.
- Nothing is entered on the page. Every task reads the record of the section that does the work: order workflow steps, lab dips, trims list, yarn requisition, the T&A against the production entries. Only strike-off and strike-off approval are ticked by the job's merchandiser, because no section keeps a record of them.
- Done (green tick), late (red, days after the T&A day), open (blue), planned (grey, the T&A day), not needed (–). A task without a T&A day is never called late.
- "Delayed at" is the section of the first late task whose own needs are finished.
- A merchandiser sees the jobs that are theirs; the merchandising head, management, admin and the other sections see all.
- A job that came from the factory's reports: the reports say what is finished and are silent about the rest. Work that has begun speaks for the papers before it; a paper with no record at all stays grey, it is not called open.
- ASSUMED, not confirmed by the owner: the owner section of each task, and the order of the tasks (`needs`).

## Sample tracking
Asked by the owner on 27 December 2026. Page: Merchandising > Sample. Rules: `apps/api/src/merch/sample-tracking.rules.ts`, list `GET /merch/sample-tracking`.
- At the sample stage there is a style number and no job. The job number comes when the order is confirmed; the samples stay with the style and show the job from then on.
- One row per sample (a sample order sheet), plus a row for the sample that is due to be ordered. 16 steps in 4 stages. Order: sample order sheet, T&A from Sample Planning, yarn requisition, trims order. Material: knitting, dyeing, fabric in store, trims in house. Making: pattern, cutting, print, embroidery, sewing, finishing. Buyer: sent (courier number and date), buyer comments.
- Own yarn and trims are bought for the SMS and the PP sample only; for other samples those two steps are not asked unless a status is entered. Knitting and dyeing are not asked when the approved T&A has none (fabric from stock).
- Late is counted only against the days of the approved sample T&A and the delivery day. A later step that is done speaks for the earlier ones, except the order sheet and the T&A.
- Which samples a style needs: ONLY, ONLY & SONS and NAME IT start with Proto and SMS before the order and PP after it; every other buyer starts with a Fit sample after the order, then PP. The merchandiser changes it per style (only PP, only Fit). The PP sample is always there.
- ASSUMED, not confirmed: the owner section of each step; Proto in the default of the three Bestseller brands; print and embroidery of samples as one step each.

### The Sample page: Dashboard, Styles, Tracking, T&A (owner, 27 December 2026)
Rules: `sample-list.rules.ts`, `sample-lead.rules.ts`; page `apps/web/components/sample/`, figures `apps/web/lib/sample-list.ts`. The filter stays when the view changes.
- **Two sources, one list.** Samples ordered in the ERP and the lines of the sample section's monthly report (Sample Room > Monthly Schedule). The report's lines are read, not copied: one sample per style, type and month, with its colours and quantities inside. Present status is the report's, the slowest colour counts. A sample carried to a newer month counts once. An ERP order replaces the line of the report.
- Only a PP sample shows a job; every other sample has only its style.
- **Layout of the Dashboard** (owner, 27 December 2026: not many graphs of one kind, and the table must not come late): one band of six figures, each in the form that suits it (bars by day, a small doughnut, plain figures); the present status as one strip of steps with counts; then the filters and ONE table that shows the samples or a line per buyer, sub-brand, merchandiser or type. On a PC of 1366 x 768 the first samples stand on the first screen. A click on any figure filters the page.
- **Started as**: Offer (the factory's own design) or Development (the buyer's design, tech pack or sample). Taken from the sample type where the report says it, otherwise set by the merchandiser, never guessed.
- **Hit rate** (owner, 27 December 2026: of SMS and of PP, not of SMS alone), by style: styles sampled as SMS or PP against those with an order (a job with the same buyer and style number, or the buyer's yes on the style). SMS and PP also stand apart, with how many were sent. Only the three Bestseller brands have SMS. The approval of a PP sample changes the status by itself; it has no tab.
- **Samples against quota**: the figures of the Quota page by sub-brand and by merchandiser. The quota belongs to the sub-brand, so a merchandiser's own number stands beside the total of the sub-brand. Always in words that can be read alone: used of quota, and what is left or over. The view Quota of the table lists every sub-brand and kind of sample.
- **Who sees what** (owner, 27 December 2026): the head, the management, the admin and the sections see every sample. A merchandiser sees the own samples, without merchandiser column, filter or view, and "My quota" of the own sub-brands. A team leader starts with "My team" (the sub-brands of the led teams and "Team quota", who used how much) and can switch to "My samples"; the team's samples are read only.
- Lab dip, trims and yarn: from the job's papers for a PP sample, from the order sheet for an ERP sample, otherwise set by the merchandiser. The report has none, so nothing entered is "No update", not "Pending".
- A style has one picture and any number of files (artwork first), also when it stands only in the report (`SampleFollow`, `JobFile.styleKey`).
- **Sample T&A**: counted back from the delivery date with the days of each section (T&A > Lead times, Planning changes them). Days that stand in the report are kept. When the days are too few all sections are pressed evenly and "Days short" tells by how much. Sample Planning or Planning approves, one or many at once; then every section gets the sample work order and accepts it or returns it with the reason. A changed day asks only the sections whose days changed.
- First lead times: medians of the monthly reports of October 2026 and January 2027. ASSUMED: knitting and dyeing are one figure in the reports and split in half; AOP has 7 days as in bulk.
- ASSUMED, not confirmed: who accepts for a section (Knitting, Dyeing, Cutting, Printing or Embroidery, Sewing); the sample section may accept for all, because it has its own machines.

## Merchandising dashboard: orders, value, quota and CM
Asked by the owner on 26 and 27 December 2026. Page: Merchandising > Dashboard > "Orders, value, quota and CM". Rules: `apps/api/src/merch/dashboard.rules.ts`, figures `GET /merch/dashboard`.
- A merchandiser sees the own jobs, a team leader also the team's ("My team"), the head, the management and the admin all. Everyone sees pieces and $ of what they see (owner, 27 December 2026); the price of a single job stays with its own merchandiser, the admin and the management.
- **Estimated FOB.** A job without an entered price gets an estimate, so that value can be shown before the POs are imported: CM a piece by the CM chart ÷ the share CM has in a FOB (Settings, "Estimated FOB", 20% until the owner gives the factory's own figure: ASSUMED). A job without SMV takes the average CM of its buyer, else of all jobs; with no CM at all there is no price. Every figure that holds an estimate is marked "est.", and the page says what share of the value is estimated. An entered or imported price replaces the estimate.
- Orders and value: by month, the orders received, what ships in the month, shipped and in hand, in pieces and $; the buyers' projection and how much of it became orders; for the management the sales target and how much of it is reached. In the months, shipped pieces stand in the month the job is due; the figure on top, Shipped this year, counts by the day the pieces left. A job from the factory's reports without an order date stands in no month of Orders received, and the page says how many these are.
- Comparison: merchandisers, buyers and teams side by side: open jobs, in hand, share, shipped, average FOB, part that is estimated, jobs and pieces that went by air (shipments entered with Ship by Air or Sea-Air).
- Quota: per sub-brand and month the bulk quota, ordered and left; for the month the sample quotas, used and left, samples ordered and sent. Same figures as the Quota page.
- CM: by SMV range and by item, average SMV, CM a dozen and cents a minute. Only jobs with their own SMV count there.

## Filter line of the dashboards
Asked by the owner on 27 December 2026. Pages: the main dashboard and Merchandising > Dashboard > "Orders, value, quota and CM". Rule: `apps/api/src/management/dash-filter.ts`, line `components/management/DashFilters.tsx`.
- One line on top: shipment month (buttons This month, Next month, This year, and a list of the months), factory, buyer, team, merchandiser, and Reset. Several choices work together.
- The filter narrows the jobs, so every figure, chart and list made from jobs follows it. It never shows more than the login sees: the lists offer only what stands in the jobs of that login, and a list with one choice is left out.
- The month is the closing month of the job (first CCD or shipment date of its POs). The team is the team of the job's sub-brand (quota lines). The factory is the factory of the line plan; a job without a line is in no factory and stands under "No factory yet".
- Not narrowed: fabric in kg and the waiting work of the main dashboard (they are not kept by job; the page says so), and the quota by shipment month or factory (a quota is of the sub-brand). With a buyer, team, merchandiser or factory chosen the sales target is not shown: it is the company's.
- The main dashboard has two parts: "Factory overview" and "Orders, value, quota and CM", the same figures as on the merchandising dashboard, for all jobs. The management sees them there (owner, 27 December 2026).

## Dashboards: shipment in time, readiness, and parts that can be switched off
Asked by the owner on 27 December 2026 ("give every option that is needed, the management follows it too; and a setting to leave out charts or cards later").
- **Shipment** (tab of "Orders, value, quota and CM", rule `apps/api/src/merch/shipment.rules.ts`): of the jobs that count as shipped, by closing month, buyer or merchandiser: shipped in time, late, average days late, and order against shipped (short, over, %). In time = the last pieces left on or before the LAST closing date of the job's POs (ASSUMED; shipments are not kept by PO). A shipment the import brought forward from the reports, or only assumed because the ship date was over, has no real day. The day of a job is known only when the pieces with a real day alone make it count as shipped; otherwise the job is "day not known" and stands outside the %.
- **Share and average order quantity** (owner, 27 December 2026): in Comparison a doughnut shows the share of each brand, buyer, merchandiser or team in all orders of the selection, by jobs, pieces or value; the eight largest by name, the rest as "Others". The brand is the sub-brand of the quota lines, with the buyer in front where the line's name does not say it; a job tied to no line stands under "<buyer>, no sub-brand". Average order quantity = pieces ÷ jobs (a job, not a PO: imported POs are placeholders), as a figure on top, a chart and a column. A click on a slice, on its name beside the chart or on a line of the table filters the page (see Cross-filtering).
- **Free of target**: sales target of the month less what ships in it. It is the room against the target, not against the lines; the load of the lines is on Planning > Capacity.
- **Main dashboard, shipment of the coming days** (days of "Job must be in production before the ship date", Settings): open jobs closing in that time, and of them fabric not in, cutting not finished, sewing not started. Trims are not in it: what the store received is not kept by job on the server.
- **Settings > Dashboard**: the management switches each card and chart of the main and the merchandising dashboards off and on, apart for those who see all jobs (management, head, admin) and for those on their own jobs (merchandiser, team leader). All are on until someone changes it. It is display only and never gives a login more than its rights. The list of parts is `apps/web/lib/dashboard-parts.ts`: a new card gets a line there. The order of the parts cannot be changed.

## Cross-filtering on the dashboards (owner, 27 December 2026: "cross functional, like Power BI")
- A click on a slice, a bar, a month or a line of a table chooses it for the whole page: every figure, chart and table follows. A second click on the same part, the chip in the filter line or Reset takes it off. Choices of different kinds add up (brand + month + merchandiser).
- The choice is a field of the filter line (it has a Brand list too), so the server narrows the figures as for any filter and a login never sees more than before.
- The chart or table of the chosen kind keeps all its parts: they are added up without their own choice and the others are painted pale.
- The jobs behind the figures open with the button "Show jobs (N)": the same selection, N is its number of jobs. A click on a chart no longer opens a list.
- Shared part: `apps/web/lib/cross-filter.ts` (`toggle`, `isPale`, `paleOf`, `rowOf`); on the server a chart of one kind is added up from `without(filter, kind)` (`apps/api/src/management/dash-filter.ts`).
- **No explaining text on the pages** (owner, 27 December 2026): no paragraph or note under a chart or table. The mark "est." stays on values; a meaning a figure needs sits behind the small info icon (`Info` of `components/ui`: hover, keyboard or tap). Jobs without an order date are a line "No order date" of the month table.

## Merchandising pages, round of 27 December 2026 (owner)
- **Dashboard > Work and follow-up** cross-filters like the other dashboards: cards "Pending with Merchandising" (every task of Merchandising that is open on a job, and trims in-house: jobs, pcs, delayed), "Jobs by stage", "Delayed jobs by section" and "Jobs by merchandiser" each filter the figures, the other charts and the table "Jobs" below. The chart of the chosen kind keeps its other parts, pale. Rules: `apps/web/lib/merch-home.ts` (`fitsWork`, `dueLines`, `byPerson`).
- The same page has "Jobs by team" (team = the team of the job's sub-brand in the quota lines; "No team" where the job is tied to no line) and, among the pending work, the **work order sheets still to make** (trims, printing, embroidery): the job needs the step, the step has not begun, its T&A day is over or within 14 days, no sheet of that kind names the job, and for trims the checklist does not show them as ordered. Delayed = the T&A day of the step itself is over. ASSUMED: every job with print or embroidery gets a work order, also for in-house work; 14 days ahead.
- Order tracking and this dashboard read knitting, dyeing and trims as the T&A of the job does (`apps/api/src/management/job-ta.ts`): kg and days of the knitting and dyeing sheets, and the trims status of the reports. A real day after today is not shown.
- **T&A page** is the time and action plan itself: for every step from yarn to shipment the planned last day and the real one. Real day = the day a section entered; a step finished without an entered day says "Done"; an open step says Running (with %) or Delayed with its days. A job without T&A dates says To make, With Planning or Not due yet. "Open" shows the graph of the job.
- **Work order**: the Job column of the lines is wide enough for the whole job number; "Save and print" saves a new sheet as a draft and opens its print.
- **Submit Docs** (after Order Entry; "Approved Docs" until the evening of 27 December 2026): one panel per job takes MMC, artwork, PP comments and another document, each file chosen by itself, all sent with one Submit. The column "Submission status" shows each of the first three green when it is there and red with its name when it is missing; the other document is extra and never red. Older versions stay listed below the latest. The same list stands in Job 360, read only, for every section. Upload: the roles that may add job files. Kinds `APPROVED_KIND` in `apps/api/src/merch/sample-style.controller.ts`.
- **Production Status** (`/modules/production-status`, `GET /management/production-status`, rules `management/production-status.rules.ts`): every open job from knitting to shipment, by PO or by colour. The arrow opens a job, the buttons on top choose the sections. Print, embroidery, AOP, peach and brush show nothing for a job without them, and no column when no open job has them. A merchandiser sees the own jobs, a leader also the team's.
  - A figure that nobody entered stays empty. A balance is order less done, never below zero. AOP, peach and brush: sent less back; before anything is sent, the kg of the line.
  - Only the shipment is entered by PO, so in the PO view the other sections stand on the job, not on its POs. Jobs of the factory's reports have no PO number: "Not entered".

## Team view of a team leader
Asked by the owner on 26 December 2026, approved on 27 December. Page: Merchandising > Order Tracking > Team. Rules: `apps/api/src/merch/team.rules.ts`, list `GET /merch/tracking/team`.
- Teams, leaders and sub-brands are the quota lines (`QuotaLine`); the merchandisers of a sub-brand are those who have its jobs and samples. Nothing is kept a second time.
- A team leader sees one line per merchandiser of the led teams: open jobs, order quantity, work due at Merchandising, jobs delayed at other sections, the most days late, ship dates passed and to come in 45 days, styles without a PO. A click shows that person's jobs and every task of a job. The merchandising head, the management and the admin see every team. A merchandiser who leads no team has no Team view.
- The leader's own lists stay the own jobs. The leader reads the team's jobs and changes nothing in them; prices stay with the job's own merchandiser.
- A leader is a name on the quota line. It opens the team for the one login whose name has the same words (a one-word name: one of the words). A name that fits two logins opens nothing, and the head sees which leader has no login.

## Work order sheets (person, 2026-12-26)
- **Work Orders** (Merchandising; Knitting and Dyeing have it in their own menu) makes the paper that goes to a supplier: Trims & accessories, Printing, Embroidery, Dyeing & finishing, Knitting, Yarn dyeing. Trims, printing and embroidery are made by merchandising, the others by their own sections (`MAKERS` in `apps/api/src/work-orders/work-orders.controller.ts`).
- Trims, dyeing and yarn dyeing follow the factory's own sheets. No own sheet was found for printing, embroidery and knitting: they are built like the trims sheet, and their terms are a proposal.
- One sheet is for one supplier and one or more jobs. The lines come from the job (checklist, colours, CAD, dyeing and knitting plan) and can be changed. Trims already ordered on another sheet are not offered again.
- Grey kg of a dyeing or knitting sheet: the greige in the store; before that, finished kg ÷ (1 − loss) by the factory's loss matrix (`apps/api/src/fabric-loss.ts`). When the text does not tell what fabric it is, it stays empty and is typed.
- Printing and embroidery lines come from what Planning entered by part of the garment; before that, one line per garment colour. A merchandiser sees the sheets of their own jobs, like in the other lists.
- Order quantity = required + extra %, rounded up to a whole piece; kg keeps its decimals. Prices are optional and typed by hand; **Hide prices** prints the sheet without them.
- Draft, issued, cancelled. Only an issued sheet counts: trims become Ordered in the checklist, print and embroidery go on the Sub-contract board. Revise opens it again with the next revision number; until it is issued again those lists keep the figures of the last issue. Cancel asks for the reason.
- A subcontract work order approved in Dyeing gets its paper with **Make sheet**. The papers of a job stand in Forms & Print too.

## Dashboards of the sections in place of the boards (person, 27 December 2026: "as simple as we are working with merchandising")
- Every section opens on a normal page, no TV board: at most four figures, one low row with the form that suits the section, the one-click buttons, the filters, the table. A click on a part filters the page. Changed the same evening ("so many graphs of a similar type"): the forms are in `apps/web/components/ui/Shapes.tsx`, the rule in docs/UX-STANDARD.md, "What stands above a list".
- **Which form:** Planning: open T&A steps as a table. T&A Plan, Job 360, Sample Room: the stages in a row; Technical has the buyers as a table beside them. Shipment, CAD: columns by week. Cutting, Knitting: columns by the end of the T&A, beside them the fabric of what is left to cut, the factories that knit. Finishing, Sewing jobs, Tasks, Subcontract: a table by floor, department or supplier. Sewing Lines, IE, Quality: one field per line. Yarn Purchasing: one bar by month; Yarn Store: two rings. Greige: stock by buyer and its age; Finished Fabric: buyers as a table. HR and Entry Status: no chart, the list has it. Where the lines below name another chart of these pages, this line counts.
- **Sample Room:** to deliver, late, waiting for fabric, trims or comments, sewn but not delivered; styles at every step and by buyer, the late ones in red; the samples. Styles that wait for the design, the dates or the buyer have their own tab; delivered on time and the month against the possible styles stand in Report.
- **A day without its year** in the sample Excel: Excel adds the present year, so "4-Jan" typed in December 2026 is stored as January 2026. A planned day (dyeing end, sewing start and end, delivery) half a year or more before its order sheet belongs to the next year (`planYear` in `apps/api/src/samples/schedule.rules.ts`). It works at the import and for the lines that are already there. Before it, 181 of 182 open styles were shown late; 24 were.
- **Yarn Purchasing:** in store and pipeline, each beside its minimum, requisitions to order, orders short of yarn; when the yarn is needed and the counts most short; one line per count, or one per order with its requisition. Needed by = planned start of knitting, before a plan the last knitting day of the T&A. Stock and orders on the way go to the programs that knit first. The minimum stock belongs to no job: a filter on a buyer, a job or a date leaves it out (`apps/web/lib/yarn-buy.ts`).
- **Yarn Store:** stock, yarn to give to knitting, QC not passed, over 180 days; age of the stock and the largest counts (reserved and free); one line per count or per lot. A lot below zero was given out more than received: it stands in the list ("Below zero") and counts in the total, so that the store and Yarn Purchasing show the same stock.
- **Knitting:** opens on the program: to knit, T&A over, no factory yet, to deliver to the store; kg by the end of the T&A (`slotBars` in `apps/web/lib/ta.ts`) and by machine or factory. "T&A overdue" = the last knitting day of the T&A is past and fabric is left; "Plan ends late" = the machine plan ends after that day. Machines have their own tab.
- **Cutting & Input:** left to cut, late (sewing has started), at print and embroidery, ready for input; left to cut by the end of the T&A and by sewing floor (fabric in, due, no record). Lines have their own tab: input in hand in days, what comes next. **Sewing:** output, target reached, lines behind, input runs out; output against target by floor, the lines whose input ends first; the jobs have their own tab. The wall screen (`/floor-display`) keeps the big board.
- **Finishing & Packing:** to pack, ship date passed, audit open, packed stock; the work by the end of the T&A and by floor. **Shipment:** to ship, date passed, ships in 7 days, packed; by week and by buyer. What stays behind of a job that is shipped in full is not counted as work (`isWork` in `apps/web/lib/packing.ts`).
- **Quality:** DHU, lines over the limit, final audits failed, follow-up open; DHU by line and the top defects; one line per sewing line. **IE:** efficiency, target reached, lines behind, stopped minutes; the lines furthest behind and the minutes by cause. Target reached compares only the line-days that have a target, and the pieces beside it are of the same line-days. Output on a line that has left the line list still counts.
- **Planning:** to ship, ship date passed, late for shipment, no sewing line; to ship by week and the open steps of the T&A (a click lists the jobs of that step); all jobs. **Job 360:** to ship, ship date passed, ships in 14 days, of these not cut; by stage and by week. Both use `weekBars` (`apps/web/lib/bars.ts`): what is past its date stands in one bar in front.
- **T&A Plan:** jobs without T&A, to review, next step late, late for shipment; the T&A of the coming shipments by week and the next step of the open jobs (a click lists them). Print and emb, Fabric and trims and Meetings have one-click buttons in place of tabs and lists.
- **CAD:** styles waiting for CAD whose shipment is still to come, by shipment week and merchandiser. **Technical:** jobs without PP meeting, late, sewing soon, open points; by stage and buyer.
- **Machines:** ready, short today, broken, repair time; machines needed in the next days against those ready, stopped minutes by problem. **HR:** opens on Attendance: present, absent, overtime, licences to renew; absent and overtime by department. **Entry Status:** departments that entered today and those behind; entries by section and by day. **My Tasks:** All departments has open and late tasks and what was done, by department. **Subcontract:** what the suppliers hold, by supplier and process.
- **A job that moved to another line:** the input is written on the first line, the output on the second. The pieces are taken off the first line (`settle` in `apps/api/src/production/line.load.ts`): the same colour, then the other colours of the job. Before it 147,351 pcs stood on the lines instead of 39,481, and lines without input looked full.
- Every chart by the end of the T&A is `TaBars` (`apps/web/components/planning/TaSelect.tsx`), every chart by a name is made with `barsBy` (`apps/web/lib/bars.ts`): the bars always add up to the figure of the page.

## Yarn: minimum stock and requisitions of orders (owner, 27 December 2026)

- Three stocks are kept apart: the minimum in the store (750 ton), the minimum in the pipeline (750 ton), and the yarn of the orders. The minimum is set per count; the supply chain, yarn management and the yarn store change it in Yarn Purchasing. **Assumed, to confirm:** the pipeline minimum of a count is the same kg as its store minimum until somebody enters another.
- **Every order has its own yarn requisition**, also when the yarn is in the store: count, composition and kg, from the merchandiser to the supply chain, who buys. It goes straight to the supply chain, without a review by the yarn store; the supply chain can return it until it is ordered. Yarn requisitions of samples still go to the yarn store.
- It is due as soon as an order is likely: from the salesman sample on; for a buyer without one as soon as the style is in the ERP. An estimate without a job counts for the first job of that buyer and style.
- To buy for the minimum = (store minimum − stock without the yarn of orders) + (pipeline minimum − what is on order without an order's requisition). Yarn on order for a requisition never fills the minimum. A late delivery is still on order, so it is not bought twice, but it does not cover a job.
- Orders already received are checked against stock and pipeline: Yarn Purchasing, tab Orders, shows what each job needs, what is there for it, what is short and its requisition.
- **Suggested count** (`apps/api/src/yarn-knit/yarn-suggest.ts`): the PO sheets of Bestseller, OVS and UTG give fabric, composition and GSM, not the count. Order of sources: the job's knitting program; the count most jobs of the same fabric had at that GSM in the factory's own knitting programs; else a general table of count by GSM. The merchandiser must confirm the count with knitting before the requisition can be sent.
- The kg comes from the program, the CAD consumption or, before CAD, an estimate per dozen (marked "est."), with the process loss of the factory's matrix.

### Work and follow-up: one kind of list only once (27 December 2026, evening)

The person's rule for dashboards: not several charts of one kind, a table where it says it better, and the job table on the first screen (1366x768 and phone).

- Stages stand as one line of buttons across the page.
- Delayed by section, team and merchandiser share one small table beside the job table, with a switch on top. A click on a line filters as before.
- "Pending with Merchandising" is a row of small cards without a frame; on a phone it scrolls sideways.

## Sample work order from the buyer's sample order (28 December 2026)

- Create Work Order has "Import SO (PDF)" beside typing by hand. One or more SAMPLE ORDER sheets of ONLY, Name It and Only & Sons (one layout) fill one work order, a style for each; what the sheet does not hold is typed. Nothing is saved until it is submitted.
- Pieces come from ORDER TOTAL, by colour and size. They are compared with the quantity in the head. The comments and the packing text of the buyer are standard texts: a different quantity or collection there is told, never used.
- The collection is the one in the head of the sheet. The buyer's arrival date stands in the special note; the expected delivery date stays empty and is ours to type.
- Season and collection are chosen from Settings > Lists > Seasons and collections. The place in the row is the collection number. A buyer without a row types them.
- Buyer sample order no. and Order received belong to the style, because one work order can hold several sample orders. The paper then shows them in a table, as the factory's own paper does.
- The printed work order opens from its number in Work Order Requests and from the message after submitting. It has the six places to sign by hand.

## TV of the Sample section (28 December 2026)
Page: Sample Room > TV Board (`components/sample/SampleTv.tsx`, figures in `lib/sample-tv.ts`). A SAMPLE login on a TV opens it by itself.
- Two pages that change by themselves; the first stays longer. Page 1: key figures, Today Cut Plan and Today Sewing Plan side by side, sewing lines, deadline today, load of the next 7 days. Page 2: key figures, styles at every stage, trims, delivery by date, sample type, buyers, deadline passed, daily production and the months before.
- Nobody enters hourly production in the Sample Room, so nothing is shown as achieved today. The lines show the last working day against its target.
- Today's plans hold the Day plan of today: the open samples first, and those cut or sewn today as done.
- A figure without data stays out, it is never 0: on time, RFT and remake need the buyer's results; the last working day needs pieces and people. The month's achievement names its month.
- **The buyer stands before the style number** in every table of the Sample Room and in the moving strip.
- Day and Night mode: one button in full screen, remembered on that TV.

## KPI of the Sample section (28 December 2026)
Page: Sample Room > KPI (`components/sample/SampleKpi.tsx`; rules `kpiOf` in `lib/room.ts`). Asked by the owner: the months before the ERP are typed or imported, the coming months fill themselves.
- One row a month: target, achieved pcs, working days, delivered styles, styles on time, RFT, remake pcs, overtime. The percentages and the average a day are worked out, never typed: achieved / target, on time / delivered styles, remake pcs / achieved pcs.
- Which figure counts: typed by hand, else the daily production report (achieved pcs and working days), else the monthly KPI report, else what was entered in the ERP. What comes by itself stands grey in the box; an amber box has no figure.
- The running month takes only a target; the rest comes from the daily work. Samples belong to the month of their expected delivery date.
- Import reads the production report and the KPI report, the same as on the dashboard. A file replaces its own months and leaves typed figures alone. Its delay reasons are not read: the same table stands in several months.
- Planning changes a target that stands; the Sample Room may fill an empty one.
- The dashboard and the TV use these figures. With a filter on, the dashboard counts the samples of the ERP only.

## The buyer stands once (owner, 29 December 2026: the buyer in its own column and again in the job number is one thing written twice)
- The Job column, and every place that shows the buyer beside the job, has the number alone: `48460`, `48460 2nd` (`displayJobNo`). A table with a job has a Buyer column in front of it.
- Where no buyer stands beside it (the title of a panel, a chart, a TV strip), the name goes in front: `ONLY 48460` (`jobWithBuyer`). A bar of the sewing Gantt starts with the number, `48460 · ONLY`, so a narrow bar still shows it. The short names ONL, ONS, NMT are not shown any more.
- A search finds a job by `48460`, `ONL 48460` and `ONLY 48460` (`jobSearch`, on the server `jobInSearch`).
- Only the screen and the Excel files change. Saved job numbers, matching and imports stay as they are; `BS-NMT 45590 4th` of the knitting report shows as `45590 4th`, `New ADV-375` stays.

## Pending Approval, first step and keyboard (owner, 30 December 2026)
- Next always makes the T&A when the fabric order sheet is with Planning. A missing consumption or paper stops the release, not Next. Dates that were approved before stay; "Auto T&A" works them out again.
- Lines of the T&A with one date have it under Start.
- The first step shows all of a job before it starts: picture, then tabs Quantity (colour and size, PO), Print & Emb, Fabric & Trims, Sample, Documents. What a section still has to give is red, with its name and "due".
- Print and embroidery are entered as a sheet for every garment colour: one line for each part with print type, print colours, embroidery, pcs and description side by side; a second print of the part goes into the same line (owner, 31 December 2026). "+ Part" and "Copy to all colours" stand above the table. "Copy to all colours" replaces the lines of the other colours. The saved rows did not change (`lib/print-grid.ts`).
- The four steps work without a mouse: arrows go to every box and button, Enter chooses or goes on, Ctrl and Enter presses Next or Release from anywhere (`components/planning/desk-keys.ts`).
- "Pieces to sew by ship ... and floor" has the buttons Week, Slot and Month, on the first page and in the second step (`lib/floor-load.ts`). Capacity counts the working days of the time shown; in the running week, slot or month only the days from today on.

## Central Planning made simple (owner, 1 January 2027, corrected 2 January)
- **Floor limit**: a sewing floor has one figure, the most machines it can run on one day; there is no limit per line and none for operators. It is written on the Line Plan, click on the floor (`POST planning/floor-limit`, kept as `floorMachines` in the capacity policies). The load of a day is the sum of its lines; two jobs on one line on a day use the same machines, so the larger counts (`floorTable`, `floorLoads`). A plan that takes the floor over its figure, or makes it worse, is refused: move, pushed jobs, loading an approved T&A, undo, approval. A floor without a figure only warns, against the machines of its lines.
- **Red job**: a click gives up to three ways out, each with its new finish date: earlier on the same line, another line, overtime or an opened Sunday (`GET planning/lines/fix`). Other jobs move only after their names were shown and somebody said yes; a way that makes another job late is not offered.
- **Days off** (Sundays, holidays) have no column in any of the plans. "Off days" beside "Line" lists them; one is opened as a General or an OT day with its hours, for the factory or one floor, or closed again (`POST planning/days`). On an opened day a plan counts hours / its own hours a day, never more than a whole day, so closing it again gives the old dates back. Cutting, print and embroidery count an opened day as a whole day. With "All floors", a day is shown when one of them works.
- A click on a line gives its jobs and items. The pop-up of a job: picture, Present Status, how far fabric, trims, cutting, print, embroidery, input and sewing are, qty, start to finish, ship date, days late, what is missing; the rest under Details. Rarely used buttons stand under "More".
- **Pending Approval** holds only jobs that are not released. T&A approval and release are one event: until then the T&A is free to change, without a reason; after it, with a reason.
- **Capacity**: knitting and dyeing (with yarn dyeing and AOP) belong to their section planner; Central Planning only looks at them. In cutting, print, embroidery, sewing and finishing Central Planning moves the dates of a job or gives a part outside (`POST planning/capacity/move`, a click on the job). Lead times open from Settings.
- **Follow-up, All jobs**: every job, one line each, with the first late section and its days where it is behind. The buttons leave Behind, On time, Shipped or one section; jobs that are behind stand first, jobs past their ship date and shipped ones last.
- **Dashboard, Bulk**: top figures, the table by floor, buyer or merchandiser, Present Status, job list, Report. **Sample**: no fabric and trims charts. **T&A**: four figures and one list; print and embroidery, fabric, trims and meetings open from the job.

## The job list of Planning (owner, 2 January 2027)
- One list, the same on the Planning Dashboard and on Line Status of the sewing floors: `components/planning/JobTable.tsx`. Headers are one or two words.
- Rows go by line: NFL from A on, NCL from 1 on, jobs without a line last; on a line the open jobs first, by sewing start (`byLine`, `lib/floor-state.ts`).
- Columns: Line, Buyer, Job (these three stay in place; on a phone only Job), Floor, Style, Item, Print/Emb (Print, Embroidery, Both), Description, Machine, SMV, Week, Days Left (minus once the ship date has passed), T&A Start of sewing, Status, Trims, Order, fabric required, delivered and balance, then Cut, Print, Emb, Input, Sew and Pack each with its balance, Insp Ready, Insp Pass, Shipped, Ship Bal, Merchandiser, Ship Date. Any of them is hidden or shown under Columns.
- A balance is the order less what is done. Pieces that are further on have passed the steps before; a shipped job owes nothing, and fabric is no longer due once cutting is done. Print and Emb count the pieces that came back.
- **Trims** names only what is missing: All OK, the names of the items, All due, or No data. The store counts first, then the words of the trims report, then the trims list of the job (`missingTrims`, `lib/plan-dash.ts`).

## Line Plan (owner, 30 December 2026)
- The word "Gantt" is not on the screens. Central Planning > Line Plan has the tabs Sewing Line Plan, Cutting Plan, Print Plan and Embroidery Plan. The page of Sewing & Finishing that had the same name is "Line Status".
- Nothing opens when the mouse stands on a job. One click shows the card of the job, a double click opens the panel for changing it; the card has a Change button for a phone. Keys: Enter, Enter again, Down into the card, Esc. The same on all four plans (`components/planning/bar-card.tsx`).
- **Sewing Line Plan** (owner, 2 January 2027). Floors are written NFL 1, NFL 2, NCL 1 (`floorText`).
  - **Length of a bar** = pieces of the line / day target, in working days. The line plan sheet only says when the next job starts; `fitPlan` (`planning-records/line-watch.rules.ts`) shortens those plans after every import, never lengthens one, and leaves a plan alone that Planning changed or that has no target. A job on several lines has its own days on each (`ganttPlan.lineDates`).
  - **Days shown**: 7, 15, 30 or 60 over the whole width. Up to 15 days a bar has two lines (qty, item, ship date, status), at 60 only the job number. Left column: the line, its items with the number of jobs, its machines.
  - **While a job is held**, its card is open or its move is being decided: green = the line is free in time for the ship date and sews the same item beside it, amber = only in time, grey = late. It is advice; Planning may drop the job anywhere the floor limit allows.
  - **Replan**: jobs whose plan ends after the ship date, whose output of the last three sewing days ends 2 days or more after the plan, or whose fabric (97%), print or embroidery (70%) is not here on its day. Jobs past their ship date or sewn to 97% are not listed. A click gives the ways out; with late material also the next job whose material is here.
  - **Better line**: a job not begun that would stand beside the same item on another line of its factory, in free days and in time. It is worked out again after every change; what the person has not seen yet is marked New.
  - **Picture** (owner, 2 January 2027): every job shows its product on the bar, the uploaded picture or else a drawing of its item (`BarPic`, `ItemIcon`); at 30 days only on bars with room, at 60 days in the card. An item nobody knows gets no drawing.
  - **Left column** is narrow: line, machines, items side by side, no empty space.
  - **Shipment weeks** above the chart: a click opens nothing. The jobs of that week stand out and the others fade; a second click shows all again. Without one of them in the days shown, the plan goes to the first.
  - The colour of a bar is worked out from the ship date and the plan of today, not from the day it was saved.

## A wrong entry or import (owner, 31 December 2026: in every section, and it stays in the history)
- Nothing that was entered is erased. A receipt or an issue is cancelled with a reason and stays in the list as Cancelled; the stock corrects itself and the right figure is entered anew. A name, colour, order quantity or place is edited; the old value stays in the history. Only a job opened by mistake, with no goods, can be deleted, and the history says who did it.
- Goods that went on are taken back in order: first the issue, then the receipt; first the return from cutting, then the issue behind it.
- Every section has a History sign at the top right (`/modules/history?view=<section>`): who, when, old and new value, reason, and the Excel imports. Which records belong to a section: `apps/api/src/history/sections.ts`. The Trims Store has its own History page.
- An Excel import is taken back as a whole, with a reason, the newest one of its kind first. Rows that somebody worked on since stay as they are and are named. Kinds and who may do it: `apps/api/src/history/kinds.ts`. The rows of the last 10 imports of a kind are kept for it.
- How it knows: the import route calls `track(...)` in its transaction, and a trigger on every table writes the rows before and after into `ImportChange`. A migration that adds a table ends with `SELECT import_watch();`.
- A challan with several entries is reversed whole or by the entry. Removing a line of the cutting plan, cancelling a lot or a dyeing work order, revising a work order sheet and taking back an order import ask for the reason. An approved dyeing work order is cancelled by Planning & Control, while no batch or entry stands on it.
