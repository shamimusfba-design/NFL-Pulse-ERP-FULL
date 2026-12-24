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
- Bulk and Sample T&A are issued by Central Planning.
- Pending Jobs can be bulk auto-generated into T&A drafts; Planning reviews and manually edits suggested dates before final approval.
- T&A is calculated backward from the fixed Buyer CCD. Use job-specific lead time and applicable process steps; if a job has 60 days available rather than a 120-day standard, generate a compressed 60-day plan instead of blindly keeping 120 days.
- No newly generated process start date may be earlier than the T&A generation date. If the fixed CCD and minimum practical durations cannot both be met, retain the CCD, flag the schedule as infeasible / Planning Review Required, and do not silently show past process dates as a valid plan.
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
- Physical/base target around 800T and base/safety pipeline target around 700T are separately visible.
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

## Management
- Management Dashboard uses the chart/visual best suited to each metric: line for trends, bar for comparison, heatmap for capacity, Pareto for defects, Gantt for planning, etc.
- Job 360 is a key drill-down with order, production, test, quality, lead-time and pending-task context.
- Management is primarily a view/drilldown/escalation workspace, not a duplicate data-entry department.

## Demo data
- Demo jobs use 990001–990050 and are tagged as demo data.
- Admin can load/reset or delete all demo jobs without targeting real orders.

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
3. CAD done → merchandiser makes the fabric order sheet. Sheet with Planning and IE bulletin done → Planning makes the T&A, with extra finishing (AOP, peach, brush), sewing line, floor and factory.
4. Fabric order sheet, T&A and PP sample approved → file handover with measurement sheet and artwork, corrected by the buyer's comments.
5. Pre-production → size set (test cutting, print / embroidery, sewing, finishing, report) → PP meeting → bulk cutting.
- There is one T&A per style. The order workflow and the T&A screen show the same dates.
- Code: `sample.rules.ts` (samples), `NEEDS` in `merch.rules.ts` (order workflow).

Assumed, not confirmed yet: thread consumption follows the IE bulletin and holds only the PP meeting; knitting and dyeing may start before the PP meeting; every buyer has the same samples (each style can leave one out, the merchandising head can skip the PP sample); T&A dates are planned back from the shipment.

## Departments on the database (2026-12-24)
Confirmed: job list, samples and files are visible to all staff; changing stays with the job's merchandiser and the department.

Built this way, not confirmed by the factory yet:
- **Merchandiser of a job**: only the merchandising head or admin gives jobs. Imported jobs start without one.
- **Sub-contract**: print and embroidery quantities come only from the send / receive challans of the floor. A work order holds supplier, quantity and return date. Suppliers match on name without spaces, dots and capitals. Other processes are typed.
- **Cutting plan**: tables T1–T2 Sewing-03, T3–T4 Sewing-02, T5–T6 Sewing-01, 2,500 pcs a day each; replace them in Masters (`CUTTING_TABLE`). Sundays and closed days are skipped.
- **Lay plan**: 2% extra fabric, 10–80 plies, up to 6 garments a marker, 3% over-cut; approved by CUTTING.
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
