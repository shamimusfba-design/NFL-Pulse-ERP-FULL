-- Jobs brought in from the factory's reports whose Cutting report held only a part of the order: the sewn pieces were cut down to that part.
-- The pieces it leaves out come in beside them, as the import does it now (merge.ts, CUT_PART). Nothing that is there is changed or removed.
CREATE TEMP TABLE cut_part AS
WITH cutting AS (
  SELECT r->>'key' AS key, sum((r->>'qty')::numeric) AS listed, sum((r->>'cut')::numeric) AS cut
  FROM (SELECT data FROM "FactoryFile" WHERE kind = 'CUTTING' ORDER BY "reportDate" DESC LIMIT 1) f, jsonb_array_elements(f.data) r GROUP BY 1
), execution AS (
  SELECT r->>'key' AS key, sum((r->>'sewn')::numeric) AS sewn FROM "FactoryFile" f, jsonb_array_elements(f.data) r WHERE f.kind = 'EXECUTION' GROUP BY 1
), done AS (
  SELECT "styleId", sum(qty) FILTER (WHERE process = 'SEW') AS sewn,
    -- counted as shipped by its ship date: then the whole order has left, not only the part that Cutting lists
    coalesce(bool_or(process = 'SHIP' AND remarks = 'Assumed shipped, the ship date is over'), false) AS gone FROM "ProductionEntry" GROUP BY 1
)
SELECT s.id AS "styleId", (s.quantity - c.listed)::int AS qty, (least(e.sewn, s.quantity) - d.sewn)::int AS missing, d.gone
FROM "Style" s JOIN cutting c ON s.id = 'ff_s_' || replace(c.key, '|', '_') JOIN execution e ON e.key = c.key JOIN done d ON d."styleId" = s.id
WHERE c.cut > 0 AND c.listed < s.quantity * 0.9 AND least(e.sewn, s.quantity) > c.cut AND d.sewn <= c.cut
  AND coalesce((SELECT sum(b.qty) FROM "StyleBreakdown" b WHERE b."styleId" = s.id), 0) <= c.listed;

INSERT INTO "StyleBreakdown" (id, "styleId", color, size, qty)
SELECT replace("styleId", 'ff_s_', 'ff_c_') || '_rest', "styleId", 'Not in Cutting report', 'ALL', qty FROM cut_part;

INSERT INTO "ProductionEntry" (id, "entryDate", process, "styleId", color, qty, "lineId", "lineName", party, "shipMode", remarks, "createdById", "createdByName")
SELECT DISTINCT ON (e."styleId", e.process) 'ff_e_rest_' || e."styleId" || '_' || e.process, e."entryDate", e.process, e."styleId", 'Not in Cutting report', p.missing, e."lineId", e."lineName", e.party, e."shipMode", e.remarks, e."createdById", e."createdByName"
FROM "ProductionEntry" e JOIN cut_part p ON p."styleId" = e."styleId"
WHERE e.id LIKE 'ff\_%' AND (e.process <> 'SHIP' OR p.gone)
ORDER BY e."styleId", e.process, e."entryDate" DESC;

DROP TABLE cut_part;
