-- Printing inside the factory: the printed parts of a job and colour, and the panels printed of each part.
CREATE TABLE "PrintProgram" (
    "id" TEXT NOT NULL,
    "styleId" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "part" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "perGarment" INTEGER NOT NULL DEFAULT 1,
    "places" TEXT[],
    "screens" INTEGER,
    "strokes" INTEGER,
    "cycles" INTEGER,
    "bodySize" INTEGER,
    "workers" INTEGER,
    "sizeSets" INTEGER,
    "bulkOk" DATE,
    "buyerOk" DATE,
    "washOn" DATE,
    "washPassed" BOOLEAN,
    "washes" INTEGER,
    "remarks" TEXT,
    "updatedById" TEXT,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PrintProgram_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PrintProgram_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "Style"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PrintProgram_styleId_color_part_key" ON "PrintProgram"("styleId", "color", "part");

CREATE TABLE "PrintRun" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "runDate" DATE NOT NULL,
    "place" TEXT NOT NULL,
    "hour" INTEGER,
    "workers" INTEGER,
    "hours" DECIMAL(5,2),
    "target" INTEGER,
    "qty" INTEGER NOT NULL,
    "rejectQty" INTEGER NOT NULL DEFAULT 0,
    "opening" BOOLEAN NOT NULL DEFAULT false,
    "remarks" TEXT,
    "reversalOfId" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PrintRun_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PrintRun_programId_fkey" FOREIGN KEY ("programId") REFERENCES "PrintProgram"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PrintRun_reversalOfId_key" ON "PrintRun"("reversalOfId");
CREATE INDEX "PrintRun_programId_idx" ON "PrintRun"("programId");
CREATE INDEX "PrintRun_runDate_idx" ON "PrintRun"("runDate");

-- The factory's Daily Print Production Report (kind PRINT) into these tables. It runs after every import of the factory's reports,
-- and once here, for a database that has the report already. `jobs` = { "job|lot": style id }; without it the ids that the import gives.
-- A part that somebody changed in the ERP keeps its setup, and panels typed in the ERP are never counted twice.
CREATE FUNCTION print_house_from_report(jobs jsonb DEFAULT NULL) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE added integer;
BEGIN
  DROP TABLE IF EXISTS pg_temp.print_in;
  CREATE TEMP TABLE print_in ON COMMIT DROP AS
  WITH r AS (
    SELECT f."reportDate"::date AS day, x.v, x.n, CASE WHEN jobs IS NULL THEN 'ff_s_' || replace(x.v->>'key', '|', '_') ELSE jobs->>(x.v->>'key') END AS sid
    FROM "FactoryFile" f, jsonb_array_elements(f.data) WITH ORDINALITY AS x(v, n) WHERE f.kind = 'PRINT' AND f."reportDate" <> ''
  ), c AS (
    SELECT r.*, s.quantity, coalesce(
      (SELECT e.color FROM "StyleBreakdown" e WHERE e."styleId" = s.id AND trim(regexp_replace(lower(e.color), '[^a-z0-9]+', ' ', 'g')) = trim(regexp_replace(lower(r.v->>'colour'), '[^a-z0-9]+', ' ', 'g')) LIMIT 1),
      (SELECT e.color FROM "ProductionEntry" e WHERE e."styleId" = s.id AND trim(regexp_replace(lower(e.color), '[^a-z0-9]+', ' ', 'g')) = trim(regexp_replace(lower(r.v->>'colour'), '[^a-z0-9]+', ' ', 'g')) LIMIT 1),
      left(trim(r.v->>'colour'), 80)) AS colour
    FROM r JOIN "Style" s ON s.id = r.sid
  )
  SELECT c.*, v->>'place' AS side, row_number() OVER (PARTITION BY sid, colour ORDER BY v->>'place', n) AS nth, count(*) OVER (PARTITION BY sid, colour) AS many FROM c;
  -- A colour that Printing has set up by hand stays the way they made it.
  ALTER TABLE print_in ADD COLUMN pid text;
  UPDATE print_in i SET pid = 'ff_pp_' || md5(sid || '|' || colour || '|' || nth) WHERE NOT EXISTS (SELECT 1 FROM "PrintProgram" p WHERE p."styleId" = i.sid AND p.color = i.colour AND p.id NOT LIKE 'ff\_%');

  DELETE FROM "PrintRun" WHERE id LIKE 'ff\_%';
  DELETE FROM "PrintProgram" p WHERE p.id LIKE 'ff\_%' AND p."updatedById" IS NULL AND NOT EXISTS (SELECT 1 FROM "PrintRun" r WHERE r."programId" = p.id)
    AND NOT EXISTS (SELECT 1 FROM print_in i WHERE i.pid = p.id);
  INSERT INTO "PrintProgram" (id, "styleId", color, part, qty, "perGarment", places, "bulkOk", remarks, "updatedAt")
  SELECT pid, sid, colour, CASE WHEN many > 1 THEN 'Print ' || nth ELSE 'Print' END, greatest(0, coalesce((v->>'qty')::int, 0)), greatest(1, coalesce((v->>'parts')::int, 1)),
    CASE WHEN side = 'OUT' THEN ARRAY['Outside'] ELSE ARRAY(SELECT CASE WHEN trim(t) ~ '^[0-9]+$' THEN 'M/C-' || trim(t) ELSE trim(t) END FROM unnest(string_to_array(coalesce(v->>'machine', ''), '+')) t WHERE trim(t) <> '') END,
    -- The report has the bulk approval without its day: the day of the report stands for it. It does not say anything about the buyer.
    CASE WHEN v->>'approval' ~* 'ok' THEN day END, nullif(v->>'remarks', ''), now()
  FROM print_in i WHERE pid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "PrintProgram" p WHERE p."styleId" = i.sid AND p.color = i.colour AND p.id <> i.pid AND p."updatedById" IS NOT NULL AND p.part = CASE WHEN i.many > 1 THEN 'Print ' || i.nth ELSE 'Print' END)
  ON CONFLICT (id) DO UPDATE SET part = excluded.part, qty = excluded.qty, "perGarment" = excluded."perGarment", places = excluded.places,
    "bulkOk" = CASE WHEN excluded."bulkOk" IS NULL THEN NULL ELSE coalesce("PrintProgram"."bulkOk", excluded."bulkOk") END,
    remarks = excluded.remarks, "updatedAt" = now() WHERE "PrintProgram"."updatedById" IS NULL;
  GET DIAGNOSTICS added = ROW_COUNT;

  WITH m AS (
    SELECT p.id, i.day, coalesce(p.places[1], 'Manual') AS place, coalesce((i.v->>'madeToday')::int, 0) AS today,
      coalesce((i.v->>'made')::int, 0) - coalesce((SELECT sum(r.qty) FROM "PrintRun" r WHERE r."programId" = p.id AND r."runDate" <= i.day), 0)::int AS made,
      coalesce((SELECT sum(r.qty) FROM "PrintRun" r WHERE r."programId" = p.id AND r."runDate" = i.day), 0)::int AS typed
    FROM print_in i JOIN "PrintProgram" p ON p.id = i.pid WHERE i.side = 'IN'
  ), d AS (SELECT m.*, least(greatest(0, made), greatest(0, today - typed)) AS now_ FROM m WHERE made > 0)
  INSERT INTO "PrintRun" (id, "programId", "runDate", place, qty, opening, remarks, "createdByName")
  SELECT 'ff_pr_' || md5(id || '|0'), id, day - 1, place, made - now_, true, 'Brought forward from the reports', 'Factory reports' FROM d WHERE made > now_
  UNION ALL SELECT 'ff_pr_' || md5(id || '|1'), id, day, place, now_, false, NULL, 'Factory reports' FROM d WHERE now_ > 0;

  -- The report also says who prints: the own print house, or a supplier by name. A colour that is with both stays as it is.
  UPDATE "ProductionEntry" e SET party = w.party FROM (
    SELECT sid, colour, CASE WHEN bool_and(side = 'IN') THEN 'In-house' ELSE max(trim(v->>'party')) END AS party FROM print_in GROUP BY sid, colour HAVING count(DISTINCT side) = 1 AND count(DISTINCT coalesce(v->>'party', '')) = 1
  ) w WHERE e."styleId" = w.sid AND e.color = w.colour AND e.process IN ('PRINT_SEND', 'PRINT_RECEIVE') AND e.party IS NULL AND e.id LIKE 'ff\_%' AND w.party <> '';
  RETURN added;
END $$;

SELECT print_house_from_report();
