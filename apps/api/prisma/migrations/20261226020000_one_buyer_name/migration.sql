-- One buyer had several rows: "ONLY" and "BS-ONL", "OVS" and "OVS SPA". The orders and samples go to one row with one name.
-- The names are those of apps/api/src/buyer-name.ts. The other rows are switched off, not deleted, and the name an order had
-- is kept in "sourceMetadata"."buyerBefore". Running it twice changes nothing.
CREATE TEMP TABLE buyer_spelling (word text PRIMARY KEY, name text NOT NULL) ON COMMIT DROP;
INSERT INTO buyer_spelling (word, name) VALUES
    ('only', 'ONLY'), ('onl', 'ONLY'), ('onlyplay', 'ONLY'), ('onlyswt', 'ONLY'),
    ('onlysw', 'ONLY'), ('onlonly', 'ONLY'), ('onlysons', 'Only & Sons'), ('onlyandsons', 'Only & Sons'),
    ('ons', 'Only & Sons'), ('nameit', 'Name It'), ('nmt', 'Name It'), ('ovs', 'OVS'),
    ('ovsspa', 'OVS'), ('utg', 'UTG'), ('utgaf', 'UTG'), ('utgevenodd', 'UTG'),
    ('utgbonprix', 'UTG'), ('unitedtextileutg', 'UTG'), ('newlook', 'New Look'), ('nlook', 'New Look'),
    ('tmlewin', 'T.M Lewin'), ('maurices', 'Maurices'), ('maurice', 'Maurices'), ('missselfridge', 'Miss Selfridge'),
    ('misselfridge', 'Miss Selfridge'), ('missshelfridge', 'Miss Selfridge'), ('misserfridge', 'Miss Selfridge'), ('assosmissselfridge', 'Miss Selfridge'),
    ('sainsburys', 'Sainsbury''s'), ('sainsburrys', 'Sainsbury''s'), ('sainsburry', 'Sainsbury''s'), ('saisburry', 'Sainsbury''s'),
    ('sainsburrus', 'Sainsbury''s'), ('anthonys', 'Anthony''s'), ('guess', 'Guess');

CREATE TEMP TABLE buyer_join ON COMMIT DROP AS
WITH named AS (
  SELECT b."id", b."name" AS old, b."active", b."createdAt", regexp_replace(regexp_replace(b."name", '^-*(bs|gbx|gt|fze|bestseller|besrseller)(?=[\s(-])\s*(trading\y)?[\s(-]*', '', 'i'), '-\s*(main|sub)$', '', 'i') AS bare FROM "Buyer" b WHERE b."code" <> 'UNMAPPED'
), known AS (
  SELECT n.*, coalesce(a.name, c.name, CASE lower(substring(n.bare FROM '^(\w{3})\s*-')) WHEN 'onl' THEN 'ONLY' WHEN 'ons' THEN 'Only & Sons' WHEN 'nmt' THEN 'Name It' END) AS name
  FROM named n
  LEFT JOIN buyer_spelling a ON a.word = regexp_replace(lower(n.old), '[^a-z]', '', 'g')
  LEFT JOIN buyer_spelling c ON c.word = regexp_replace(lower(n.bare), '[^a-z]', '', 'g')
)
SELECT "id", old, name, first_value("id") OVER (PARTITION BY name ORDER BY "active" DESC, (old = name) DESC, "createdAt", "id") AS keep FROM known WHERE name IS NOT NULL;

UPDATE "Order" o SET "buyerId" = j.keep, "sourceMetadata" = (CASE WHEN jsonb_typeof(o."sourceMetadata") = 'object' THEN o."sourceMetadata" ELSE '{}'::jsonb END) || jsonb_build_object('buyerBefore', j.old)
FROM buyer_join j WHERE j."id" = o."buyerId" AND j.old <> j.name;
UPDATE "SampleStyle" s SET "buyerId" = j.keep FROM buyer_join j WHERE j."id" = s."buyerId" AND j."id" <> j.keep;
UPDATE "Order" o SET "buyerId" = j.keep FROM buyer_join j WHERE j."id" = o."buyerId" AND j."id" <> j.keep;
-- The buyer login is a branch of its own: its table may not be there yet.
DO $$ BEGIN
  IF to_regclass('"UserBuyer"') IS NOT NULL THEN
    INSERT INTO "UserBuyer" ("userId", "buyerId") SELECT DISTINCT u."userId", j.keep FROM "UserBuyer" u JOIN buyer_join j ON j."id" = u."buyerId" WHERE j."id" <> j.keep ON CONFLICT DO NOTHING;
    DELETE FROM "UserBuyer" u USING buyer_join j WHERE j."id" = u."buyerId" AND j."id" <> j.keep;
  END IF;
END $$;
UPDATE "Buyer" b SET "active" = false FROM buyer_join j WHERE j."id" = b."id" AND j."id" <> j.keep AND b."active";
UPDATE "Buyer" b SET "name" = j.name FROM buyer_join j WHERE j."id" = b."id" AND j."id" = j.keep AND b."name" <> j.name;
