# Sample Room module

Status (24 Dec 2026): the live screens are `/modules/sample-room` (sample stage) and `/modules/sample-room/schedule` (monthly schedule), saved in PostgreSQL. The October 2026 schedule loads with `npm run prisma:sample-schedule-seed` in `apps/api`; later months come in with Import Excel. The browser prototype described below is shown only when no server is connected.

- Screen: `apps/web/public/sample-room/index.html`, opened from `/modules/sample-room`
- Replaces the earlier Sample Follow-up module (`/modules/sample-merchandising`), which has been removed
- Data used: October-26 sheets (SMS, PPS, Others) of *Garments Sample Production & Delivery Schedule*, 1,430 style × colour rows, report date 09.10.26
- Converter: `scripts/sample-room/import_schedule.py`

## Pages

**Sample follow-up**
- Sample type buttons: All, Offer, Development, Proto, Fit, SMS, PP, APP, Photo, BPS, Test, AR and every other type found in the data. One button changes cards, charts, quota and table.
- Filters: buyer, sub-brand, merchandiser, Coll #, delivery month, delivery status, present status, Print/Solid/Emb, sewing place, delay reason, search.
- Cards (click = filter): samples and pcs, delivered, pending, delivery date passed, delivery %, due in 7 days, fabric due.
- Compact charts: delivery status donut, buyer-wise table, quota by sub-brand, delay reason donut, present-status chips.
- Main table: present status and delivery status first, then all Excel columns, plus fabric requirement, knitting kg and dyeing kg for SMS/PP/APP.
- Row click opens an update panel: one-click steps (Fabric ok, Cut ok, Sent to print/emb, Sewing ok, Sent to buyer, Buyer comments ok, Revised), quantities, dates, delay reason, history.

**New sample entry** (merchandiser)
- Quota on top, follows the sample type chosen in the form; warns when a sub-brand's quota is full.
- Form = Sample Fabric & Sample Garment Order Sheet: sample type + add-on types, buyer, sub-brand, merchandiser, style, Coll #, buyer sample order no, garment, size, Print/Solid/Emb, colours with qty (one row per colour), fabric parts and kg (SMS/PP/APP only), required delivery date (buyer).
- No T&A here. Submit sends the order sheet to Sample Planning as **Pending**.
- Table below shows the merchandiser's sheets with their state (Waiting for planning / Returned / live status). Returned sheets can be resubmitted.

**Planning approval** (Sample Planning)
- List of pending order sheets with days waiting, required date and the sub-brand's quota usage.
- Opening a sheet shows the merchandiser's data read-only; planning only enters the Sample T&A (Knitting, Dyeing, AOP, Cutting, Print, Sewing start/end), planned delivery date and sewing place.
- Gap between planned and required date is flagged.
- **Approve** → the sheet joins the Sample follow-up list. **Return** (reason + note) → back to the merchandiser.

Rule: each field is entered once by its owner. Merchandiser owns job/style/colour/fabric data; Sample Planning owns only the TNA and approval; Sample Room owns actual progress. Applies to sample order sheets only, not bulk.

## Business rules captured
- Buyer is shown as ONLY, ONLY & SONS, NAME IT (not "Bestseller"); sub-brands (ONL-JRSY, NMT-Baby…) stay as their own column.
- A combined type such as "PP+Photo" is stored as separate types and counted under each.
- Offer / Development / Fit use available fabric; SMS and PP need knitting and dyeing, so fabric kg is tracked.
- Delivery due = Sewing close date for imported rows (Excel has no separate due date); new entries use the ex-factory date.
- Present status "Cmmts due", "PP ok/Approved" and "Revised" count as delivered to the buyer.
- Present status text (50–90 spellings a month) is normalised to 14 statuses; the original text is kept.
- Sewing place = Sample room / Line / Line B / NCL (from "(Line)", "(LineB)", "(NCL)" in the status text).

## Open items
- Quota sheet lines ↔ sub-brand codes are an assumption (e.g. NAME IT Basic Needs = NMT-Main, LMTD/Boy = NMT-Kids). Confirm with planning.
- Knitting and dyeing kg are demo numbers until the Knitting and Dyeing sample sub-modules provide them by style.
- Season master (Bestseller seasons) not added yet.

## Next build steps
1. Prisma models: `SampleOrderSheet` (header + T&A), `SampleLine` (one per colour), `SampleEvent` (history), `SampleQuota` (sub-brand × month × group).
2. NestJS endpoints: list with filters, create order sheet, update line, add event, quota usage.
3. Replace the browser storage in the prototype with these endpoints, then move the screen into React.
